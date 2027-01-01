import { describe, expect, it } from 'vitest';
import type { Group, GroupClass } from '../domain';
import { buildSummary, initLive, startLive } from './groupLive';
import { formatOf, formatSec, minutesAfter, repeatedClass, restText, shorterRest, suggestDate, withVariant, type ClassFormat } from './repeatClass';

const group = { id: 'g', name: 'Siła', memberIds: ['k'], slots: [], capacity: 8, plan: { workouts: [{ id: 'w', name: 'A', exercises: [{ id: 'e1', name: 'Przysiad', sets: '3', reps: '8', rest: '2:00' }, { id: 'e2', name: 'Deska', sets: '3', reps: '40', rest: '1:00', timed: true }] }] } } as unknown as Group;
const cls: GroupClass = { id: 'c1', groupId: 'g', name: 'Obwód', date: '2026-12-28', time: '18:00', duration: 40, workoutId: 'w', signups: [{ clientId: 'x', status: 'in', at: '' }], attendance: { k: true }, attendanceAt: 'z', note: 'Za mało gum' };
const clients = [{ id: 'k', name: 'Kacper Nowak' }];
const circuit: ClassFormat = { mode: 'circuit', rounds: 3, rest: 20, work: 40, stations: [{ id: 'a', name: 'A', sets: 3, reps: '' }, { id: 'b', name: 'B', sets: 3, reps: '' }] };

describe('układ zajęć', () => {
  it('z planu grupy, gdy nie ma podsumowania', () => {
    expect(formatOf(cls, group)).toMatchObject({ mode: 'list', rounds: 3, rest: 120 });
    expect(formatOf({ ...cls, workoutId: undefined })).toBeUndefined();
  });
  it('podsumowanie zajęć na żywo pamięta obwód', () => {
    const s = startLive(initLive(cls, group, clients, 'w'), 1000);
    const done = { ...s, logged: 4, timer: { ...s.timer, circuit: { ...s.timer.circuit, rounds: 4, rest: 30 } }, endedAt: 2000 };
    expect(buildSummary(done, [], [], 2000).format).toMatchObject({ mode: 'circuit', rounds: 4, rest: 30 });
    expect(buildSummary({ ...s, endedAt: 2000 }, [], [], 2000).format?.mode).toBe('list');
  });
});

describe('zmiany', () => {
  it('+1 runda i krótsza przerwa', () => {
    expect(withVariant(circuit, 'round')).toMatchObject({ rounds: 4, stations: [{ sets: 4 }, { sets: 4 }] });
    expect(withVariant(circuit, 'rest').rest).toBe(15);
    expect(withVariant(circuit, 'same')).toBe(circuit);
    const l = formatOf(cls, group)!;
    expect(withVariant(l, 'rest').stations.map((e) => e.rest)).toEqual(['1:30', '0:45']);
    expect(circuit.rounds).toBe(3);
  });
  it('czas rośnie z rundą, maleje z krótszą przerwą', () => {
    expect(formatSec(circuit)).toBe(6 * 40 + 5 * 20);
    expect(minutesAfter(40, circuit, withVariant(circuit, 'round'))).toBe(42);
    const l = formatOf(cls, group)!;
    expect(minutesAfter(40, l, withVariant(l, 'rest'))).toBeLessThan(40);
  });
  it('teksty i data', () => {
    expect([restText(20), restText(120), restText(90)]).toEqual(['20 s', '2 min', '1:30 min']);
    expect(shorterRest(10)).toBe(10);
    expect(suggestDate({ date: '2026-12-28' }, '2026-12-30')).toBe('2027-01-04');
    expect(suggestDate({ date: '2026-11-02' }, '2026-12-30')).toBe('2027-01-04');
  });
});

describe('nowe zajęcia', () => {
  const next = repeatedClass(cls, group, { id: 'n', date: '2027-01-04', time: '18:00', duration: 42, open: true, format: withVariant(circuit, 'round') });
  it('bez listy osób, obecności i podsumowania', () => {
    expect(next).toMatchObject({ id: 'n', name: 'Obwód', signups: [], open: true, capacity: 8, note: 'Za mało gum', repeatOf: { classId: 'c1', date: '2026-12-28' } });
    expect(next.attendance).toBeUndefined();
    expect(next.attendanceAt).toBeUndefined();
    expect(next.summary).toBeUndefined();
    expect(next.groupId).toBeUndefined();
    expect(cls.signups).toHaveLength(1);
  });
  it('prowadzenie na żywo startuje od zmienionego układu', () => {
    const s = initLive({ ...next, signups: [{ clientId: 'k', status: 'in', at: '' }] }, undefined, clients);
    expect(s.timer.circuit).toMatchObject({ rounds: 4, rest: 20, work: 40, stations: 2 });
    expect(s.stations).toEqual(['a', 'b']);
    expect(s.cells.k.a).toEqual({ load: '', log: [] });
    expect(s.tab).toBe('stations');
  });
});
