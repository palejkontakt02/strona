import { describe, expect, it } from 'vitest';
import { fuzzyMatch } from '../format';

describe('fuzzyMatch', () => {
  it('fragment i polskie znaki', () => {
    expect(fuzzyMatch('Martwy ciąg rumuński', 'ciag')).toBe(true);
    expect(fuzzyMatch('Martwy ciąg rumuński', 'rumun mart')).toBe(true);
  });
  it('literówka w dłuższym słowie', () => {
    expect(fuzzyMatch('Przysiad ze sztangą', 'przysaid')).toBe(true);
    expect(fuzzyMatch('Wyciskanie na ławce', 'wycisaknie')).toBe(true);
    expect(fuzzyMatch('Wyciskanie na ławce', 'wyciskanei lawce')).toBe(true);
  });
  it('nie łapie innych słów', () => {
    expect(fuzzyMatch('Przysiad ze sztangą', 'martwy')).toBe(false);
    expect(fuzzyMatch('Plank', 'pom')).toBe(false);
  });
  it('puste zapytanie pasuje do wszystkiego', () => {
    expect(fuzzyMatch('Plank', '  ')).toBe(true);
  });
});
