import { describe, expect, it } from 'vitest';
import type { SetGroup } from '../domain';
import { commonOf, withCommon, withWorkCount, workCount } from './workSets';

const g = (o: Partial<SetGroup> = {}): SetGroup => ({ type: 'Robocze', sets: '1', reps: '8', load: '80', rpe: '', ...o });
describe('serie robocze w edytorze', () => {
  it('zmiana liczby nie rusza rozgrzewki ani wartości', () => {
    const e = [g({ type: 'Rozgrzewka', load: '40' }), g(), g({ load: '85' })];
    expect(workCount({ groups: e })).toBe(2);
    expect(withWorkCount(e, 3).map((x) => x.load)).toEqual(['40', '80', '85', '85']);
    expect(withWorkCount(e, 1).map((x) => x.load)).toEqual(['40', '80']);
    expect(withWorkCount(e, 0)).toHaveLength(2);
  });
  it('wiersz „3 serie” zmienia liczbę, a nie wiersze', () => {
    expect(withWorkCount([g({ sets: '3' })], 4)).toEqual([g({ sets: '4' })]);
    expect(withWorkCount([g({ sets: '3' })], 2)).toEqual([g({ sets: '2' })]);
  });
  it('wspólna wartość albo „różne”', () => {
    expect(commonOf({ groups: [g(), g()] }, 'load')).toBe('80');
    expect(commonOf({ groups: [g(), g({ load: '85' })] }, 'load')).toBeNull();
    expect(withCommon([g({ type: 'Rozgrzewka', load: '40' }), g()], 'load', '90').map((x) => x.load)).toEqual(['40', '90']);
  });
});
