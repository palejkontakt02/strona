/**
 * „Moja droga” (Postępy): rok temu o tej porze, punkty zwrotne od pierwszego treningu do dziś
 * i prognoza na 3 miesiące przy obecnym tempie. Testy w journey.test.ts.
 */
import type { ISODate, Measurement, TrainingSession } from '../domain';
import { plural } from '../format';
import { addDays, daysBetween } from './dates';
import { perWeek } from './bodyTimeline';
import { weightTrend } from './progress';
import { fieldChange, kgPl, levelAt, liftDays, mainLifts, type LiftDay, type Pt } from './progressBase';

const nf = (v: number, d = 1) => v.toLocaleString('pl-PL', { maximumFractionDigits: d });
const monthYear = (iso: ISODate) => new Date(`${iso}T12:00:00`).toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' });
const dayLong = (iso: ISODate) => new Date(`${iso}T12:00:00`).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' });

/** „16 miesięcy razem”, „3 tygodnie razem”. */
export function togetherText(first: ISODate | null, today: ISODate): string {
  if (!first) return 'Początek drogi';
  const days = daysBetween(first, today);
  const months = Math.floor(days / 30.44);
  if (months >= 2) return `${months} ${plural(months, 'miesiąc', 'miesiące', 'miesięcy')} razem`;
  const weeks = Math.max(1, Math.round(days / 7));
  return `${weeks} ${plural(weeks, 'tydzień', 'tygodnie', 'tygodni')} razem`;
}

export interface AgoRow {
  label: string;
  then: string;
  now: string;
}

/**
 * Porównanie z tym samym dniem `daysAgo` dni temu (domyślnie rok; gdy historia jest krótsza, wywołujący
 * podaje jej długość). Wiersze tylko tam, gdzie są dane po obu stronach.
 */
export function agoRows(sessions: TrainingSession[], ms: Measurement[], today: ISODate, then: ISODate): AgoRow[] {
  const out: AgoRow[] = [];
  const upTo = sessions.filter((s) => s.date <= today);
  for (const name of mainLifts(upTo, today, 2)) {
    const d = liftDays(upTo, name);
    const a = levelAt(d, then, 42);
    const b = levelAt(d, today, 42);
    if (a && b) out.push({ label: name, then: `${kgPl(a.load)} kg × ${a.reps}`, now: `${kgPl(b.load)} kg × ${b.reps}` });
  }
  const w = weightTrend(ms.filter((m) => m.date <= today && !m.hidden)).avg;
  const wa = [...w].reverse().find((p) => p.x <= addDays(then, 21) && p.x >= addDays(then, -30));
  if (wa && w.length && w[w.length - 1].x > wa.x) out.push({ label: 'Masa ciała', then: `${nf(wa.y)} kg`, now: `${nf(w[w.length - 1].y)} kg` });
  // „wtedy” przy samym początku historii: pierwsze 4 tygodnie zamiast 4 tygodni sprzed startu (wychodziło 0,3)
  const firstDay = upTo.reduce((m, s) => (s.date < m ? s.date : m), today);
  const thenTo = firstDay > addDays(then, -27) ? addDays(firstDay, 27) : then;
  if (firstDay <= then && thenTo < today) out.push({ label: 'Treningi na tydzień', then: nf(perWeek(upTo, thenTo)), now: nf(perWeek(upTo, today)) });
  return out;
}

export interface Stone {
  date: ISODate;
  /** „8 września 2025”, „marzec 2026”. */
  when: string;
  title: string;
  sub?: string;
  kind: 'start' | 'lift' | 'weight' | 'count' | 'now' | 'future';
}

const ROUND = [40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 180, 200, 220, 250, 300];

/** Okrągłe progi ciężaru przekroczone w historii ćwiczenia: próg i dzień pierwszego przekroczenia. */
export function roundCrossings(days: LiftDay[]): { target: number; date: ISODate }[] {
  if (!days.length) return [];
  const out: { target: number; date: ISODate }[] = [];
  let max = days[0].load;
  for (const d of days.slice(1)) {
    for (const t of ROUND) if (max < t && d.load >= t) out.push({ target: t, date: d.date });
    max = Math.max(max, d.load);
  }
  return out;
}

/** Następny okrągły próg powyżej `load`. */
export const nextRound = (load: number): number | null => ROUND.find((t) => t > load) ?? null;

/** Kamienie na drodze: pierwszy trening, okrągłe ciężary w głównych ćwiczeniach, pełne kilogramy masy, setki treningów; od najstarszego. */
export function stones(sessions: TrainingSession[], ms: Measurement[], today: ISODate, max = 6): Stone[] {
  const upTo = sessions.filter((s) => s.date && s.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  const out: Stone[] = [];
  const names = mainLifts(upTo, today, 3);
  const w = weightTrend(ms.filter((m) => m.date <= today && !m.hidden)).avg;
  if (upTo.length) {
    const first = upTo[0];
    const d0 = names.map((n) => ({ n, d: liftDays(upTo, n)[0] })).find((x) => x.d && x.d.date <= addDays(first.date, 21));
    const bits = [d0 ? `${d0.n.toLocaleLowerCase('pl')} ${kgPl(d0.d.load)} kg × ${d0.d.reps}` : '', w.length && w[0].x <= addDays(first.date, 30) ? `masa ${nf(w[0].y)} kg` : ''].filter(Boolean);
    out.push({ date: first.date, when: dayLong(first.date), title: 'Pierwszy trening', sub: bits.join(' · ') || undefined, kind: 'start' });
  }
  const mid: Stone[] = [];
  for (const n of names) {
    const days = liftDays(upTo, n);
    const cr = roundCrossings(days);
    // z każdego ćwiczenia dwa najwyższe progi (niższe to już historia)
    for (const c of cr.slice(-2)) {
      const ratio = days[0].load > 0 ? c.target / days[0].load : 0;
      mid.push({ date: c.date, when: dayLong(c.date), title: `${n} ${c.target} kg`, sub: ratio >= 1.95 ? 'dwa razy więcej niż na starcie' : ratio >= 1.45 ? 'półtora raza więcej niż na starcie' : undefined, kind: 'lift' });
    }
  }
  // masa: każde pełne 5 kg od startu (w dół albo w górę)
  if (w.length >= 2) {
    const start = w[0].y;
    let hit = 0;
    for (const p of w.slice(1)) {
      const steps = Math.floor(Math.abs(p.y - start) / 5);
      if (steps > hit && Math.abs(p.y - start) >= 5) {
        hit = steps;
        mid.push({ date: p.x, when: monthYear(p.x), title: `${p.y < start ? 'Minus' : 'Plus'} ${steps * 5} kg`, sub: `${nf(p.y)} kg`, kind: 'weight' });
      }
    }
  }
  for (const t of [50, 100, 200, 300, 500]) if (upTo.length >= t) mid.push({ date: upTo[t - 1].date, when: monthYear(upTo[t - 1].date), title: `${t}. trening`, kind: 'count' });
  mid.sort((a, b) => a.date.localeCompare(b.date));
  out.push(...mid.slice(-Math.max(0, max - 2)));
  out.push({ date: today, when: `dziś, ${new Date(`${today}T12:00:00`).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' })}`, title: 'Tu jesteś', kind: 'now' });
  return out;
}

export interface Forecast {
  /** Wartość dziś i za `days` dni przy obecnym tempie. */
  now: number;
  then: number;
  /** Tempo na miesiąc (ze znakiem). */
  perMonth: number;
  date: ISODate;
}

/**
 * Prognoza z tempa z ostatnich 3 miesięcy (co najmniej 4 tygodnie danych). Dla siły tempo z czasem maleje,
 * więc to górna granica. Null, gdy tempo jest zerowe albo brak danych.
 */
export function forecast(pts: Pt[], today: ISODate, days = 91): Forecast | null {
  const ch = fieldChange(pts, addDays(today, -91), today);
  if (!ch) return null;
  const span = daysBetween(ch.startDate, ch.endDate);
  if (span < 28 || ch.delta === 0) return null;
  const perDay = ch.delta / span;
  return { now: ch.end, then: Math.round((ch.end + perDay * days) * 10) / 10, perMonth: Math.round(perDay * 30.44 * 10) / 10, date: addDays(today, days) };
}

/** Punkty do prognozy siły: najlepsza dotąd najcięższa seria (linia nie opada po lżejszym dniu). */
export function liftPts(days: LiftDay[]): Pt[] {
  let max = 0;
  return days.map((d) => {
    max = Math.max(max, d.load);
    return { x: d.date, y: max };
  });
}

/** Kiedy przy tym tempie wypada wartość `target`; null, gdy tempo idzie w drugą stronę. */
export function whenReached(f: Forecast, target: number, today: ISODate): ISODate | null {
  const left = target - f.now;
  if (left === 0) return today;
  if (f.perMonth === 0 || Math.sign(left) !== Math.sign(f.perMonth)) return null;
  const days = Math.round((left / f.perMonth) * 30.44);
  return days > 730 ? null : addDays(today, days);
}
