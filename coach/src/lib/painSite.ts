/**
 * Dziennik bólu: wykres jednego miejsca w czasie (karta osoby → Monitoring → Ból). Punkt to poziom bólu w tym miejscu
 * z mapy ciała przy treningu (a gdy to jedyne zgłoszone miejsce, także ból następnego ranka). Trening z oceną bólu,
 * ale bez tego miejsca na mapie, liczy się jako 0. Czyste funkcje, testy w painSite.test.ts.
 */
import type { ISODate, TrainingSession } from '../domain';
import { addDays, weekStart } from './dates';
import { painLabel } from './painMap';

export interface PainSite {
  key: string;
  area: string;
  side?: 'L' | 'P';
  label: string;
  count: number;
}

const keyOf = (area: string, side?: string) => `${area}|${side ?? ''}`;

/** Miejsca zgłaszane w okresie, od najczęstszego. */
export function painSites(sessions: TrainingSession[], from: ISODate, to: ISODate): PainSite[] {
  const by = new Map<string, PainSite>();
  for (const s of sessions) {
    if (s.date < from || s.date > to) continue;
    const seen = new Set<string>();
    for (const p of s.painMap ?? []) {
      if (!p?.area || !(p.level > 0)) continue;
      const k = keyOf(p.area, p.side);
      if (seen.has(k)) continue;
      seen.add(k);
      const r = by.get(k);
      if (r) r.count++;
      else by.set(k, { key: k, area: p.area, side: p.side, label: painLabel(p), count: 1 });
    }
  }
  return [...by.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'pl'));
}

export interface PainSeries {
  pts: { x: ISODate; y: number }[];
  /** Dni treningów w okresie (kreski pod wykresem). */
  trainings: ISODate[];
  /** Treningi przerwane z powodu bólu. */
  stopped: number;
  /** Najwyższy ból w pierwszym i ostatnim tygodniu z wpisem. */
  first: number | null;
  last: number | null;
  /** „spada 3. tydzień”, „rośnie 2. tydzień”, „bez zmian”; null, gdy mniej niż dwa tygodnie z wpisami. */
  trend: { dir: 'down' | 'up' | 'flat'; weeks: number; text: string } | null;
}

export function painSeries(sessions: TrainingSession[], siteKey: string, from: ISODate, to: ISODate): PainSeries {
  const asc = sessions.filter((s) => s.date >= from && s.date <= to).sort((a, b) => a.date.localeCompare(b.date));
  const byDay = new Map<ISODate, number>();
  let stopped = 0;
  for (const s of asc) {
    if (s.stoppedForPain) stopped++;
    const spots = (s.painMap ?? []).filter((p) => p?.area && p.level > 0);
    const here = spots.filter((p) => keyOf(p.area, p.side) === siteKey);
    let level: number | null = null;
    if (here.length) {
      level = Math.max(...here.map((p) => p.level));
      if (spots.length === here.length && s.painNext) level = Math.max(level, s.painNext.level);
    }
    if (level != null) byDay.set(s.date, Math.max(byDay.get(s.date) ?? 0, level));
  }
  const pts = [...byDay.entries()].map(([x, y]) => ({ x, y }));
  // ból ustąpił: po ostatnim zgłoszeniu tego miejsca co najmniej dwa ocenione treningi bez niego dają punkt 0
  // (pojedynczy trening bez zgłoszenia to często po prostu inna jednostka, np. góra zamiast nóg)
  if (pts.length) {
    const lastDay = pts[pts.length - 1].x;
    const clean = asc.filter((s) => s.date > lastDay && s.pain != null);
    if (clean.length >= 2) pts.push({ x: clean[clean.length - 1].date, y: 0 });
  }
  // tygodnie z wpisem: najwyższy ból tygodnia
  const weeks = new Map<ISODate, number>();
  for (const p of pts) weeks.set(weekStart(p.x), Math.max(weeks.get(weekStart(p.x)) ?? 0, p.y));
  const wk = [...weeks.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, v]) => v);
  let trend: PainSeries['trend'] = null;
  if (wk.length >= 2) {
    const dir = (i: number) => Math.sign(wk[i] - wk[i - 1]);
    const d = dir(wk.length - 1);
    let n = 1;
    for (let i = wk.length - 2; i >= 1 && dir(i) === d; i--) n++;
    trend = d === 0 ? { dir: 'flat', weeks: n, text: 'bez zmian' } : { dir: d < 0 ? 'down' : 'up', weeks: n, text: `${d < 0 ? 'spada' : 'rośnie'} ${n}. tydzień` };
  }
  return { pts, trainings: [...new Set(asc.map((s) => s.date))], stopped, first: wk.length ? wk[0] : null, last: wk.length ? wk[wk.length - 1] : null, trend };
}

export const painFrom = (today: ISODate, weeks: number) => addDays(today, -7 * weeks);
