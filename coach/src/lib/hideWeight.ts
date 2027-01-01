/**
 * 197. „Nie pokazuj mi wagi”: podopieczny dalej się waży i zapisuje wynik, ale masę ciała widzi tylko trener.
 * Zamiast pilnować każdego ekranu osobno, aplikacja podopiecznego dostaje dane bez masy (data/store.tsx MappedStore),
 * więc nie ma jej skąd pokazać: w postępach, raportach, celach, porównaniach ani na „Dziś”.
 * W bazie nic się nie zmienia. Czyste funkcje, testy w hideWeight.test.ts.
 */
import type { Client, ISODate, Measurement, TrainingSession } from '../domain';
import type { Db } from '../data/db';
import { weightHidden } from './athletePrefs';
import { addDays } from './dates';
import type { MonthReport } from './monthReport';
import { fieldChange, liftChange, liftDays, mainLifts } from './progressBase';
import { readiness } from './wellness';

const noKg = (list: Measurement[] | undefined) => list?.map(({ weight: _w, ...m }) => m).filter((m) => Object.keys(m).some((k) => !['id', 'date', 'by', 'hidden', 'note'].includes(k)) || !!m.note);
/** Tekst mówi o masie ciała („Masa −1,2 kg”, „waga 68 kg”), a nie o ciężarze w ćwiczeniu. */
const aboutWeight = (t: string) => /\b(masa|masy|masę|waga|wagi|wagę|ważysz|BMI)(?![a-ząćęłńóśźż])/i.test(t);
/** „Masa −1,2 kg, talia −2 cm” → „Talia −2 cm”; sama masa → null. */
function withoutWeight(t: string): string | null {
  if (!aboutWeight(t)) return t;
  const rest = t.split(/,\s+(?=[^\d])/).filter((p) => !aboutWeight(p));
  const out = rest.join(', ');
  return out ? out.charAt(0).toLocaleUpperCase('pl') + out.slice(1) : null;
}
function cleanReport({ weightDelta: _d, ...r }: MonthReport): MonthReport {
  return {
    ...r,
    picks: r.picks.flatMap((p) => {
      const title = withoutWeight(p.title);
      return title == null ? [] : [{ ...p, title }];
    }),
    plan: r.plan.filter((x) => !aboutWeight(x.label) && !aboutWeight(x.value)),
  };
}

/** Profil bez masy ciała (pomiary, raporty tygodnia i miesiąca, cele). */
export function stripWeight(c: Client): Client {
  return {
    ...c,
    measurements: noKg(c.measurements) ?? [],
    ...(c.selfMeasurements ? { selfMeasurements: noKg(c.selfMeasurements) } : {}),
    ...(c.weeklyReports ? { weeklyReports: c.weeklyReports.map(({ weight: _w, ...r }) => r) } : {}),
    ...(c.monthReports ? { monthReports: c.monthReports.map(cleanReport) } : {}),
    ...(c.goals ? { goals: c.goals.filter((g) => g.kind !== 'weight') } : {}),
  };
}
const cache = new WeakMap<Client, Client>();
/** Dane dla aplikacji podopiecznego: bez masy u osób, które ją ukryły. */
export function hideWeightDb(db: Db): Db {
  if (!db.clients.some(weightHidden)) return db;
  return {
    ...db,
    clients: db.clients.map((c) => {
      if (!weightHidden(c)) return c;
      let s = cache.get(c);
      if (!s) cache.set(c, (s = stripWeight(c)));
      return s;
    }),
  };
}

/* ---------- „Postępy bez kilogramów” ---------- */

export interface NoWeightSummary {
  from: ISODate;
  /** Główna liczba: zmiana obwodu w pasie; null, gdy brakuje dwóch pomiarów. */
  waist: { from: number; to: number; delta: number } | null;
  thigh: { to: number; delta: number } | null;
  lift: { name: string; load: number; reps: number; kg: number } | null;
  mood: { now: number; was: number | null } | null;
}
const r1 = (v: number) => Math.round(v * 10) / 10;
/** Obwody, siła i samopoczucie od `from` do dziś. */
export function noWeightSummary(c: Pick<Client, 'measurements' | 'selfMeasurements' | 'checkins'>, sessions: TrainingSession[], today: ISODate, days = 70): NoWeightSummary {
  const ms = [...c.measurements, ...(c.selfMeasurements ?? [])].filter((m) => !m.hidden && m.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  let from = addDays(today, -days);
  const first = ms.find((m) => m.date >= from && m.waist != null)?.date;
  if (first) from = first;
  const pts = (k: 'waist' | 'thigh') => ms.filter((m) => m[k] != null).map((m) => ({ x: m.date, y: m[k]! }));
  const w = pts('waist').filter((p) => p.x >= from);
  const t = pts('thigh');
  const tc = fieldChange(t, from, today);
  const lifts = mainLifts(sessions, today, 5)
    .map((n) => liftChange(liftDays(sessions, n), n, from, today))
    .filter((x): x is NonNullable<typeof x> => !!x);
  const best = lifts.sort((a, b) => b.pct - a.pct)[0];
  const avg = (a: ISODate, b: ISODate) => {
    const v = c.checkins.filter((x) => x.date >= a && x.date <= b).map((x) => readiness(x)).filter((x): x is number => x != null);
    return v.length ? Math.round(v.reduce((s, x) => s + x, 0) / v.length) : null;
  };
  const now = avg(addDays(today, -13), today);
  return {
    from,
    waist: w.length >= 2 ? { from: w[0].y, to: w[w.length - 1].y, delta: r1(w[w.length - 1].y - w[0].y) } : null,
    thigh: t.length ? { to: t[t.length - 1].y, delta: tc ? r1(tc.delta) : 0 } : null,
    lift: best ? { name: best.name, load: best.endLoad, reps: best.endReps, kg: best.kg } : null,
    mood: now == null ? null : { now, was: avg(from, addDays(from, 13)) },
  };
}
