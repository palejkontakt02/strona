import type { Client, Plan, PlanExercise, PlanWorkout, SessionExercise, SetGroup, TrainingSession } from '../domain';
import { fmtClock, planRunTotals, runTotals } from './running';
import { cardioByName } from './run';
import { monitoringSheet } from './monitoringSheet';
import { exerciseLabels, expandSets, mergeGroups } from './plan';
import { fold, parseDay } from './sheetImport';
import { colName, sheetName, type XCell, type XSheet, type XStyle } from './xlsxWrite';

/**
 * Stały szablon planu Fitowej (do pisania w Excelu / Arkuszach Google i wczytania w aplikacji):
 *
 * - zakładka = jeden dzień treningowy (jednostka), np. „Pon – góra”;
 * - na górze pola: Plan | Podopieczny | Start | Dzień tygodnia | Trening;
 * - wiersz „Tydzień 1 | Tydzień 2 | …” nad grupami kolumn, pod nim nagłówek:
 *   Ozn. | Ćwiczenie | Typ | Przerwa | Uwagi | (Serie | Powt. | % 1RM | Kg | RPE | Uwagi tyg.) × liczba tygodni;
 * - wiersz = ćwiczenie; kolejny wiersz bez nazwy = następna grupa serii tego ćwiczenia (np. back-off po top secie);
 * - Ozn. A1 / A2 — superseria (B1 / B2 / B3 — triseria), A, B, C — pojedyncze ćwiczenia;
 * - puste Serie i Powt. w tygodniu = ćwiczenia nie ma w tym tygodniu.
 */

export const TEMPLATE_FIXED = ['Ozn.', 'Ćwiczenie', 'Typ', 'Przerwa', 'Uwagi'] as const;
export const TEMPLATE_WEEK = ['Serie', 'Powt.', '% 1RM', 'Kg', 'RPE', 'Uwagi tyg.'] as const;
const KEYS = ['Plan', 'Podopieczny', 'Start', 'Dzień tygodnia', 'Trening'] as const;
const DAY_PL = ['', 'pon', 'wt', 'śr', 'czw', 'pt', 'sob', 'niedz'];
const DAY_LONG = ['', 'Poniedziałek', 'Wtorek', 'Środa', 'Czwartek', 'Piątek', 'Sobota', 'Niedziela'];

// ——— wygląd ———
const INK = '000000';
const GRID = 'A6A6A6';
const box = (fill?: string, o: Partial<XStyle> = {}): XStyle => ({ fill, color: INK, align: 'center', valign: 'center', bc: GRID, border: { l: 'thin', r: 'thin', t: 'thin', b: 'thin' }, ...o });
const S = {
  title: { bold: true, size: 14, align: 'left' } as XStyle,
  key: { bold: true, align: 'left', color: '404040' } as XStyle,
  val: box('FFF2CC', { align: 'left', indent: 1 }),
  week: box('404040', { bold: true, color: 'FFFFFF', border: { l: 'medium', r: 'medium', t: 'medium', b: 'thin' } }),
  head: box('9FC5E8', { bold: true, wrap: true }),
  fixed: box(undefined, { align: 'left', indent: 1, wrap: true }),
  ex: box(undefined, { align: 'left', indent: 1, bold: true, wrap: true }),
  cellA: box('FFFFFF'),
  cellB: box('F3F3F3'),
  note: box(undefined, { align: 'left', wrap: true, size: 9 }),
  hint: { italic: true, size: 9, color: '595959', align: 'left', wrap: true } as XStyle,
  // wykonanie: zielonkawe tło, odróżnia „co zrobione” od „co zaplanowane”
  weekDone: box('274E13', { bold: true, color: 'FFFFFF', border: { l: 'medium', r: 'medium', t: 'medium', b: 'thin' } }),
  headDone: box('B6D7A8', { bold: true, wrap: true }),
  done: box('F4FAF1', { align: 'left', wrap: true, size: 9 }),
  doneNum: box('EAF4E4'),
  extraHead: { bold: true, italic: true, align: 'left', color: '274E13' } as XStyle,
  // pasek dnia treningowego (cały plan w jednej zakładce)
  banner: { bold: true, size: 13, color: 'FFFFFF', fill: '000000', align: 'left', valign: 'center', indent: 1 } as XStyle,
  // arkusz aplikacji: wiersz nagłówka ćwiczenia przez całą szerokość, gruba linia nad nim
  exHeadFixed: box('DDEBF7', { align: 'left', indent: 1, wrap: true, border: { l: 'thin', r: 'thin', t: 'medium', b: 'thin' } }),
  exHeadName: box('DDEBF7', { align: 'left', indent: 1, bold: true, size: 11, wrap: true, border: { l: 'thin', r: 'thin', t: 'medium', b: 'thin' } }),
  exHeadLabel: box('DDEBF7', { bold: true, size: 11, border: { l: 'thin', r: 'thin', t: 'medium', b: 'thin' } }),
  exHeadNote: box('DDEBF7', { align: 'left', wrap: true, size: 9, border: { l: 'thin', r: 'thin', t: 'medium', b: 'thin' } }),
  exHeadCell: box('DDEBF7', { size: 9, border: { l: 'thin', r: 'thin', t: 'medium', b: 'thin' } }),
};
const c = (v: string | number | null | undefined, st: XStyle): XCell => ({ v: v === '' ? null : v, st });

const pctOf = (load: string) => load.trim().match(/^(\d+(?:[.,]\d+)?)\s*%$/)?.[1]?.replace('.', ',') ?? '';
const numOr = (v: string): string | number => {
  const t = v.trim();
  return /^-?\d+(?:[.,]\d+)?$/.test(t) ? Number(t.replace(',', '.')) : t;
};
/** „88% 1RM. Uwagi” (zapis importu) → procent osobno, uwagi bez niego. */
function splitPctNote(notes?: string): { pct: string; notes: string } {
  const m = (notes ?? '').match(/^\s*(\d+(?:[.,]\d+)?)\s*%\s*1RM\.?\s*/i);
  return m ? { pct: m[1].replace('.', ','), notes: (notes ?? '').slice(m[0].length).trim() } : { pct: '', notes: (notes ?? '').trim() };
}

/** Fragmenty uwag, które nie są techniką: ciężar i jego dobór, rozpiska serii, progresja, terminy, organizacja. */
const NOT_TECH = /ci[eę][żz]|\bkg\b|zacznij|\bseri[aeięi]|limit|l[żz]ej|ci[eę][żz]ej|przerw|rundzie|odpu[śs]ci|zamiast|[śs]wi[eę]ta|poziom|narastaj|oznaczon|❌|\bmax\b|\brpe\b|\bhantl|tydz|tydzie/i;
const words = (x: string) => new Set(fold(x.replace(/[\d.,–-]+/g, ' ')).split(/\s+/).filter((w) => w.length > 2));

/**
 * Uwagi techniczne ćwiczenia ze wszystkich tygodni, raz: bez ciężarów, rozpiski serii i progresji
 * („ciężar 6–8 kg — zacznij od 6”, „serie 1–2 lżej”), bez powtórzeń tej samej wskazówki innymi słowami.
 */
export function technicalNotes(list: (string | undefined)[]): string {
  const kept: string[] = [];
  for (const n of list) {
    for (const raw of (n ?? '').split(/;\s*|\.\s+|\s*\(|\)\s*|\.$/)) {
      const f = raw.trim().replace(/^[,;:–-]\s*|[,;:]$/g, '').trim();
      if (f.length < 3 || NOT_TECH.test(f)) continue;
      const ws = words(f);
      if (!ws.size) continue;
      const covers = (a: Set<string>, b: Set<string>) => [...b].every((w) => a.has(w));
      const i = kept.findIndex((k) => covers(words(k), ws) || covers(ws, words(k)));
      if (i < 0) kept.push(f);
      else if (f.length > kept[i].length && covers(ws, words(kept[i]))) kept[i] = f;
    }
  }
  return kept.map((x) => x[0].toUpperCase() + x.slice(1)).join('. ');
}

/**
 * Serie kolejnych tygodni w tym samym wierszu arkusza tylko wtedy, gdy mają ten sam typ (wiersz ma jedną kolumnę „Typ”):
 * klucz = typ + numer serii tego typu. Tydzień bez danej serii ma w tym wierszu puste komórki.
 */
function alignGroups(per: SetGroup[][]): (SetGroup | undefined)[][] {
  const keyed = per.map((gs) => {
    const n = new Map<string, number>();
    return gs.map((g) => {
      const i = (n.get(g.type) ?? 0) + 1;
      n.set(g.type, i);
      return [`${g.type}#${i}`, g] as const;
    });
  });
  const order: string[] = [];
  for (const wk of keyed) {
    let at = -1;
    for (const [k] of wk) {
      const i = order.indexOf(k);
      if (i >= 0) at = i;
      else order.splice(++at, 0, k);
    }
  }
  return keyed.map((wk) => order.map((k) => wk.find(([x]) => x === k)?.[1]));
}

interface Unit {
  name: string;
  day?: number;
  /** Jednostka planu w każdym tygodniu (do dopasowania zapisanego treningu). */
  wk: (PlanWorkout | undefined)[];
  /** Ćwiczenia (po nazwie) → tydzień → ćwiczenie w tym tygodniu. */
  ex: { key: string; name: string; label: string; perWeek: (PlanExercise | undefined)[] }[];
}

/** Jednostki planu po nazwie (kolejność z pierwszego tygodnia), ćwiczenia po nazwie w każdym tygodniu. */
function units(plan: Plan): Unit[] {
  const out: Unit[] = [];
  plan.weeks.forEach((w, wi) =>
    w.workouts.forEach((k, ki) => {
      const key = fold(k.name) || `#${ki}`;
      let u = out.find((x) => (fold(x.name) || `#${out.indexOf(x)}`) === key);
      if (!u) {
        u = { name: k.name || `Dzień ${ki + 1}`, wk: [], day: k.day ?? (k.date ? ((new Date(`${k.date}T12:00:00`).getDay() + 6) % 7) + 1 : undefined), ex: [] };
        out.push(u);
      }
      u.wk[wi] ??= k;
      const labels = exerciseLabels(k.exercises);
      k.exercises.forEach((e, ei) => {
        if (!e.name.trim()) return;
        const ek = fold(e.name);
        let row = u!.ex.find((x) => x.key === ek && !x.perWeek[wi]);
        if (!row) {
          row = { key: ek, name: e.name.trim(), label: labels[ei], perWeek: [] };
          u!.ex.push(row);
        }
        row.perWeek[wi] = e;
      });
    }),
  );
  return out;
}

// ——— wykonanie (arkusz prowadzony automatycznie z aplikacji) ———

const num = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',');
const shortDate = (d: string) => `${Number(d.slice(8))}.${Number(d.slice(5, 7))}`;

interface DoneSet {
  reps: string | number;
  kg?: number;
  rpe?: number;
}

/** Serie robocze z zapisu (bez rozgrzewki) — do kolumn wykonania. */
function doneSets(e: SessionExercise | undefined): DoneSet[] {
  return (e?.setsLog ?? [])
    .filter((x) => !x.warmup && x.done !== false && (x.reps != null || x.load != null))
    .map((x) => ({
      reps: x.unit || x.repsR != null ? `${x.reps != null ? num(x.reps) : '?'}${x.repsR != null ? `/${num(x.repsR)}` : ''}${x.unit ? ` ${x.unit}` : ''}` : (x.reps ?? ''),
      ...(x.load != null ? { kg: x.load } : {}),
      ...(x.rpe != null ? { rpe: x.rpe } : {}),
    }));
}

/** Serie robocze jednym tekstem: „50×6 @7 · 55×6 @8”; bez ciężaru „8 @7”, na czas „25 s”. */
export function doneText(e: SessionExercise | undefined): string {
  const sets = (e?.setsLog ?? []).filter((x) => !x.warmup && x.done !== false && (x.reps != null || x.load != null));
  return sets
    .map((x) => {
      const reps = x.reps != null ? `${num(x.reps)}${x.unit ? ` ${x.unit}` : ''}${x.repsR != null ? `/${num(x.repsR)}` : ''}` : '';
      const base = x.load != null ? `${num(x.load)}×${reps || '?'}` : reps;
      return `${base}${x.rpe != null ? ` @${num(x.rpe)}` : ''}`;
    })
    .join(' · ');
}

/** Zapisany trening danej jednostki planu (ostatni, jeśli kilka). */
function sessionOf(plan: Plan, k: PlanWorkout | undefined, sessions: TrainingSession[]): TrainingSession | undefined {
  if (!k) return undefined;
  return sessions.filter((s) => s.planId === plan.id && s.workoutId === k.id).sort((a, b) => b.date.localeCompare(a.date))[0];
}

/**
 * Ćwiczenie z zapisu pasujące do ćwiczenia planu: po nazwie; ćwiczenia bez pary po nazwie (zamiennik, zmieniona nazwa)
 * łączone po kolei — n-te niedopasowane z planu z n-tym niedopasowanym z zapisu.
 */
function sessionEx(s: TrainingSession | undefined, k: PlanWorkout | undefined, name: string): SessionExercise | undefined {
  if (!s) return undefined;
  const byName = s.exercises.find((x) => fold(x.name) === fold(name));
  if (byName || !k) return byName;
  const planNames = new Set(k.exercises.filter((e) => e.name.trim()).map((e) => fold(e.name)));
  const sesNames = new Set(s.exercises.map((x) => fold(x.name)));
  const freePlan = k.exercises.filter((e) => e.name.trim() && !sesNames.has(fold(e.name)));
  const freeSes = s.exercises.filter((x) => !planNames.has(fold(x.name)));
  const i = freePlan.findIndex((e) => fold(e.name) === fold(name));
  return i >= 0 ? freeSes[i] : undefined;
}

/** Arkusz szablonu dla jednej jednostki (albo pusty, gdy `unit` brak). Z `sessions` — kolumna „Wykonano” przy każdym tygodniu. */
/** Wspólna zakładka całego planu: dni treningowe jeden pod drugim (arkusz aplikacji). */
interface PlanTab {
  rows: XCell[][];
  merges: string[];
  heights: Record<number, number>;
  first: boolean;
}

function unitSheet(plan: Plan | null, unit: Unit | null, weeks: string[], client: string, taken: string[], emptyRows = 15, sessions?: TrainingSession[], into?: PlanTab): XSheet {
  const rows: XCell[][] = into?.rows ?? [];
  const merges: string[] = into?.merges ?? [];
  const W0 = TEMPLATE_FIXED.length;
  const withDone = !!sessions && !!plan && !!unit;
  // % 1RM w arkuszu prowadzonym przez aplikację tylko, gdy plan jest rozpisany w procentach
  const usesPct = !!plan?.weeks.some((w) => w.workouts.some((k) => k.exercises.some((e) => /1RM/i.test(e.notes ?? '') || e.groups.some((g) => pctOf(g.load)))));
  type Col = 'sets' | 'reps' | 'pct' | 'kg' | 'rpe' | 'note' | 'dn' | 'dreps' | 'dkg' | 'drpe';
  // arkusz prowadzony przez aplikację: każda seria w osobnym wierszu — kolumna „Seria” to jej numer
  const LABEL: Record<Col, string> = { sets: withDone ? 'Seria' : 'Serie', reps: 'Powt.', pct: '% 1RM', kg: 'Kg', rpe: 'RPE', note: 'Uwagi tyg.', dn: 'Seria', dreps: 'Powt.', dkg: 'Kg', drpe: 'RPE' };
  const WIDTH: Record<Col, number> = { sets: 6, reps: 8, pct: 7, kg: 8, rpe: 6, note: 16, dn: 6, dreps: 7, dkg: 7, drpe: 6 };
  const COLS: Col[] = [...(['sets', 'reps', ...(!withDone || usesPct ? (['pct'] as const) : []), 'kg', 'rpe', ...(withDone ? [] : (['note'] as const))] as Col[]), ...(withDone ? (['dreps', 'dkg', 'drpe'] as Col[]) : [])];
  const isDone = (k: Col) => k.startsWith('d');
  const PW = COLS.length;
  const done = withDone ? unit!.wk.map((k) => sessionOf(plan!, k, sessions!)) : [];
  const last = W0 + weeks.length * PW - 1;
  const name = unit?.name ?? 'Dzień 1';
  const hint = c(
    withDone
      ? 'Arkusz prowadzi aplikacja Fitowa. Cały plan w jednej zakładce: dni treningowe jeden pod drugim, tygodnie w bok. Każda seria ma swój wiersz: niebieskie kolumny to plan tej serii, zielone obok to jej wykonanie (powtórzenia, kg, RPE). Uzupełnia się samo po zapisaniu treningu, wolne zielone pola możesz też wpisać ręcznie. Zmiany planu rób w aplikacji.'
      : 'Wypełniaj żółte pola i tabelę. Wiersz bez nazwy ćwiczenia = kolejne serie ćwiczenia wyżej (np. back-off). Ozn. A1/A2 = superseria. Ciężar: Kg albo % 1RM (albo oba). Nie zmieniaj nazw nagłówków.',
    S.hint,
  );
  if (into) {
    // jedna zakładka na plan: nagłówek planu raz, potem pasek każdego dnia (nazwa i dzień tygodnia)
    if (into.first) {
      rows.push([c(`Plan treningowy — ${plan?.name ?? ''}`, S.title)]);
      for (const [k, v] of [['Plan', plan?.name ?? ''], ['Podopieczny', client], ['Start', plan?.startDate ? plan.startDate.split('-').reverse().join('.') : '']] as const) {
        rows.push([null, c(k, S.key), c(v, S.val), c(null, S.val), c(null, S.val)]);
        merges.push(`C${rows.length}:E${rows.length}`);
      }
      rows.push([hint]);
      merges.push(`A${rows.length}:${colName(Math.min(last, 12))}${rows.length}`);
      into.first = false;
    }
    rows.push([]);
    // dzień tygodnia w pasku, chyba że nazwa treningu już go zawiera („Poniedziałek – góra”)
    const dayTxt = unit?.day && !fold(name).startsWith(fold(DAY_LONG[unit.day])) ? DAY_LONG[unit.day] : '';
    rows.push([c(`■ ${[dayTxt, name].filter(Boolean).join(' · ').toUpperCase()}`, S.banner), ...Array.from({ length: last }, () => c(null, S.banner))]);
    merges.push(`A${rows.length}:${colName(last)}${rows.length}`);
    into.heights[rows.length] = 24;
    for (const [k, v] of [['Trening', name], ['Dzień tygodnia', unit?.day ? DAY_PL[unit.day] : '']] as const) {
      rows.push([null, c(k, S.key), c(v, S.val), c(null, S.val), c(null, S.val)]);
      merges.push(`C${rows.length}:E${rows.length}`);
    }
  } else {
  rows.push([c(`Plan treningowy — ${name}`, S.title)]);
  const vals: Record<(typeof KEYS)[number], string> = {
    Plan: plan?.name ?? '',
    Podopieczny: client,
    Start: plan?.startDate ? plan.startDate.split('-').reverse().join('.') : '',
    'Dzień tygodnia': unit?.day ? DAY_PL[unit.day] : '',
    Trening: name,
  };
  for (const k of KEYS) {
    rows.push([null, c(k, S.key), c(vals[k], S.val), c(null, S.val), c(null, S.val)]);
    merges.push(`C${rows.length}:E${rows.length}`);
  }
  rows.push([hint]);
  merges.push(`A${rows.length}:${colName(Math.min(last, 12))}${rows.length}`);
  }
  rows.push([]);
  // wiersz tygodni
  const wr: XCell[] = TEMPLATE_FIXED.map(() => null);
  weeks.forEach((w, i) => {
    const label = done[i] ? `${w} · ${shortDate(done[i]!.date)} ✓` : w;
    for (let j = 0; j < PW; j++) wr.push(c(j === 0 ? label : null, done[i] ? S.weekDone : S.week));
    merges.push(`${colName(W0 + i * PW)}${rows.length + 1}:${colName(W0 + i * PW + PW - 1)}${rows.length + 1}`);
  });
  rows.push(wr);
  const headRow = rows.length;
  rows.push([...TEMPLATE_FIXED.map((h) => c(h, S.head)), ...weeks.flatMap(() => COLS.map((k) => c(LABEL[k], isDone(k) ? S.headDone : S.head)))]);

  /** Komórki tygodnia: plan (grupa serii) i wykonanie (jedna seria robocza). */
  const weekCells = (g: SetGroup | undefined, e: PlanExercise | undefined, first: boolean, wi: number, d?: DoneSet, dn?: number): XCell[] => {
    const st = wi % 2 ? S.cellB : S.cellA;
    const sp = g && e ? splitPctNote(e.notes) : null;
    const pct = g && sp ? pctOf(g.load) || (first ? sp.pct : '') : '';
    const kg = g && !pctOf(g.load) ? g.load : '';
    const reps = g && e ? (e.perSide && g.reps && !/\/\s*str/i.test(g.reps) ? `${g.reps}/str.` : g.reps) : '';
    const kgCell = kg && e?.loadPer === 'one' ? `${kg.replace('.', ',')}/rękę` : numOr(kg);
    const v: Record<Col, XCell> = {
      sets: c(g ? (withDone ? dn ?? 1 : numOr(g.sets || '1')) : null, st),
      reps: c(g ? numOr(reps) : null, st),
      pct: c(pct ? numOr(pct) : null, st),
      kg: c(g ? kgCell : null, st),
      rpe: c(g ? numOr(g.rpe) : null, st),
      note: c(null, S.note),
      dn: c(null, S.doneNum),
      dreps: c(d ? d.reps : null, S.doneNum),
      dkg: c(d?.kg ?? null, S.doneNum),
      drpe: c(d?.rpe ?? null, S.doneNum),
    };
    return COLS.map((k) => v[k]);
  };

  if (unit) {
    for (const ex of unit.ex) {
      const per = weeks.map((_w, wi) => ex.perWeek[wi]);
      // plan: w arkuszu aplikacji każda seria osobno (3 × 5 → trzy wiersze), w szablonie do pisania — grupy serii
      const groups = alignGroups(per.map((e) => (e ? (withDone ? expandSets(mergeGroups(structuredClone(e.groups))) : mergeGroups(structuredClone(e.groups))) : [])));
      const dsets = weeks.map((_w, wi) => (withDone && done[wi] && per[wi] ? doneSets(sessionEx(done[wi], unit!.wk[wi], ex.name)) : []));
      // wykonanie w wierszu zaplanowanej serii roboczej (rozgrzewka z planu zostaje bez wyniku); nadprogramowe — pod spodem
      const doneAt = groups.map((g, wi) => {
        const work = g.map((x, i) => (!x || x.type === 'Rozgrzewka' ? -1 : i)).filter((i) => i >= 0);
        const at: (DoneSet | undefined)[] = [];
        dsets[wi].forEach((d, j) => (at[j < work.length ? work[j] : g.length + (j - work.length)] = d));
        return at;
      });
      const n = Math.max(1, ...groups.map((g) => g.length), ...doneAt.map((x) => x.length));
      // uwagi stałe: te same we wszystkich tygodniach (bez procentu 1RM) — inaczej w kolumnie tygodnia
      const notes = per.map((e) => (e ? splitPctNote(e.notes).notes : null));
      const present = notes.filter((x): x is string => x != null);
      const same = present.length > 0 && present.every((x) => x === present[0]);
      const first = per.find(Boolean)!;
      if (withDone) {
        // nagłówek ćwiczenia: osobny wiersz (oznaczenie, nazwa, przerwa, uwagi), serie zaczynają się wiersz niżej
        // uwagi: tylko technika, raz dla ćwiczenia (bez ciężarów i rozpiski tygodni)
        const hr: XCell[] = [c(ex.label, S.exHeadLabel), c(ex.name, S.exHeadName), c(null, S.exHeadFixed), c(first.rest ?? '', S.exHeadFixed), c(technicalNotes(per.map((e) => e?.notes)) || null, S.exHeadNote)];
        weeks.forEach((_w, wi) => {
          const cells: XCell[] = COLS.map(() => c(null, S.exHeadCell));
          // zrobiony trening, a ćwiczenia nie ma w zapisie — „—” w wykonaniu
          if (done[wi] && per[wi] && !dsets[wi].length) cells[COLS.indexOf('dreps')] = c('—', S.exHeadCell);
          hr.push(...cells);
        });
        rows.push(hr);
      }
      for (let gi = 0; gi < n; gi++) {
        const type = groups.map((g) => g[gi]?.type).find(Boolean);
        const prevType = gi > 0 ? groups.map((g) => g[gi - 1]?.type).find(Boolean) : undefined;
        const head = gi === 0 && !withDone;
        const r: XCell[] = [
          c(head ? ex.label : null, S.fixed),
          c(head ? ex.name : null, S.ex),
          // typ serii raz, na początku bloku (np. „Rozgrzewka”, „Top set”, „Back-off”)
          // (po rozgrzewce „Robocze” też wpisane — inaczej wczytanie przeniosłoby typ z wiersza wyżej)
          c(type && (withDone ? type !== prevType && (type !== 'Robocze' || !!prevType) : type !== 'Robocze') ? type : null, S.fixed),
          c(head ? (first.rest ?? '') : null, S.fixed),
          c(head && same ? present[0] : null, S.note),
        ];
        weeks.forEach((_w, wi) => {
          const cells = weekCells(groups[wi][gi], per[wi], gi === 0, wi, withDone ? doneAt[wi][gi] : dsets[wi][gi], gi + 1);
          const NI = COLS.indexOf('note');
          if (head && !same && notes[wi] && NI >= 0) cells[NI] = c(notes[wi], S.note);
          r.push(...cells);
        });
        rows.push(r);
      }
    }
  }
  // wolne wiersze na dopisanie ćwiczeń — w tabeli planu, nad „Poza planem” i podsumowaniem (tam import kończy dzień)
  for (let i = 0; i < (unit?.ex.length ? 3 : emptyRows); i++) rows.push([...TEMPLATE_FIXED.map((_h, j) => c(null, j === 1 ? S.ex : S.fixed)), ...weeks.flatMap((_w, wi) => weekCells(undefined, undefined, false, wi))]);
  if (withDone && done.some(Boolean)) {
    // ćwiczenia zrobione w treningu, których nie ma w planie tego dnia (dodane w trakcie) — pod tabelą, tylko wykonanie
    const extra: { key: string; name: string; perWeek: DoneSet[][] }[] = [];
    weeks.forEach((_w, wi) => {
      const sx = done[wi];
      const k = unit!.wk[wi];
      if (!sx || !k) return;
      const used = new Set(k.exercises.filter((e) => e.name.trim()).map((e) => sessionEx(sx, k, e.name)).filter(Boolean));
      for (const se of sx.exercises) {
        if (used.has(se) || !se.name.trim()) continue;
        const ds = doneSets(se);
        if (!ds.length) continue;
        let row = extra.find((x) => x.key === fold(se.name));
        if (!row) extra.push((row = { key: fold(se.name), name: se.name.trim(), perWeek: [] }));
        row.perWeek[wi] = ds;
      }
    });
    if (extra.length) {
      rows.push([null, c('Poza planem (dodane w trakcie treningu)', S.extraHead), null, null, null]);
      for (const ex of extra) {
        const n = Math.max(...weeks.map((_w, wi) => ex.perWeek[wi]?.length ?? 0));
        for (let gi = 0; gi < n; gi++) {
          const row: XCell[] = [null, c(gi === 0 ? ex.name : null, S.ex), c(gi === 0 ? 'poza planem' : null, S.fixed), null, null];
          weeks.forEach((_w, wi) => row.push(...weekCells(undefined, undefined, false, wi, ex.perWeek[wi]?.[gi], gi + 1)));
          rows.push(row);
        }
      }
    }
    // podsumowanie treningu pod tabelą: czas, sRPE, ból, notatka
    const r: XCell[] = [null, c('Podsumowanie treningu', S.ex), null, null, null];
    const rn = rows.length + 1;
    const d0 = COLS.indexOf('dreps');
    weeks.forEach((_w, wi) => {
      const sx = done[wi];
      const cells: XCell[] = COLS.map(() => null);
      if (sx) {
        cells[d0] = c([sx.duration && `${sx.duration} min`, sx.srpe != null && `sRPE ${sx.srpe}`, sx.pain != null && `ból ${sx.pain}`, sx.solo === false ? 'z trenerem' : '', sx.notes].filter(Boolean).join(' · '), S.done);
        merges.push(`${colName(W0 + wi * PW + d0)}${rn}:${colName(W0 + wi * PW + PW - 1)}${rn}`);
      }
      r.push(...cells);
    });
    rows.push(r);
  }
  return {
    name: sheetName(name, taken),
    rows,
    merges,
    widths: [6, 28, 12, 8, withDone ? 42 : 28, ...weeks.flatMap(() => COLS.map((k) => WIDTH[k]))],
    heights: into ? Object.assign(into.heights, { [headRow]: 30 }) : { [headRow]: 30 },
    freezeCols: 2,
    landscape: true,
    fitWidth: true,
    noGrid: true,
  };
}

/** Szablon do pisania planu: z gotowego planu (round-trip) albo pusty (dni × tygodnie). */
export function templateWorkbook(plan: Plan | null, client?: Pick<Client, 'name'>, empty = { days: ['Dzień 1', 'Dzień 2', 'Dzień 3'], weeks: 4 }): XSheet[] {
  const taken: string[] = [];
  const add = (s: XSheet) => {
    taken.push(s.name);
    return s;
  };
  if (plan && plan.weeks.length) {
    const weeks = plan.weeks.map((w) => w.name);
    return units(plan).map((u) => add(unitSheet(plan, u, weeks, client?.name ?? '', taken)));
  }
  const weeks = Array.from({ length: empty.weeks }, (_x, i) => `Tydzień ${i + 1}`);
  return empty.days.map((d) => add(unitSheet(null, { name: d, ex: [], wk: [] }, weeks, client?.name ?? '', taken)));
}

/** Plan biegowy: wszystkie ćwiczenia to cardio. */
export const isRunPlan = (plan: Plan) => {
  const ex = plan.weeks.flatMap((w) => w.workouts.flatMap((k) => k.exercises)).filter((e) => e.name.trim());
  return ex.length > 0 && ex.every((e) => e.cardio ?? cardioByName(e.name));
};

const DAY_SHORT = ['niedz', 'pon', 'wt', 'śr', 'czw', 'pt', 'sob'];

/** Opis odcinków jednostki biegowej: „Rozgrzewka 2 km · 5 × 800 m (2:00 trucht) · Schłodzenie 1 km”. */
function runDesc(k: PlanWorkout): string {
  return k.exercises
    .flatMap((e) =>
      e.groups.map((g) => {
        const n = Number(g.sets || '1') || 1;
        const km = g.load ? (/\d\s*m$/i.test(g.load.trim()) ? g.load.trim() : `${g.load.trim()} km`) : '';
        const what = [km, g.reps && `${g.reps} min`].filter(Boolean).join(' / ') || 'odcinek';
        const head = g.type === 'Rozgrzewka' || g.type === 'Schłodzenie' ? `${g.type} ` : '';
        return `${head}${n > 1 ? `${n} × ` : ''}${what}${g.rest ? ` (przerwa ${g.rest})` : ''}`;
      }),
    )
    .join(' · ');
}

/** Tempo docelowe odcinków roboczych (bez rozgrzewki i schłodzenia). */
function runPace(k: PlanWorkout): string {
  const all = k.exercises.flatMap((e) => e.groups.filter((g) => g.type !== 'Rozgrzewka' && g.type !== 'Schłodzenie').map((g) => g.pace?.trim()).filter(Boolean));
  return [...new Set(all)].join(', ');
}

const RUN_HEAD = ['Tydzień', 'Dzień', 'Data', 'Trening', 'Plan (odcinki)', 'Dystans (km)', 'Tempo cel (/km)', 'Data wyk.', 'km', 'Czas', 'Śr. tempo', 'Śr. tętno', 'RPE', 'Uwagi'] as const;

/** Arkusz planu biegowego: wiersz = jednostka (plan po lewej, wykonanie po prawej). */
function runSheet(plan: Plan, client: string, sessions: TrainingSession[], taken: string[]): XSheet {
  const rows: XCell[][] = [];
  const merges: string[] = [];
  rows.push([c(`Plan biegowy — ${plan.name}`, S.title)]);
  const vals: [string, string][] = [
    ['Plan', plan.name],
    ['Podopieczny', client],
    ['Start', plan.startDate ? plan.startDate.split('-').reverse().join('.') : ''],
  ];
  for (const [k, v] of vals) {
    rows.push([null, c(k, S.key), c(v, S.val), c(null, S.val), c(null, S.val)]);
    merges.push(`C${rows.length}:E${rows.length}`);
  }
  if (plan.notes) {
    rows.push([c(plan.notes, S.hint)]);
    merges.push(`A${rows.length}:N${rows.length}`);
  }
  rows.push([c('Arkusz prowadzi aplikacja Fitowa: plan po lewej, wykonanie (zielone kolumny) uzupełnia się samo po zapisaniu biegu.', S.hint)]);
  merges.push(`A${rows.length}:N${rows.length}`);
  rows.push([]);
  const wr: XCell[] = Array.from({ length: 7 }, (_x, i) => c(i === 0 ? 'PLAN' : null, S.week));
  for (let i = 0; i < 7; i++) wr.push(c(i === 0 ? 'WYKONANIE' : null, S.weekDone));
  rows.push(wr);
  merges.push(`A${rows.length}:G${rows.length}`, `H${rows.length}:N${rows.length}`);
  const headRow = rows.length + 1;
  rows.push(RUN_HEAD.map((h, i) => c(h, i >= 7 ? S.headDone : S.head)));
  const lastNote = new Map<string, string>();
  plan.weeks.forEach((w, wi) => {
    w.workouts.forEach((k, ki) => {
      const st = wi % 2 ? S.cellB : S.cellA;
      const sx = sessionOf(plan, k, sessions);
      const t = sx ? runTotals(sx) : null;
      const hrs = (sx?.exercises ?? []).flatMap((e) => e.setsLog ?? []).map((x) => x.hr).filter((x): x is number => !!x);
      const km = planRunTotals(k.exercises.flatMap((e) => e.groups)).km;
      const dow = k.date ? DAY_SHORT[new Date(`${k.date}T12:00:00`).getDay()] : k.day ? DAY_PL[k.day] : '';
      // uwagi z planu tylko, gdy inne niż w poprzedniej jednostce o tej nazwie (bez powtarzania stałego opisu co tydzień)
      const pn = k.exercises.map((e) => e.notes).filter(Boolean).join(' ');
      const prev = lastNote.get(k.name);
      lastNote.set(k.name, pn);
      const notes = [pn !== prev ? pn : '', sx?.notes].filter(Boolean).join(' · ');
      rows.push([
        c(ki === 0 ? w.name : null, S.ex),
        c(dow, st),
        c(k.date ? shortDate(k.date) : null, st),
        c(k.name, { ...st, align: 'left', wrap: true }),
        c(runDesc(k), { ...st, align: 'left', wrap: true, size: 9 }),
        c(km ? Number(km.toFixed(1)) : null, st),
        c(runPace(k) || null, st),
        c(sx ? shortDate(sx.date) : null, S.done),
        c(t?.km ? Number(t.km.toFixed(2)) : null, S.done),
        c(t?.min ? fmtClock(t.min) : sx?.duration ? `${sx.duration} min` : null, S.done),
        c(t?.pace || null, S.done),
        c(hrs.length ? Math.round(hrs.reduce((a, x) => a + x, 0) / hrs.length) : null, S.done),
        c(sx?.srpe ?? null, S.done),
        c(notes || null, S.done),
      ]);
    });
  });
  return {
    name: sheetName('Bieganie', taken),
    rows,
    merges,
    widths: [16, 7, 7, 24, 40, 9, 14, 9, 7, 9, 9, 9, 6, 36],
    heights: { [headRow]: 30 },
    freezeCols: 4,
    landscape: true,
    fitWidth: true,
    noGrid: true,
  };
}

/**
 * Arkusz Fitowa podopiecznego (prowadzony automatycznie): wzór planu Fitowa z kolumną „Wykonano” przy każdym
 * tygodniu (zakładka = dzień treningowy), a plany biegowe w układzie biegowym (zakładka „Bieganie”).
 */
export function fitowaWorkbook(plans: Plan[], client: Pick<Client, 'name'>, sessions: TrainingSession[], opts: { monitoring?: Client; today?: string } = {}): XSheet[] {
  const taken: string[] = [];
  const out: XSheet[] = [];
  for (const plan of plans.filter((p) => p.weeks.length)) {
    if (isRunPlan(plan)) {
      const sh = runSheet(plan, client.name, sessions, taken);
      taken.push(sh.name);
      out.push({ ...sh, planId: plan.id });
      continue;
    }
    // jeden plan = jedna zakładka: dni treningowe jeden pod drugim
    const weeks = plan.weeks.map((w) => w.name);
    const tab: PlanTab = { rows: [], merges: [], heights: {}, first: true };
    let sh: XSheet | null = null;
    for (const u of units(plan)) sh = unitSheet(plan, u, weeks, client.name, taken, 15, sessions, tab);
    if (!sh) continue;
    const named = { ...sh, name: sheetName(plan.name || 'Plan', taken), planId: plan.id };
    taken.push(named.name);
    out.push(named);
  }
  // zakładka „Monitoring”: obciążenie, ACWR, ból, wellness, e1RM — ze wszystkich treningów podopiecznego
  if (opts.monitoring) {
    const a = monitoringSheet(opts.monitoring, sessions, opts.today, sheetName('Monitoring', taken), 'basic');
    taken.push(a.name);
    out.push(a, monitoringSheet(opts.monitoring, sessions, opts.today, sheetName('Monitoring zaawansowany', taken), 'advanced'));
  }
  return out;
}

// ——— odczyt ———

export interface TemplateRead {
  rows: string[][];
  name?: string;
  start?: string;
  info: string;
  warnings: string[];
}

/**
 * Przerwa zamieniona przez Excel na czas: wpis „2:30” Excel czyta jako 2 h 30 min (ułamek doby 0,104…),
 * a trener miał na myśli 2 min 30 s — godziny → minuty, minuty → sekundy.
 */
function restText(v: string): string {
  const t = v.replace(',', '.');
  if (!/^0?\.\d+$/.test(t)) return v;
  const sec = Math.round(Number(t) * 1440);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

const OUT_HEAD = ['Tydzień', 'Dzień', 'Trening', 'Ćwiczenie', 'Serie', 'Powt.', 'Ciężar', 'RPE', 'Przerwa', 'Uwagi', 'Typ serii'];
const cell = (r: string[] | undefined, i: number) => (i >= 0 && r ? (r[i] ?? '').trim() : '');

/** Arkusze w układzie szablonu → płaska tabela do importu; null — to nie szablon. */
export function readTemplate(sheets: { name: string; rows: string[][] }[]): TemplateRead | null {
  const byWeek = new Map<string, string[][]>();
  const push = (w: string, r: string[]) => (byWeek.get(w) ?? byWeek.set(w, []).get(w)!).push(r);
  const warnings: string[] = [];
  let name: string | undefined;
  let start: string | undefined;
  const used: string[] = [];
  const isHead = (r: string[]) => r.some((x) => fold(x) === 'ozn') && r.some((x) => fold(x) === 'cwiczenie') && r.some((x) => fold(x) === 'serie' || fold(x) === 'seria');
  // sekcje: zakładka = dzień albo (arkusz aplikacji) cały plan w jednej zakładce — kilka tabel jedna pod drugą
  const sections = sheets.flatMap((sh) => sh.rows.map((r, i) => (isHead(r) ? i : -1)).filter((i) => i >= 1).map((hi) => ({ name: sh.name, rows: sh.rows, hi })));
  for (const s of sections) {
    const rows = s.rows;
    const hi = s.hi;
    const head = rows[hi].map(fold);
    const kv = new Map<string, string>();
    // pola nad tabelą: pierwsza niepusta komórka = nazwa pola, następna = wartość
    for (const r of rows.slice(0, hi)) {
      const filled = r.map((x, i) => [x.trim(), i] as const).filter(([x]) => x);
      if (filled.length >= 2) kv.set(fold(filled[0][0]), filled[1][0]);
    }
    const unit = kv.get('trening') || s.name.trim();
    const day = kv.get('dzien tygodnia') ?? '';
    name ||= kv.get('plan') || undefined;
    if (!start && kv.get('start')) {
      const d = parseDay(kv.get('start')!);
      if (d.date) start = d.date;
    }
    const fx = (h: string) => head.indexOf(h);
    const [oI, eI, tI, pI, nI] = [fx('ozn'), fx('cwiczenie'), fx('typ'), fx('przerwa'), fx('uwagi')];
    // grupy tygodni: od każdej kolumny „Serie” do następnej
    const wrow = rows[hi - 1] ?? [];
    // „Serie” = liczba serii w wierszu; „Seria” (arkusz aplikacji) = numer serii, wiersz to jedna seria
    const starts = head.map((h, i) => (h === 'serie' || h === 'seria' ? i : -1)).filter((i) => i >= 0);
    const perSet = head.includes('seria') && !head.includes('serie');
    // pierwsza kolumna „Seria” zaczyna tydzień; następne kolumny tygodnia aż do kolejnego początku
    const weeks = starts.map((st, wi) => {
      const end = starts[wi + 1] ?? head.length;
      const find = (re: RegExp) => {
        for (let i = st; i < end; i++) if (re.test(head[i])) return i;
        return -1;
      };
      // nazwa tygodnia: scalona komórka nad grupą (wartość w pierwszej kolumnie albo na lewo)
      let wn = '';
      for (let i = end - 1; i >= st && !wn; i--) wn = cell(wrow, i);
      // arkusz aplikacji dopisuje do nazwy tygodnia datę zapisanego treningu („Tydzień 1 · 9.11 ✓”) — to nie część nazwy
      wn = wn.replace(/\s*·\s*\d{1,2}\.\d{1,2}\s*✓\s*$/, '');
      return { name: wn || `Tydzień ${wi + 1}`, sets: st, reps: find(/^powt/), pct: find(/1 ?rm|^%$/), kg: find(/^kg$|^ciezar/), rpe: find(/^rpe/), notes: find(/^uwagi/) };
    });
    let cur: { name: string; label: string; type: string; rest: string; notes: string } | null = null;
    let found = 0;
    let lastType = '';
    // ostatni wiersz każdego tygodnia — kolejne identyczne serie łączą się w „3 × 5”
    const prev = new Map<string, string[]>();
    // tygodnie, w których nie było jeszcze serii bieżącego ćwiczenia (pierwsza niesie przerwę i uwagi ćwiczenia)
    const fresh = new Set<string>();
    const weekNote = new Map<string, string>();
    for (const r of rows.slice(hi + 1)) {
      // pasek kolejnego dnia (cały plan w jednej zakładce) albo nagłówek następnej tabeli — koniec tej sekcji
      if ((r[0] ?? '').trim().startsWith('■') || isHead(r) || ['trening', 'dzien tygodnia'].includes(fold(cell(r, 1)))) break;
      const exn = cell(r, eI);
      // pod tabelą planu: wykonane poza planem i podsumowanie (arkusz prowadzony przez aplikację) — to nie plan
      if (/^(poza planem|podsumowanie treningu)/.test(fold(exn))) break;
      if (exn) {
        cur = { name: exn, label: cell(r, oI), type: '', rest: restText(cell(r, pI)), notes: cell(r, nI) };
        lastType = '';
        prev.clear();
        fresh.clear();
        weeks.forEach((w) => fresh.add(w.name));
        // uwagi tygodnia z wiersza nagłówka ćwiczenia (arkusz aplikacji) — do pierwszej serii tego tygodnia
        weekNote.clear();
        weeks.forEach((w) => cell(r, w.notes) && weekNote.set(w.name, cell(r, w.notes)));
      }
      if (!cur) continue;
      // arkusz aplikacji wpisuje typ serii raz, na początku bloku — dotyczy też kolejnych wierszy
      const type = cell(r, tI) || (perSet ? lastType : '');
      lastType = type;
      for (const w of weeks) {
        const sets = perSet ? (cell(r, w.sets) || cell(r, w.reps) ? '1' : '') : cell(r, w.sets);
        const reps = cell(r, w.reps);
        if (!sets && !reps) continue;
        const pctRaw = cell(r, w.pct).replace('%', '').replace(',', '.');
        const pctN = pctRaw && /^\d+(\.\d+)?$/.test(pctRaw) ? Number(pctRaw) : null;
        const pct = pctN == null ? '' : String(Math.round((pctN <= 3 && !cell(r, w.pct).includes('%') ? pctN * 100 : pctN) * 10) / 10);
        const kg = cell(r, w.kg);
        const isFirst = !!exn || fresh.has(w.name);
        const notes = isFirst ? [pct && kg ? `${pct}% 1RM` : '', cur.notes, cell(r, w.notes) || weekNote.get(w.name) || ''].filter(Boolean).join('. ') : cell(r, w.notes);
        const label = /^[A-Z]\d$/.test(cur.label) ? `${cur.label} ` : '';
        const out = [w.name, day, unit, `${label}${cur.name}`, sets || '1', reps, kg || (pct ? `${pct}%` : ''), cell(r, w.rpe), isFirst ? cur.rest : '', notes, type];
        fresh.delete(w.name);
        const p = perSet && !isFirst ? prev.get(w.name) : undefined;
        // ta sama seria co wiersz wyżej (powt., ciężar, RPE, typ, bez uwag) — „+1 seria” zamiast nowej grupy
        if (p && p[5] === out[5] && p[6] === out[6] && p[7] === out[7] && p[10] === out[10] && !out[9]) {
          p[4] = String((Number(p[4]) || 1) + 1);
          continue;
        }
        push(w.name, out);
        prev.set(w.name, out);
        found++;
      }
    }
    if (found) used.push(unit);
    if (found && !day) warnings.push(`„${s.name}”: brak dnia tygodnia. Ustawiony domyślnie, popraw w edytorze.`);
  }
  if (!used.length) return null;
  const rows = [OUT_HEAD, ...[...byWeek.values()].flat()];
  return { rows, name, start, info: `Szablon Fitowej: ${used.length} ${used.length === 1 ? 'dzień treningowy' : used.length < 5 ? 'dni treningowe' : 'dni treningowych'} (${used.map((x) => `„${x}”`).join(', ')}), ${byWeek.size} tyg.`, warnings };
}
