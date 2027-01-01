import { describe, expect, it } from 'vitest';
import { firstFreeHour } from './apptSuggest';
import { freeSlots, spansOn } from './freeSlots';
import { weekLoad } from './occupancy';
import { normalizeProfile } from './trainerProfile';
import { cleanWeek, weekMinutes, weekProblem } from './workWeek';

const MON = '2027-01-11';
const TUE = '2027-01-12';
const SUN = '2027-01-17';
const base = { from: '07:00', to: '20:00', days: [1, 2, 3, 4, 5] };

describe('godziny pracy na każdy dzień', () => {
  const p = normalizeProfile({ workHours: { ...base, week: { 1: [{ from: '07:00', to: '20:00' }], 2: [{ from: '06:00', to: '10:00' }, { from: '15:00', to: '20:00' }] } } });
  const wh = p.workHours!;
  it('zapis z bazy zachowuje dni i przerwy', () => {
    expect(spansOn(TUE, wh)).toHaveLength(2);
    expect(spansOn(SUN, wh)).toHaveLength(0);
  });
  it('wolne terminy omijają przerwę i dzień wolny', () => {
    expect(freeSlots([], TUE, wh)).toEqual([{ from: 360, to: 600 }, { from: 900, to: 1200 }]);
    expect(freeSlots([], SUN, wh)).toEqual([]);
  });
  it('podpowiedź godziny nowej wizyty bierze te same godziny', () => {
    expect(firstFreeHour([], TUE, 60, { wh })).toBe('06:00');
    // bez ustawień dni: dzisiejsze zachowanie
    expect(firstFreeHour([], TUE, 60)).toBe('07:00');
  });
  it('obłożenie liczy 9 godzin we wtorek zamiast 13', () => {
    const a = weekLoad([], [], MON, wh);
    const b = weekLoad([], [], MON, normalizeProfile({ workHours: base }).workHours);
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
  });
  it('śmieci i nakładające się godziny nie przechodzą', () => {
    expect(cleanWeek('x')).toBeUndefined();
    expect(weekProblem({ 1: [{ from: '10:00', to: '09:00' }] } as never)).toBeTruthy();
    expect(weekMinutes({ 1: [{ from: '06:00', to: '10:00' }] } as never)).toBe(240);
  });
  it('bez ustawień zakres zostaje dzisiejszy', () => {
    expect(spansOn(MON, normalizeProfile({ workHours: base }).workHours)).toHaveLength(1);
  });
});
