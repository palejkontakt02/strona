import { describe, expect, it } from 'vitest';
import { workoutMinutes } from '../athlete/estimate';
import type { Appointment, Plan, PlanExercise, TrainingSession } from '../domain';
import { hasTargets, parseTarget, targetState } from './muscleTargets';
import { timeFactor, timeFixes, visitMinutes, workoutTime } from './planTime';
import { looksShorthand, parseShorthand } from './shorthand';
import { repBlocks, reserveText, simpleOn, tempoOf, tempoWords } from './simpleWords';

const ex = (id: string, sets: string, rest: string, reps = '8'): PlanExercise => ({ id, name: `Ćw ${id}`, rest, groups: [{ type: 'Robocze', sets, reps, load: '', rpe: '' }] });

describe('czas treningu w edytorze', () => {
  const k = { id: 'k', name: 'A', exercises: [ex('a', '5', '4:00'), ex('b', '4', '3:00'), ex('c', '4', '1:30', '40 s')] };
  it('suma ćwiczeń zgadza się z całością i ze wzorem z ekranu Dziś', () => {
    const t = workoutTime(k, 1)!;
    expect(t.rows.reduce((a, r) => a + r.min, 0)).toBe(t.min);
    expect(Math.round(t.min / 5) * 5).toBe(workoutMinutes(k, []));
    expect(t.rows[0]).toMatchObject({ desc: '5 × 8, przerwa 4 min', min: 20, restMin: 16 });
    expect(workoutTime({ exercises: [] }, 1)).toBeNull();
  });
  it('podpowiedzi skrócenia naprawdę tyle dają', () => {
    const t = workoutTime(k, 1)!;
    const f = timeFixes(k, 1);
    expect(f[0]).toMatchObject({ kind: 'rest', exId: 'a', rest: '3:00', save: 4 });
    expect(workoutTime({ exercises: k.exercises.slice(0, 2) }, 1)!.min).toBe(t.min - f[1].save);
  });
  it('zapisane treningi poprawiają szacunek, dziwny wpis nie', () => {
    const plans = [{ id: 'p', weeks: [{ id: 'w', name: 'T', workouts: [k] }] }] as unknown as Plan[];
    const s = (duration: number, x: object = {}) => ({ id: String(duration), date: '2027-01-05', planId: 'p', workoutId: 'k', duration, ...x }) as unknown as TrainingSession;
    const base = workoutTime(k, 1)!.min;
    expect(timeFactor(k, [], plans)).toEqual({ factor: 1, from: 0 });
    expect(workoutTime(k, timeFactor(k, [s(Math.round(base * 1.2))], plans).factor)!.min).toBeCloseTo(base * 1.2, -1);
    expect(timeFactor(k, [s(5)], plans).factor).toBe(1);
    expect(timeFactor(k, [s(900)], plans).factor).toBe(1.6);
  });
  it('długość wizyty: umówiona na tę jednostkę albo 60', () => {
    expect(visitMinutes([], 'c', 'p', 'k')).toBe(60);
    expect(visitMinutes([{ id: '1', clientId: 'c', date: '2027-01-06', time: '10:00', duration: 45, status: 'planned', planRef: { planId: 'p', workoutId: 'k' } } as Appointment], 'c', 'p', 'k')).toBe(45);
  });
});

describe('cel serii', () => {
  it('stan i zakres', () => {
    expect(targetState(9, { min: 12, max: 16 })).toEqual({ kind: 'lo', text: 'brakuje 3' });
    expect(targetState(10, { min: 6, max: 8 })).toEqual({ kind: 'hi', text: 'o 2 za dużo' });
    expect(targetState(8, { min: 8, max: 12 }).kind).toBe('ok');
    expect(targetState(7.5, { min: 8, max: 12 }).text).toBe('brakuje 0,5');
    expect(parseTarget('16', '12')).toEqual({ min: 12, max: 16 });
    expect(parseTarget('', '')).toBeNull();
    expect(parseTarget('10', '')).toEqual({ min: 10, max: 10 });
    expect(hasTargets({})).toBe(false);
  });
});

describe('skrót z klawiatury', () => {
  it('rozpoznaje typowe zapisy', () => {
    expect(parseShorthand('4x8 80')).toEqual({ sets: '4', reps: '8', load: '80' });
    expect(parseShorthand('4×8-10 82,5kg @8')).toEqual({ sets: '4', reps: '8-10', load: '82,5', rpe: '8' });
    expect(parseShorthand('5x5 75%')).toEqual({ sets: '5', reps: '5', load: '75%' });
    expect(parseShorthand('3x30s')).toEqual({ sets: '3', reps: '30s' });
    expect(parseShorthand('3 x 10 x 20')).toEqual({ sets: '3', reps: '10', load: '20' });
  });
  it('zwykły tekst zostaje tekstem', () => {
    for (const t of ['', '80', 'Przysiad', '4x', '0x8', '99x8', '4x8 80 @12', 'Wyciskanie 4x8']) expect(parseShorthand(t)).toBeNull();
    expect(looksShorthand('4x')).toBe(true);
    expect(looksShorthand('80')).toBe(false);
  });
});

describe('bez trudnych słów', () => {
  it('RPE to zapas, a tempo zdanie', () => {
    expect(repBlocks('8', '8')).toEqual({ todo: 8, spare: 2 });
    expect(repBlocks('8-10', '')).toEqual({ todo: 10, spare: 0 });
    expect(repBlocks('AMRAP', '8')).toBeNull();
    expect(repBlocks('30', '8')).toBeNull();
    expect(reserveText('8')).toBe('zostaw 2 w zapasie');
    expect(reserveText('8,5')).toBe('zostaw 1 lub 2 w zapasie');
    expect(reserveText('10')).toBe('aż nie dasz rady zrobić następnego');
    expect(reserveText('')).toBe('');
    expect(tempoWords([3, 1, 1, 0])).toMatchObject({ down: '3 sekundy w dół', bottom: '1 sekunda na dole', up: '1 w górę', top: '' });
    expect(tempoOf({ tempo: null, notes: 'tempo 3-1-1, kolana na zewnątrz' })).toEqual({ tempo: [3, 1, 1, 0], notes: 'kolana na zewnątrz' });
  });
  it('włącza trener, a podopieczny może wrócić do pełnego zapisu', () => {
    expect(simpleOn({ simpleWords: { on: true } })).toBe(true);
    expect(simpleOn({ simpleWords: { on: true }, uiPrefs: [{ id: 'fullWords', value: '1' }] })).toBe(false);
    expect(simpleOn({})).toBe(false);
  });
});
