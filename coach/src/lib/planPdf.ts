/**
 * Plan jako plik PDF zrobiony na urządzeniu (115, „Wyślij PDF w wiadomości”), bez dodatkowej biblioteki.
 * Kartki rysujemy na płótnie (canvas) czcionką z telefonu, więc polskie znaki są zawsze poprawne, a gotowe strony
 * trafiają do PDF jako obrazy. Skutek uboczny: tekstu w tym pliku nie da się zaznaczyć ani wyszukać.
 * Ta sama treść i opcje co wydruk (lib/printSheet.ts). Moduł ładuje się dopiero po dotknięciu przycisku.
 */
import type { Client, Plan, TrainingSession } from '../domain';
import { A4_PX, sheetData, type PrintOptions } from './printSheet';

/* ---------- plik PDF ze stron-obrazów ---------- */

export interface PdfPage {
  /** Obraz strony (JPEG, RGB). */
  jpeg: Uint8Array;
  w: number;
  h: number;
}

/** Tekst do słownika PDF: UTF-16BE szesnastkowo (polskie znaki w tytule dokumentu). */
const pdfText = (s: string) => `<FEFF${[...Array(s.length).keys()].map((i) => s.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0')).join('')}>`;

/** Minimalny PDF 1.4: każda strona A4 to jeden obraz JPEG na całą kartkę. */
export function pdfFromPages(pages: PdfPage[], title = ''): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let size = 0;
  const add = (x: string | Uint8Array) => {
    const b = typeof x === 'string' ? enc.encode(x) : x;
    chunks.push(b);
    size += b.length;
  };
  const obj = (n: number, body: () => void) => {
    offsets[n] = size;
    add(`${n} 0 obj\n`);
    body();
    add('\nendobj\n');
  };
  add('%PDF-1.4\n');
  add(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  const first = 4; // 1: katalog, 2: strony, 3: informacje, dalej po 3 obiekty na stronę
  obj(1, () => add('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => add(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${first + i * 3} 0 R`).join(' ')}] >>`));
  obj(3, () => add(`<< /Title ${pdfText(title)} /Producer (Fitowa) >>`));
  pages.forEach((p, i) => {
    const n = first + i * 3;
    const draw = 'q 595.28 0 0 841.89 0 0 cm /S Do Q';
    obj(n, () => add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /S ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`));
    obj(n + 1, () => add(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
    obj(n + 2, () => {
      add(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`);
      add(p.jpeg);
      add('\nendstream');
    });
  });
  const start = size;
  const total = first + pages.length * 3;
  add(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let n = 1; n < total; n++) add(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`);
  add(`trailer\n<< /Size ${total} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/* ---------- układ kartek ---------- */

/** Łamie tekst do szerokości `max`; słowo dłuższe niż wiersz dzieli na części. */
export function wrapText(text: string, max: number, width: (s: string) => number): string[] {
  const out: string[] = [];
  for (const para of text.split(/\n/)) {
    let line = '';
    for (const word of para.split(/[ \t]+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (width(next) <= max) {
        line = next;
        continue;
      }
      if (line) out.push(line);
      line = word;
      while (width(line) > max && line.length > 1) {
        let n = line.length - 1;
        while (n > 1 && width(line.slice(0, n)) > max) n--;
        out.push(line.slice(0, n));
        line = line.slice(n);
      }
    }
    if (line) out.push(line);
  }
  return out.length ? out : [''];
}

const SCALE = 2; // 192 dpi: czytelne na wydruku, ok. 200–400 KB na stronę
const MX = 49;
const MY = 53;
const W = A4_PX.w - 2 * MX;
const FAMILY = "Inter, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const INK = '#000';
const SOFT = 'rgb(0 0 0 / 62%)';
const LINE = 'rgb(0 0 0 / 30%)';

/** Rysuje kartki planu; każda to płótno w formacie A4. */
export function drawPlan(plan: Plan, client: Pick<Client, 'name'>, sessions: TrainingSession[], o: PrintOptions, trainer?: string): HTMLCanvasElement[] {
  const d = sheetData(plan, client, sessions, o);
  const pages: HTMLCanvasElement[] = [];
  let ctx!: CanvasRenderingContext2D;
  let y = MY;
  const bottom = A4_PX.h - MY - 24; // miejsce na stopkę
  const fs = o.big ? 14 : 11.5;
  const font = (size: number, weight = 400) => `${weight} ${size}px ${FAMILY}`;
  const page = () => {
    const c = document.createElement('canvas');
    c.width = Math.round(A4_PX.w * SCALE);
    c.height = Math.round(A4_PX.h * SCALE);
    const x = c.getContext('2d');
    if (!x) throw new Error('Ta przeglądarka nie potrafi przygotować PDF');
    x.scale(SCALE, SCALE);
    x.fillStyle = '#fff';
    x.fillRect(0, 0, A4_PX.w, A4_PX.h);
    x.textBaseline = 'alphabetic';
    ctx = x;
    pages.push(c);
    y = MY;
  };
  const wrap = (t: string, f: string, max: number) => {
    ctx.font = f;
    return wrapText(t, max, (s) => ctx.measureText(s).width);
  };
  const lines = (ls: string[], x: number, top: number, f: string, lh: number, color = INK, center?: number) => {
    ctx.font = f;
    ctx.fillStyle = color;
    ctx.textAlign = center ? 'center' : 'left';
    ls.forEach((t, i) => ctx.fillText(t, center ? x + center / 2 : x, top + lh * i + lh * 0.74));
    ctx.textAlign = 'left';
  };
  const para = (t: string, f: string, size: number, color = INK, gap = 0) => {
    const lh = size * 1.35;
    for (const l of wrap(t, f, W)) {
      if (y + lh > bottom) page();
      lines([l], MX, y, f, lh, color);
      y += lh;
    }
    y += gap;
  };
  const rule = (h: number) => {
    ctx.fillStyle = INK;
    ctx.fillRect(MX, y, W, h);
    y += h;
  };

  page();
  para(d.title, font(o.big ? 22 : 19, 700), o.big ? 22 : 19);
  if (d.sub) para(d.sub, font(fs), fs, SOFT);
  y += 6;
  rule(2.5);
  y += 8;

  // szerokości kolumn: nazwa dostaje resztę, ale nie mniej niż 28% kartki
  const cols = d.cols;
  const raw = [0.19, ...(o.last ? [0.15] : []), ...Array.from({ length: cols }, () => (o.big ? 0.11 : 0.095))];
  const k = Math.min(1, 0.72 / raw.reduce((a, b) => a + b, 0));
  const rest = raw.map((x) => x * k * W);
  const widths = [W - rest.reduce((a, b) => a + b, 0), ...rest];
  const head = ['Ćwiczenie', 'Plan', ...(o.last ? ['Ostatnio'] : []), ...Array.from({ length: cols }, (_, i) => String(i + 1))];
  const padX = o.big ? 7 : 6;
  const padY = o.big ? 7 : 5;
  const firstIn = o.last ? 3 : 2;
  const rowOf = (cells: string[], header: boolean) => {
    const size = header ? fs - 1.5 : fs;
    const lh = size * 1.35;
    const f = (i: number) => font(size, header || i === 0 ? 600 : 400);
    const text = cells.map((c, i) => wrap(c, f(i), widths[i] - 2 * padX));
    return { text, f, lh, header, h: Math.max(lh * Math.max(...text.map((t) => t.length)) + 2 * padY, header || !cols ? 0 : o.big ? 34 : 27) };
  };
  const drawRow = (r: ReturnType<typeof rowOf>) => {
    let x = MX;
    r.text.forEach((t, i) => {
      if (r.header) {
        ctx.fillStyle = 'rgb(0 0 0 / 7%)';
        ctx.fillRect(x, y, widths[i], r.h);
      }
      ctx.strokeStyle = LINE;
      ctx.lineWidth = 1;
      ctx.strokeRect(x, y, widths[i], r.h);
      lines(t, i >= firstIn ? x : x + padX, y + (r.h - r.lh * t.length) / 2, r.f(i), r.lh, i === 2 && o.last && !r.header ? 'rgb(0 0 0 / 70%)' : INK, i >= firstIn ? widths[i] : undefined);
      x += widths[i];
    });
    y += r.h;
  };

  const h2 = o.big ? 15.5 : 13;
  const notesH = o.big ? 64 : 50;
  for (const part of d.parts) {
    if (part.label) {
      const size = o.big ? 17 : 14.5;
      if (y + 150 > bottom) page();
      else y += 14;
      rule(1.5);
      y += 6;
      para(part.label, font(size, 700), size);
    }
    for (const w of part.workouts) {
      const hr = rowOf(head, true);
      const rows = w.rows.map((r) => rowOf([r.name, r.plan, ...(o.last ? [r.last] : []), ...Array.from({ length: cols }, () => '')], false));
      const cueLh = (fs - 1) * 1.35;
      const cuesH = w.cues.reduce((a, c) => a + 4 + cueLh * wrap(c, font(fs - 1), W).length, 0);
      const full = 12 + h2 * 1.35 + 4 + hr.h + rows.reduce((a, r) => a + r.h, 0) + cuesH + (o.notes ? notesH + 6 : 0);
      // trening w całości na jednej kartce, jeśli się na niej mieści
      const startY = y;
      if (y + full > bottom && startY > MY + 1 && (full <= bottom - MY || y + 120 > bottom)) page();
      else y += 12;
      para(w.title, font(h2, 700), h2, INK, 4);
      if (rows.length) {
        drawRow(hr);
        for (const r of rows) {
          if (y + r.h > bottom) {
            page();
            drawRow(hr);
          }
          drawRow(r);
        }
      } else para('Brak ćwiczeń.', font(fs), fs, SOFT);
      for (const c of w.cues) {
        y += 4;
        para(c, font(fs - 1), fs - 1, 'rgb(0 0 0 / 75%)');
      }
      if (o.notes) {
        if (y + 6 + notesH > bottom) page();
        else y += 6;
        ctx.strokeStyle = LINE;
        ctx.strokeRect(MX, y, W, notesH);
        lines(['Notatki'], MX + 6, y + 4, font(fs - 2), (fs - 2) * 1.35, SOFT);
        y += notesH;
      }
    }
  }
  if (!d.parts.length) para('Brak treningów w wybranym zakresie.', font(fs), fs, SOFT);

  // stopka na każdej stronie
  pages.forEach((c, i) => {
    const x = c.getContext('2d')!;
    const at = A4_PX.h - MY;
    x.fillStyle = LINE;
    x.fillRect(MX, at - 14, W, 1);
    x.fillStyle = SOFT;
    x.font = font(9.5);
    x.textAlign = 'left';
    if (trainer) x.fillText(`Trener: ${trainer}`, MX, at);
    x.textAlign = 'right';
    x.fillText(pages.length > 1 ? `Fitowa · strona ${i + 1} z ${pages.length}` : 'Fitowa', MX + W, at);
  });
  return pages;
}

export const jpegOf = (c: HTMLCanvasElement) =>
  new Promise<PdfPage>((ok, no) =>
    c.toBlob(
      (b) => {
        if (!b || b.type !== 'image/jpeg') return no(new Error('Ta przeglądarka nie potrafi przygotować PDF'));
        void b.arrayBuffer().then((x) => ok({ jpeg: new Uint8Array(x), w: c.width, h: c.height }), no);
      },
      'image/jpeg',
      0.85,
    ),
  );

/** Plan jako plik PDF gotowy do wysłania w rozmowie. */
export async function planPdf(plan: Plan, client: Pick<Client, 'name'>, sessions: TrainingSession[], o: PrintOptions, trainer?: string): Promise<{ blob: Blob; name: string; pages: number }> {
  await Promise.race([document.fonts?.ready ?? Promise.resolve(), new Promise((r) => setTimeout(r, 1500))]);
  const canvases = drawPlan(plan, client, sessions, o, trainer);
  const pages: PdfPage[] = [];
  for (const c of canvases) {
    pages.push(await jpegOf(c));
    c.width = c.height = 0; // zwalnia pamięć telefonu przy długim planie
  }
  const title = `${plan.name} · ${client.name}`;
  return { blob: new Blob([pdfFromPages(pages, title)], { type: 'application/pdf' }), name: `${plan.name.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'Plan'}.pdf`, pages: pages.length };
}
