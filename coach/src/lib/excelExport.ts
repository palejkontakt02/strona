import type { Client, Plan, PlanWorkout, SessionExercise, SetLog, TrainingSession } from '../domain';
import { plural } from '../format';
import { madeInPass, exerciseLabels, exerciseSummary, expandSets, nextWorkout, workoutDate } from './plan';
import { planRows } from './sheetImport';
import { planGrid, type GridCell } from './planGrid';
import { colActuals } from './planActuals';
import { sessionLoad, tonnage } from './load';
import { fmtClock, runTotals } from './running';
import { colName, numOrText, type XCell, type XSheet, type XStyle } from './xlsxWrite';

/** Eksport planów i treningów do Excela (.xlsx): układ do ponownego importu, siatka tygodni, treningi seria po serii. */

const dmy = (iso?: string) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '');
const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

export function xlsxName(kind: 'plan' | 'trening' | 'treningi', ...parts: (string | undefined)[]): string {
  const slug = parts.filter(Boolean).map((p) => fold(p!)).filter(Boolean).join('-');
  return `${kind}${slug ? `-${slug}` : ''}.xlsx`;
}

/* ---------- styl (czytelny na ekranie, na telefonie i w druku czarno-białym) ---------- */

const C = { black: '000000', dark: '404040', blue: '9FC5E8', kg: 'E8E8E8', white: 'FFFFFF', note: 'F5F5F5', none: 'F7F7F7', line: '8C8C8C', hint: '595959', faint: 'BFBFBF' };
type Edge = { l?: boolean; r?: boolean; t?: boolean; b?: boolean };
interface StO {
  bold?: boolean;
  italic?: boolean;
  color?: string;
  size?: number;
  align?: 'left' | 'center' | 'right';
  wrap?: boolean;
  indent?: number;
  edge?: Edge;
  /** Bez wewnętrznych ramek (puste pole poza liczbą serii). */
  bare?: boolean;
  valign?: 'center';
}
function st(fill: string | undefined, o: StO = {}): XStyle {
  const e = o.edge ?? {};
  const inner = o.bare ? undefined : ('thin' as const);
  return {
    fill,
    bold: o.bold,
    italic: o.italic,
    color: o.color ?? C.black,
    size: o.size,
    align: o.align ?? 'center',
    valign: 'center',
    wrap: o.wrap,
    indent: o.indent,
    bc: C.line,
    border: { l: e.l ? 'medium' : inner, r: e.r ? 'medium' : inner, t: e.t ? 'medium' : inner, b: e.b ? 'medium' : inner },
  };
}
const cell = (v: string | number | null | undefined, s: XStyle): XCell => ({ v, st: s });
/** Liczba („62,5” → 62.5, zaokrąglona) albo tekst bez zmian. */
const num = (v: string | number | undefined | null): string | number | null => {
  const r = numOrText(v == null ? null : typeof v === 'number' ? v : String(v));
  if (r === '' || r == null) return null;
  return typeof r === 'number' ? Math.round(r * 100) / 100 : r;
};
const kgText = (v: string | number | undefined | null) => {
  const t = String(v ?? '').trim();
  if (!t) return '';
  return /^-?\d+(?:[.,]\d+)?$/.test(t) ? `${t.replace('.', ',')} kg` : minus(t.replace(/(\d)\.(\d)/g, '$1,$2'));
};
/** Prawdziwy minus w „-10%” (czytelniejszy niż łącznik). */
const minus = (t: string) => t.replace(/(^|\s)-(\d)/g, '$1−$2');
const mmss = (rest?: string) => (rest && /^\d+$/.test(rest.trim()) ? `${Math.floor(Number(rest) / 60)}:${String(Number(rest) % 60).padStart(2, '0')}` : (rest ?? '').trim());
const TYPE_PL: Record<string, string> = { 'Top set': 'seria 1 = główna', 'Back-off': 'kolejne lżej o podany %', 'Drop set': 'drop set: od razu lżej, bez przerwy', AMRAP: 'max = do maks. powtórzeń', Schłodzenie: 'schłodzenie' };

/* ---------- plan: siatka tygodni ---------- */

/** Zapis grup serii jak w planie: „1×5 @8 + 3×5 −10% @7” (rozgrzewka pominięta). */
function groupText(groups: Parameters<typeof exerciseSummary>[0], perSide?: boolean): string {
  const work = groups.filter((g) => g.type !== 'Rozgrzewka' && g.type !== 'Schłodzenie' && g.type !== 'Przerwa' && (g.reps || g.load || g.sets));
  if (!work.length) return '';
  // sąsiednie identyczne grupy łączone (3 × „1×5 60”) → „3×5 60 kg”
  const parts: { n: number; reps: string; load: string; rpe: string }[] = [];
  for (const g of work) {
    const n = Math.max(1, Number(g.sets) || 1);
    const reps = g.reps ? `${g.reps}${perSide && !/str\./.test(g.reps) ? '/str.' : ''}` : '';
    const last = parts[parts.length - 1];
    if (last && last.reps === reps && last.load === g.load && last.rpe === g.rpe) last.n += n;
    else parts.push({ n, reps, load: g.load, rpe: g.rpe });
  }
  return parts.map((x) => [x.reps ? `${x.n}×${x.reps}` : `${x.n} s.`, x.load && kgText(x.load), x.rpe && `@${x.rpe.replace('.', ',')}`].filter(Boolean).join(' ')).join(' + ');
}

/** Siatka „ćwiczenia × tygodnie” dla każdej jednostki planu (jak tabela w aplikacji) — progresja z tygodnia na tydzień. */
export function planGridSheet(plan: Plan, client?: Pick<Client, 'name'>): XSheet {
  const rows: XCell[][] = [[cell(plan.name, { bold: true, size: 13, align: 'left' })], ...(client ? [[cell(`Podopieczny: ${client.name}`, { align: 'left' })]] : []), []];
  const merges: string[] = [];
  const heights: Record<number, number> = { 0: 20 };
  const slots: string[] = [];
  for (const w of plan.weeks) for (const k of w.workouts) if (k.exercises.some((e) => e.name.trim()) && !slots.includes(k.name)) slots.push(k.name);
  let maxW = 1;
  for (const slot of slots) {
    const weeks = plan.weeks.map((w, wi) => ({ w, wi, k: w.workouts.find((x) => x.name === slot) })).filter((x) => x.k);
    maxW = Math.max(maxW, weeks.length);
    const names: { name: string; label: string }[] = [];
    for (const { k } of weeks) {
      const labels = exerciseLabels(k!.exercises);
      k!.exercises.forEach((e, i) => {
        if (e.name.trim() && !names.some((n) => n.name === e.name)) names.push({ name: e.name, label: labels[i] && /\d/.test(labels[i]) ? labels[i] : '' });
      });
    }
    const r0 = rows.length;
    rows.push([cell(slot.toUpperCase(), st(C.dark, { bold: true, color: C.white, size: 11, align: 'left', indent: 1, edge: { l: true, t: true, r: true } })), ...weeks.map(() => cell(null, st(C.dark, { edge: { t: true, r: true } })))]);
    merges.push(`A${r0 + 1}:${colName(weeks.length)}${r0 + 1}`);
    heights[r0] = 20;
    rows.push([
      cell('Ćwiczenie', st(C.blue, { bold: true, edge: { l: true } })),
      ...weeks.map(({ w, wi, k }, i) => {
        const d = workoutDate(plan, wi, k!);
        return cell([w.name, d ? dmy(d).slice(0, 5) : ''].filter(Boolean).join('\n'), st(C.blue, { bold: true, wrap: true, edge: { r: i === weeks.length - 1 } }));
      }),
    ]);
    heights[r0 + 1] = 28;
    names.forEach((n, ni) => {
      const last = ni === names.length - 1;
      rows.push([
        cell(`${n.label ? `${n.label} ` : ''}${n.name}`, st(undefined, { bold: true, align: 'left', wrap: true, indent: 1, edge: { l: true, b: last } })),
        ...weeks.map(({ k }, i) => {
          const e = k!.exercises.find((x) => x.name === n.name);
          return cell(e ? groupText(e.groups, e.perSide) || '—' : '', st(ni % 2 ? C.note : undefined, { wrap: true, size: 9, edge: { r: i === weeks.length - 1, b: last } }));
        }),
      ]);
      heights[rows.length - 1] = 26;
    });
    rows.push([]);
  }
  return {
    name: 'Tygodnie',
    rows,
    merges,
    heights,
    widths: [28, ...Array.from({ length: maxW }, () => 17)],
    noGrid: true,
    landscape: maxW > 4,
    fitWidth: true,
    freezeCols: 1,
    pageFooter: `&L${plan.name.replace(/&/g, '&&')}&RStrona &P z &N`,
  };
}

/* ---------- wspólny układ (arkusz trenera): PLAN | REALIZACJA — seria po serii KG / REP | RPE | DATA | NOTATKI ---------- */

const TEMPO_RE = /[0-9xX]\s*-\s*[0-9xX]\s*-\s*[0-9xX]\s*-\s*[0-9xX]/;
/** Tempo z uwag („tempo 3-1-X-0, kolana na zewnątrz” → tempo „3-1-X-0”, uwagi „kolana na zewnątrz”). */
export function splitTempo(notes?: string): { tempo: string; notes: string } {
  const t = String(notes ?? '');
  const m = t.match(TEMPO_RE);
  if (!m) return { tempo: '', notes: t.trim() };
  return { tempo: m[0].replace(/\s/g, '').toUpperCase(), notes: t.replace(/tempo\s*:?\s*/i, '').replace(TEMPO_RE, '').replace(/^[\s,;·-]+|[\s,;·-]+$/g, '') };
}

const joinRpe = (vals: (string | number | undefined | null)[]) => {
  const u = [...new Set(vals.map((v) => String(v ?? '').trim().replace('.', ',')).filter(Boolean))];
  return u.length <= 1 ? (u[0] ?? '') : u.join(' / ');
};
const joinSeq = (vals: (string | undefined)[]) => {
  const v = vals.map((x) => String(x ?? '').trim()).filter(Boolean);
  return new Set(v).size <= 1 ? (v[0] ?? '') : v.join(', ');
};

/** Jedna seria robocza: ciężar i powtórzenia osobno; `text` — zapis w jednej komórce (cardio); `hint` — cel do wpisania (np. „max”). */
export interface XSet {
  kg: string | number | null;
  rep: string | number | null;
  /** RPE tej serii (plan: cel, kursywą; trening: wpisane). */
  rpe?: string | number | null;
  text?: string;
  hint?: string;
}
export interface ExRow {
  name: string;
  /** Kolumny planu: serie, powtórzenia, RPE, tempo, przerwa. */
  plan: { sets: string; reps: string; rpe: string; tempo: string; rest: string };
  /** Serie robocze (rozgrzewka trafia do uwag). */
  sets: XSet[];
  /** Ciężar w seriach to cel z planu (pokazany kursywą — do nadpisania). */
  target?: boolean;
  /** RPE z realizacji. */
  rpe: string | number | null;
  notes: string;
}

type PlanKey = keyof ExRow['plan'];
const LEFT: { key: PlanKey; head: string; w: number; always?: boolean }[] = [
  { key: 'sets', head: 'Serie', w: 6, always: true },
  { key: 'reps', head: 'Powt.', w: 8, always: true },
  { key: 'tempo', head: 'Tempo', w: 8 },
  { key: 'rest', head: 'Przerwa', w: 9 },
];
const NAME_W = 26;
const KG_W = 7;
const REP_W = 6;
const RPE_W = 5.5;
const NOTE_W = 30;
const DATE_W = 11;

/** Wysokość wiersza: tyle linii, ile zajmie najdłuższy zawijany tekst. */
const linesOf = (t: string, width: number) => Math.max(1, Math.ceil(t.length / Math.max(4, width)));

/** Arkusz złożony z bloków (jednostka planu / trening) w stylu arkusza trenera, z podziałem stron między blokami. */
class Grid {
  rows: XCell[][] = [];
  merges: string[] = [];
  heights: Record<number, number> = {};
  breaks: number[] = [];
  left: typeof LEFT;
  private used = 0;
  /** Bloki na bieżącej stronie (nagłówek pliku nie wymusza nowej strony). */
  private onPage = 0;
  private pageH: number;
  constructor(
    public n: number,
    all: ExRow[],
  ) {
    this.left = LEFT.filter((c) => c.always || all.some((r) => r.plan[c.key]));
    // A4 poziomo: ~500 pkt wysokości do druku; przy dopasowaniu do szerokości strona „mieści” więcej wierszy
    const widthPt = this.widths().reduce((a, w) => a + w, 0) * 5.6;
    const scale = Math.min(1, 790 / widthPt);
    this.pageH = 490 / scale;
  }
  private get s0() {
    return 1 + this.left.length;
  }
  /** Ostatnia kolumna realizacji (RPE ostatniej serii). */
  private get end() {
    return this.s0 + 3 * this.n - 1;
  }
  widths(): number[] {
    return [NAME_W, ...this.left.map((c) => c.w), ...Array.from({ length: this.n }, () => [KG_W, REP_W, RPE_W]).flat(), DATE_W, NOTE_W];
  }
  private put(r: number, c: number, v: XCell) {
    while (this.rows.length <= r) this.rows.push([]);
    const row = this.rows[r];
    while (row.length < c) row.push(null);
    row[c] = v;
  }
  private merge(r0: number, c0: number, r1: number, c1: number, v: string | number | null | undefined, s: XStyle) {
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) this.put(r, c, cell(r === r0 && c === c0 ? v : null, s));
    if (r1 > r0 || c1 > c0) this.merges.push(`${colName(c0)}${r0 + 1}:${colName(c1)}${r1 + 1}`);
  }
  private h(r: number) {
    return this.heights[r] ?? 13;
  }
  /** Wiersze informacyjne nad tabelą: etykieta pogrubiona, wartość jako tekst (nie ucina się). */
  info(lines: [string, string][], title?: string, legend?: string) {
    if (title) {
      this.heights[this.rows.length] = 22;
      this.rows.push([cell(title, { bold: true, size: 14, align: 'left' })]);
    }
    for (const [k, v] of lines) this.rows.push([cell(k, { bold: true, align: 'left' }), cell(v, { align: 'left' })]);
    if (legend) {
      // legenda zawijana w scalonej komórce na całą szerokość (na telefonie nie ucieka w bok)
      const r = this.rows.length;
      const last = this.widths().length - 1;
      this.merge(r, 0, r, last, legend, { align: 'left', valign: 'center', wrap: true, size: 9, italic: true, color: C.hint });
      this.heights[r] = 26;
    }
    this.rows.push([]);
    for (let r = 0; r < this.rows.length; r++) this.used += this.h(r);
  }
  private rowHeights(list: ExRow[]) {
    return list.map((e) => Math.max(21, Math.max(12 * linesOf(e.name, NAME_W * 0.95), 11 * linesOf(e.notes, (NOTE_W + DATE_W) * 0.95)) + 8));
  }
  /** Wysokość bloku (punkty) — do podziału stron. */
  heightOf(ex: ExRow[]) {
    return 20 + 18 + 16 + this.rowHeights(ex.length ? ex : [{ name: '', notes: '' } as ExRow]).reduce((a, x) => a + x, 0) + 12;
  }
  /** Nowa strona, gdy `h` punktów nie zmieści się na bieżącej (np. cały tydzień planu na jednej kartce). */
  ensure(h: number) {
    if (this.onPage > 0 && this.used + h > this.pageH) {
      this.breaks.push(this.rows.length); // numer (od 1) ostatniego wiersza poprzedniej strony
      this.used = 0;
      this.onPage = 0;
    }
  }
  block(title: string, date: string, ex: ExRow[], dateLabel = 'DATA:') {
    const L = { s0: this.s0, end: this.end, date: this.end + 1, note: this.end + 2 };
    const list = ex.length ? ex : [{ name: '', plan: { sets: '', reps: '', rpe: '', tempo: '', rest: '' }, sets: [], rpe: null, notes: '' } as ExRow];
    // wysokości wierszy ćwiczeń (miejsce na wpis długopisem, zawijane nazwy i uwagi)
    const hs = this.rowHeights(list);
    const blockH = this.heightOf(list);
    this.ensure(blockH);
    const top0 = this.rows.length;
    this.used += blockH;
    this.onPage++;
    const top = top0;
    const dark = (edge: Edge, size = 9, align: 'left' | 'center' = 'center') => st(C.dark, { bold: true, color: C.white, size, edge, align, indent: align === 'left' ? 1 : undefined });
    const bl = (edge: Edge) => st(C.blue, { bold: true, edge });
    // wiersz 1: tytuł | REALIZACJA | DATA: | NOTATKI
    this.merge(top, 0, top, L.s0 - 1, title, dark({ l: true, t: true, r: true }, title.length > 52 ? 10 : 12, 'left'));
    this.merge(top, L.s0, top, L.end, 'REALIZACJA', dark({ l: true, t: true, r: true }));
    this.merge(top, L.date, top, L.date, dateLabel, dark({ t: true }));
    this.merge(top, L.note, top + 2, L.note, 'NOTATKI', dark({ t: true, r: true }, 10));
    // wiersze 2–3: nagłówki planu, „Seria N” nad KG | REP | RPE, data
    this.merge(top + 1, 0, top + 2, 0, 'Ćwiczenie', bl({ l: true }));
    this.left.forEach((c, i) => this.merge(top + 1, 1 + i, top + 2, 1 + i, c.head, bl({ r: i === this.left.length - 1 })));
    for (let i = 0; i < this.n; i++) {
      const c = L.s0 + 3 * i;
      const lastS = i === this.n - 1;
      this.merge(top + 1, c, top + 1, c + 2, `Seria ${i + 1}`, bl({ l: i === 0, r: lastS }));
      this.put(top + 2, c, cell('KG', st(C.blue, { bold: true, size: 8, edge: { l: i === 0 } })));
      this.put(top + 2, c + 1, cell('REP', st(C.blue, { bold: true, size: 8 })));
      this.put(top + 2, c + 2, cell('RPE', st(C.blue, { bold: true, size: 8, edge: { r: lastS } })));
    }
    this.merge(top + 1, L.date, top + 2, L.date, date, st(C.white, { bold: true }));
    this.heights[top] = 20;
    this.heights[top + 1] = 18;
    this.heights[top + 2] = 16;
    // ćwiczenia jedno pod drugim
    list.forEach((e, k) => {
      const r = top + 3 + k;
      this.heights[r] = hs[k];
      const last = k === list.length - 1;
      const ed = (o: Edge = {}): Edge => ({ ...o, b: last });
      this.put(r, 0, cell(e.name, st(C.white, { bold: true, align: 'left', wrap: true, indent: 1, size: 10, edge: ed({ l: true }) })));
      this.left.forEach((c, i) => this.put(r, 1 + i, cell(num(e.plan[c.key]), st(C.white, { edge: ed({ r: i === this.left.length - 1 }) }))));
      for (let i = 0; i < this.n; i++) {
        const c = L.s0 + 3 * i;
        const x = e.sets[i];
        const lastS = i === this.n - 1;
        // RPE serii: plan — cel kursywą (do nadpisania), trening — wpisane
        const rpeCell = () => this.put(r, c + 2, cell(x?.rpe != null && x.rpe !== '' ? num(x.rpe) : null, st(C.white, { bold: !e.target, italic: e.target, color: e.target ? C.hint : C.black, edge: ed({ r: lastS }) })));
        if (!x) {
          // poza liczbą serii — „—” na jasnym tle: od razu widać, ile serii zrobić
          this.put(r, c, cell('—', st(C.none, { color: C.faint, edge: ed({ l: i === 0 }) })));
          this.put(r, c + 1, cell('—', st(C.none, { color: C.faint, edge: ed() })));
          this.put(r, c + 2, cell('—', st(C.none, { color: C.faint, edge: ed({ r: lastS }) })));
        } else if (x.text) {
          this.merge(r, c, r, c + 1, x.text, st(C.kg, { size: 8, wrap: true, italic: e.target, edge: ed({ l: i === 0 }) }));
          rpeCell();
        } else {
          rpeCell();
          this.put(r, c, cell(typeof x.kg === 'string' ? minus(x.kg) : x.kg, st(x.kg == null && !e.target ? C.white : C.kg, { bold: !e.target, italic: e.target, color: e.target ? C.hint : C.black, edge: ed({ l: i === 0 }) })));
          this.put(r, c + 1, cell(x.rep ?? x.hint ?? null, st(C.white, { italic: x.rep == null && !!x.hint, color: x.rep == null && x.hint ? C.hint : C.black, size: x.rep == null && x.hint ? 8 : undefined, edge: ed() })));
        }
      }
      this.merge(r, L.date, r, L.note, e.notes, st(C.white, { align: 'left', wrap: true, size: 9, indent: 1, edge: ed({ r: true }) }));
    });
    this.heights[this.rows.length] = 12;
    this.rows.push([]);
  }
  sheet(name: string, footer: string): XSheet {
    return {
      name,
      rows: this.rows,
      merges: this.merges,
      heights: this.heights,
      widths: this.widths(),
      noGrid: true,
      landscape: true,
      freezeCols: 1,
      rowBreaks: this.breaks,
      pageFooter: `&L${footer.replace(/&/g, '&&')}&RStrona &P z &N`,
    };
  }
}
/** Liczba kolumn serii: najwięcej serii roboczych w arkuszu (min. 3). */
const seriesCount = (rows: ExRow[]) => Math.min(20, Math.max(3, ...rows.map((r) => r.sets.length)));

/* ---------- plan ---------- */

const repsText = (reps: string, e: { perSide?: boolean; timed?: boolean }) =>
  reps ? `${reps}${e.perSide && !/str\./.test(reps) ? '/str.' : ''}${e.timed && /^\d+$/.test(reps) ? ' s' : ''}` : '';

/** Ćwiczenia jednostki planu: plan po lewej, w seriach ciężar docelowy (kursywą), powtórzenia do wpisania. */
export function planExRows(k: PlanWorkout): ExRow[] {
  const labels = exerciseLabels(k.exercises);
  return k.exercises
    .map((e, i) => ({ e, label: labels[i] }))
    .filter(({ e }) => e.name.trim())
    .map(({ e, label }) => {
      const all = expandSets(e.groups);
      const warm = all.filter((g) => g.type === 'Rozgrzewka');
      const work = all.filter((g) => g.type !== 'Rozgrzewka' && g.type !== 'Schłodzenie' && g.type !== 'Przerwa');
      const cardioText = (g: (typeof all)[number]) => [g.reps && `${g.reps}${/\d$/.test(g.reps) ? ' min' : ''}`, g.load && `${g.load.replace('.', ',')}${/\d$/.test(g.load) ? ' km' : ''}`, g.pace].filter(Boolean).join(' · ');
      const sets: XSet[] = work.map((g) => (e.cardio ? { kg: null, rep: null, text: cardioText(g), rpe: g.rpe || null } : { kg: num(g.load), rep: null, rpe: g.rpe || null, hint: g.type === 'AMRAP' ? 'max' : undefined }));
      const t = splitTempo(e.notes);
      const warmText = warm.length ? `Rozgrzewka: ${warm.map((g) => (e.cardio ? cardioText(g) : [g.reps, kgText(g.load)].filter(Boolean).join(' × '))).join(', ')}` : '';
      const types = [...new Set(e.groups.map((g) => TYPE_PL[g.type]).filter(Boolean))];
      return {
        name: label && /\d/.test(label) ? `${label}  ${e.name}` : e.name,
        plan: {
          sets: work.length ? String(work.length) : '',
          reps: e.cardio ? '' : repsText(joinSeq(work.map((g) => g.reps)), e),
          rpe: joinRpe(work.map((g) => g.rpe)),
          tempo: t.tempo,
          rest: mmss(e.rest),
        },
        sets,
        target: true,
        rpe: null,
        notes: [warmText, types.join(', '), t.notes].filter(Boolean).join(' · '),
      };
    });
}

/** Arkusz „Plan”: dla każdego tygodnia i jednostki tabela w stylu arkusza trenera (tydzień po tygodniu, bez rozrywania na stronach). */
export function planTableSheet(plan: Plan, client?: Pick<Client, 'name'>): XSheet {
  const DOW = ['nd', 'pn', 'wt', 'śr', 'cz', 'pt', 'sb'];
  const weeks = plan.weeks.map((w, wi) =>
    w.workouts
      .filter((k) => k.exercises.some((e) => e.name.trim()))
      .map((k) => {
        const d = workoutDate(plan, wi, k);
        const day = d ? `${DOW[new Date(`${d}T12:00:00`).getDay()]} ${dmy(d).slice(0, 5)}  ·  ` : '';
        return { title: `${day}${[w.name, k.name].filter(Boolean).join(' · ').toUpperCase()}`, rows: planExRows(k) };
      }),
  );
  const all = weeks.flat().flatMap((x) => x.rows);
  const g = new Grid(seriesCount(all), all);
  g.info(
    [...(client ? ([['Podopieczny', client.name]] as [string, string][]) : []), ...(plan.startDate ? ([['Start', dmy(plan.startDate)]] as [string, string][]) : [])],
    plan.name,
    'Jak czytać: przy każdej serii KG, REP i RPE. KG (szare pole): ciężar z planu, wpisz ten, który zrobiłeś; −10% = o 10% lżej niż seria główna; REP: wpisz powtórzenia; RPE: cel z planu (kursywą), wpisz, jak ciężka była seria 1–10 (10 = nie dało się więcej); „—” = brak tej serii.',
  );
  for (const blocks of weeks) {
    // cały tydzień na jednej kartce, jeśli się mieści
    const wh = blocks.reduce((a, x) => a + g.heightOf(x.rows), 0);
    g.ensure(wh);
    for (const x of blocks) g.block(x.title, '', x.rows);
  }
  return g.sheet('Plan', [plan.name, client?.name].filter(Boolean).join(' · '));
}

/* ---------- plan: jedna jednostka, tygodnie obok siebie (plan + wykonanie) ---------- */

const kgNum = (v: string) => {
  const t = v.replace(/\s*kg$/i, '').trim();
  return /^-?\d+(?:[.,]\d+)?$/.test(t) ? Number(t.replace(',', '.')) : t ? minus(t) : null;
};
const numCell = (v: string) => {
  const t = v.trim();
  return /^\d+(?:[.,]\d+)?$/.test(t) ? Number(t.replace(',', '.')) : t || null;
};

/**
 * Arkusz „Plan”: każda jednostka (np. „A – dół ciała”, pon.) jako tabela, tygodnie obok siebie, przy każdej serii
 * KG | REP | RPE. Tydzień zrobiony — wykonanie (pogrubione), pozostałe — plan (szara kursywa, do porównania / wpisania).
 * Po 4 tygodnie w jednej tabeli (szerzej nie da się czytelnie wydrukować).
 */
export function planCompareSheet(plan: Plan, client?: Pick<Client, 'name'>, sessions: TrainingSession[] = []): XSheet {
  const slots = planGrid(plan, () => false, false).filter((x) => x.rows.length);
  // wszystkie tygodnie w jednym ciągu (porównanie tydzień do tygodnia w jednym wierszu)
  const maxCols = Math.max(1, ...slots.map((x) => x.cols.length));
  const PER = maxCols;
  const W0 = 2; // Ćwiczenie, Seria
  const noteCol = W0 + maxCols * 3;
  // przy wielu tygodniach węższe kolumny, żeby wydruk na A4 poziomo był czytelny
  const wk = maxCols > 6 ? [6.5, 5.5, 5] : [7, 6, 5.5];
  const widths = [24, 5, ...Array.from({ length: maxCols }, () => wk).flat(), maxCols > 6 ? 24 : 30];
  const rows: XCell[][] = [];
  const merges: string[] = [];
  const heights: Record<number, number> = {};
  const breaks: number[] = [];
  const put = (r: number, c: number, v: XCell) => {
    while (rows.length <= r) rows.push([]);
    while (rows[r].length < c) rows[r].push(null);
    rows[r][c] = v;
  };
  const merge = (r0: number, c0: number, r1: number, c1: number, v: string | number | null | undefined, sty: XStyle) => {
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) put(r, c, cell(r === r0 && c === c0 ? v : null, sty));
    if (r1 > r0 || c1 > c0) merges.push(`${colName(c0)}${r0 + 1}:${colName(c1)}${r1 + 1}`);
  };
  // nagłówek pliku
  heights[0] = 22;
  rows.push([cell(plan.name, { bold: true, size: 14, align: 'left' })]);
  if (client) rows.push([cell('Podopieczny', { bold: true, align: 'left' }), cell(client.name, { align: 'left' })]);
  if (plan.startDate) rows.push([cell('Start', { bold: true, align: 'left' }), cell(dmy(plan.startDate), { align: 'left' })]);
  {
    const r = rows.length;
    merge(r, 0, r, noteCol, 'Jak czytać: każda tabela to jeden trening (np. poniedziałek), tygodnie obok siebie. Przy każdej serii KG | REP | RPE. Szara kursywa: plan; pogrubione: zrobione (tydzień z ✓). „—” = brak tej serii w danym tygodniu.', { align: 'left', valign: 'center', wrap: true, size: 9, italic: true, color: C.hint });
    heights[r] = 26;
  }
  rows.push([]);
  // wysokość strony (A4 poziomo, dopasowanie do szerokości) — jak w arkuszu treningów
  const widthPt = widths.reduce((a, w) => a + w, 0) * 5.6;
  const pageH = 490 / Math.min(1, 790 / widthPt);
  let used = rows.reduce((a, _r, i) => a + (heights[i] ?? 13), 0);
  let onPage = 0;

  const DOW = ['nd', 'pn', 'wt', 'śr', 'cz', 'pt', 'sb'];
  for (const slot of slots) {
    // wykonanie tylko jednostek zrobionych w bieżącym przejściu planu (bez następnej)
    const passDone = madeInPass(plan, sessions);
    const nextId = sessions.length ? nextWorkout(plan, sessions)?.workout.id : undefined;
    const act = colActuals(plan, slot.cols, sessions).map((a, i) => (passDone.has(slot.cols[i].k.id) && slot.cols[i].k.id !== nextId ? a : null));
    for (let from = 0; from < slot.cols.length; from += PER) {
      const cols = slot.cols.slice(from, from + PER);
      const acts = act.slice(from, from + PER);
      const nLines = slot.rows.reduce((a, r) => a + r.lines.length, 0);
      const blockH = 20 + 18 + 14 + nLines * 18 + 12;
      if (onPage > 0 && used + blockH > pageH) {
        breaks.push(rows.length);
        used = 0;
        onPage = 0;
      }
      used += blockH;
      onPage++;
      const top = rows.length;
      const first = cols[0];
      const day = first?.date ? DOW[new Date(`${first.date}T12:00:00`).getDay()] : '';
      const dark = (edge: Edge, size = 9, align: 'left' | 'center' = 'center') => st(C.dark, { bold: true, color: C.white, size, edge, align, indent: align === 'left' ? 1 : undefined });
      const bl = (edge: Edge, size?: number) => st(C.blue, { bold: true, size, wrap: true, edge });
      // wiersz 1: nazwa jednostki | tygodnie | UWAGI
      merge(top, 0, top, W0 - 1, `${slot.name.toUpperCase()}${day ? `  (${day})` : ''}`, { ...dark({ l: true, t: true }, slot.name.length > 22 ? 9 : 11, 'left'), wrap: true });
      cols.forEach((c, i) => {
        const a = acts[i];
        const x = W0 + i * 3;
        merge(top, x, top, x + 2, c.week.name, { ...dark({ t: true, l: i === 0 }, c.week.name.length > 14 ? 8 : 9), wrap: true });
        merge(top + 1, x, top + 1, x + 2, a ? `✓ zrobione ${dmy(a.session.date).slice(0, 5)}` : c.date ? `plan · ${dmy(c.date).slice(0, 5)}` : 'plan', st(a ? C.kg : C.white, { bold: !!a, size: 8, italic: !a, color: a ? C.black : C.hint, edge: { l: i === 0 } }));
        put(top + 2, x, cell('KG', bl({ l: i === 0 }, 8)));
        put(top + 2, x + 1, cell('REP', bl({}, 8)));
        put(top + 2, x + 2, cell('RPE', bl({}, 8)));
      });
      for (let i = cols.length; i < maxCols; i++) for (let j = 0; j < 3; j++) [top, top + 1, top + 2].forEach((r) => put(r, W0 + i * 3 + j, cell(null, st(undefined, { bare: true }))));
      merge(top, noteCol, top + 2, noteCol, 'UWAGI', dark({ t: true, r: true, l: true }, 10));
      merge(top + 1, 0, top + 2, 0, 'Ćwiczenie', bl({ l: true }));
      merge(top + 1, 1, top + 2, 1, 'Seria', bl({}));
      heights[top] = cols.some((c) => c.week.name.length > 14) || slot.name.length > 22 ? 26 : 20;
      heights[top + 1] = 16;
      heights[top + 2] = 14;
      let r = top + 3;
      const bKey = (x?: { label: string }) => {
        const l = x?.label.split('/')[0] ?? '';
        return /^[A-Z]+\d+$/.test(l) ? l.replace(/\d+$/, '') : null;
      };
      slot.rows.forEach((row, ri) => {
        const lastRow = ri === slot.rows.length - 1;
        // blok (superseria / triseria / obwód): pasek z opisem nad blokiem
        const bk = bKey(row);
        if (bk && (ri === 0 || bKey(slot.rows[ri - 1]) !== bk)) {
          const size = slot.rows.filter((x) => bKey(x) === bk).length;
          const lastIn = [...slot.rows].reverse().find((x) => bKey(x) === bk);
          merge(r, 0, r, noteCol, `${bk} · ${size === 2 ? 'Superseria' : size === 3 ? 'Triseria' : 'Obwód'}: ${size} ${plural(size, 'ćwiczenie', 'ćwiczenia', 'ćwiczeń')} na zmianę${lastIn?.rest ? ` · przerwa po rundzie ${mmss(lastIn.rest)}` : ''}`, st(C.note, { bold: true, size: 9, align: 'left', indent: 1, edge: { l: true, r: true, t: true } }));
          heights[r] = 16;
          r++;
        }
        const r0 = r;
        row.lines.forEach((line, li) => {
          const last = lastRow && li === row.lines.length - 1;
          heights[r] = 18;
          put(r, 1, cell(line.no, st(C.white, { size: 9, edge: { b: last } })));
          cols.forEach((_c, i) => {
            const x = W0 + i * 3;
            const pc = line.cells[from + i];
            const a = acts[i];
            const got = a && !row.cardio ? a.ex.get(row.name)?.get(line.key) : undefined;
            const ed: Edge = { l: i === 0, b: last };
            if (pc === 'none' || (pc == null && !got)) {
              [0, 1, 2].forEach((j) => put(r, x + j, cell('—', st(C.none, { color: C.faint, edge: j === 0 ? ed : { b: last } }))));
              return;
            }
            const v = got ?? (pc as GridCell);
            const done = !!got;
            const miss = !!a && !got && !row.cardio;
            const sty = (fill: string | undefined, j: number) => st(fill, { bold: done, italic: !done, color: done ? C.black : miss ? C.faint : C.hint, edge: j === 0 ? ed : { b: last } });
            if (row.cardio) {
              merge(r, x, r, x + 1, [v.reps, v.load].filter(Boolean).join(' · '), { ...sty(C.kg, 0), size: 8, wrap: true });
            } else {
              put(r, x, cell(kgNum(v.load), sty(C.kg, 0)));
              const rep = numCell(v.reps.replace(/\s*\((Top|B-off|Drop|AMRAP)\)$/, ''));
              // dłuższy zapis („20 s/str.”, „8/7”) — mniejsza czcionka, żeby zmieścił się w kolumnie
              put(r, x + 1, cell(rep, typeof rep === 'string' && rep.length > 4 ? { ...sty(C.white, 1), size: rep.length > 7 ? 6 : 7 } : sty(C.white, 1)));
            }
            put(r, x + 2, cell(numCell(v.rpe), sty(C.white, 2)));
          });
          r++;
        });
        // nazwa ćwiczenia i uwagi na wszystkie serie ćwiczenia
        merge(r0, 0, r - 1, 0, `${row.label && /\d/.test(row.label) ? `${row.label}  ` : ''}${row.name}${row.loadPer ? `\n(kg: ${row.loadPer})` : ''}`, st(C.white, { bold: true, align: 'left', wrap: true, indent: 1, size: 10, edge: { l: true, b: lastRow } }));
        merge(r0, noteCol, r - 1, noteCol, [row.rest && `przerwa ${mmss(row.rest)}`, row.notesVary ? '' : row.notes].filter(Boolean).join(' · '), st(C.white, { align: 'left', wrap: true, size: 9, indent: 1, edge: { r: true, l: true, b: lastRow && !row.notesVary } }));
        // uwagi różne w tygodniach (np. % 1RM) — wiersz pod seriami, każda w kolumnie swojego tygodnia
        if (row.notesVary) {
          const note = (edge: Edge) => st(C.note, { italic: true, size: 8, wrap: true, align: 'left', color: C.hint, edge: { ...edge, b: lastRow } });
          put(r, 0, cell('uwagi', note({ l: true })));
          put(r, 1, cell(null, note({})));
          cols.forEach((_c, i) => merge(r, W0 + i * 3, r, W0 + i * 3 + 2, row.weekNotes[from + i] ?? '', note({ l: i === 0 })));
          for (let i = cols.length; i < maxCols; i++) for (let j = 0; j < 3; j++) put(r, W0 + i * 3 + j, cell(null, note({})));
          put(r, noteCol, cell(null, note({ r: true, l: true })));
          heights[r] = 26;
          r++;
        }
      });
      heights[r] = 12;
      rows.push([]);
    }
  }
  return {
    name: 'Plan',
    rows,
    merges,
    heights,
    widths,
    noGrid: true,
    landscape: true,
    freezeCols: 2,
    rowBreaks: breaks,
    pageFooter: `&L${[plan.name, client?.name].filter(Boolean).join(' · ').replace(/&/g, '&&')}&RStrona &P z &N`,
  };
}

/** Skoroszyt planu: „Plan” (tabela do druku), „Tygodnie” (progresja) i „Do importu” (wczytasz go z powrotem). */
export function planWorkbook(plan: Plan, client?: Pick<Client, 'name'>, sessions: TrainingSession[] = []): XSheet[] {
  const rows = planRows(plan);
  const restCol = rows[0].indexOf('Przerwa');
  // przerwa „90” (sekundy) → „1:30”, żeby w arkuszu było jednolicie m:ss
  const flat = rows.map((r, i) => (i === 0 ? r : r.map((c, ci) => (ci === restCol ? mmss(c) : numOrText(c)))));
  const imp: XCell[][] = flat.map((r, ri) =>
    r.map((c) => cell(c as string | number | null, st(ri === 0 ? C.blue : ri % 2 ? undefined : C.note, { bold: ri === 0, align: 'left', indent: 1 }))),
  );
  return [
    planCompareSheet(plan, client, sessions),
    { name: 'Do importu', rows: imp, header: true, noGrid: true, fitWidth: true, landscape: true, printTitleRows: '$1:$1', pageFooter: '&LArkusz do ponownego wczytania w aplikacji. Nie zmieniaj nagłówków&RStrona &P z &N' },
  ];
}

/* ---------- treningi ---------- */

function setCell(e: SessionExercise, x: SetLog): XSet {
  if (e.cardio) return { kg: null, rep: null, rpe: x.rpe ?? null, text: [x.reps != null ? fmtClock(x.reps) : '', x.dist ? `${String(x.dist).replace('.', ',')} km` : '', x.hr ? `${x.hr} ud/min` : ''].filter(Boolean).join(' · ') };
  let rep: string | number | null = x.reps ?? null;
  if (x.unit === 's' && x.reps != null) rep = `${x.reps} s`;
  else if (x.unit === 'min' && x.reps != null) rep = `${String(x.reps).replace('.', ',')} min`;
  else if (x.complex) rep = x.complex;
  if (x.repsR != null) rep = `${String(rep ?? '').replace(/ s$/, '')}/${x.repsR}${x.unit === 's' ? ' s' : ''}`;
  return { kg: x.load != null ? Math.round(x.load * 100) / 100 : null, rep, rpe: x.rpe ?? null };
}

/** Ćwiczenia zapisanego treningu (seria po serii: KG i REP; rozgrzewka w uwagach). */
export function sessionExRows(s: TrainingSession): ExRow[] {
  return s.exercises
    .filter((e) => e.name.trim())
    .map((e) => {
      const logs = e.setsLog ?? [];
      const t = splitTempo(e.notes);
      const warm = logs.filter((x) => x.warmup);
      const work = logs.filter((x) => !x.warmup);
      const warmText = warm.length ? `Rozgrzewka: ${warm.map((x) => (e.cardio ? setCell(e, x).text : [x.reps, x.load != null ? kgText(x.load) : ''].filter((v) => v != null && v !== '').join(' × '))).join(', ')}` : '';
      const base = { name: e.label && /\d/.test(e.label) ? `${e.label}  ${e.name}` : e.name, notes: [warmText, t.notes].filter(Boolean).join(' · ') };
      const plan = { sets: e.sets ?? '', reps: repsText(e.reps ?? '', e), rpe: e.rpe ?? '', tempo: t.tempo, rest: mmss(e.rest) };
      if (!logs.length) {
        // zapis skrócony („3 × 8 · 60 kg”) — rozpisany na serie
        const n = Math.min(20, Math.max(1, Number(e.sets) || 1));
        return { ...base, plan, sets: Array.from({ length: n }, () => ({ kg: num(e.load), rep: num(e.reps), rpe: num(e.rpe) })), rpe: num(e.rpe) };
      }
      return { ...base, plan: { ...plan, sets: plan.sets || String(work.length) }, sets: work.map((x) => setCell(e, x)), rpe: joinRpe(work.map((x) => x.rpe)) };
    });
}

function sessionInfo(s: TrainingSession, client?: Pick<Client, 'name'>, withTrainer?: boolean): [string, string][] {
  const ton = tonnage(s);
  const run = runTotals(s);
  const load = sessionLoad(s);
  const stats = [
    s.duration ? `czas ${s.duration} min` : '',
    s.srpe != null ? `wysiłek (sRPE) ${s.srpe}/10` : '',
    load != null ? `obciążenie ${load} AU` : '',
    ton ? `tonaż ${Math.round(ton).toLocaleString('pl-PL')} kg` : '',
    run && run.km ? `dystans ${String(Math.round(run.km * 100) / 100).replace('.', ',')} km, tempo ${run.pace}` : '',
  ].filter(Boolean);
  return [
    ['Data', dmy(s.date)],
    ...(client ? ([['Podopieczny', client.name]] as [string, string][]) : []),
    ...(withTrainer != null ? ([['Rodzaj', withTrainer ? 'z trenerem' : 'samodzielnie']] as [string, string][]) : []),
    ...(stats.length ? ([['Podsumowanie', stats.join(' · ')]] as [string, string][]) : []),
    ...(s.pain != null || s.stoppedForPain ? ([['Ból (0–10)', `${s.pain != null ? `${s.pain}` : ''}${s.stoppedForPain ? ' · przerwany z powodu bólu' : ''}`.replace(/^ · /, '')]] as [string, string][]) : []),
    ...(s.notes ? ([['Notatki', s.notes]] as [string, string][]) : []),
  ];
}

/** Skoroszyt jednego treningu: dane treningu i tabela ćwiczeń (seria po serii). */
export function sessionWorkbook(s: TrainingSession, client?: Pick<Client, 'name'>, withTrainer?: boolean): XSheet[] {
  const rows = sessionExRows(s);
  const g = new Grid(seriesCount(rows), rows);
  g.info(sessionInfo(s, client, withTrainer), s.workoutName || 'Trening');
  g.block((s.workoutName || 'Trening').toUpperCase(), dmy(s.date), rows);
  return [g.sheet('Trening', [s.workoutName || 'Trening', dmy(s.date), client?.name].filter(Boolean).join(' · '))];
}

/** Wszystkie treningi klienta: „Treningi” (wiersz na trening) i „Serie” (każdy trening jako tabela seria po serii). */
export function sessionsWorkbook(sessions: TrainingSession[], withTrainer?: (s: TrainingSession) => boolean, client?: Pick<Client, 'name'>): XSheet[] {
  const sorted = [...sessions].sort((a, z) => (a.date + (a.createdAt ?? '')).localeCompare(z.date + (z.createdAt ?? '')));
  const cols: { head: string; get: (s: TrainingSession) => string | number | null; w: number }[] = [
    { head: 'Data', get: (s) => dmy(s.date), w: 11 },
    { head: 'Trening', get: (s) => s.workoutName || 'Trening', w: 26 },
    { head: 'Rodzaj', get: (s) => (withTrainer ? (withTrainer(s) ? 'z trenerem' : 'samodzielnie') : null), w: 13 },
    { head: 'Czas [min]', get: (s) => s.duration ?? null, w: 10 },
    { head: 'sRPE', get: (s) => s.srpe ?? null, w: 7 },
    { head: 'Obciążenie [AU]', get: (s) => sessionLoad(s), w: 14 },
    { head: 'Tonaż [kg]', get: (s) => (tonnage(s) ? Math.round(tonnage(s)) : null), w: 11 },
    { head: 'Dystans [km]', get: (s) => { const r = runTotals(s); return r && r.km ? Math.round(r.km * 100) / 100 : null; }, w: 12 },
    { head: 'Ból [0–10]', get: (s) => s.pain ?? null, w: 10 },
    { head: 'Przerwany', get: (s) => (s.stoppedForPain || s.stopped ? 'tak' : null), w: 10 },
    { head: 'Notatki', get: (s) => s.notes || null, w: 40 },
  ];
  // kolumny puste we wszystkich treningach — pomijamy
  const used = cols.filter((c, i) => i < 2 || sorted.some((s) => { const v = c.get(s); return v != null && v !== ''; }));
  const head = st(C.blue, { bold: true, wrap: true });
  const list: XCell[][] = [
    used.map((c) => cell(c.head, head)),
    ...sorted.map((s, ri) => used.map((c, ci) => cell(c.get(s), st(ri % 2 ? C.note : undefined, { align: ci === 1 || c.head === 'Notatki' ? 'left' : 'center', wrap: c.head === 'Notatki', indent: ci === 1 ? 1 : undefined })))),
  ];
  const span = sorted.length ? `${dmy(sorted[0].date)} – ${dmy(sorted[sorted.length - 1].date)}` : '';
  const who = ['Treningi', client?.name, span].filter(Boolean).join(' · ');
  const blocks = sorted.map((s) => ({ title: `${dmy(s.date)}  ·  ${(s.workoutName || 'Trening').toUpperCase()}`, date: dmy(s.date), rows: sessionExRows(s) })).filter((x) => x.rows.length);
  const all = blocks.flatMap((x) => x.rows);
  const g = new Grid(seriesCount(all), all);
  for (const x of blocks) g.block(x.title, x.date, x.rows);
  return [
    { name: 'Treningi', rows: list, header: true, widths: used.map((c) => c.w), heights: { 0: 28 }, noGrid: true, fitWidth: true, landscape: used.length > 7, printTitleRows: '$1:$1', pageFooter: `&L${who.replace(/&/g, '&&')}&RStrona &P z &N` },
    g.sheet('Serie', who),
  ];
}
