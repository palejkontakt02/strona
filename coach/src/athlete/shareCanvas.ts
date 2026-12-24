/**
 * Wspólne rysowanie grafik do udostępnienia (podsumowanie roku — progress/yearCard.ts, grafika po treningu —
 * workoutCard.ts): kolory i kroje marki, dopasowanie tekstu, neonowe kropki, etykiety, duże liczby,
 * czekanie na fonty, zapis PNG i udostępnienie / pobranie pliku.
 */

export const BG = '#0D0D0D';
export const ORANGE = '#FF5A1F';
export const GREEN = '#00D66B';
export const BLUE = '#1F8BFF';
export const BRAND = "'Sofia Sans Extra Condensed', 'Arial Narrow', sans-serif";
export const BODY = 'Inter, system-ui, sans-serif';

/** Kolory tekstu: ciemne tło albo napisy na zdjęciu / przezroczystym tle (białe, z lekkim cieniem). */
export interface Ink {
  ink: string;
  muted: string;
  line: string;
}
export const DARK_INK: Ink = { ink: '#F5F5F5', muted: '#9A9A9A', line: '#262626' };
export const PHOTO_INK: Ink = { ink: '#FFFFFF', muted: 'rgba(255,255,255,0.84)', line: 'rgba(255,255,255,0.38)' };

export const setFont = (ctx: CanvasRenderingContext2D, weight: number, size: number, family: string) => {
  ctx.font = `${weight} ${size}px ${family}`;
};

/** Zmniejsza krój, aż tekst zmieści się w `max` px. Zwraca rozmiar. */
export function fit(ctx: CanvasRenderingContext2D, text: string, weight: number, size: number, family: string, max: number, min = 24): number {
  let s = size;
  setFont(ctx, weight, s, family);
  while (s > min && ctx.measureText(text).width > max) {
    s -= 4;
    setFont(ctx, weight, s, family);
  }
  return s;
}

/** Tekst przycięty z wielokropkiem do `max` px (przy bieżącym kroju). */
export function clip(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

/** Dzieli tekst na najwyżej `lines` wierszy (ostatni z wielokropkiem, gdy się nie mieści). */
export function wrapLines(ctx: CanvasRenderingContext2D, text: string, max: number, lines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let line = '';
  for (let i = 0; i < words.length; i++) {
    const t = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(t).width > max && line) {
      if (out.length === lines - 1) {
        out.push(clip(ctx, `${line} ${words.slice(i).join(' ')}`, max));
        return out;
      }
      out.push(line);
      line = words[i];
    } else line = t;
  }
  if (line) out.push(clip(ctx, line, max));
  return out;
}

export function spacing(ctx: CanvasRenderingContext2D, px: number) {
  (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${px}px`;
}

/** Mała neonowa kropka (z poświatą). */
export function dot(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, r = 9) {
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = 18;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Etykieta wersalikami z kropką. */
export function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, max = 2000, t: Ink = DARK_INK) {
  dot(ctx, x + 9, y - 11, color);
  spacing(ctx, 3);
  fit(ctx, text.toUpperCase(), 600, 30, BODY, max - 34, 20);
  ctx.fillStyle = t.muted;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text.toUpperCase(), x + 34, y);
  spacing(ctx, 0);
}

/** Duża liczba z jednostką. */
export function bigNum(ctx: CanvasRenderingContext2D, v: string, unit: string | undefined, x: number, y: number, size: number, max: number, t: Ink = DARK_INK) {
  const s = fit(ctx, v, 900, size, BRAND, max - (unit ? Math.round(size * 0.6) : 0));
  ctx.fillStyle = t.ink;
  ctx.fillText(v, x, y);
  if (unit) {
    const w = ctx.measureText(v).width;
    setFont(ctx, 800, Math.round(s * 0.42), BRAND);
    ctx.fillStyle = t.muted;
    ctx.fillText(unit, x + w + Math.round(s * 0.1), y);
  }
}

/** Kreska pozioma przez całą szerokość treści. */
export function rule(ctx: CanvasRenderingContext2D, x1: number, x2: number, y: number, t: Ink = DARK_INK) {
  ctx.save();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = t.line;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  ctx.restore();
}

/** Stopka: „FITOWA” z kropką i „Trener: {imię}” po prawej. */
export function footer(ctx: CanvasRenderingContext2D, W: number, H: number, P: number, trainerName: string | undefined, t: Ink = DARK_INK, bottom = 100) {
  setFont(ctx, 900, 84, BRAND);
  ctx.fillStyle = t.ink;
  ctx.textAlign = 'left';
  ctx.fillText('FITOWA', P, H - bottom);
  const fw = ctx.measureText('FITOWA').width;
  dot(ctx, P + fw + 22, H - bottom - 12, GREEN, 10);
  if (trainerName) {
    const txt = `Trener: ${trainerName}`;
    fit(ctx, txt, 600, 32, BODY, W - 2 * P - fw - 80, 20);
    ctx.fillStyle = t.muted;
    ctx.textAlign = 'right';
    ctx.fillText(txt, W - P, H - bottom - 8);
    ctx.textAlign = 'left';
  }
}

/** Czeka na kroje marki (Sofia Sans Extra Condensed 900/800, Inter); bez nich rysuje krojem zapasowym. */
export async function fontsReady() {
  try {
    const f = document.fonts;
    if (!f) return;
    await Promise.all([f.load(`900 200px ${BRAND}`), f.load(`800 80px ${BRAND}`), f.load(`600 30px ${BODY}`), f.load(`500 30px ${BODY}`)]);
    await f.ready;
  } catch {
    // bez fontów rysuje krojem zapasowym
  }
}

/** Canvas o podanym rozmiarze + kontekst 2D. */
export function makeCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Brak canvas');
  return { canvas, ctx };
}

export const canvasPng = (c: HTMLCanvasElement): Promise<Blob> =>
  new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Nie udało się zapisać obrazu'))), 'image/png'));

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
