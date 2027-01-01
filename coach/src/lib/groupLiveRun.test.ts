import { describe, expect, it } from 'vitest';
import type { Group, GroupClass, GroupPlan } from '../domain';
import { DEFAULT_SHARED, reclock, sharedNow, toggleClock, type SharedCfg } from './classTimer';
import {
  absRound, addEx, allDone, applyTicks, autoLog, board, dropTicks, dueFor, inList, initLive, isDone, joinLate, joinText, leave, loadHints, memberViews, mineNow, publicView, refreshCheckin, resetTimer, sessionId, sessionsFromLive, setDone, setMark,
  setTab, startLive, tickKey, toggleTimer, type LiveState,
} from './groupLive';

/* Przypadki z przeglądu: spóźnieni w trybie listy, drugi obwód, zakładki, cofanie z telefonu, powrót na obecność. */

const plan = {
  name: 'Siła', weeks: 8, startDate: '2026-11-23',
  workouts: [{ id: 'a', name: 'A', exercises: [
    { id: 'sq', name: 'Przysiad', sets: '3', reps: '5', loads: { k: '100', m: '60' } },
    { id: 'dl', name: 'Martwy ciąg', sets: '3', reps: '5', loads: { k: '130', m: '80' } },
  ] }],
} as unknown as GroupPlan;
const group = { id: 'g', name: 'Poranna', memberIds: ['k', 'm'], slots: [], capacity: 8, plan } as unknown as Group;
const cls = { id: 'c1', groupId: 'g', name: 'Poranna', date: '2026-12-31', time: '07:00', duration: 60, signups: [] } as unknown as GroupClass;
const clients = [{ id: 'k', name: 'Kacper Nowak' }, { id: 'm', name: 'Marta Krawczyk' }];
const T = Date.parse('2026-12-31T07:00:00');
const S = 1000;
const fresh = () => initLive(cls, group, clients, 'a');
/** Obwód: 2 stacje × 2 rundy po 40 s pracy i 20 s przerwy. */
const circuit = (): LiveState => {
  const s = setTab(startLive(fresh(), T), 'stations');
  return { ...s, timer: { ...s.timer, circuit: { ...s.timer.circuit, rounds: 2 } } };
};
const END = (4 * 40 + 3 * 20 + 1) * S;

describe('spóźniony w trybie listy', () => {
  it('czeka tylko w ćwiczeniu, przy którym dołączył; następne robi od pierwszej serii', () => {
    let s = startLive(setMark(fresh(), 'm', 'late'), T);
    s = joinLate({ ...s, setNo: 3 }, 'm', { fromRound: 3 }, T + 600 * S);
    expect(dueFor(s, 'sq', 2).map((p) => p.id)).toEqual(['k']);
    expect(dueFor(s, 'sq', 3).map((p) => p.id)).toEqual(['k', 'm']);
    expect(dueFor(s, 'dl', 1).map((p) => p.id)).toEqual(['k', 'm']);
    s = { ...s, exIdx: 1, setNo: 1, self: true };
    expect(memberViews(s, T).m).toMatchObject({ open: [tickKey('dl', 1)] });
    expect(memberViews(s, T).m.fromRound).toBeUndefined();
    expect(joinText(3, 3, true)).not.toContain('und');
  });

  it('kto wyszedł i wraca, zachowuje pierwszą godzinę wejścia', () => {
    let s = allDone(startLive(fresh(), T), 'sq', 1, T);
    s = joinLate(leave(s, 'm', 'musi wyjść', T + 1200 * S), 'm', { fromRound: 2 }, T + 1800 * S);
    expect(sessionsFromLive({ ...s, endedAt: T + 3600 * S }, 0).find((x) => x.clientId === 'm')?.duration).toBe(60);
  });
});

describe('obwód puszczony drugi raz', () => {
  it('zapisuje serie dalej, zamiast gubić drugie przejście', () => {
    let s = toggleTimer(circuit(), T);
    s = autoLog(s, T + END);
    expect(s.cells.k.sq.log.map((l) => l.r)).toEqual([1, 2]);
    s = toggleTimer(s, T + END);
    expect(s.base).toBe(2);
    s = autoLog(s, T + END + END);
    expect(s.cells.k.sq.log.map((l) => l.r)).toEqual([1, 2, 3, 4]);
    expect(s.cells.m.dl.log).toHaveLength(4);
  });

  it('pauza i wznowienie ani zmiana trybu w środku nie dublują i nie gubią serii', () => {
    let s = toggleTimer(circuit(), T);
    s = toggleTimer(toggleTimer(s, T + 50 * S), T + 90 * S); // pauza w przerwie i wznowienie
    expect(s.base).toBe(0);
    expect(s.cells.k.sq.log.map((l) => l.r)).toEqual([1]);
    s = resetTimer(s, 'emom', T + 95 * S);
    s = toggleTimer(resetTimer(s, 'circuit', T + 100 * S), T + 100 * S);
    s = autoLog(s, T + 100 * S + END);
    expect(s.cells.k.sq.log.map((l) => l.r)).toEqual([1, 2, 3]);
  });

  it('klucz odhaczania z telefonu zgadza się z rundą w zapisie', () => {
    let s: LiveState = autoLog(toggleTimer(circuit(), T), T + END);
    s = { ...toggleTimer(s, T + END), self: true };
    expect(absRound(s, 1)).toBe(3);
    expect(memberViews(s, T + END).k.open).toEqual([tickKey('sq', 3)]);
    expect(publicView(s, T + END).base).toBe(2);
  });
});

describe('ćwiczenie dopisane w trakcie obwodu', () => {
  it('nie zmienia liczby stacji ani tego, kto gdzie stoi', () => {
    const s = toggleTimer(circuit(), T);
    const next = addEx(s, { name: 'Deska', sets: 1, reps: '30' }, 'pl', T + 70 * S);
    expect(next.stations).toEqual(s.stations);
    expect(next.timer.circuit.stations).toBe(2);
    expect(next.ex.map((e) => e.id)).toContain('pl');
  });
});

describe('„Wyniki” i „Tablica” nie zmieniają trybu zajęć', () => {
  it('po wejściu z listy ekran sali, telefony i tablica dalej pokazują listę', () => {
    const s: LiveState = { ...setTab(startLive(fresh(), T), 'board'), self: true };
    expect(inList(s)).toBe(true);
    expect(publicView(s, T).mode).toBe('list');
    expect(memberViews(s, T).k.start).toBeUndefined();
    expect(board(s, {}, T).rows.every((r) => r.curKey === tickKey('sq', 1))).toBe(true);
    expect(inList(setTab(setTab(s, 'timer'), 'results'))).toBe(false);
  });
});

describe('uczestnik cofa odhaczenie w telefonie', () => {
  const at = new Date(T).toISOString();
  const key = tickKey('sq', 1);
  const on = { k: { done: { [key]: at } } };
  it('znika u trenera; serii trenera i nowego połączenia nie rusza', () => {
    const s = applyTicks({ ...startLive(fresh(), T), self: true }, on);
    expect(isDone(s, 'k', 'sq', 1)).toBe(true);
    expect(isDone(dropTicks(s, on, { k: { done: {} } }), 'k', 'sq', 1)).toBe(false);
    expect(dropTicks(s, on, {})).toBe(s);
    expect(dropTicks(s, on, { k: { seen: at } })).toBe(s);
    const own = setDone({ ...startLive(fresh(), T), self: true }, 'k', 'sq', 1, true, T);
    expect(dropTicks(own, on, { k: { done: {} } })).toBe(own);
  });
});

describe('powrót na ekran obecności', () => {
  it('bierze świeżą listę i ciężary, zostawia znaczniki i gościa', () => {
    const old = setMark(initLive(cls, { ...group, memberIds: ['k'] } as Group, clients, 'a'), 'k', 'late');
    const s = refreshCheckin(fresh(), { ...old, people: [...old.people, { id: 'guest-1', name: 'Ola', mark: 'in', guest: { consent: true } }] });
    expect(s.people.map((p) => [p.id, p.mark])).toEqual([['k', 'late'], ['m', 'in'], ['guest-1', 'in']]);
    expect(s.cells['guest-1'].sq.log).toEqual([]);
    expect(s.cells.m.sq.load).toBe('60');
  });
});

describe('podpowiedź ciężaru po wznowieniu zajęć', () => {
  it('nie liczy zapisu z tych samych zajęć', () => {
    const own = [{ id: sessionId('c1', 'k'), clientId: 'k', date: '2026-12-31', exercises: [{ name: 'Przysiad', setsLog: [{ load: 100, reps: 5, done: true }] }] }];
    expect(loadHints(startLive(fresh(), T), 'sq', own as never).k).toMatchObject({ load: '100', last: 'pierwszy raz' });
  });
});

describe('zmiana długości pracy w trakcie obwodu', () => {
  const cfg = (work: number, rounds = 3): SharedCfg => ({ ...DEFAULT_SHARED, circuit: { ...DEFAULT_SHARED.circuit, work, rounds } });
  it('zostaje ta sama runda, stacja i odcinek', () => {
    const c = toggleClock(cfg(40), { pos: 0, at: 0, on: false }, T);
    for (const sec of [5 * 60 + 10, 5 * 60 + 45]) {
      const now = T + sec * S;
      const a = sharedNow(cfg(40), c, now);
      const b = sharedNow(cfg(60), reclock(cfg(60), c, now, cfg(40)), now);
      expect([b.round, b.station, b.kind, b.shift]).toEqual([a.round, a.station, a.kind, a.shift]);
    }
  });
  it('dodana runda po końcu: stoper stoi i rusza od nowej rundy', () => {
    const c = toggleClock(cfg(40), { pos: 0, at: 0, on: false }, T);
    const now = T + 3600 * S;
    const r = reclock(cfg(40, 4), c, now, cfg(40));
    expect(r.on).toBe(false);
    expect(sharedNow(cfg(40, 4), r, now)).toMatchObject({ done: false, kind: 'rest', shift: 12 });
  });
});

describe('EMOM, AMRAP i tabata w telefonie uczestnika', () => {
  it('telefon pokazuje wspólny stoper i jego rundę, a nie listę', () => {
    const s = toggleTimer(resetTimer(setTab(startLive(fresh(), T), 'timer'), 'emom', T), T);
    const now = T + 70 * S;
    const m = mineNow(publicView(s, now), memberViews(s, now).k, 70);
    expect(m).toMatchObject({ round: 2, rounds: 10, canTick: false });
    expect(m.st.left).toBe(50);
  });
});
