import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Appointment, Client, Plan, TrainingSession } from '../domain';
import { put, type Change, type Db } from '../data/db';
import { deleteAppointment, saveGroupAppointments, saveSession } from '../data/ops';
import { Outbox, isNetworkError } from '../data/outbox';
import { packageStatus } from './billing';
import { planLate } from './dashboard';
import { icsEscape } from './ics';
import { markNeedsUpdate } from './liveMark';
import { planAdherence } from './adherence';
import { passState, planCompleted, repeatWeek, skipAlerts, skipWorkoutInPlan, skippedInPass } from './plan';
import { nextBlock } from './planShift';

/* Błędy znalezione w przeglądzie całej aplikacji (12.12.2026) — testy pilnują, żeby nie wróciły. */

const ex = [{ id: 'e', name: 'Przysiad', groups: [] }] as never;
const plan = (): Plan =>
  ({
    id: 'p', clientId: 'c', name: 'Plan', active: true, startDate: '2026-11-23',
    weeks: [
      { id: 'w1', name: 'Tydzień 1', workouts: [{ id: 'a1', name: 'A', day: 1, exercises: ex }, { id: 'b1', name: 'B', day: 3, exercises: ex }] },
      { id: 'w2', name: 'Tydzień 2', workouts: [{ id: 'a2', name: 'A', day: 1, exercises: ex }, { id: 'b2', name: 'B', day: 3, exercises: ex }] },
    ],
  }) as unknown as Plan;
const ses = (id: string, date: string, workoutId: string, createdAt?: string): TrainingSession => ({ id, clientId: 'c', date, planId: 'p', workoutId, exercises: [], createdAt }) as unknown as TrainingSession;
afterEach(() => vi.useRealTimers());
const at = (iso: string) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(iso));
};
const three = [ses('s1', '2026-11-23', 'a1'), ses('s2', '2026-11-25', 'b1'), ses('s3', '2026-11-30', 'a2')];

describe('plan: odpuszczony, a jednak zrobiony', () => {
  it('ostatnia odpuszczona jednostka zrobiona — to samo przejście, plan ukończony', () => {
    at('2026-12-09T10:00:00Z');
    const p = skipWorkoutInPlan(plan(), 'b2', 'Praca', 'client');
    const st = passState(p, [...three, ses('s4', '2026-12-10', 'b2', '2026-12-10T10:00:00.000Z')]);
    expect(st.done.size).toBe(4);
    expect(st.completed).toBe(true);
  });
  it('po zrobieniu znika z alertów i liczy się w realizacji', () => {
    at('2026-12-09T10:00:00Z');
    const p = skipWorkoutInPlan(plan(), 'b2', 'Praca', 'client');
    const ss = [...three, ses('s4', '2026-12-10', 'b2')];
    expect(skippedInPass(p, ss).size).toBe(0);
    expect(skipAlerts([p], '2026-12-12', ss)).toEqual([]);
    expect(planAdherence([p], ss, '2026-12-12')).toEqual({ planned: 2, done: 2, missed: 0 });
  });
  it('plan zamknięty odpuszczeniem nie jest „po terminie”', () => {
    at('2026-12-02T10:00:00Z');
    const p = skipWorkoutInPlan(plan(), 'b2', 'Praca', 'client');
    expect(planCompleted(p, three)).toBe(false);
    expect(planLate(p, three, '2026-12-12')).toBeNull();
  });
  it('data odpuszczenia po północy liczy się po polsku, nie w UTC', () => {
    at('2026-12-11T23:30:00Z'); // 12.12, 00:30 w Warszawie
    const p = skipWorkoutInPlan(plan(), 'b2', 'Praca', 'client');
    const local = new Date('2026-12-11T23:30:00Z').getDate();
    expect(skipAlerts([p], '2026-12-12')[0].text).toContain(`${local}.12`);
  });
});

describe('plan: kolejny blok i powtórka tygodnia', () => {
  it('nowy blok nie przejmuje odpuszczeń, przeniesień ani powtórek', () => {
    at('2026-12-03T10:00:00Z');
    let p = skipWorkoutInPlan(plan(), 'b2', 'Praca', 'client');
    p = { ...p, weeks: p.weeks.map((w) => ({ ...w, workouts: w.workouts.map((k) => ({ ...k, redoFrom: '2026-12-01', moved: { at: 'x', by: 'client' as const } })) })) };
    const b = nextBlock(p, '2026-12-12');
    const all = b.weeks.flatMap((w) => w.workouts);
    expect(all.some((k) => k.skipped || k.redoFrom || k.moved)).toBe(false);
  });
  it('powtórka tygodnia nie odpina treningów z poprzedniego, ukończonego przejścia', () => {
    const ss = [...three, ses('s4', '2026-12-02', 'b2'), ses('s5', '2026-12-07', 'a1'), ses('s6', '2026-12-09', 'b1')];
    const r = repeatWeek(plan(), 1, ss);
    expect(r.sessions).toEqual([]);
    expect(repeatWeek(plan(), 0, ss).sessions.map((s) => s.id).sort()).toEqual(['s5', 's6']);
  });
});

const empty = (): Db => ({ clients: [], plans: [], sessions: [], appointments: [], library: [], locations: [], trainer_notes: [] }) as unknown as Db;
const client = (over: Partial<Client> = {}): Client =>
  ({ id: 'A', name: 'Anna', payments: [{ id: 'p', type: 'pakiet', sessions: 10, amount: 1000, date: '2026-12-01', status: 'paid' }], measurements: [], checkins: [], ...over }) as unknown as Client;
const sess = (id: string): TrainingSession => ({ id, clientId: 'A', date: '2026-12-12', charge: 'pakiet', exercises: [] }) as unknown as TrainingSession;
const run = (db: Db, ch: Change[]): Db => {
  const d = JSON.parse(JSON.stringify(db)) as Record<string, { id: string }[]>;
  for (const c of ch) {
    const arr = d[c.col];
    if (c.op === 'put') {
      const it = c.item as unknown as { id: string };
      const i = arr.findIndex((x) => x.id === it.id);
      if (i >= 0) arr[i] = it;
      else arr.push(it);
    } else arr.splice(arr.findIndex((x) => x.id === c.id), 1);
  }
  return d as unknown as Db;
};
const visit = (over: Partial<Appointment> = {}): Appointment => ({ id: 'v', clientId: 'A', date: '2026-12-12', time: '18:00', duration: 60, status: 'planned', ...over }) as Appointment;

describe('wizyty i pakiety', () => {
  it('nieobecność z pobraniem, a trening jednak się odbył — schodzi 1 wejście', () => {
    let db = { ...empty(), clients: [client({ noShowCharges: ['v'] })], appointments: [visit({ status: 'noshow' })] };
    db = run(db, saveSession(db, { session: sess('S1'), isNew: true, appointmentId: 'v' }).changes);
    expect(packageStatus(db.clients[0], db.sessions)!.used).toBe(1);
  });
  it('drugi zapis do tej samej wizyty nie przepina jej z pierwszego treningu', () => {
    let db = { ...empty(), clients: [client()], appointments: [visit()] };
    db = run(db, saveSession(db, { session: sess('S1'), isNew: true, appointmentId: 'v' }).changes);
    db = run(db, saveSession(db, { session: sess('S2'), isNew: true, appointmentId: 'v' }).changes);
    expect(db.appointments[0].sessionId).toBe('S1');
  });
  it('usunięcie wizyty z pobraniem oddaje wejście', () => {
    let db = { ...empty(), clients: [client({ noShowCharges: ['v'] })], appointments: [visit({ status: 'noshow' })] };
    db = run(db, deleteAppointment(db, db.appointments[0], false));
    expect(packageStatus(db.clients[0], db.sessions)!.used).toBe(0);
  });
  it('zmiana terminu pary nie przesuwa partnera, który odwołał albo ma trening', () => {
    const base = visit({ id: 'a', date: '2026-12-14', groupId: 'g' });
    const b = visit({ id: 'b', clientId: 'B', date: '2026-12-14', status: 'cancel', groupId: 'g' });
    const c = visit({ id: 'c', clientId: 'C', date: '2026-12-14', status: 'done', sessionId: 'SC', groupId: 'g' });
    const db = { ...empty(), appointments: [base, b, c] };
    const out = saveGroupAppointments(db, { ...base, date: '2026-12-16' }, ['B', 'C'], 1, base)
      .filter((x) => x.op === 'put')
      .map((x) => (x as { item: Appointment }).item);
    expect(out.find((x) => x.id === 'b')!.date).toBe('2026-12-14');
    expect(out.find((x) => x.id === 'c')!.date).toBe('2026-12-14');
  });
  it('.ics: średnik jest escapowany', () => expect(icsEscape('a;b')).toBe(String.raw`a\;b`));
});

describe('zapis danych', () => {
  it('chwilowe błędy serwera to nie odmowa bazy', () => {
    expect(isNetworkError({ message: '<html><head><title>502 Bad Gateway</title></head></html>' }, true)).toBe(true);
    expect(isNetworkError({ code: 'PGRST002', message: 'schema cache' }, true)).toBe(true);
    expect(isNetworkError({ code: '57014', message: 'statement timeout' }, true)).toBe(true);
    expect(isNetworkError({ code: '42501', message: 'permission denied' }, true)).toBe(false);
  });
  it('znacznik treningu na żywo z innego urządzenia nie jest kasowany', () => {
    const mark = { name: 'A', at: new Date().toISOString(), dev: 'phone' };
    expect(markNeedsUpdate({ liveBy: mark }, null, Date.now(), 'desk')).toBe(false);
    expect(markNeedsUpdate({ liveBy: mark }, null, Date.now(), 'phone')).toBe(true);
  });
  it('spóźniony starszy zapis nie nadpisuje nowszego', async () => {
    const server = new Map<string, unknown>();
    let call = 0;
    const repo = {
      apply: async (chs: Change[]) => {
        call++;
        const it = (chs[0] as unknown as { item: { id: string; v: number } }).item;
        if (call === 1) await new Promise(() => {});
        server.set(it.id, it.v);
      },
    };
    const m = new Map<string, string>();
    const st = { get length() { return m.size; }, clear: () => m.clear(), getItem: (k: string) => m.get(k) ?? null, key: (i: number) => [...m.keys()][i] ?? null, removeItem: (k: string) => void m.delete(k), setItem: (k: string, v: string) => void m.set(k, v) } as Storage;
    const box = new Outbox(repo, 's', () => {}, st, () => true, 50);
    const p1 = box.submit([put('sessions', { id: 'S', v: 1 } as never)]);
    await new Promise((r) => setTimeout(r, 10));
    await box.submit([put('sessions', { id: 'S', v: 2 } as never)]);
    await p1;
    await box.flush();
    expect(server.get('S')).toBe(2);
    expect(box.items).toEqual([]);
  });
});
