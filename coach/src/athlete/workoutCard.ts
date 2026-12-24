/**
 * Grafika po treningu do udostępnienia (jak w Stravie): relacja 1080 × 1920 albo post 1080 × 1350,
 * styl „Ciemny” (tło #0D0D0D) albo „Przezroczysty” (PNG bez tła, białe napisy z cieniem), opcjonalnie
 * własne zdjęcie jako tło z przyciemnieniem u dołu. Treść: lib/workoutShare.ts, wspólne rysowanie: shareCanvas.ts.
 */
import { SHARE_SIZE, type ShareFormat, type ShareStyle, type WorkoutShare } from '../lib/workoutShare';
import { BG, BLUE, BODY, BRAND, DARK_INK, GREEN, ORANGE, PHOTO_INK, bigNum, canvasPng, clip, fit, fontsReady, footer, label, makeCanvas, rule, setFont, wrapLines, type Ink } from './shareCanvas';

export interface CardOptions {
  format: ShareFormat;
  style: ShareStyle;
  /** Zdjęcie z telefonu jako tło (tylko na tym urządzeniu, nic nie jest wysyłane). */
  photo?: CanvasImageSource & { width: number; height: number };
}

const DOTS = [ORANGE, GREEN, BLUE];

/** Tło: kolor, przezroczystość albo zdjęcie (kadrowane jak object-fit: cover) z przyciemnieniem u dołu. */
function background(ctx: CanvasRenderingContext2D, W: number, H: number, o: CardOptions) {
  if (o.photo) {
    const iw = o.photo.width || W;
    const ih = o.photo.height || H;
    const k = Math.max(W / iw, H / ih);
    const dw = iw * k;
    const dh = ih * k;
    ctx.drawImage(o.photo, (W - dw) / 2, (H - dh) / 2, dw, dh);
    const top = ctx.createLinearGradient(0, 0, 0, H * 0.22);
    top.addColorStop(0, 'rgba(0,0,0,0.45)');
    top.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = top;
    ctx.fillRect(0, 0, W, H * 0.22);
    const g = ctx.createLinearGradient(0, H * 0.3, 0, H);
    g.addColorStop(0, 'rgba(13,13,13,0)');
    g.addColorStop(0.45, 'rgba(13,13,13,0.62)');
    g.addColorStop(1, 'rgba(13,13,13,0.92)');
    ctx.fillStyle = g;
    ctx.fillRect(0, H * 0.3, W, H * 0.7);
    return;
  }
  if (o.style === 'dark') {
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, W, H);
  } else ctx.clearRect(0, 0, W, H);
}

/** Lekki cień pod napisami (przezroczyste tło / zdjęcie), żeby dało się je czytać na każdym tle. */
function textShadow(ctx: CanvasRenderingContext2D, on: boolean) {
  ctx.shadowColor = on ? 'rgba(0,0,0,0.5)' : 'transparent';
  ctx.shadowBlur = on ? 14 : 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = on ? 3 : 0;
}

/** Słupki w stylu „trasy”: neonowe słupki z poświatą i linia łącząca ich wierzchołki. */
function bars(ctx: CanvasRenderingContext2D, values: number[], x: number, y: number, w: number, h: number, t: Ink) {
  const n = values.length;
  const max = Math.max(...values);
  // skala od ~60% najmniejszej wartości: różnice między seriami są widoczne jak przewyższenia na „trasie”
  const lo = Math.min(...values) * 0.6;
  const span = max - lo || 1;
  const gap = Math.max(10, Math.round((w / n) * 0.28));
  const bw = (w - gap * (n - 1)) / n;
  const pts: [number, number][] = [];
  ctx.save();
  values.forEach((v, i) => {
    const bh = Math.max(16, ((v - lo) / span) * h);
    const bx = x + i * (bw + gap);
    const by = y + h - bh;
    const g = ctx.createLinearGradient(0, by, 0, y + h);
    g.addColorStop(0, ORANGE);
    g.addColorStop(1, 'rgba(255,90,31,0.18)');
    ctx.shadowColor = 'rgba(255,90,31,0.55)';
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 0;
    ctx.fillStyle = g;
    const r = Math.min(10, bw / 2);
    ctx.beginPath();
    ctx.moveTo(bx, y + h);
    ctx.lineTo(bx, by + r);
    ctx.quadraticCurveTo(bx, by, bx + r, by);
    ctx.lineTo(bx + bw - r, by);
    ctx.quadraticCurveTo(bx + bw, by, bx + bw, by + r);
    ctx.lineTo(bx + bw, y + h);
    ctx.closePath();
    ctx.fill();
    pts.push([bx + bw / 2, by]);
  });
  // linia „trasy” po wierzchołkach
  ctx.shadowColor = ORANGE;
  ctx.shadowBlur = 16;
  ctx.strokeStyle = '#FFB08F';
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py - 14) : ctx.moveTo(px, py - 14)));
  ctx.stroke();
  for (const [px, py] of pts) {
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(px, py - 14, 6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  rule(ctx, x, x + w, y + h + 2, t);
}

interface Block {
  h: number;
  draw(y: number): void;
}

/** Rysuje grafikę na podanym kontekście (rozmiar wg formatu). */
export function drawWorkoutCard(ctx: CanvasRenderingContext2D, d: WorkoutShare, o: CardOptions) {
  const { w: W, h: H } = SHARE_SIZE[o.format];
  const story = o.format === 'story';
  const P = story ? 96 : 84;
  const inner = W - 2 * P;
  const overlay = o.style === 'clear' || !!o.photo;
  const t = overlay ? PHOTO_INK : DARK_INK;
  background(ctx, W, H, o);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  textShadow(ctx, overlay);

  // nagłówek: data i nazwa treningu
  const titleSize = story ? 150 : 124;
  setFont(ctx, 900, titleSize, BRAND);
  const titleLines = wrapLines(ctx, d.title.toUpperCase(), inner, 2);
  const head: Block = {
    h: 70 + titleLines.length * Math.round(titleSize * 0.9) + 10,
    draw(y) {
      label(ctx, d.dateText, P, y + 34, ORANGE, inner, t);
      setFont(ctx, 900, titleSize, BRAND);
      ctx.fillStyle = t.ink;
      titleLines.forEach((l, i) => ctx.fillText(l, P - 4, y + 60 + Math.round(titleSize * 0.86) + i * Math.round(titleSize * 0.9)));
    },
  };

  // duże liczby: 2–3 kolumny
  const numSize = story ? 128 : 112;
  const stats: Block = {
    h: 60 + numSize + 30,
    draw(y) {
      rule(ctx, P, W - P, y, t);
      const n = Math.max(1, d.stats.length);
      const colW = inner / n;
      d.stats.forEach((s, i) => {
        const x = P + i * colW;
        label(ctx, s.label, x, y + 58, DOTS[i % 3], colW - 12, t);
        bigNum(ctx, s.value, s.unit, x - 3, y + 58 + numSize + 6, numSize, colW - 20, t);
      });
    },
  };

  const chartH = story ? 250 : 150;
  const chart: Block | null = d.chart
    ? {
        h: 40 + chartH + 70,
        draw(y) {
          bars(ctx, d.chart!.values, P, y + 40, inner, chartH, t);
          setFont(ctx, 500, 28, BODY);
          ctx.fillStyle = t.muted;
          ctx.fillText(clip(ctx, d.chart!.caption, inner), P, y + 40 + chartH + 50);
        },
      }
    : null;

  const recSize = story ? 64 : 56;
  const recs: Block | null = d.records.length
    ? {
        h: 30 + d.records.length * (recSize + 22) + 10,
        draw(y) {
          d.records.forEach((r, i) => {
            const by = y + 30 + i * (recSize + 22) + recSize * 0.82;
            label(ctx, 'Rekord', P, by - recSize * 0.22, GREEN, 240, t);
            fit(ctx, r.toUpperCase(), 800, recSize, BRAND, inner - 230, 30);
            ctx.fillStyle = t.ink;
            ctx.fillText(r.toUpperCase(), P + 220, by);
          });
        },
      }
    : null;

  const rowH = story ? 96 : 80;
  const top: Block | null = d.top.length
    ? {
        h: 20 + d.top.length * rowH,
        draw(y) {
          d.top.forEach((e, i) => {
            const ry = y + 20 + i * rowH;
            rule(ctx, P, W - P, ry, t);
            const base = ry + rowH * 0.66;
            setFont(ctx, 800, story ? 60 : 52, BRAND);
            const bw = ctx.measureText(e.best).width;
            ctx.fillStyle = t.ink;
            ctx.textAlign = 'right';
            ctx.fillText(e.best, W - P, base);
            ctx.textAlign = 'left';
            setFont(ctx, 600, story ? 36 : 32, BODY);
            ctx.fillStyle = t.muted;
            ctx.fillText(clip(ctx, e.name, inner - bw - 40), P, base - 4);
          });
        },
      }
    : null;

  // stopka i układ: obowiązkowe nagłówek + liczby, dalej to, co się zmieści (wykres, rekordy, ćwiczenia)
  const footH = 190;
  const room = H - P - footH - 40;
  const MIN_GAP = 40;
  const blocks: Block[] = [head, stats];
  let used = head.h + stats.h + MIN_GAP;
  for (const b of [chart, recs, top]) {
    if (b && used + b.h + MIN_GAP <= room) {
      blocks.push(b);
      used += b.h + MIN_GAP;
    }
  }
  const gaps = blocks.length - 1;
  const free = Math.max(0, room - used);
  // ciemny styl: treść od góry, odstępy rosną z wolnym miejscem; zdjęcie / przezroczysty: treść przy dole (widać zdjęcie)
  const gap = overlay ? MIN_GAP : MIN_GAP + Math.min(70, gaps ? free / gaps : 0);
  let y = overlay ? P + free : P + (story ? 30 : 0);
  for (const b of blocks) {
    b.draw(y);
    y += b.h + gap;
  }
  rule(ctx, P, W - P, H - footH + 10, t);
  footer(ctx, W, H, P, d.trainer, t, story ? 90 : 70);
  textShadow(ctx, false);
}

/** Obraz PNG grafiki (czeka na fonty marki: document.fonts.ready). */
export async function renderWorkoutCard(d: WorkoutShare, o: CardOptions): Promise<Blob> {
  await fontsReady();
  const { w, h } = SHARE_SIZE[o.format];
  const { canvas, ctx } = makeCanvas(w, h);
  drawWorkoutCard(ctx, d, o);
  return canvasPng(canvas);
}

/** Wczytuje wybrane zdjęcie (plik z telefonu) do rysowania; nic nie opuszcza urządzenia. */
export async function loadPhoto(file: File): Promise<CardOptions['photo']> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file);
    } catch {
      // np. HEIC bez obsługi — próba przez <img>
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
