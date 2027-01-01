import { describe, expect, it } from 'vitest';
import { applyBulk, bulkCount, bulkRows, bulkSets, cellKey, changeText, undoBulk } from './bulkSave';
import type { Run, RunExercise, RunSet } from './run';

const set = (p: Partial<RunSet> = {}): RunSet => ({ load: '80', reps: '8', rpe: '', done: false, warmup: false, sug: '', edited: false, tRpe: '', spec: '', rest: '', ...p });
const ex = (name: string, sets: RunSet[], p: Partial<RunExercise> = {}): RunExercise => ({ name, rest: '', tempo: null, tempoStr: '', notes: '', sets, ...p });
const run = (): Run => ({ planId: 'p', workoutId: 'w', name: 'B', planName: '', weekName: '', date: '2026-12-30', startedAt: 1, idx: 0, ex: [ex('A', [set({ warmup: true }), set({ done: true }), set(), set()]), ex('Deska', [set({ load: '', reps: '40', unit: 's' }), set({ load: '', reps: '', unit: 's' })], { timed: true })] });

describe('zapis zbiorczy', () => {
  it('liczy serie jak w planie, zmienione, wcześniejsze i bez wyniku', () => {
    expect(bulkCount(run(), {})).toEqual({ asPlan: 3, changed: 0, before: 1, empty: 1 });
    expect(bulkCount(run(), { [cellKey(0, 3)]: { reps: '6' } })).toEqual({ asPlan: 2, changed: 1, before: 1, empty: 1 });
    expect(bulkCount(run(), { [cellKey(1, 1)]: { reps: '30' } })).toMatchObject({ asPlan: 3, changed: 1, empty: 0 });
  });
  it('wpisanie tej samej wartości to nie zmiana, a zaliczonej serii się nie rusza', () => {
    expect(bulkCount(run(), { [cellKey(0, 2)]: { load: '80', reps: '8' }, [cellKey(0, 1)]: { reps: '1' } })).toMatchObject({ changed: 0, asPlan: 3 });
  });
  it('zalicza ze zmianami i oznacza jako zbiorcze; rozgrzewka i puste zostają', () => {
    const r = applyBulk(run(), { [cellKey(0, 3)]: { load: '72,5', reps: '6' } });
    expect(r.ex[0].sets.map((s) => [s.done, !!s.bulk, s.load, s.reps])).toEqual([[false, false, '80', '8'], [true, false, '80', '8'], [true, true, '80', '8'], [true, true, '72,5', '6']]);
    expect(r.ex[1].sets.map((s) => s.done)).toEqual([true, false]);
    expect(bulkSets(r)).toBe(3);
    expect(bulkSets(undoBulk(r))).toBe(0);
    expect(undoBulk(r).ex[0].sets[1].done).toBe(true);
  });
  it('opis zmiany', () => {
    const c = bulkRows(run(), { [cellKey(0, 3)]: { load: '70', reps: '6' } })[0].cells[2];
    expect(c.n).toBe(3);
    expect(changeText(c)).toBe('6 powt. zamiast 8, 70 kg zamiast 80');
  });
});
