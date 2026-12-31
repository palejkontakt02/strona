/**
 * Grafika z rekordem (trener, za zgodą podopiecznego): relacja 1080 × 1920 albo post 1080 × 1350.
 * Minimalistyczna: ciemne tło, nazwa ćwiczenia wersalikami, duża liczba, mały dopisek, jeden neonowy akcent
 * (cienka pomarańczowa linia), na dole „FITOWA” i @konto trenera. Treść: lib/recordShare.ts, rysowanie: shareCanvas.ts.
 */
import type { RecordLines } from '../lib/recordShare';
import { SHARE_SIZE, type ShareFormat } from '../lib/workoutShare';
import { BG, BODY, BRAND, DARK_INK, ORANGE, canvasPng, clip, fit, fontsReady, makeCanvas, setFont, spacing, wrapLines } from './shareCanvas';

export interface RecordCardInput {
  lines: RecordLines;
  /** „24 grudnia 2026”. */
  dateText: string;
  /** Konto trenera bez @. */
  handle?: string;
}

/** Rysuje grafikę na podanym kontekście (też do testów wizualnych). */
export function drawRecordCard(ctx: CanvasRenderingContext2D, d: RecordCardInput, format: ShareFormat) {
  const { w: W, h: H } = SHARE_SIZE[format];
  const story = format === 'story';
  const P = 96;
  const max = W - 2 * P;
  const t = DARK_INK;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, W, H);

  // góra: „REKORD” i data, drobno
  const topY = story ? 190 : 140;
  spacing(ctx, 5);
  setFont(ctx, 600, 28, BODY);
  ctx.fillStyle = t.muted;
  ctx.fillText('REKORD', P, topY);
  ctx.textAlign = 'right';
  ctx.fillText(d.dateText.toUpperCase(), W - P, topY);
  ctx.textAlign = 'left';
  spacing(ctx, 0);

  // środek: imię, ćwiczenie, linia, liczba, powtórzenia, dopisek
  const L = d.lines;
  setFont(ctx, 900, story ? 150 : 120, BRAND);
  const exSize = fit(ctx, L.exercise, 900, story ? 150 : 120, BRAND, max * 1.9, story ? 96 : 80);
  setFont(ctx, 900, exSize, BRAND);
  const exLines = wrapLines(ctx, L.exercise, max, 2);
  const exLH = Math.round(exSize * 0.92);
  const bigSize0 = story ? 420 : 330;
  const nameSize = story ? 44 : 38;
  const repsSize = story ? 40 : 34;
  const noteSize = story ? 38 : 32;
  const gapLine = story ? 56 : 44;

  const rows: number[] = [];
  if (L.name) rows.push(nameSize + 26);
  rows.push(exLines.length * exLH);
  rows.push(gapLine + 6 + gapLine * 0.4);
  rows.push(bigSize0 * 0.88);
  if (L.reps) rows.push(repsSize + 30);
  if (L.note) rows.push(noteSize + 34);
  if (L.body) rows.push(noteSize + 24);
  const blockH = rows.reduce((a, b) => a + b, 0);
  const areaTop = topY + 60;
  const areaBot = H - (story ? 260 : 210);
  let y = Math.max(areaTop, areaTop + (areaBot - areaTop - blockH) / 2);

  if (L.name) {
    setFont(ctx, 600, nameSize, BODY);
    ctx.fillStyle = t.muted;
    y += nameSize;
    ctx.fillText(clip(ctx, L.name, max), P, y);
    y += 26;
  }
  setFont(ctx, 900, exSize, BRAND);
  ctx.fillStyle = t.ink;
  for (const line of exLines) {
    y += exLH;
    ctx.fillText(line, P, y);
  }

  // jedyny akcent: cienka neonowa linia
  y += gapLine;
  ctx.save();
  ctx.shadowColor = ORANGE;
  ctx.shadowBlur = 16;
  ctx.fillStyle = ORANGE;
  ctx.fillRect(P, y, story ? 140 : 120, 6);
  ctx.restore();
  y += 6 + gapLine * 0.4;

  // duża liczba z jednostką
  const unit = L.unit;
  const unitW = (s: number) => {
    if (!unit) return 0;
    setFont(ctx, 800, Math.round(s * 0.3), BRAND);
    return ctx.measureText(unit).width + Math.round(s * 0.06);
  };
  let bs = bigSize0;
  setFont(ctx, 900, bs, BRAND);
  while (bs > 120 && ctx.measureText(L.big).width + unitW(bs) > max) {
    bs -= 10;
    setFont(ctx, 900, bs, BRAND);
  }
  setFont(ctx, 900, bs, BRAND);
  y += Math.round(bs * 0.78);
  ctx.fillStyle = t.ink;
  ctx.fillText(L.big, P - Math.round(bs * 0.02), y);
  if (unit) {
    const bw = ctx.measureText(L.big).width;
    setFont(ctx, 800, Math.round(bs * 0.3), BRAND);
    ctx.fillStyle = t.muted;
    ctx.fillText(unit, P + bw + Math.round(bs * 0.04), y);
  }

  y += Math.round(bs * 0.1); // miejsce na przecinek (1,25) pod linią bazową
  if (L.reps) {
    y += repsSize + 20;
    setFont(ctx, 500, repsSize, BODY);
    ctx.fillStyle = t.muted;
    ctx.fillText(clip(ctx, L.reps, max), P, y);
  }
  if (L.note) {
    y += noteSize + 34;
    setFont(ctx, 600, noteSize, BODY);
    ctx.fillStyle = t.ink;
    ctx.fillText(clip(ctx, L.note, max), P, y);
  }
  if (L.body) {
    y += noteSize + 24;
    setFont(ctx, 500, Math.round(noteSize * 0.86), BODY);
    ctx.fillStyle = t.muted;
    ctx.fillText(clip(ctx, L.body, max), P, y);
  }

  // dół: cienka kreska, FITOWA i konto trenera
  const by = H - (story ? 120 : 96);
  ctx.strokeStyle = t.line;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(P, by - 96);
  ctx.lineTo(W - P, by - 96);
  ctx.stroke();
  setFont(ctx, 900, 64, BRAND);
  spacing(ctx, 2);
  ctx.fillStyle = t.ink;
  ctx.fillText('FITOWA', P, by);
  const fw = ctx.measureText('FITOWA').width;
  spacing(ctx, 0);
  if (d.handle) {
    const h = `@${d.handle}`;
    fit(ctx, h, 600, 32, BODY, max - fw - 60, 20);
    ctx.fillStyle = t.muted;
    ctx.textAlign = 'right';
    ctx.fillText(h, W - P, by - 6);
    ctx.textAlign = 'left';
  }
}

/** Grafika jako PNG. */
export async function renderRecordCard(d: RecordCardInput, format: ShareFormat): Promise<Blob> {
  await fontsReady();
  const { w, h } = SHARE_SIZE[format];
  const { canvas, ctx } = makeCanvas(w, h);
  drawRecordCard(ctx, d, format);
  return canvasPng(canvas);
}
