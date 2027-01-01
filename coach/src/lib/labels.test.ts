import { describe, expect, it } from 'vitest';
import { cleanLabel, isHealthWord, labelCounts, labelSize, withLabel } from './labels';
import { fxClient } from './r10fixtures';

const n = (id: string, ...labels: string[]) => ({ id, clientId: id, labels });
describe('etykiety osób', () => {
  it('słowa o zdrowiu', () => {
    for (const w of ['cukrzyca', 'Cukrzyca typu 1', 'po operacji', 'ból pleców', 'rak', 'ciąża', 'ACL', 'kontuzja', 'nadciśnienie', 'depresja']) expect(isHealthWord(w), w).toBe(true);
    for (const w of ['online', 'rano', 'zawody', 'nowi', 'rakieta', 'lekki tydzień', 'kardio', 'seniorzy', 'zabiegani', 'choreografia', 'lekkoatletyka', 'bolid', 'studio']) expect(isHealthWord(w), w).toBe(false);
  });
  it('liczy osoby bez zakończonych, wielkość liter nie ma znaczenia', () => {
    const cs = [fxClient({ id: 'a' }), fxClient({ id: 'b' }), fxClient({ id: 'z', status: 'zakończony' })];
    expect(labelCounts(cs, [n('a', 'Rano', 'online'), n('b', 'rano'), n('z', 'rano'), n('__trash__:1', 'x')])).toEqual([
      { label: 'Rano', ids: ['a', 'b'] },
      { label: 'online', ids: ['a'] },
    ]);
  });
  it('dodanie i zdjęcie', () => {
    expect(withLabel(n('a', 'rano'), ' Rano ', true).labels).toEqual(['Rano']);
    expect('labels' in withLabel(n('a', 'rano'), 'RANO', false)).toBe(false);
    expect(cleanLabel('  dwa   słowa ')).toBe('dwa słowa');
  });
  it('rozmiar rośnie z liczbą osób i mieści się na ekranie', () => {
    expect(labelSize(11, 11, 'Online')).toBe(66);
    expect(labelSize(1, 11, 'Nowi')).toBe(34);
    expect(labelSize(11, 11, 'bardzo długa etykieta')).toBeLessThan(40);
  });
});
