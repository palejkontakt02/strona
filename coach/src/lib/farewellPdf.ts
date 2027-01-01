/**
 * „Na własną rękę” (204): rysuje plik PDF na pożegnanie tym samym sposobem co plan w wiadomości (lib/planPdf.ts):
 * kartki A4 na płótnie, strony jako obrazy. Moduł ładuje się dopiero po dotknięciu „Zrób plik”.
 */
import type { Client, Plan, TrainingSession } from '../domain';
import { slugify } from '../format';
import { coverTitle, farewellRange, FAREWELL_WEEKS, planDayNames, type Proven } from './farewell';
import { dayMonth } from './pause';
import { drawPlan, jpegOf, pdfFromPages, wrapText, type PdfPage } from './planPdf';
import { A4_PX, DEFAULT_PRINT } from './printSheet';
import { encodeQr } from './qr';
import { todayISO } from './dates';

export interface FarewellContent {
  plan: Plan | null;
  /** Ile trwa trening (min), do okładki. */
  minutes: number | null;
  proven: Proven[];
  videos: { name: string; url: string }[];
  words: string;
  trainer?: string;
}

const SCALE = 2;
const MX = 64;
const W = A4_PX.w - 2 * MX;
const DISP = "'Sofia Sans Extra Condensed', 'Arial Narrow', 'Roboto Condensed', Inter, system-ui, sans-serif";
const TEXT = "Inter, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const INK = '#0d0d0d';
const SOFT = '#62645f';
const LINE = '#d6d6d0';

function sheet(bg: string): { c: HTMLCanvasElement; x: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = Math.round(A4_PX.w * SCALE);
  c.height = Math.round(A4_PX.h * SCALE);
  const x = c.getContext('2d');
  if (!x) throw new Error('Ta przeglądarka nie potrafi przygotować PDF');
  x.scale(SCALE, SCALE);
  x.fillStyle = bg;
  x.fillRect(0, 0, A4_PX.w, A4_PX.h);
  return { c, x };
}

/** Kolejne strony pliku jako płótna (osobno, żeby dało się je obejrzeć w teście). */
export function farewellPages(client: Pick<Client, 'name'>, sessions: TrainingSession[], f: FarewellContent, today = todayISO()): HTMLCanvasElement[] {
  const pages: HTMLCanvasElement[] = [];
  const text = (x: CanvasRenderingContext2D, t: string, top: number, size: number, o: { w?: number; color?: string; disp?: boolean; lh?: number; left?: number; max?: number } = {}): number => {
    x.font = `${o.w ?? 400} ${size}px ${o.disp ? DISP : TEXT}`;
    x.fillStyle = o.color ?? INK;
    x.textAlign = 'left';
    const lh = size * (o.lh ?? 1.4);
    for (const l of wrapText(t, o.max ?? W, (s) => x.measureText(s).width)) {
      x.fillText(l, o.left ?? MX, top + lh * 0.76);
      top += lh;
    }
    return top;
  };
  const foot = (x: CanvasRenderingContext2D) => {
    if (f.trainer) text(x, `Trener: ${f.trainer}`, A4_PX.h - 74, 13, { color: SOFT });
  };

  // okładka: ciemna, wielka ósemka
  if (f.plan) {
    const r = farewellRange(today);
    const { c, x } = sheet(INK);
    text(x, `od ${dayMonth(r.from)} do ${dayMonth(r.to)}`, 74, 22, { color: '#c9c9c4' });
    let y = 470;
    y = text(x, String(FAREWELL_WEEKS), y, 250, { w: 800, disp: true, color: '#fff', lh: 0.86 });
    y = text(x, coverTitle(client.name).toUpperCase(), y + 6, 112, { w: 800, disp: true, color: '#fff', lh: 0.9 });
    text(x, `${planDayNames(f.plan)}${f.minutes ? `, po ${f.minutes} minut` : ''}`, y + 26, 22, { color: '#c9c9c4' });
    pages.push(c);
    pages.push(...drawPlan(f.plan, client, sessions, { ...DEFAULT_PRINT, scope: 'week', weekIndex: 0, cols: 4, last: true, notes: false, big: true }, f.trainer));
  }

  if (f.proven.length) {
    let { c, x } = sheet('#fff');
    pages.push(c);
    let y = text(x, 'Twoje ciężary', 74, 64, { w: 800, disp: true, lh: 1 }) + 22;
    for (const p of f.proven) {
      if (y > A4_PX.h - 150) {
        foot(x);
        ({ c, x } = sheet('#fff'));
        pages.push(c);
        y = 74;
      }
      x.font = `700 20px ${TEXT}`;
      const right = x.measureText(p.text).width;
      const end = text(x, p.name, y + 10, 20, { max: W - right - 24 });
      x.font = `700 20px ${TEXT}`;
      x.fillStyle = INK;
      x.textAlign = 'right';
      x.fillText(p.text, MX + W, y + 10 + 28 * 0.76);
      y = end + 10;
      x.fillStyle = LINE;
      x.fillRect(MX, y, W, 1);
    }
    if (y > A4_PX.h - 260) {
      foot(x);
      ({ c, x } = sheet('#fff'));
      pages.push(c);
      y = 40;
    }
    y = text(x, 'Co dwa tygodnie', y + 34, 24, { w: 700 });
    text(x, 'Zrobisz wszystkie serie? Dołóż 2,5 kg (hantle: następna para). Nie zrobisz? Zostaw ten sam ciężar.', y + 4, 20);
    foot(x);
  }

  if (f.videos.length) {
    let { c, x } = sheet('#fff');
    pages.push(c);
    let y = text(x, 'Filmy do ćwiczeń', 74, 64, { w: 800, disp: true, lh: 1 }) + 6;
    y = text(x, 'Skieruj aparat telefonu na kod.', y, 18, { color: SOFT }) + 20;
    f.videos.forEach((v, i) => {
      const col = i % 2;
      if (col === 0 && i > 0) y += 190;
      if (col === 0 && y > A4_PX.h - 250) {
        foot(x);
        ({ c, x } = sheet('#fff'));
        pages.push(c);
        y = 74;
      }
      const left = MX + col * (W / 2 + 8);
      const qr = encodeQr(v.url, { ecc: 'M' });
      const size = 130;
      const cell = size / qr.size;
      x.fillStyle = INK;
      for (let r = 0; r < qr.size; r++) for (let k = 0; k < qr.size; k++) if (qr.modules[r][k]) x.fillRect(left + k * cell, y + r * cell, cell + 0.3, cell + 0.3);
      text(x, v.name, y + 4, 18, { w: 700, left: left + size + 16, max: W / 2 - size - 28 });
    });
    foot(x);
  }

  if (f.words.trim()) {
    const { c, x } = sheet('#fff');
    pages.push(c);
    let y = text(x, 'Kiedy warto wrócić', 74, 64, { w: 800, disp: true, lh: 1 }) + 40;
    y = text(x, `„${f.words.trim()}”`, y, 36, { w: 600, lh: 1.35 });
    if (f.trainer) text(x, f.trainer, y + 20, 22);
  }
  return pages;
}

/** Gotowy plik. Bez żadnej treści rzuca błąd, zamiast robić pustą kartkę. */
export async function farewellPdf(client: Pick<Client, 'name'>, sessions: TrainingSession[], f: FarewellContent, today = todayISO()): Promise<{ file: File; pages: number }> {
  await Promise.race([Promise.all([document.fonts?.load?.(`800 100px ${DISP}`), document.fonts?.load?.(`600 20px ${TEXT}`), document.fonts?.ready]).catch(() => undefined), new Promise((r) => setTimeout(r, 2000))]);
  const canvases = farewellPages(client, sessions, f, today);
  if (!canvases.length) throw new Error('Zaznacz, co ma być w pliku');
  const pages: PdfPage[] = [];
  for (const c of canvases) {
    pages.push(await jpegOf(c));
    c.width = c.height = 0;
  }
  const first = client.name.trim().split(/\s+/)[0];
  const name = `na-wlasna-reke-${slugify(first)}.pdf`;
  return { file: new File([pdfFromPages(pages, `Na własną rękę · ${client.name}`)], name, { type: 'application/pdf' }), pages: pages.length };
}
