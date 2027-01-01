/**
 * 198. Zdjęcie w tej samej pozie: wycinek 3:4 z przybliżeniem i przesunięciem, obrys sylwetki z poprzedniego zdjęcia
 * i podpowiedź odległości policzona z obrazu (bez zgadywania). Czyste funkcje, testy w nagrania.test.ts.
 */
import type { Pt } from './repCounter';

export const COUNTDOWN = 10;
export const RATIO = 3 / 4;
export const ZOOM_MAX = 1.8;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** Wycinek 3:4 ze zdjęcia W×H. `shift` od -1 (góra) do 1 (dół) w granicach obrazu, więc nigdy nie ma pustych pasów. */
export function cropRect(W: number, H: number, zoom = 1, shift = 0): Rect {
  const z = Math.min(ZOOM_MAX, Math.max(1, zoom));
  const w = Math.min(W, H * RATIO) / z;
  const h = w / RATIO;
  return { x: (W - w) / 2, y: ((H - h) / 2) * (1 + Math.min(1, Math.max(-1, shift))), w, h };
}
/** Czy jest czym przesuwać w pionie przy tym przybliżeniu. */
export const canShift = (W: number, H: number, zoom: number) => H - cropRect(W, H, zoom).h > 2;

export interface Body {
  /** Wysokość sylwetki od nosa do kostek, środek, barki i biodra: ułamki kadru. */
  h: number;
  x: number;
  shoulders: number;
  hips: number;
}
/** Sylwetka z punktów ciała; null, gdy w kadrze nie ma całej osoby. `r` = wycinek obrazu W×H. */
export function bodyOf(pts: Pt[] | null | undefined, W = 1, H = 1, r: Rect = { x: 0, y: 0, w: W, h: H }): Body | null {
  if (!pts || pts.length < 29) return null;
  const at = (ids: number[]) => {
    const ok = ids.map((i) => pts[i]).filter((p) => (p.visibility ?? 0) >= 0.5);
    if (!ok.length) return null;
    return { x: (ok.reduce((a, p) => a + p.x, 0) / ok.length) * W, y: (ok.reduce((a, p) => a + p.y, 0) / ok.length) * H };
  };
  const [head, sh, hip, foot] = [at([0]) ?? at([7, 8]), at([11, 12]), at([23, 24]), at([27, 28])];
  if (!head || !sh || !hip || !foot) return null;
  const fy = (y: number) => (y - r.y) / r.h;
  const h = fy(foot.y) - fy(head.y);
  if (h < 0.1 || fy(head.y) < 0 || fy(foot.y) > 1) return null;
  return { h, x: (hip.x - r.x) / r.w, shoulders: fy(sh.y), hips: fy(hip.y) };
}

/** Podpowiedź przed zdjęciem: porównuje wielkość i miejsce sylwetki z poprzednim zdjęciem. */
export function standHint(prev: Body, now: Body | null): { ok: boolean; text: string } {
  if (!now) return { ok: false, text: 'Stań tak, żeby było widać całe ciało.' };
  const k = now.h / prev.h;
  if (k < 0.82) return { ok: false, text: 'Podejdź krok bliżej' };
  if (k < 0.94) return { ok: false, text: 'Podejdź pół kroku bliżej' };
  if (k > 1.18) return { ok: false, text: 'Odsuń się o krok' };
  if (k > 1.06) return { ok: false, text: 'Odsuń się o pół kroku' };
  if (Math.abs(now.x - prev.x) > 0.1) return { ok: false, text: 'Przesuń się w bok, na środek obrysu' };
  return { ok: true, text: 'Stoisz tak samo jak ostatnio' };
}

/** Obrys największej plamy maski (wartości 0–1, w×h) jako ścieżka SVG w układzie 75×100. Pusty tekst, gdy nic nie widać. */
export function outlinePath(mask: ArrayLike<number>, w: number, h: number): string {
  const gw = 90;
  const gh = 120;
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < gw && y < gh && mask[Math.floor(((y + 0.5) / gh) * h) * w + Math.floor(((x + 0.5) / gw) * w)] > 0.5;
  // krawędzie między polem w środku i na zewnątrz, skierowane tak, by plama była po prawej
  const next = new Map<number, number[]>();
  const id = (x: number, y: number) => y * (gw + 1) + x;
  const edge = (a: number, b: number) => void next.set(a, [...(next.get(a) ?? []), b]);
  for (let y = 0; y < gh; y++)
    for (let x = 0; x < gw; x++) {
      if (!on(x, y)) continue;
      if (!on(x, y - 1)) edge(id(x, y), id(x + 1, y));
      if (!on(x + 1, y)) edge(id(x + 1, y), id(x + 1, y + 1));
      if (!on(x, y + 1)) edge(id(x + 1, y + 1), id(x, y + 1));
      if (!on(x - 1, y)) edge(id(x, y + 1), id(x, y));
    }
  let best: number[] = [];
  for (const start of next.keys()) {
    const loop: number[] = [];
    let cur = start;
    for (;;) {
      const to = next.get(cur)?.pop();
      if (to == null) break;
      loop.push(cur);
      cur = to;
    }
    if (loop.length > best.length) best = loop;
  }
  if (best.length < 60) return '';
  const p = best.map((i) => [i % (gw + 1), Math.floor(i / (gw + 1))]);
  const n = p.length;
  const R = 3;
  const out: string[] = [];
  for (let i = 0; i < n; i += 2) {
    let x = 0;
    let y = 0;
    for (let d = -R; d <= R; d++) {
      const q = p[(i + d + n) % n];
      x += q[0];
      y += q[1];
    }
    const k = 2 * R + 1;
    out.push(`${((x / k / gw) * 75).toFixed(1)} ${((y / k / gh) * 100).toFixed(1)}`);
  }
  return `M${out.join('L')}Z`;
}
