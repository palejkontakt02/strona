/**
 * Ciało na jednej osi czasu (Postępy → Ciało), tabela „Ty dziś i 3 miesiące temu” (Porównanie)
 * i liczby pod zdjęciami przed / po. Masa: średnia z 7 dni; obwody: średnia z trzech ostatnich pomiarów.
 * Czyste funkcje, testy w bodyTimeline.test.ts.
 */
import type { ISODate, Measurement, TrainingSession } from '../domain';
import { addDays, daysBetween } from './dates';
import { type BodyDir, type DatedGoal, targetFor } from './goals';
import { weightTrend } from './progress';
import { fieldChange, levelAt, liftDays, mainLifts, type Pt } from './progressBase';

export const BODY_FIELDS = [
  ['weight', 'Masa ciała', 'kg'],
  ['waist', 'Talia', 'cm'],
  ['hips', 'Biodra', 'cm'],
  ['chest', 'Klatka', 'cm'],
  ['arm', 'Ramię', 'cm'],
  ['thigh', 'Udo', 'cm'],
] as const;
export type BodyField = (typeof BODY_FIELDS)[number][0];

export interface BodyLane {
  field: BodyField;
  label: string;
  unit: string;
  /** Pojedyncze pomiary (szare kropki). */
  raw: Pt[];
  /** Wygładzona linia. */
  trend: Pt[];
  current: number;
  /** Zmiana w zakresie; null, gdy jeden punkt. */
  delta: number | null;
  target: number | null;
  /** Ile brakuje do celu (zawsze dodatnie); 0 = osiągnięty. */
  toTarget: number | null;
}

const r1 = (v: number) => Math.round(v * 10) / 10;
const okDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);

/** Średnia z trzech ostatnich pomiarów w każdym punkcie (obwody mierzone raz na tydzień, dwa). */
export function smooth3(pts: Pt[]): Pt[] {
  return pts.map((p, i) => {
    const w = pts.slice(Math.max(0, i - 2), i + 1);
    return { x: p.x, y: r1(w.reduce((a, q) => a + q.y, 0) / w.length) };
  });
}

/** Pasy wykresu: pola, które mają co najmniej jeden pomiar do `to`; punkty z zakresu `from`–`to`. */
export function bodyLanes(ms: Measurement[], goals: DatedGoal[] | undefined, from: ISODate, to: ISODate): BodyLane[] {
  const list = ms.filter((m) => okDate(m.date) && m.date <= to && !m.hidden).sort((a, b) => a.date.localeCompare(b.date));
  const out: BodyLane[] = [];
  for (const [field, label, unit] of BODY_FIELDS) {
    const all: Pt[] = list.filter((m) => m[field] != null && Number.isFinite(m[field])).map((m) => ({ x: m.date, y: m[field]! }));
    if (!all.length) continue;
    const trendAll = field === 'weight' ? weightTrend(list).avg : smooth3(all);
    const raw = all.filter((p) => p.x >= from);
    const trend = trendAll.filter((p) => p.x >= from);
    if (!raw.length) continue;
    const current = trendAll[trendAll.length - 1].y;
    const ch = fieldChange(trendAll, from, to);
    const target = targetFor(goals, field);
    out.push({ field, label, unit, raw, trend, current, delta: ch ? ch.delta : null, target, toTarget: target == null ? null : r1(Math.abs(target - current)) < 0.05 ? 0 : r1(Math.abs(target - current)) });
  }
  return out;
}

/* ---------- porównanie: wtedy i dziś ---------- */

export interface CompareRow {
  label: string;
  then: string;
  now: string;
  change: string;
  /** Zmiana w dobrą stronę (zielono), w złą albo obojętna. */
  tone: 'ok' | 'bad' | 'muted';
}

export interface Comparison {
  from: ISODate;
  strength: CompareRow[];
  body: CompareRow[];
  training: CompareRow[];
}

const nf = (v: number, d = 1) => v.toLocaleString('pl-PL', { maximumFractionDigits: d });
const sign = (v: number, unit: string, d = 1) => (Math.abs(v) < 0.05 ? 'bez zmian' : `${v > 0 ? '+' : '−'}${nf(Math.abs(v), d)}${unit ? ` ${unit}` : ''}`);

/** Średnia liczba treningów na tydzień w 4 tygodniach kończących się w `at`. */
export function perWeek(sessions: Pick<TrainingSession, 'date'>[], at: ISODate): number {
  const from = addDays(at, -28);
  return sessions.filter((s) => s.date > from && s.date <= at).length / 4;
}

export function comparison(sessions: TrainingSession[], ms: Measurement[], from: ISODate, to: ISODate, dir: BodyDir): Comparison {
  const upTo = sessions.filter((s) => s.date <= to);
  const strength: CompareRow[] = [];
  for (const name of mainLifts(upTo, to, 5)) {
    const days = liftDays(upTo, name);
    const now = levelAt(days, to);
    const then = levelAt(days, from) ?? (() => {
      const f = days.find((d) => d.date > from && d.date <= addDays(to, -14));
      return f ? { load: f.load, reps: f.reps, e1: f.e1, date: f.date } : null;
    })();
    if (!now || !then) continue;
    const d = now.load - then.load;
    strength.push({ label: name, then: `${nf(then.load, 2)} kg`, now: `${nf(now.load, 2)} kg`, change: sign(d, 'kg', 2), tone: d > 0 ? 'ok' : d < 0 ? 'bad' : 'muted' });
  }
  const list = ms.filter((m) => okDate(m.date) && m.date <= to && !m.hidden).sort((a, b) => a.date.localeCompare(b.date));
  const body: CompareRow[] = [];
  for (const [field, label, unit] of BODY_FIELDS) {
    const pts: Pt[] = field === 'weight' ? weightTrend(list).avg : list.filter((m) => m[field] != null).map((m) => ({ x: m.date, y: m[field]! }));
    const ch = fieldChange(pts, from, to);
    if (!ch) continue;
    // masa i talia: dobra strona wg celu; pozostałe obwody bez oceny
    const good = field === 'weight' || field === 'waist' ? (dir === 'down' ? ch.delta < 0 : dir === 'up' && field === 'weight' ? ch.delta > 0 : null) : null;
    body.push({ label, then: `${nf(ch.start)} ${unit}`, now: `${nf(ch.end)} ${unit}`, change: sign(ch.delta, unit), tone: Math.abs(ch.delta) < 0.05 || good == null ? 'muted' : good ? 'ok' : 'bad' });
  }
  const training: CompareRow[] = [];
  if (upTo.length && daysBetween(from, to) >= 28 && upTo.some((s) => s.date <= from)) {
    const a = perWeek(upTo, from);
    const b = perWeek(upTo, to);
    training.push({ label: 'W tygodniu', then: nf(a), now: nf(b), change: sign(r1(b) - r1(a), ''), tone: r1(b) > r1(a) ? 'ok' : r1(b) < r1(a) ? 'bad' : 'muted' });
  }
  return { from, strength, body, training };
}

/* ---------- zdjęcia przed i po: liczby pod spodem ---------- */

export interface PhotoDelta {
  /** Odstęp między zdjęciami w tygodniach. */
  weeks: number;
  weight: number | null;
  waist: number | null;
}

/** Pomiar najbliższy dacie (najwyżej `tol` dni różnicy). */
function near(pts: Pt[], date: ISODate, tol = 10): number | null {
  let best: Pt | null = null;
  for (const p of pts) if (Math.abs(daysBetween(p.x, date)) <= tol && (!best || Math.abs(daysBetween(p.x, date)) < Math.abs(daysBetween(best.x, date)))) best = p;
  return best ? best.y : null;
}

/** Różnica masy i talii między datami dwóch zdjęć (pomiary najbliższe każdej z dat, do 10 dni). */
export function photoDelta(ms: Measurement[], before: ISODate, after: ISODate): PhotoDelta {
  const list = ms.filter((m) => okDate(m.date) && !m.hidden);
  const pick = (f: 'weight' | 'waist') => {
    const pts = list.filter((m) => m[f] != null).map((m) => ({ x: m.date, y: m[f]! }));
    const a = near(pts, before);
    const b = near(pts, after);
    return a == null || b == null ? null : r1(b - a);
  };
  return { weeks: Math.max(0, Math.round(daysBetween(before, after) / 7)), weight: pick('weight'), waist: pick('waist') };
}
