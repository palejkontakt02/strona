import { describe, expect, it } from 'vitest';
import { applyProgress, changeText, progressRows, resultText } from './planProgress';
import { fxPlan, fxSession } from './r10fixtures';

const done = () => [
  fxSession('s1', '2027-01-04', 'a1', [
    { name: 'Wyciskanie na suwnicy', setsLog: [10, 10, 10, 10].map((reps) => ({ load: 130, reps, rpe: 8, done: true })) },
    { name: 'Podciąganie', setsLog: [6, 6, 6, 6].map((reps) => ({ reps, rpe: 7, done: true })) },
  ]),
  fxSession('s2', '2027-01-06', 'b1', [
    { name: 'Wyciskanie leżąc', setsLog: [6, 6, 5, 5].map((reps) => ({ load: 80, reps, rpe: 9, done: true })) },
    { name: 'Wiosłowanie hantlą', setsLog: [10, 10, 10].map((reps) => ({ load: 24, reps, rpe: 7, done: true })) },
  ]),
];

describe('propozycja progresji wiersz po wierszu', () => {
  it('wynik z ostatniego treningu, powód i propozycja z powtórzeniami', () => {
    const r = progressRows(fxPlan(), done(), '2027-01-08')!;
    const row = (n: string) => r.rows.find((x) => x.exercise === n)!;
    expect(r.weekIndex).toBe(1);
    expect(row('Wyciskanie na suwnicy')).toMatchObject({ lastText: '130 kg × 10, 10, 10, 10', lastNote: 'wszystko zrobione, RPE 8', kind: 'add', load: 132.5, reps: '10', weekIndex: 1 });
    expect(row('Wyciskanie leżąc')).toMatchObject({ lastText: '80 kg × 6, 6, 5, 5', kind: 'hold', load: 80 });
    expect(row('Podciąganie')).toMatchObject({ lastText: 'masa ciała × 6, 6, 6, 6', kind: 'add', load: null, reps: '7', planReps: '6' });
    expect(changeText(row('Podciąganie'), null, '7')).toBe('+1 powtórzenie');
    expect(changeText(row('Wyciskanie na suwnicy'), 132.5, '10')).toBe('+2,5 kg');
    expect(changeText(row('Wyciskanie leżąc'), 80, '6')).toBe('utrzymaj');
  });
  it('zapis przyjętych wierszy, także po poprawce trenera', () => {
    const p = fxPlan();
    const r = progressRows(p, done(), '2027-01-08')!;
    const row = (n: string) => r.rows.find((x) => x.exercise === n)!;
    const out = applyProgress(p, r.weekIndex, [
      { row: row('Wyciskanie na suwnicy'), load: 137.5, reps: '8' },
      { row: row('Podciąganie'), load: null, reps: '7' },
    ]);
    expect(out.weeks[1].workouts[0].exercises[0].groups[0]).toMatchObject({ load: '137.5', reps: '8' });
    expect(out.weeks[1].workouts[0].exercises[1].groups[0].reps).toBe('7');
    expect(out.weeks[1].workouts[1].exercises[0].groups[0].load).toBe('82.5');
    expect(out.weeks[0].workouts[0].exercises[0].groups[0].load).toBe('130');
    expect(p.weeks[1].workouts[0].exercises[1].groups[0].reps).toBe('6');
  });
  it('brak historii: brak propozycji; zapis z podsumowania', () => {
    expect(progressRows(fxPlan(), [], '2027-01-08')).toBeNull();
    expect(resultText({ name: 'x', sets: '3', reps: '5', load: '100' })).toBe('3 × 5 · 100 kg');
    expect(resultText({ name: 'x', setsLog: [{ load: 100, reps: 5 }, { load: 97.5, reps: 5 }] })).toBe('100×5, 97,5×5');
  });
});
