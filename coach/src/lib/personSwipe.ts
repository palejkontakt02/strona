/** 236. Przesuwanie osoby w bok: co znaczy położenie palca. Czyste funkcje, testy obok. */
export type SwipeStop = 'closed' | 'open' | 'write';

/** Pas przy lewej krawędzi ekranu należy do gestu „wstecz” w telefonie. */
export const EDGE = 28;
export const fromEdge = (clientX: number, screenW: number) => clientX < EDGE || clientX > screenW - 12;

/** Kierunek gestu: dopiero po 10 px i wyraźnie w bok, inaczej zostaje przewijanie strony. */
export function gestureAxis(dx: number, dy: number): '' | 'x' | 'y' {
  if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return '';
  return Math.abs(dx) > Math.abs(dy) * 1.5 ? 'x' : 'y';
}

/** Położenie wiersza pod palcem: w prawo z oporem, w lewo najwyżej 84% szerokości. */
export function rowX(raw: number, width: number): number {
  return raw > 0 ? raw * 0.15 : Math.max(raw, -width * 0.84);
}

/** Od jakiego miejsca puszczenie palca otwiera rozmowę: za przyciskami i za połową wiersza. */
export const writeAt = (width: number, actsW: number) => -Math.max(actsW + 44, width * 0.64);

export function stopFor(x: number, width: number, actsW: number): SwipeStop {
  if (x <= writeAt(width, actsW)) return 'write';
  return x < -actsW * 0.4 ? 'open' : 'closed';
}
