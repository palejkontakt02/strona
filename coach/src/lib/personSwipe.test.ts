import { describe, expect, it } from 'vitest';
import { fromEdge, gestureAxis, rowX, stopFor } from './personSwipe';

describe('przesuwanie osoby', () => {
  it('krawędź ekranu zostaje dla gestu „wstecz”', () => {
    expect(fromEdge(10, 390)).toBe(true);
    expect(fromEdge(385, 390)).toBe(true);
    expect(fromEdge(200, 390)).toBe(false);
  });
  it('pionowy i ukośny ruch to przewijanie', () => {
    expect(gestureAxis(4, 3)).toBe('');
    expect(gestureAxis(-12, 11)).toBe('y');
    expect(gestureAxis(-20, 6)).toBe('x');
  });
  it('krótko: przyciski, długo: rozmowa, za mało: nic', () => {
    expect(stopFor(-40, 358, 198)).toBe('closed');
    expect(stopFor(-150, 358, 198)).toBe('open');
    expect(stopFor(-245, 358, 198)).toBe('write');
  });
  it('wiersz nie wyjeżdża cały i nie ucieka w prawo', () => {
    expect(rowX(-900, 358)).toBeCloseTo(-300.72);
    expect(rowX(100, 358)).toBe(15);
  });
});
