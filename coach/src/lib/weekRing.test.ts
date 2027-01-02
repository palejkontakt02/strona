import { describe, expect, it } from 'vitest';
import { RING_LEN, ringLabel, ringSegments, ringText, seenDone } from './weekRing';

describe('pierścień tygodnia', () => {
  it('ma tyle odcinków, ile treningów, a zrobione są pierwsze', () => {
    const s = ringSegments(3, 2);
    expect(s).toHaveLength(3);
    expect(s.map((x) => x.done)).toEqual([true, true, false]);
    expect(s[0].dash).toBe(85);
    expect(s[1].rotate - s[0].rotate).toBeCloseTo(120);
  });
  it('odcinki z przerwami mieszczą się w obwodzie także przy wielu treningach', () => {
    for (let n = 1; n <= 21; n++) {
      const s = ringSegments(n, 0);
      expect(s).toHaveLength(n);
      expect(s.reduce((a, x) => a + x.dash, 0) + n * 8).toBeLessThanOrEqual(RING_LEN);
    }
  });
  it('bez celu nie ma odcinków', () => expect(ringSegments(0, 2)).toEqual([]));
  it('podpis', () => {
    expect(ringText(3, 2)).toBe('brakuje jednego');
    expect(ringText(4, 1)).toBe('brakuje 3');
    expect(ringText(3, 3)).toBe('tydzień zamknięty');
    expect(ringText(3, 5)).toBe('tydzień zamknięty');
    expect(ringLabel(1, 0)).toBe('Ten tydzień: 0 z 1 treningu, brakuje jednego');
  });
  it('dorysowuje tylko w tym samym tygodniu', () => {
    expect(seenDone('2027-01-04|2', '2027-01-04')).toBe(2);
    expect(seenDone('2026-12-28|2', '2027-01-04')).toBeNull();
    expect(seenDone(null, '2027-01-04')).toBeNull();
    expect(seenDone('2027-01-04', '2027-01-04')).toBeNull();
  });
});
