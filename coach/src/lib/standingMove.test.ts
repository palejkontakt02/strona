import { describe, expect, it } from 'vitest';
import { applyChanges, put, type Db } from '../data/db';
import { deleteAppointment, undoChanges } from '../data/ops';
import type { Appointment, Plan } from '../domain';
import { moveVisit } from './calendarMove';
import { weekLoad } from './occupancy';
import { fxClient, fxDb } from './r10fixtures';
import { standingDue, standingExceptions, type StandingSlot } from './standing';
import { moveToTrash, restoreChanges } from './trash';

// poniedziałek 11 stycznia 2027; w tym oknie nie ma świąt
const TODAY = '2027-01-11';
const slot: StandingSlot = { id: 's1', day: 1, time: '18:00', duration: 60 };
let n = 0;
const id = () => `n${++n}`;

function start(): Db {
  const db = fxDb();
  const c = { ...fxClient(), status: 'aktywny' as const, standing: [slot], standingWeeks: 4, absences: [] };
  const due = standingDue(c, TODAY, id)!;
  return { ...db, clients: [due.client], appointments: due.appts, plans: [] };
}
const dates = (db: Db) => db.appointments.map((a) => a.date).sort();
/** Kolejny tydzień: dopisywanie jak przy wejściu na Pulpit. */
function nextWeek(db: Db, today: string): Db {
  const due = standingDue(db.clients[0], today, id);
  return due ? applyChanges(db, [put('clients', due.client), ...due.appts.map((a) => put('appointments', a))]) : db;
}

describe('stały termin: „Ta i następne”', () => {
  it('z poniedziałku na środę: dopisywane są środy, bez drugiej wizyty w tym samym tygodniu', () => {
    let db = start();
    expect(dates(db)).toEqual(['2027-01-11', '2027-01-18', '2027-01-25', '2027-02-01', '2027-02-08']);
    db = applyChanges(db, moveVisit(db, db.appointments[1], '2027-01-20', '18:00', true));
    expect(db.clients[0].standing![0]).toMatchObject({ day: 3, time: '18:00' });
    db = nextWeek(db, '2027-01-18');
    expect(dates(db)).toEqual(['2027-01-11', '2027-01-20', '2027-01-27', '2027-02-03', '2027-02-10']);
    db = nextWeek(db, '2027-01-25');
    expect(dates(db).slice(-2)).toEqual(['2027-02-10', '2027-02-17']);
  });

  it('ze środy na poniedziałek: żaden tydzień nie zostaje pusty', () => {
    let db = fxDb();
    const c = { ...fxClient(), status: 'aktywny' as const, standing: [{ ...slot, day: 3 }], standingWeeks: 4, absences: [] };
    const due = standingDue(c, TODAY, id)!;
    db = { ...db, clients: [due.client], appointments: due.appts, plans: [] };
    db = applyChanges(db, moveVisit(db, db.appointments[1], '2027-01-18', '18:00', true));
    db = nextWeek(nextWeek(db, '2027-01-18'), '2027-01-25');
    expect(dates(db)).toEqual(['2027-01-13', '2027-01-18', '2027-01-25', '2027-02-01', '2027-02-08', '2027-02-15', '2027-02-22']);
  });

  it('przesunięte wizyty nie są wyjątkami, a „Cofnij” przywraca też termin w karcie', () => {
    const db = start();
    const ch = moveVisit(db, db.appointments[0], '2027-01-12', '19:00', true);
    const after = applyChanges(db, ch);
    expect(standingExceptions(after.clients[0].standing![0], after.appointments, TODAY, String)).toEqual([]);
    const back = applyChanges(after, undoChanges(db, ch));
    expect(back.clients[0].standing).toEqual(db.clients[0].standing);
    expect(dates(back)).toEqual(dates(db));
  });

  it('wizyta przełożona wcześniej na wtorek, potem „ta i następne” na środę: wszystkie trafiają na środę', () => {
    let db = start();
    db = applyChanges(db, moveVisit(db, db.appointments[1], '2027-01-19', '18:00'));
    const a = db.appointments.find((x) => x.date === '2027-01-19')!;
    db = applyChanges(db, moveVisit(db, a, '2027-01-20', '18:00', true));
    expect(dates(db)).toEqual(['2027-01-11', '2027-01-20', '2027-01-27', '2027-02-03', '2027-02-10']);
    expect(db.clients[0].standing![0].day).toBe(3);
  });

  it('„Tylko ta” zostawia termin bez zmian i jest wyjątkiem', () => {
    const db = start();
    const after = applyChanges(db, moveVisit(db, db.appointments[1], '2027-01-19', '18:00'));
    expect(after.clients[0].standing).toEqual(db.clients[0].standing);
    expect(standingExceptions(after.clients[0].standing![0], after.appointments, TODAY, String)).toEqual([{ date: '2027-01-18', text: 'na 2027-01-19 18:00' }]);
  });
});

describe('stały termin: usunięcie i dopisywanie', () => {
  it('„Tę i kolejne” kończy stały termin, a przywrócenie z Kosza go oddaje', () => {
    const db = start();
    const t = moveToTrash(db, { kind: 'appointment', title: 'Wizyta' }, deleteAppointment(db, db.appointments[2], true));
    const after = applyChanges(db, t.changes);
    expect(after.clients[0].standing).toEqual([]);
    expect(dates(nextWeek(after, '2027-02-01'))).toEqual(['2027-01-11', '2027-01-18']);
    const back = applyChanges(after, restoreChanges(after, t.entry));
    expect(back.clients[0].standing).toEqual(db.clients[0].standing);
    expect(dates(back)).toEqual(dates(db));
  });

  it('usunięcie jednej wizyty nie rusza terminu', () => {
    const db = start();
    expect(applyChanges(db, deleteAppointment(db, db.appointments[2], false)).clients[0].standing).toEqual(db.clients[0].standing);
  });

  it('dzisiejszy termin, którego godzina minęła, nie jest dopisywany', () => {
    const c = { ...fxClient(), status: 'aktywny' as const, standing: [slot], standingWeeks: 4, absences: [] };
    expect(standingDue(c, TODAY, id, '19:30')!.appts[0].date).toBe('2027-01-18');
    expect(standingDue(c, TODAY, id, '17:00')!.appts[0].date).toBe(TODAY);
  });
});

describe('seria z przypiętymi jednostkami planu', () => {
  it('jednostki kolejnych wizyt idą razem z nimi, jednym zapisem planu', () => {
    const base = start();
    const cid = base.clients[0].id;
    const wk = (i: number, date: string) => ({ id: `k${i}`, name: `T${i}`, date, exercises: [] });
    const plan = { id: 'p', clientId: cid, name: 'P', active: true, weeks: [{ id: 'w', name: 'T1', workouts: [wk(1, '2027-01-11'), wk(2, '2027-01-18')] }] } as unknown as Plan;
    const db: Db = { ...base, plans: [plan], appointments: base.appointments.map((a, i): Appointment => (i < 2 ? { ...a, planRef: { planId: 'p', workoutId: `k${i + 1}` } } : a)) };
    const ch = moveVisit(db, db.appointments[0], '2027-01-13', '18:00', true);
    expect(ch.filter((c) => c.col === 'plans')).toHaveLength(1);
    const after = applyChanges(db, ch).plans[0].weeks.flatMap((w) => w.workouts).map((k) => `${k.id} ${k.date}`).sort();
    expect(after).toEqual(['k1 2027-01-13', 'k2 2027-01-20']);
  });
});

describe('obłożenie tygodnia', () => {
  it('dziś bez godzin, które już minęły', () => {
    const wh = { from: '07:00', to: '20:00', days: [1] };
    expect(weekLoad([], [], TODAY, wh, { from: TODAY, nowMin: 14 * 60 + 5 }).top).toEqual([{ date: TODAY, slot: { from: 14 * 60 + 15, to: 20 * 60 }, min: 345 }]);
  });
});
