/**
 * Kalendarz regularności (aplikacja podopiecznego → Postępy → Regularność) i frekwencja do ekranów postępu.
 * Kwartał dzień po dniu, rok tydzień po tygodniu, seria tygodni (tydzień z co najmniej jednym treningiem;
 * tydzień zgłoszonej nieobecności jej nie przerywa), dzień tygodnia, który wypada najczęściej.
 * Czyste funkcje, testy w regularity.test.ts.
 */
import type { Absence, ISODate, Plan, TrainingSession } from '../domain';
import { isAbsent, weekFullyAbsent } from './absence';
import { addDays, daysBetween, weekStart } from './dates';
import { skipStands, workoutDate } from './plan';
import type { WeekCell } from './weekStreak';

export type DayState = 'done' | 'missed' | 'absent' | 'planned' | 'none' | 'future';

export interface DayCell {
  date: ISODate;
  state: DayState;
}

/** Dni z zaplanowaną jednostką (plany aktywne i takie, z których coś zrobiono): data → id jednostek. */
export function plannedDays(plans: Plan[], sessions: TrainingSession[]): Map<ISODate, string[]> {
  const doneIds = new Set(sessions.map((s) => s.workoutId).filter((x): x is string => !!x));
  const seen = new Set<string>();
  const out = new Map<ISODate, string[]>();
  for (const p of plans) {
    if (p.template || p.extra) continue;
    p.weeks.forEach((w, wi) => {
      for (const k of w.workouts) {
        if (seen.has(k.id) || !k.exercises.some((e) => e.name.trim())) continue;
        if (!p.active && !doneIds.has(k.id)) continue;
        const d = workoutDate(p, wi, k);
        if (!d || (p.startDate && d < p.startDate) || skipStands(p, k, sessions)) continue;
        seen.add(k.id);
        out.set(d, [...(out.get(d) ?? []), k.id]);
      }
    });
  }
  return out;
}

/** Stan jednego dnia: trening, opuszczony termin z planu, zgłoszona nieobecność, termin przed nami albo nic. */
export function dayState(date: ISODate, today: ISODate, trained: Set<ISODate>, planned: Map<ISODate, string[]>, doneIds: Set<string>, absences?: Absence[]): DayState {
  if (trained.has(date)) return 'done';
  if (date > today) return planned.has(date) ? 'planned' : 'future';
  if (isAbsent(absences, date)) return 'absent';
  const ids = planned.get(date);
  if (!ids) return 'none';
  if (date === today) return 'planned';
  // jednostka zrobiona innego dnia nie jest opuszczona
  return ids.every((id) => doneIds.has(id)) ? 'none' : 'missed';
}

export interface QuarterGrid {
  /** Kolumny = tygodnie (od najstarszego), w każdej 7 dni od poniedziałku. */
  weeks: DayCell[][];
  /** Etykiety miesięcy nad kolumnami: indeks kolumny i miesiąc (1–12). */
  months: { col: number; month: number }[];
  from: ISODate;
  to: ISODate;
}

/** Ostatnie `n` tygodni (z bieżącym) dzień po dniu. */
export function quarterGrid(plans: Plan[], sessions: TrainingSession[], today: ISODate, absences?: Absence[], n = 13): QuarterGrid {
  const trained = new Set(sessions.map((s) => s.date));
  const planned = plannedDays(plans, sessions);
  const doneIds = new Set(sessions.map((s) => s.workoutId).filter((x): x is string => !!x));
  const first = addDays(weekStart(today), -7 * (n - 1));
  const weeks: DayCell[][] = [];
  const months: { col: number; month: number }[] = [];
  for (let w = 0; w < n; w++) {
    const mon = addDays(first, w * 7);
    weeks.push(Array.from({ length: 7 }, (_x, i) => {
      const date = addDays(mon, i);
      return { date, state: dayState(date, today, trained, planned, doneIds, absences) };
    }));
    // miesiąc podpisujemy przy pierwszej kolumnie i przy tej, w której wypada pierwszy dzień miesiąca
    const m = Number((w === 0 ? mon : addDays(mon, 6)).slice(5, 7));
    if (!months.length || months[months.length - 1].month !== m) months.push({ col: w, month: m });
  }
  return { weeks, months, from: first, to: addDays(first, n * 7 - 1) };
}

/* ---------- seria tygodni ---------- */

export interface WeekRun {
  /** Seria teraz (tygodnie z co najmniej jednym treningiem; bieżący pusty tydzień jej nie przerywa). */
  current: number;
  /** Poniedziałek pierwszego tygodnia bieżącej serii. */
  currentFrom: ISODate | null;
  longest: number;
  longestFrom: ISODate | null;
  longestTo: ISODate | null;
  /** Tygodnie nieobecności, które seria „przeskoczyła” (do zdania pod kalendarzem). */
  bridged: ISODate[];
}

export function weekRun(sessions: Pick<TrainingSession, 'date'>[], today: ISODate, absences?: Absence[]): WeekRun {
  const weeks = new Set(sessions.filter((s) => s.date && s.date <= today).map((s) => weekStart(s.date)));
  const empty: WeekRun = { current: 0, currentFrom: null, longest: 0, longestFrom: null, longestTo: null, bridged: [] };
  if (!weeks.size) return empty;
  const first = [...weeks].sort()[0];
  const thisMon = weekStart(today);
  let run = 0;
  let runFrom: ISODate | null = null;
  let lastHit: ISODate | null = null;
  let bridged: ISODate[] = [];
  let pending: ISODate[] = [];
  const out = { ...empty };
  for (let w = first; w <= thisMon; w = addDays(w, 7)) {
    if (weeks.has(w)) {
      if (run === 0) {
        runFrom = w;
        bridged = [];
      } else bridged.push(...pending);
      pending = [];
      run++;
      lastHit = w;
      if (run > out.longest) {
        out.longest = run;
        out.longestFrom = runFrom;
        out.longestTo = w;
      }
    } else if (weekFullyAbsent(absences, w) && run > 0) pending.push(w);
    else if (w === thisMon) break; // bieżący tydzień jeszcze trwa
    else {
      run = 0;
      runFrom = null;
      pending = [];
    }
  }
  // seria trwa, gdy ostatni tydzień z treningiem to bieżący albo poprzedni (albo dzielą je tylko nieobecności)
  if (run > 0 && lastHit) {
    out.current = run;
    out.currentFrom = runFrom;
    out.bridged = bridged;
  }
  return out;
}

/* ---------- rok: tydzień po tygodniu ---------- */

export type YearWeekState = 'full' | 'part' | 'none' | 'absent' | 'before';

export interface YearGrid {
  /** 4 wiersze po 13 tygodni, od najstarszego; ostatnia kratka = bieżący tydzień. */
  rows: { monday: ISODate; state: YearWeekState }[][];
  full: number;
  /** Tygodnie, w których był plan albo trening (mianownik „z N”). */
  counted: number;
  /** Tygodnie z planem, bez żadnego treningu i bez zgłoszonej nieobecności. */
  empty: number;
}

/**
 * `cells` — tygodnie z lib/weekStreak (planowane i zrobione). Tydzień: cały plan, część planu, bez treningu,
 * nieobecność; tygodnie sprzed pierwszego wpisu są puste („before”).
 */
export function yearGrid(cells: WeekCell[], today: ISODate, absences?: Absence[], n = 52): YearGrid {
  const by = new Map(cells.map((c) => [c.monday, c]));
  const firstKnown = cells.length ? cells[0].monday : weekStart(today);
  const thisMon = weekStart(today);
  const flat: { monday: ISODate; state: YearWeekState }[] = [];
  let full = 0;
  let counted = 0;
  let empty = 0;
  for (let i = n - 1; i >= 0; i--) {
    const monday = addDays(thisMon, -7 * i);
    const c = by.get(monday);
    let state: YearWeekState;
    if (monday < firstKnown || !c) state = 'before';
    else if (weekFullyAbsent(absences, monday) && c.done === 0) state = 'absent';
    else if (c.planned === 0) state = c.done > 0 ? 'full' : 'before';
    else if (c.done >= c.planned) state = 'full';
    else if (c.done > 0) state = 'part';
    else state = monday === thisMon ? 'before' : 'none';
    if (state === 'full') full++;
    if (state === 'none') empty++;
    if (state === 'full' || state === 'part' || state === 'none') counted++;
    flat.push({ monday, state });
  }
  const per = Math.ceil(n / 4);
  return { rows: [0, 1, 2, 3].map((r) => flat.slice(r * per, (r + 1) * per)), full, counted, empty };
}

/* ---------- frekwencja ---------- */

export interface Attendance {
  done: number;
  planned: number;
  /** 0–1; null, gdy w zakresie nie było nic zaplanowanego. */
  pct: number | null;
}

/**
 * Zrobione z zaplanowanych w tygodniach od `from`: tygodnie bez planu i tygodnie nieobecności pomijane,
 * bieżący tydzień liczy tylko to, co już zrobione (termin jeszcze nie minął). Bez planu w całym zakresie
 * liczymy do `perWeek` (ile dni w tygodniu trenuje, z profilu).
 */
export function attendance(cells: WeekCell[], from: ISODate, today: ISODate, perWeek = 0, done?: Map<ISODate, number>): Attendance {
  const fromMon = weekStart(from);
  let d = 0;
  let p = 0;
  for (const c of cells) {
    if (c.monday < fromMon || c.monday > today) continue;
    if (c.state === 'skip') continue;
    if (c.state === 'live') {
      d += Math.min(c.done, c.planned);
      p += Math.min(c.done, c.planned);
    } else {
      d += Math.min(c.done, c.planned);
      p += c.planned;
    }
  }
  if (p === 0 && perWeek > 0 && done) {
    const thisMon = weekStart(today);
    for (let w = fromMon; w < thisMon; w = addDays(w, 7)) {
      d += Math.min(done.get(w) ?? 0, perWeek);
      p += perWeek;
    }
  }
  return { done: d, planned: p, pct: p > 0 ? d / p : null };
}

const WEEKDAYS = ['poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota', 'niedziela'];
export const weekdayName = (i: number) => WEEKDAYS[i];

/** Dzień tygodnia, w który najczęściej wypadał zaplanowany trening (od `from` do wczoraj); null, gdy nic nie wypadło. */
export function mostMissed(plans: Plan[], sessions: TrainingSession[], from: ISODate, today: ISODate, absences?: Absence[]): { day: number; name: string; count: number } | null {
  const trained = new Set(sessions.map((s) => s.date));
  const planned = plannedDays(plans, sessions);
  const doneIds = new Set(sessions.map((s) => s.workoutId).filter((x): x is string => !!x));
  const cnt = [0, 0, 0, 0, 0, 0, 0];
  for (const date of planned.keys()) {
    if (date < from || date >= today) continue;
    if (dayState(date, today, trained, planned, doneIds, absences) === 'missed') cnt[daysBetween(weekStart(date), date)]++;
  }
  const max = Math.max(...cnt);
  if (max <= 0) return null;
  const day = cnt.indexOf(max);
  return { day, name: WEEKDAYS[day], count: max };
}
