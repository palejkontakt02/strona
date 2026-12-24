/**
 * Obraz „Twój {rok}” do udostępnienia (format relacji 1080 × 1920, PNG) rysowany na canvas.
 * Liczby z lib/yearRecap.ts. Ciemne tło, jasny tekst, duże liczby krojem marki, małe neonowe kropki przy etykietach.
 */
import type { YearRecap } from '../../lib/yearRecap';

export const CARD_W = 1080;
export const CARD_H = 1920;

const BG = '#0D0D0D';
const INK = '#F5F5F5';
const MUTED = '#9A9A9A';
const LINE = '#262626';
const ORANGE = '#FF5A1F';
const GREEN = '#00D66B';
const BRAND = "'Sofia Sans Extra Condensed', 'Arial Narrow', sans-serif";
const BODY = "Inter, system-ui, sans-serif";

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

const setFont = (ctx: CanvasRenderingContext2D, weight: number, size: number, family: string) => {
  ctx.font = `${weight} ${size}px ${family}`;
};

/** Zmniejsza krój, aż tekst zmieści się w `max` px. */
function fit(ctx: CanvasRenderingContext2D, text: string, weight: number, size: number, family: string, max: number, min = 24): number {
  let s = size;
  setFont(ctx, weight, s, family);
  while (s > min && ctx.measureText(text).width > max) {
    s -= 4;
    setFont(ctx, weight, s, family);
  }
  return s;
}

function spacing(ctx: CanvasRenderingContext2D, px: number) {
  (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${px}px`;
}

function dot(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, r = 9) {
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = 18;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Etykieta wersalikami z kropką. */
function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, max = 2000) {
  dot(ctx, x + 9, y - 11, color);
  spacing(ctx, 3);
  fit(ctx, text.toUpperCase(), 600, 30, BODY, max - 34, 20);
  ctx.fillStyle = MUTED;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text.toUpperCase(), x + 34, y);
  spacing(ctx, 0);
}

/** Duża liczba z jednostką. */
function bigNum(ctx: CanvasRenderingContext2D, v: string, unit: string | undefined, x: number, y: number, size: number, max: number) {
  const s = fit(ctx, v, 900, size, BRAND, max - (unit ? 80 : 0));
  ctx.fillStyle = INK;
  ctx.fillText(v, x, y);
  if (unit) {
    const w = ctx.measureText(v).width;
    setFont(ctx, 800, Math.round(s * 0.42), BRAND);
    ctx.fillStyle = MUTED;
    ctx.fillText(unit, x + w + 14, y);
  }
}

async function fontsReady() {
  try {
    const f = document.fonts;
    if (!f) return;
    await Promise.all([f.load(`900 200px ${BRAND}`), f.load(`800 80px ${BRAND}`), f.load(`600 30px ${BODY}`)]);
    await f.ready;
  } catch {
    // bez fontów rysuje krojem zapasowym
  }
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
  ctx.beginPath();
  ctx.moveTo(P, footY);
  ctx.lineTo(W - P, footY);
  ctx.stroke();
  setFont(ctx, 900, 84, BRAND);
  ctx.fillStyle = INK;
  ctx.fillText('FITOWA', P, H - 100);
  const fw = ctx.measureText('FITOWA').width;
  dot(ctx, P + fw + 22, H - 112, GREEN, 10);
  if (trainerName) {
    const t = `Trener: ${trainerName}`;
    fit(ctx, t, 600, 32, BODY, inner - fw - 80, 20);
    ctx.fillStyle = MUTED;
    ctx.textAlign = 'right';
    ctx.fillText(t, W - P, H - 108);
    ctx.textAlign = 'left';
  }
}

/** Obraz PNG karty (czeka na fonty marki). */
export async function renderYearCard(r: YearRecap, trainerName?: string): Promise<Blob> {
  await fontsReady();
  const c = document.createElement('canvas');
  c.width = CARD_W;
  c.height = CARD_H;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Brak canvas');
  drawYearCard(ctx, r, trainerName);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Nie udało się zapisać obrazu'))), 'image/png'));
}

/** Udostępnia plik (menu udostępniania telefonu), a gdy się nie da, pobiera go. Wynik: co się stało. */
export async function shareOrDownload(blob: Blob, fileName: string, title: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([blob], fileName, { type: 'image/png' });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (typeof nav.share === 'function' && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title });
      return 'shared';
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return 'cancelled';
      // inny błąd udostępniania: pobranie pliku
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'downloaded';
}
