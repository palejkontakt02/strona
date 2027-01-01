/**
 * Obraz „Moje rekordy” do udostępnienia (format relacji 1080 × 1920, PNG): tablica najcięższych serii głównych ćwiczeń.
 * Te same klocki co grafika po treningu i podsumowanie roku (athlete/shareCanvas.ts). Liczby: lib/recordBoard.ts.
 */
import type { BoardRow } from '../../lib/recordBoard';
import { kgPl, signedPl } from '../../lib/progressBase';
import { BG, BODY, BRAND, DARK_INK, GREEN, ORANGE, canvasPng, fit, fontsReady, footer, label, makeCanvas, rule, setFont } from '../shareCanvas';

export const RECORDS_CARD_W = 1080;
export const RECORDS_CARD_H = 1920;
/** Najwyżej tyle ćwiczeń mieści się czytelnie na obrazie. */
export const RECORDS_CARD_ROWS = 6;

export interface RecordsCardRow {
  name: string;
  value: string;
  sub: string;
}

/** Wiersze obrazu (te same liczby co na ekranie „Moje rekordy”, widok „najcięższa seria”). */
export function recordsCardRows(rows: BoardRow[]): RecordsCardRow[] {
  return rows.slice(0, RECORDS_CARD_ROWS).map((r) => ({
    name: r.name,
    value: `${kgPl(r.load)} kg × ${r.reps}`,
    sub: r.gain > 0 ? `${signedPl(r.gain, 2)} kg od startu` : 'od startu bez zmian',
  }));
}

/** Tekst zastępczy (udostępnianie bez obrazu, opis obrazu). */
export function recordsShareText(rows: BoardRow[]): string {
  return ['Moje rekordy:', ...recordsCardRows(rows).map((r) => `${r.name}: ${r.value}`)].join('\n');
}

export function drawRecordsCard(ctx: CanvasRenderingContext2D, rows: RecordsCardRow[], firstName: string, trainerName?: string) {
  const W = RECORDS_CARD_W;
  const H = RECORDS_CARD_H;
  const P = 96;
  const inner = W - 2 * P;
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  label(ctx, firstName ? `${firstName} · najcięższe serie` : 'Najcięższe serie', P, 190, ORANGE, inner);
  setFont(ctx, 900, 220, BRAND);
  ctx.fillStyle = DARK_INK.ink;
  ctx.fillText('MOJE', P - 6, 390);
  ctx.fillStyle = ORANGE;
  ctx.fillText('REKORDY', P - 6, 580);

  const footY = H - 200;
  const top = 660;
  const rowH = Math.min(190, Math.floor((footY - top) / Math.max(rows.length, 1)));
  rows.forEach((r, i) => {
    const y = top + i * rowH;
    rule(ctx, P, W - P, y);
    // wynik po prawej, nazwa ćwiczenia po lewej (zwęża się, gdy długa)
    setFont(ctx, 900, 96, BRAND);
    const vw = Math.min(ctx.measureText(r.value).width, inner * 0.5);
    fit(ctx, r.value, 900, 96, BRAND, inner * 0.5);
    ctx.fillStyle = DARK_INK.ink;
    ctx.textAlign = 'right';
    ctx.fillText(r.value, W - P, y + 104);
    ctx.textAlign = 'left';
    fit(ctx, r.name.toUpperCase(), 800, 64, BRAND, inner - vw - 40, 30);
    ctx.fillStyle = DARK_INK.ink;
    ctx.fillText(r.name.toUpperCase(), P - 2, y + 92);
    fit(ctx, r.sub, 500, 30, BODY, inner, 20);
    ctx.fillStyle = r.sub.startsWith('+') ? GREEN : DARK_INK.muted;
    ctx.fillText(r.sub, P, y + 142);
  });

  rule(ctx, P, W - P, footY);
  footer(ctx, W, H, P, trainerName);
}

/** Obraz PNG tablicy rekordów (czeka na fonty marki). */
export async function renderRecordsCard(rows: BoardRow[], firstName: string, trainerName?: string): Promise<Blob> {
  await fontsReady();
  const { canvas, ctx } = makeCanvas(RECORDS_CARD_W, RECORDS_CARD_H);
  drawRecordsCard(ctx, recordsCardRows(rows), firstName, trainerName);
  return canvasPng(canvas);
}
