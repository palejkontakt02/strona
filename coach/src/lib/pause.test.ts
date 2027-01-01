import { describe, expect, it } from 'vitest';
import type { Appointment, Client } from '../domain';
import { applyChanges } from '../data/db';
import { callDay, dayMonth, endPause, hasPause, movePause, onWeekday, pauseProblem, pausesDue, pauseShift, slotTaken, startPause, type ClientPause } from './pause';
import { planDates } from './planShift';
import { fxClient, fxDb, fxPlan } from './r10fixtures';

const today = '2027-01-18';
const client = fxClient({
  name: 'Paweł Wójcik',
  standing: [{ id: 's1', day: 3, time: '19:00', doneTo: '2027-02-28' }],
  payments: [{ id: 'k', type: 'pakiet', amount: 1000, sessions: 10, date: '2027-01-02', status: 'paid', validTo: '2027-03-01' }],
});
const appt = (id: string, date: string, over: Partial<Appointment> = {}): Appointment => ({ id, clientId: 'c1', date, time: '19:00', duration: 60, status: 'planned', ...over });
const db = () => fxDb({ clients: [client], plans: [fxPlan(4, '2027-01-04')], appointments: [appt('a', '2027-01-20', { seriesId: 'st-s1', stDate: '2027-01-20' }), appt('b', '2027-03-10', { seriesId: 'st-s1', stDate: '2027-03-10' }), appt('c', '2027-02-02'), appt('d', '2027-03-20'), appt('x', '2027-02-03', { clientId: 'inny' })] });
const begin = () => applyChanges(db(), startPause(db(), client, { from: today, to: '2027-03-03', easy: true }, today));
const paused = (d: ReturnType<typeof begin>) => d.clients[0] as Client & { pause: ClientPause };

describe('pauza z datą powrotu', () => {
  it('status, zwolniony termin i wizyty', () => {
    const d = begin();
    expect(hasPause(d.clients[0])).toBe(true);
    expect(d.clients[0].standing![0].paused).toBe(true);
    // stały termin znika z kalendarza, jednorazowa wizyta w przerwie odwołana, późniejsza i cudza zostają
    expect(d.appointments.map((a) => `${a.id}:${a.status}`)).toEqual(['c:cancel', 'd:planned', 'x:planned']);
    // płatności bez zmian
    expect(d.clients[0].payments).toEqual(client.payments);
  });
  it('plan: pierwszy niezrobiony trening nie wcześniej niż w dniu powrotu, o pełne tygodnie', () => {
    const d = begin();
    const before = planDates(db().plans[0]).map((x) => x.date).filter((x) => x >= today).sort()[0];
    const after = planDates(d.plans[0]).map((x) => x.date).filter((x) => x >= today).sort()[0];
    expect(after >= '2027-03-03').toBe(true);
    expect((Date.parse(after) - Date.parse(before)) / 864e5 % 7).toBe(0);
  });
  it('wcześniejszy i późniejszy powrót liczą się od stanu sprzed pauzy', () => {
    const d = begin();
    const early = applyChanges(d, movePause(d, paused(d), '2027-02-03', today));
    expect(paused(early).pause.plans!.p1).toBe(pauseShift(db().plans[0], today, '2027-02-03', []));
    const back = applyChanges(early, movePause(early, paused(early), '2027-03-03', today));
    expect(planDates(back.plans[0])).toEqual(planDates(d.plans[0]));
  });
  it('powrót: aktywny, termin wraca z wizytami od dnia powrotu, ważność pakietu tylko na życzenie', () => {
    const d = begin();
    let n = 0;
    const back = applyChanges(d, endPause(d, paused(d), { back: '2027-03-03', slots: ['s1'], extendValid: false }, () => `n${++n}`));
    const c = back.clients[0];
    expect(c.status).toBe('aktywny');
    expect(c.pause).toBeUndefined();
    expect(c.standing![0].paused).toBeUndefined();
    expect(c.payments[0].validTo).toBe('2027-03-01');
    const dates = back.appointments.filter((a) => a.seriesId === 'st-s1').map((a) => a.date).sort();
    expect(dates[0]).toBe('2027-03-03');
    expect(new Set(dates).size).toBe(dates.length);
    const ext = applyChanges(d, endPause(d, paused(d), { back: '2027-03-03', slots: [], extendValid: true }, () => 'z')).clients[0];
    expect(ext.payments[0].validTo).toBe('2027-04-14');
    expect(ext.payments[0].amount).toBe(1000);
    expect(ext.standing![0].paused).toBe(true);
  });
  it('przypomnienie tydzień wcześniej, potem „dziś” i „miał wrócić”', () => {
    const c = paused(begin());
    expect(callDay(c.pause)).toBe('2027-02-24');
    expect(pausesDue([c], '2027-02-23')).toEqual([]);
    expect(pausesDue([c], '2027-02-24')[0].kind).toBe('call');
    expect(pausesDue([c], '2027-03-03')[0].kind).toBe('today');
    expect(pausesDue([c], '2027-03-04')[0].kind).toBe('late');
    expect(pausesDue([{ ...c, pause: undefined }], '2027-03-04')).toEqual([]);
  });
  it('daty i zajęty termin', () => {
    expect(onWeekday('2027-03-03')).toBe('w środę');
    expect(dayMonth('2027-03-03')).toBe('3 marca');
    expect(pauseProblem(today, today, today)).toMatch(/po początku/);
    expect(pauseProblem('2027-01-19', '2027-02-01', today)).toMatch(/od dziś/);
    expect(pauseProblem(today, '2027-03-03', today)).toBeNull();
    const other = fxClient({ id: 'c2', standing: [{ id: 'z', day: 3, time: '18:30' }] });
    expect(slotTaken({ id: 's1', day: 3, time: '19:00' }, [client, other], 'c1')?.id).toBe('c2');
    expect(slotTaken({ id: 's1', day: 4, time: '19:00' }, [client, other], 'c1')).toBeNull();
  });
});
