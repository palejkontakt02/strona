import { describe, expect, it } from 'vitest';
import type { TrainingSession } from '../domain';
import type { Run, RunExercise, RunSet } from './run';
import { agoText, betterThanLast, blockLetter, cleanFeel, feelText, focusTarget, halfDue, parsePlates, resumePoint, runProgress, sameText, setTargetText } from './playerFocus';

const set = (p: Partial<RunSet> = {}): RunSet => ({ load: '20', reps: '10', rpe: '', done: false, warmup: false, sug: '', edited: false, tRpe: '', spec: '', rest: '', ...p });
const ex = (name: string, sets: RunSet[], p: Partial<RunExercise> = {}): RunExercise => ({ name, rest: '1:00', tempo: null, tempoStr: '', notes: '', sets, ...p });
const run = (e: RunExercise[], idx = 0): Run => ({ planId: '', workoutId: '', name: 'B', planName: '', weekName: '', date: '2026-12-30', startedAt: 1, idx, ex: e });

describe('focusTarget', () => {
  it('pojedyncze ćwiczenie: pierwsza niezaliczona seria, numer bez rozgrzewek', () => {
    const r = run([ex('Przysiad', [set({ warmup: true, done: true }), set({ done: true }), set(), set()])]);
    expect(focusTarget(r, [0])).toEqual({ k: 0, i: 2, n: 2, total: 3 });
  });
  it('rozgrzewka ma n = null', () => {
    const r = run([ex('Przysiad', [set({ warmup: true }), set()])]);
    expect(focusTarget(r, [0])).toMatchObject({ i: 0, n: null, total: 1 });
  });
  it('superseria: kolejność rund A1, A2, potem następna runda', () => {
    const a = ex('A1', [set({ done: true }), set()], { label: 'A1' });
    const b = ex('A2', [set(), set()], { label: 'A2', linked: true });
    const r = run([a, b]);
    expect(focusTarget(r, [0, 1])).toMatchObject({ k: 1, i: 0, round: 0, rounds: 2 });
    r.ex[1].sets[0].done = true;
    expect(focusTarget(r, [0, 1])).toMatchObject({ k: 0, i: 1, round: 1, rounds: 2 });
  });
  it('wskazana seria ma pierwszeństwo, a zrobiony blok daje null', () => {
    const r = run([ex('X', [set(), set()])]);
    expect(focusTarget(r, [0], { k: 0, i: 1 })).toMatchObject({ i: 1 });
    r.ex[0].sets.forEach((s) => (s.done = true));
    expect(focusTarget(r, [0])).toBeNull();
  });
});

describe('superseria: seria wskazana przez odtwarzacz', () => {
  it('dalej ma numer rundy', () => {
    const r = run([ex('A1', [set({ done: true }), set()], { label: 'A1' }), ex('A2', [set(), set()], { label: 'A2', linked: true })]);
    expect(focusTarget(r, [0, 1], { k: 1, i: 0 })).toMatchObject({ k: 1, i: 0, round: 0, rounds: 2 });
  });
});

describe('setTargetText i blockLetter', () => {
  it('ciężar i powtórzenia, sam czas, bez ciężaru', () => {
    expect(setTargetText({ load: '87.5', reps: '5' })).toBe('87,5 kg × 5');
    expect(setTargetText({ load: '', reps: '8' })).toBe('× 8');
    expect(setTargetText({ load: '', reps: '45', unit: 's' })).toBe('45 s');
    expect(setTargetText({ load: '20', reps: '8' }, true)).toBe('× 8');
    expect(setTargetText({ load: '', reps: '' })).toBe('');
  });
  it('litera bloku', () => {
    expect(blockLetter('A1')).toBe('A');
    expect(blockLetter('B')).toBe('B');
    expect(blockLetter(undefined)).toBe('');
  });
});

describe('runProgress', () => {
  it('liczy serie robocze i szacuje czas z przerw', () => {
    const r = run([ex('A', [set({ done: true }), set(), set()]), ex('B', [set(), set()], { rest: '2:00' })], 0);
    const p = runProgress(r);
    expect(p).toMatchObject({ blockNo: 1, blockTotal: 2, setsDone: 1, setsTotal: 5, blocksDone: 0 });
    // A: 2 × (40 + 60) + 60; B: 2 × (40 + 120) + 60 = 640 s
    expect(p.minLeft).toBe(11);
  });
  it('wszystko zrobione: 0 minut i wszystkie bloki zaliczone', () => {
    const r = run([ex('A', [set({ done: true })])]);
    expect(runProgress(r)).toMatchObject({ minLeft: 0, blocksDone: 1, setsDone: 1, setsTotal: 1 });
  });
  it('seria na czas liczy swój czas, rozgrzewka nie wchodzi do licznika serii', () => {
    const r = run([ex('Deska', [set({ warmup: true, reps: '20', unit: 's', load: '' }), set({ reps: '60', unit: 's', load: '' })], { timed: true, rest: '30' })]);
    const p = runProgress(r);
    expect(p.setsTotal).toBe(1);
    // 20 + 30 + 60 + 30 + 60 = 200 s
    expect(p.minLeft).toBe(3);
  });
  it('cardio wpisane jako minuty:sekundy liczy swój czas', () => {
    // 2 × 5:00 pracy + przerwa 1:00 między odcinkami i zmiana; to samo co „5” min
    const t = runProgress(run([ex('Bieg', [set({ reps: '5:00', load: '' }), set({ reps: '5:00', load: '' })], { cardio: true })])).minLeft;
    expect(t).toBe(runProgress(run([ex('Bieg', [set({ reps: '5', load: '' }), set({ reps: '5', load: '' })], { cardio: true })])).minLeft);
  });
  it('pusty trening', () => {
    expect(runProgress(run([]))).toMatchObject({ blockNo: 0, blockTotal: 0, minLeft: 0 });
  });
});

describe('resumePoint', () => {
  it('wskazuje pierwsze ćwiczenie z niezaliczoną serią', () => {
    const done = [set({ done: true }), set({ done: true })];
    const r = run([ex('Wyciskanie', done), ex('Wiosłowanie hantlą', [set({ load: '24', done: true }), set({ load: '24' }), set({ load: '24' })]), ex('Face pull', [set()])], 2);
    expect(resumePoint(r)).toEqual({ exNo: 2, exTotal: 3, exDone: 1, idx: 1, name: 'Wiosłowanie hantlą', setNo: 2, setTotal: 3, target: '24 kg × 10', setsDone: 3, setsTotal: 6 });
  });
  it('null, gdy wszystko zaliczone albo brak ćwiczeń', () => {
    expect(resumePoint(run([ex('A', [set({ done: true })])]))).toBeNull();
    expect(resumePoint(run([]))).toBeNull();
  });
});

describe('agoText', () => {
  it('odmiana czasu', () => {
    expect(agoText(30_000)).toBe('przed chwilą');
    expect(agoText(42 * 60_000)).toBe('42 min temu');
    expect(agoText(3 * 3600_000)).toBe('3 godz. temu');
    expect(agoText(26 * 3600_000)).toBe('wczoraj');
    expect(agoText(4 * 24 * 3600_000)).toBe('4 dni temu');
    expect(agoText(NaN)).toBe('przed chwilą');
  });
});

const sess = (id: string, exercises: TrainingSession['exercises'], date = '2026-12-30'): TrainingSession => ({ id, clientId: 'c', date, charge: 'brak', exercises });

describe('betterThanLast', () => {
  const prev = sess('p', [
    { name: 'Wyciskanie leżąc', setsLog: [{ load: 80, reps: 8 }, { load: 80, reps: 8 }] },
    { name: 'Wiosłowanie hantlą', setsLog: [{ load: 24, reps: 10 }, { load: 24, reps: 9 }] },
    { name: 'Deska', setsLog: [{ reps: 40, unit: 's' }] },
    { name: 'Face pull', setsLog: [{ load: 20, reps: 15 }] },
  ], '2026-12-23');
  it('wyższy ciężar, więcej powtórzeń, dłuższy czas; reszta jako „same”', () => {
    const cur = sess('c', [
      { name: 'Wyciskanie leżąc', setsLog: [{ load: 60, reps: 5, warmup: true }, { load: 82.5, reps: 8 }, { load: 80, reps: 8 }] },
      { name: 'wiosłowanie hantlą', setsLog: [{ load: 24, reps: 10 }, { load: 24, reps: 10 }] },
      { name: 'Deska', setsLog: [{ reps: 50, unit: 's' }] },
      { name: 'Face pull', setsLog: [{ load: 20, reps: 14 }] },
      { name: 'Nowe ćwiczenie', setsLog: [{ load: 10, reps: 10 }] },
    ]);
    expect(betterThanLast(cur, [prev])).toEqual({
      items: [
        { name: 'Wyciskanie leżąc', text: '+2,5 kg' },
        { name: 'wiosłowanie hantlą', text: '+1 powt.' },
        { name: 'Deska', text: '+10 s' },
      ],
      same: 1,
    });
  });
  it('bez poprzedniego treningu nic nie pokazuje', () => {
    expect(betterThanLast(prev, [])).toEqual({ items: [], same: 0 });
    expect(betterThanLast(prev, [prev])).toEqual({ items: [], same: 0 });
  });
  it('niższy ciężar przy większej liczbie powtórzeń nie jest „lepiej”', () => {
    const cur = sess('c', [{ name: 'Face pull', setsLog: [{ load: 15, reps: 20 }] }]);
    expect(betterThanLast(cur, [prev])).toEqual({ items: [], same: 1 });
  });
  it('poprzedni trening zapisany przez trenera jako podsumowanie („3 × 8 × 80 kg”)', () => {
    const old = sess('p', [{ name: 'Wyciskanie leżąc', sets: '3', reps: '8', load: '80' }], '2026-12-20');
    const cur = sess('c', [{ name: 'Wyciskanie leżąc', setsLog: [{ load: 82.5, reps: 8 }, { load: 82.5, reps: 8 }, { load: 82.5, reps: 8 }] }]);
    expect(betterThanLast(cur, [old])).toEqual({ items: [{ name: 'Wyciskanie leżąc', text: '+2,5 kg' }], same: 0 });
  });
  it('każde ćwiczenie porównuje się z ostatnim razem, gdy było robione (różne dni)', () => {
    const older = sess('o', [{ name: 'Face pull', setsLog: [{ load: 30, reps: 10 }] }], '2026-12-01');
    const cur = sess('c', [
      { name: 'Face pull', setsLog: [{ load: 22.5, reps: 15 }] },
      { name: 'Deska', setsLog: [{ reps: 40, unit: 's' }] },
    ]);
    // Face pull: ostatnio 23 grudnia (20 kg), nie 1 grudnia (30 kg)
    expect(betterThanLast(cur, [older, prev])).toEqual({ items: [{ name: 'Face pull', text: '+2,5 kg' }], same: 1 });
  });
  it('tekst o pozostałych', () => {
    expect(sameText(0, 2)).toBe('');
    expect(sameText(4, 2)).toBe('Pozostałe 4 ćwiczenia podobnie jak ostatnio.');
    expect(sameText(1, 0)).toBe('1 ćwiczenie podobnie jak ostatnio.');
  });
});

describe('ocena treningu', () => {
  it('czyści puste pola i zwraca undefined, gdy nic nie ma', () => {
    expect(cleanFeel({})).toBeUndefined();
    expect(cleanFeel({ hardest: '  ', tags: [] })).toBeUndefined();
    expect(cleanFeel({ hardest: ' Przysiad ', energy: 2, tags: ['mało snu', 'mało snu', ''] })).toEqual({ hardest: 'Przysiad', energy: 2, tags: ['mało snu'] });
    expect(cleanFeel({ energy: 9 })).toBeUndefined();
  });
  it('linia dla trenera', () => {
    expect(feelText({ hardest: 'Przysiad', energy: 2, tags: ['mało snu'] })).toBe('najtrudniejsze: Przysiad · energia 2/5 (słabo) · mało snu');
    expect(feelText(undefined)).toBe('');
  });
});

describe('halfDue i parsePlates', () => {
  it('połowa tylko przy dłuższych seriach', () => {
    expect(halfDue(60, 31)).toBe(false);
    expect(halfDue(60, 30)).toBe(true);
    expect(halfDue(8, 3)).toBe(false);
    expect(halfDue(60, 0)).toBe(false);
  });
  it('moje talerze: zapis, zły zapis, pusta lista', () => {
    expect(parsePlates('[20,10,2.5]')).toEqual([20, 10, 2.5]);
    expect(parsePlates('[2.5,20,99]')).toEqual([20, 2.5]);
    expect(parsePlates('nie json')).toEqual([25, 20, 15, 10, 5, 2.5, 1.25]);
    expect(parsePlates('[]')).toEqual([25, 20, 15, 10, 5, 2.5, 1.25]);
    expect(parsePlates(null)).toEqual([25, 20, 15, 10, 5, 2.5, 1.25]);
  });
});
