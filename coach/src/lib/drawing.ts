/**
 * 156. Rysunek na stop-klatce: linia, strzałka, kąt i odręczna kreska. Punkty w ułamkach obrazka (0–1), więc ten sam
 * rysunek wygląda tak samo na telefonie i w zapisanym pliku. Kąt jest przybliżony, bo film jest płaski.
 * Testy w nagrania.test.ts.
 */
export type Tool = 'line' | 'arrow' | 'angle' | 'free';
export const TOOLS: [Tool, string][] = [
  ['line', 'Linia'],
  ['arrow', 'Strzałka'],
  ['angle', 'Kąt'],
  ['free', 'Odręcznie'],
];
export type Pt2 = [number, number];
export interface Shape {
  tool: Tool;
  pts: Pt2[];
}
/** Gotowy kształt: linia i strzałka mają długość, kąt trzy punkty (ramię, wierzchołek, ramię). */
export function isDone(s: Shape): boolean {
  if (s.tool === 'angle') return s.pts.length === 3;
  if (s.pts.length < 2) return false;
  const [a, b] = [s.pts[0], s.pts[s.pts.length - 1]];
  return s.tool === 'free' ? s.pts.length > 2 : Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.02;
}
/** Kąt przy środkowym punkcie w stopniach (0–180), z proporcjami obrazka. */
export function angleDeg(pts: Pt2[], w: number, h: number): number | null {
  if (pts.length !== 3) return null;
  const [a, v, b] = pts.map(([x, y]) => [x * w, y * h]);
  const d = Math.abs(Math.atan2(a[1] - v[1], a[0] - v[0]) - Math.atan2(b[1] - v[1], b[0] - v[0])) * (180 / Math.PI);
  return Math.round(d > 180 ? 360 - d : d);
}
/** Zaokrąglenie do 5°, bo dokładniejsza liczba udawałaby pomiar. */
export const angleText = (deg: number) => `ok. ${Math.round(deg / 5) * 5}°`;

type Ctx = Pick<CanvasRenderingContext2D, 'beginPath' | 'moveTo' | 'lineTo' | 'stroke' | 'arc' | 'fillText' | 'strokeText' | 'save' | 'restore' | 'fill' | 'closePath'> & { lineWidth: number; strokeStyle: unknown; fillStyle: unknown; lineCap: string; lineJoin: string; font: string };

/** Rysuje kształty na płótnie w×h; ciemna obwódka, żeby kreska była widoczna na jasnym i ciemnym tle. */
export function drawShapes(ctx: Ctx, w: number, h: number, shapes: Shape[], color: string): void {
  const base = Math.max(3, Math.min(w, h) * 0.011);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of shapes) {
    const p = s.pts.map(([x, y]) => [x * w, y * h] as Pt2);
    if (!p.length) continue;
    const path = () => {
      ctx.beginPath();
      if (p.length === 1) ctx.arc(p[0][0], p[0][1], base, 0, Math.PI * 2);
      p.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : p.length > 1 && ctx.moveTo(x, y)));
      if (s.tool === 'arrow' && p.length > 1) {
        const [a, b] = [p[0], p[p.length - 1]];
        const t = Math.atan2(b[1] - a[1], b[0] - a[0]);
        const len = base * 5;
        for (const d of [-0.5, 0.5]) {
          ctx.moveTo(b[0], b[1]);
          ctx.lineTo(b[0] - len * Math.cos(t + d), b[1] - len * Math.sin(t + d));
        }
      }
      ctx.stroke();
    };
    ctx.strokeStyle = 'rgba(0,0,0,.55)';
    ctx.lineWidth = base * 2;
    path();
    ctx.strokeStyle = color;
    ctx.lineWidth = base;
    path();
    const deg = s.tool === 'angle' ? angleDeg(s.pts, w, h) : null;
    if (deg != null) {
      ctx.font = `700 ${Math.round(base * 6)}px system-ui, sans-serif`;
      ctx.lineWidth = base * 1.2;
      ctx.strokeStyle = 'rgba(0,0,0,.7)';
      ctx.strokeText(angleText(deg), p[1][0] + base * 3, p[1][1] - base * 2);
      ctx.fillStyle = '#fff';
      ctx.fillText(angleText(deg), p[1][0] + base * 3, p[1][1] - base * 2);
    }
  }
  ctx.restore();
}
/** „0:07”. */
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
