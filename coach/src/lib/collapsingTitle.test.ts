import { describe, expect, it } from 'vitest';
import { barScale, titleAt, type BarBox, type TitleBox } from './collapsingTitle';

const t: TitleBox = { top: 72, left: 16, height: 58, width: 250, size: 64, lines: 1 };
const b: BarBox = { center: 28, left: 16, room: 130 };

describe('wielki tytuł zwijany do paska (231)', () => {
  it('na górze strony stoi dokładnie tam, gdzie nagłówek', () => {
    expect(titleAt(t, b, 0)).toEqual({ p: 0, x: 16, y: 72, k: 1 });
    // gumka na górze (iPhone): przewinięcie ujemne nie powiększa napisu
    expect(titleAt(t, b, -40).k).toBe(1);
  });
  it('dół napisu jedzie równo z palcem, na końcu napis stoi na środku paska', () => {
    const mid = titleAt(t, b, 30);
    expect(mid.y + t.height * mid.k).toBeCloseTo(72 + 58 - 30);
    const end = titleAt(t, b, 900);
    expect(end.p).toBe(1);
    expect(end.y + (t.height * end.k) / 2).toBeCloseTo(28);
    expect(end.k).toBeCloseTo(26 / 64);
  });
  it('w drodze nigdy nie nachodzi na ikony', () => {
    for (let s = 0; s < 200; s += 1) {
      const a = titleAt(t, b, s);
      if (a.y < b.center + 18 - 0.01) expect(t.width * a.k).toBeLessThanOrEqual(b.room);
    }
  });
  it('długi tytuł maleje mocniej i nie wchodzi na ikony', () => {
    const long = { ...t, width: 420 };
    expect(420 * barScale(long, b)).toBeLessThanOrEqual(130.001);
  });
});
