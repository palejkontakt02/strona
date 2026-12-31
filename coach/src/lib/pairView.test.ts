import { describe, expect, it } from 'vitest';
import { adHocExercise, appendExercise, emptyRun, toggleLink } from './run';
import { nextTurn, pairNext, pairProgress, pairTarget, pairVariant, sharedRestTargets } from './pairView';

const mk = (names: string[], sets = 3) => names.reduce((r, n) => appendExercise(r, adHocExercise(n, sets, '5', '100')), emptyRun('T', '2026-12-31', 0));

describe('widok pary', () => {
  it('wariant: różne ćwiczenia A, te same B, szeroki ekran C', () => {
    expect(pairVariant([['Przysiad', 'Wykroki'], ['Hip thrust', 'Wiosłowanie']], false)).toBe('A');
    expect(pairVariant([['Przysiad', 'Wykroki'], ['wykroki', ' przysiad ']], false)).toBe('B');
    expect(pairVariant([['Przysiad'], ['Przysiad']], true)).toBe('C');
    expect(pairVariant([['Przysiad'], []], false)).toBe('A');
  });
  it('seria do zrobienia: bieżące ćwiczenie, potem kolejne, na końcu null', () => {
    let r = { ...mk(['Przysiad', 'Wykroki']), idx: 0 };
    expect(pairTarget(r)).toMatchObject({ k: 0, i: 0, setNo: 1, setTotal: 3, block: 1, blocks: 2 });
    r.ex[0].sets[0].done = true;
    expect(pairTarget(r)).toMatchObject({ k: 0, i: 1, setNo: 2 });
    expect(pairNext(r, pairTarget(r))).toEqual({ name: 'Wykroki', text: '3×5' });
    r.ex[0].sets.forEach((s) => (s.done = true));
    expect(pairTarget(r)).toMatchObject({ k: 1, i: 0, name: 'Wykroki', block: 2 });
    expect(pairNext(r, pairTarget(r))).toBeNull();
    r = { ...r, idx: 1 };
    r.ex[1].sets.forEach((s) => (s.done = true));
    expect(pairTarget(r)).toBeNull();
    expect(pairProgress(r)).toEqual({ done: 6, total: 6 });
    expect(pairTarget(null)).toBeNull();
  });
  it('wraca do wcześniejszego ćwiczenia, gdy zostały w nim serie', () => {
    const r = { ...mk(['A', 'B']), idx: 1 };
    r.ex[1].sets.forEach((s) => (s.done = true));
    expect(pairTarget(r)).toMatchObject({ k: 0, i: 0 });
  });
  it('superseria: kolejność rund', () => {
    const r = { ...toggleLink(mk(['A', 'B'], 2), 1), idx: 0 };
    expect(pairTarget(r)).toMatchObject({ k: 0, i: 0 });
    r.ex[0].sets[0].done = true;
    expect(pairTarget(r)).toMatchObject({ k: 1, i: 0 });
  });
  it('kolejność przy jednym stanowisku i przerwa wspólna', () => {
    expect(nextTurn(['a', 'b', 'c'], 'a', () => true)).toBe('b');
    expect(nextTurn(['a', 'b', 'c'], 'c', (id) => id !== 'a')).toBe('b');
    expect(nextTurn(['a', 'b'], 'a', (id) => id === 'a')).toBe('a');
    expect(sharedRestTargets({ a: 100, b: null, c: 100 }, ['a', 'b', 'c'], 'a', 100)).toEqual(['b']);
  });
});
