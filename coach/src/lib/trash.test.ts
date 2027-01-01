import { describe, expect, it } from 'vitest';
import { applyChanges, del, put } from '../data/db';
import type { Appointment, Payment } from '../domain';
import { deleteSession } from '../data/ops';
import { expiredEntries, trashVideoRefs, emptyChanges, moveToTrash, purgeChanges, restoreChanges, restoreProblem, trashEntries, trashSub } from './trash';
import { fxClient, fxDb, fxPlan, fxSession } from './r10fixtures';

const NOW = '2026-12-30T10:00:00.000Z';

describe('Kosz', () => {
  it('usunięty plan czeka 30 dni i wraca dokładnie tam, gdzie był', () => {
    const db = fxDb();
    const t = moveToTrash(db, { kind: 'plan', title: 'Siła 3 dni', sub: 'Kacper Nowak' }, [del('plans', 'p1')], undefined, NOW);
    const after = applyChanges(db, t.changes);
    expect(after.plans).toHaveLength(0);
    const list = trashEntries(after, '2026-12-30');
    expect(list).toHaveLength(1);
    expect(list[0].daysLeft).toBe(30);
    expect(trashSub(list[0])).toBe('plan · Kacper Nowak');
    expect(trashEntries(after, '2027-01-20')[0].daysLeft).toBe(9);
    const back = applyChanges(after, restoreChanges(after, list[0]));
    expect(back.plans[0]).toEqual(db.plans[0]);
    expect(trashEntries(back, '2026-12-30')).toHaveLength(0);
  });
  it('po 30 dniach wpis znika z listy i jest usuwany na stałe', () => {
    const db = fxDb();
    const after = applyChanges(db, moveToTrash(db, { kind: 'plan', title: 'x' }, [del('plans', 'p1')], undefined, NOW).changes);
    expect(trashEntries(after, '2027-01-29')).toHaveLength(0);
    expect(purgeChanges(after, '2027-01-28')).toEqual([]);
    const gone = applyChanges(after, purgeChanges(after, '2027-01-29'));
    expect(gone.trainer_notes).toHaveLength(0);
  });
  it('wpłata wraca do podopiecznego', () => {
    const pay: Payment = { id: 'pay1', type: 'inna', amount: 200, date: '2026-12-29', status: 'paid' };
    const db = fxDb({ clients: [fxClient({ payments: [pay] })] });
    const t = moveToTrash(db, { kind: 'payment', title: 'Wpłata 200 zł' }, [put('clients', { ...db.clients[0], payments: [] })], [{ clientId: 'c1', payment: pay }], NOW);
    const after = applyChanges(db, t.changes);
    expect(after.clients[0].payments).toHaveLength(0);
    const back = applyChanges(after, restoreChanges(after, trashEntries(after, '2026-12-30')[0]));
    expect(back.clients[0].payments).toEqual([pay]);
  });
  it('podopieczny z całą historią; plan bez podopiecznego nie wraca sam', () => {
    const appt: Appointment = { id: 'a1', clientId: 'c1', date: '2026-12-29', time: '18:00', status: 'planned' };
    const db = fxDb({ sessions: [fxSession('s1', '2026-12-20', 'a1', [])], appointments: [appt], trainer_notes: [{ id: 'c1', clientId: 'c1', notes: 'prywatne' }] });
    const planOnly = applyChanges(db, moveToTrash(db, { kind: 'plan', title: 'Siła' }, [del('plans', 'p1')], undefined, NOW).changes);
    const all = [del('clients', 'c1'), del('sessions', 's1'), del('appointments', 'a1'), del('trainer_notes', 'c1')];
    const after = applyChanges(planOnly, moveToTrash(planOnly, { kind: 'client', title: 'Kacper Nowak' }, all, undefined, NOW).changes);
    expect(after.clients).toHaveLength(0);
    const list = trashEntries(after, '2026-12-30');
    const planEntry = list.find((e) => e.kind === 'plan')!;
    expect(restoreProblem(after, planEntry)).toBe('Najpierw przywróć podopiecznego: Kacper Nowak.');
    const clientEntry = list.find((e) => e.kind === 'client')!;
    expect(restoreProblem(after, clientEntry)).toBeNull();
    const back = applyChanges(after, restoreChanges(after, clientEntry));
    expect(back.clients).toHaveLength(1);
    expect(back.sessions).toHaveLength(1);
    expect(back.appointments).toHaveLength(1);
    expect(back.trainer_notes.find((n) => n.id === 'c1')?.notes).toBe('prywatne');
    expect(restoreProblem(back, planEntry)).toBeNull();
  });
  it('plan aktywny wraca jako nieaktywny, gdy jest już inny aktywny; opróżnienie Kosza', () => {
    const db = fxDb();
    const after = applyChanges(db, moveToTrash(db, { kind: 'plan', title: 'x' }, [del('plans', 'p1')], undefined, NOW).changes);
    const withNew = applyChanges(after, [put('plans', { ...fxPlan(), id: 'p2' })]);
    const back = applyChanges(withNew, restoreChanges(withNew, trashEntries(withNew, '2026-12-30')[0]));
    expect(back.plans.find((p) => p.id === 'p1')?.active).toBe(false);
    expect(applyChanges(after, emptyChanges(after)).trainer_notes).toHaveLength(0);
  });
  it('usunięcie bez rekordów nie tworzy wpisu', () => {
    const db = fxDb();
    expect(moveToTrash(db, { kind: 'plan', title: 'x' }, [del('plans', 'brak')]).changes).toHaveLength(1);
  });
  it('zapisany trening przez Kosz: wizyta wraca do zaplanowanej, a po „Cofnij” znów jest odbyta z tym treningiem', () => {
    const ses = fxSession('s1', '2026-12-29', 'a1', [{ name: 'Przysiad', setsLog: [{ load: 100, reps: 5, video: 'idb:v1' }] }]);
    const appt: Appointment = { id: 'a1', clientId: 'c1', date: '2026-12-29', time: '18:00', status: 'done', sessionId: 's1' };
    const other: Appointment = { id: 'a0', clientId: 'c1', date: '2026-12-29', time: '08:00', status: 'planned' };
    const db = fxDb({ sessions: [ses], appointments: [other, appt] });
    const t = moveToTrash(db, { kind: 'session', title: 'Trening A', sub: 'Kacper Nowak', apptId: 'a1' }, deleteSession(db, 's1'), undefined, NOW);
    const after = applyChanges(db, t.changes);
    expect(after.sessions).toHaveLength(0);
    expect(after.appointments.find((a) => a.id === 'a1')).toMatchObject({ status: 'planned' });
    expect(after.appointments.find((a) => a.id === 'a1')!.sessionId).toBeUndefined();
    const e = trashEntries(after, '2026-12-30')[0];
    expect(trashSub(e)).toBe('trening · Kacper Nowak');
    const back = applyChanges(after, restoreChanges(after, e));
    expect(back.sessions[0]).toEqual(ses);
    expect(back.appointments.find((a) => a.id === 'a1')).toMatchObject({ status: 'done', sessionId: 's1' });
    // inna wizyta tego dnia zostaje nietknięta
    expect(back.appointments.find((a) => a.id === 'a0')).toEqual(other);
    // nagranie kasujemy dopiero po terminie
    expect(trashVideoRefs(expiredEntries(after, '2026-12-31'))).toEqual([]);
    expect(trashVideoRefs(expiredEntries(after, '2027-01-29'))).toEqual(['idb:v1']);
  });
  it('trening bez wizyty: po przywróceniu nie podpina się do przypadkowej wizyty tego dnia', () => {
    const ses = fxSession('s1', '2026-12-29', 'a1', []);
    const other: Appointment = { id: 'a0', clientId: 'c1', date: '2026-12-29', time: '08:00', status: 'planned' };
    const db = fxDb({ sessions: [ses], appointments: [other] });
    const t = moveToTrash(db, { kind: 'session', title: 'Trening', apptId: null }, deleteSession(db, 's1'), undefined, NOW);
    const after = applyChanges(db, t.changes);
    const back = applyChanges(after, restoreChanges(after, trashEntries(after, '2026-12-30')[0]));
    expect(back.appointments[0]).toEqual(other);
    expect(back.sessions).toHaveLength(1);
  });
});
