/**
 * Wspólne klocki ekranów postępu (Postępy podopiecznego, Monitoring i pulpit trenera):
 * serie ćwiczenia dzień po dniu, poziom siły w oknie 4 tygodni, zmiana między dwiema datami, zakresy czasu.
 * Czyste funkcje, testy w progressBase.test.ts.
 */
import type { ISODate, SessionExercise, TrainingSession } from '../domain';
import { addDays } from './dates';
import { num, repsN } from './parse';
import { normName } from './progressMuscles';

export interface LiftSetRow {
  load: number;
  reps: number;
  rpe?: number;
}

export interface LiftDay {
  date: ISODate;
  /** Najcięższa seria dnia (przy remisie więcej powtórzeń). */
  load: number;
  reps: number;
  /** Szacowane maksimum z najlepszej serii dnia (Epley, powtórzenia liczone najwyżej do 12). */
  e1: number;
  sets: LiftSetRow[];
}

/** Szacowane maksimum bez RPE: te same liczby zawsze dają ten sam wynik (do trendów, nie do rekordów). */
export function plainE1(load: number, reps: number): number {
  return reps <= 1 ? load : load * (1 + Math.min(reps, 12) / 30);
}

/** Serie robocze ćwiczenia: z zapisu serii (bez rozgrzewek, niezaliczonych, kompleksów i serii na czas) albo z podsumowania. */
export function workRows(e: SessionExercise): LiftSetRow[] {
  if (e.cardio || e.timed) return [];
  const out: LiftSetRow[] = [];
  if (e.setsLog?.length) {
    for (const s of e.setsLog) {
      if (s.warmup || s.done === false || s.complex || s.unit) continue;
      if (s.load != null && s.load > 0 && s.reps != null && s.reps > 0) out.push({ load: s.load, reps: s.reps, rpe: s.rpe ?? undefined });
    }
    return out;
  }
  const reps = String(e.reps ?? '');
  if (reps.includes('+') || /\d\s*(s|sek|min)\b/i.test(reps)) return out;
  const l = num(e.load);
  const r = repsN(e.reps);
  if (!l || l <= 0 || !r || r <= 0) return out;
  const n = Math.max(1, Math.min(20, repsN(e.sets) ?? 1));
  const rpe = num(e.rpe) ?? undefined;
  for (let i = 0; i < n; i++) out.push({ load: l, reps: r, rpe });
  return out;
}

/** Klucz ćwiczenia: ta sama nazwa mimo wielkości liter i polskich znaków. */
export const liftKey = (name: string) => normName(name);

/** Ćwiczenie dzień po dniu (od najstarszego): najcięższa seria, szacowane maksimum i wszystkie serie robocze. */
export function liftDays(sessions: TrainingSession[], name: string): LiftDay[] {
  const key = liftKey(name);
  const by = new Map<ISODate, LiftSetRow[]>();
  for (const s of sessions) {
    if (!s.date) continue;
    for (const e of s.exercises) {
      if (liftKey(e.name) !== key) continue;
      const rows = workRows(e);
      if (rows.length) by.set(s.date, [...(by.get(s.date) ?? []), ...rows]);
    }
  }
  return [...by.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, sets]) => {
      const top = sets.reduce((a, x) => (x.load > a.load || (x.load === a.load && x.reps > a.reps) ? x : a), sets[0]);
      const e1 = Math.round(Math.max(...sets.map((x) => plainE1(x.load, x.reps))) * 10) / 10;
      return { date, load: top.load, reps: top.reps, e1, sets };
    });
}

export interface LiftInfo {
  name: string;
  /** Dni z zapisanym ciężarem. */
  count: number;
  last: ISODate;
}

/** Ćwiczenia z ciężarem z historii: nazwa (najnowsza pisownia), liczba dni i ostatni dzień. */
export function liftList(sessions: TrainingSession[]): LiftInfo[] {
  const by = new Map<string, { name: string; days: Set<ISODate>; last: ISODate }>();
  for (const s of sessions) {
    if (!s.date) continue;
    for (const e of s.exercises) {
      if (!workRows(e).length) continue;
      const k = liftKey(e.name);
      const r = by.get(k);
      if (!r) by.set(k, { name: e.name.trim(), days: new Set([s.date]), last: s.date });
      else {
        r.days.add(s.date);
        if (s.date >= r.last) {
          r.last = s.date;
          r.name = e.name.trim();
        }
      }
    }
  }
  return [...by.values()].map((r) => ({ name: r.name, count: r.days.size, last: r.last })).sort((a, b) => b.count - a.count || b.last.localeCompare(a.last) || a.name.localeCompare(b.name, 'pl'));
}

/**
 * Główne ćwiczenia: najczęściej robione z ciężarem (co najmniej 3 dni), z treningiem w ostatnich 120 dniach.
 * Najwyżej `n`, od najczęstszego.
 */
export function mainLifts(sessions: TrainingSession[], today: ISODate, n = 5): string[] {
  const from = addDays(today, -120);
  return liftList(sessions.filter((s) => s.date <= today))
    .filter((l) => l.count >= 3 && l.last >= from)
    .slice(0, n)
    .map((l) => l.name);
}

/** Poziom siły w dniu `at`: najlepsze szacowane maksimum z okna `win` dni kończącego się w `at`. */
export function levelAt(days: LiftDay[], at: ISODate, win = 28): { e1: number; load: number; reps: number; date: ISODate } | null {
  const from = addDays(at, -win);
  let best: LiftDay | null = null;
  let top: LiftDay | null = null;
  for (const d of days) {
    if (d.date <= from || d.date > at) continue;
    if (!best || d.e1 > best.e1) best = d;
    if (!top || d.load > top.load || (d.load === top.load && d.reps > top.reps)) top = d;
  }
  return best && top ? { e1: best.e1, load: top.load, reps: top.reps, date: top.date } : null;
}

export interface LiftChange {
  name: string;
  /** Najcięższa seria na początku i na końcu zakresu. */
  startLoad: number;
  startReps: number;
  endLoad: number;
  endReps: number;
  /** Zmiana najcięższej serii w kg. */
  kg: number;
  /** Zmiana szacowanego maksimum (0,05 = +5%). */
  pct: number;
}

/**
 * Zmiana ćwiczenia między `from` a `to`: poziom z 4 tygodni przed każdą z dat. Gdy przed `from` nie było jeszcze
 * tego ćwiczenia, punktem startu jest pierwszy trening w zakresie (o ile jest co najmniej 14 dni przed `to`).
 */
export function liftChange(days: LiftDay[], name: string, from: ISODate, to: ISODate): LiftChange | null {
  const end = levelAt(days, to);
  if (!end) return null;
  let start = levelAt(days, from);
  if (!start) {
    const first = days.find((d) => d.date > from && d.date <= addDays(to, -14));
    if (first) start = { e1: first.e1, load: first.load, reps: first.reps, date: first.date };
  }
  if (!start || start.e1 <= 0) return null;
  return { name, startLoad: start.load, startReps: start.reps, endLoad: end.load, endReps: end.reps, kg: Math.round((end.load - start.load) * 100) / 100, pct: end.e1 / start.e1 - 1 };
}

/* ---------- zakresy czasu ---------- */

export const RANGES = [
  ['4w', '4 tyg.', 28],
  ['8w', '8 tyg.', 56],
  ['3m', '3 mies.', 91],
  ['6m', '6 mies.', 182],
  ['12m', '12 mies.', 365],
  ['1m', '1 mies.', 30],
  ['start', 'od startu', 0],
] as const;
export type RangeKey = (typeof RANGES)[number][0];
export const rangeLabel = (k: RangeKey): string => RANGES.find((r) => r[0] === k)![1];

/** Pierwszy dzień zakresu; „od startu” = dzień pierwszego wpisu (`first`), a bez niego dziś. */
export function rangeFrom(k: RangeKey, today: ISODate, first?: ISODate | null): ISODate {
  if (k === 'start') return first && first < today ? first : today;
  return addDays(today, -RANGES.find((r) => r[0] === k)![2]);
}

/** „8 tygodni”, „3 miesiące”, „od startu” w zdaniu („więcej niż 8 tygodni temu”). */
export function rangeAgo(k: RangeKey): string {
  return { '4w': '4 tygodnie temu', '8w': '8 tygodni temu', '3m': '3 miesiące temu', '6m': 'pół roku temu', '12m': 'rok temu', '1m': 'miesiąc temu', start: 'na starcie' }[k];
}

/* ---------- pomiary: wartość w czasie ---------- */

export interface Pt {
  x: ISODate;
  y: number;
}

export interface FieldChange {
  start: number;
  end: number;
  delta: number;
  startDate: ISODate;
  endDate: ISODate;
}

/**
 * Zmiana wartości między `from` a `to`: start to ostatni punkt sprzed `from` (nie starszy niż 21 dni) albo pierwszy punkt
 * w zakresie; koniec to ostatni punkt do `to`. Null, gdy nie ma dwóch różnych punktów.
 */
export function fieldChange(pts: Pt[], from: ISODate, to: ISODate): FieldChange | null {
  const asc = pts.filter((p) => p.x <= to && Number.isFinite(p.y)).sort((a, b) => a.x.localeCompare(b.x));
  if (asc.length < 2) return null;
  const end = asc[asc.length - 1];
  const before = [...asc].reverse().find((p) => p.x <= from && p.x >= addDays(from, -21));
  const start = before ?? asc.find((p) => p.x > from);
  if (!start || start.x >= end.x) return null;
  const r = (v: number) => Math.round(v * 10) / 10;
  return { start: r(start.y), end: r(end.y), delta: r(end.y - start.y), startDate: start.x, endDate: end.x };
}

/** „+1,5”, „−2”, „0” (minus typograficzny, przecinek dziesiętny, bez zbędnych zer). */
export function signedPl(v: number, digits = 1): string {
  const a = Math.abs(v).toLocaleString('pl-PL', { maximumFractionDigits: digits });
  return v > 0 ? `+${a}` : v < 0 ? `−${a}` : a;
}

export const kgPl = (v: number) => v.toLocaleString('pl-PL', { maximumFractionDigits: 2 });
