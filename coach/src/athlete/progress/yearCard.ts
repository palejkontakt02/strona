/**
 * Obraz „Twój {rok}” do udostępnienia (format relacji 1080 × 1920, PNG) rysowany na canvas.
 * Liczby z lib/yearRecap.ts. Ciemne tło, jasny tekst, duże liczby krojem marki, małe neonowe kropki przy etykietach.
 */
import type { YearRecap } from '../../lib/yearRecap';
import { BG, BRAND, BODY, DARK_INK, GREEN, ORANGE, bigNum, canvasPng, fit, fontsReady, footer, label, makeCanvas, rule, setFont } from '../shareCanvas';

export { shareOrDownload } from '../shareCanvas';


export const CARD_W = 1080;
export const CARD_H = 1920;

const INK = DARK_INK.ink;
const MUTED = DARK_INK.muted;
const LINE = DARK_INK.line;

const NF0 = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 0 });
const NF1 = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 1 });

export interface CardStat {
  label: string;
  value: string;
  unit?: string;
}

/** Liczby karty w kolejności rysowania (te same na karcie w aplikacji). */
export function cardStats(r: YearRecap): CardStat[] {
  const out: CardStat[] = [
    { label: 'Treningi', value: NF0.format(r.sessions) },
    { label: 'Podniesione łącznie', value: NF1.format(r.tonnage / 1000), unit: 't' },
    { label: 'Rekordy', value: NF0.format(r.records) },
    { label: r.streakKind === 'plan' ? 'Tygodnie z planem z rzędu' : 'Tygodnie z rzędu', value: NF0.format(r.bestStreak) },
  ];
  if (r.runKm > 0) out.push({ label: 'Bieg', value: NF1.format(r.runKm), unit: 'km' });
  if (r.minutes > 0) out.push({ label: 'Czas treningów', value: NF0.format(Math.round(r.minutes / 60)), unit: 'h' });
  return out.slice(0, 6);
}

/** Rysuje kartę na podanym canvas (1080 × 1920). */
export function drawYearCard(ctx: CanvasRenderingContext2D, r: YearRecap, trainerName?: string) {
  const W = CARD_W;
  const H = CARD_H;
  const P = 96;
  const inner = W - 2 * P;
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  // nagłówek
  label(ctx, 'Podsumowanie roku', P, 190, ORANGE);
  setFont(ctx, 900, 220, BRAND);
  ctx.fillStyle = INK;
  ctx.fillText('TWÓJ', P - 6, 390);
  ctx.fillStyle = ORANGE;
  ctx.fillText(String(r.year), P - 6, 580);

  // liczby: siatka 2 kolumny
  const rowH = 200;
  const wideH = 210;
  const footY = H - 200;
  let y = 650;
  const wides = (r.topExercise ? 1 : 0) + (r.jump ? 1 : 0);
  const rows = Math.max(1, Math.min(3, Math.floor((footY - y - wides * wideH) / rowH)));
  const stats = cardStats(r).slice(0, rows * 2);
  const colW = inner / 2;
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 2;
  stats.forEach((s, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = P + col * colW;
    const top = y + row * rowH;
    if (col === 0) {
      ctx.beginPath();
      ctx.moveTo(P, top);
      ctx.lineTo(W - P, top);
      ctx.stroke();
    }
    label(ctx, s.label, x, top + 58, i % 2 === 0 ? GREEN : ORANGE, colW - 16);
    bigNum(ctx, s.value, s.unit, x - 4, top + 182, 140, colW - 24);
  });
  y += Math.ceil(stats.length / 2) * rowH;

  // ćwiczenie roku i największy skok
  const wide = (title: string, name: string, sub: string, color: string) => {
    ctx.beginPath();
    ctx.moveTo(P, y);
    ctx.lineTo(W - P, y);
    ctx.stroke();
    label(ctx, title, P, y + 58, color);
    fit(ctx, name.toUpperCase(), 800, 84, BRAND, inner);
    ctx.fillStyle = INK;
    ctx.fillText(name.toUpperCase(), P - 2, y + 140);
    fit(ctx, sub, 600, 32, BODY, inner, 20);
    ctx.fillStyle = MUTED;
    ctx.fillText(sub, P, y + 186);
    y += wideH;
  };
  if (r.topExercise && y + wideH <= footY) wide('Najczęstsze ćwiczenie', r.topExercise.name, `${NF0.format(r.topExercise.sets)} serii w roku`, GREEN);
  if (r.jump && y + wideH <= footY) wide('Największy skok', r.jump.name, `${NF0.format(r.jump.from)} → ${NF0.format(r.jump.to)} kg szacowanego maksimum`, ORANGE);

  // stopka
  rule(ctx, P, W - P, footY);
  footer(ctx, W, H, P, trainerName);
}

/** Obraz PNG karty (czeka na fonty marki). */
export async function renderYearCard(r: YearRecap, trainerName?: string): Promise<Blob> {
  await fontsReady();
  const { canvas, ctx } = makeCanvas(CARD_W, CARD_H);
  drawYearCard(ctx, r, trainerName);
  return canvasPng(canvas);
}
