import type { ISODate, Plan, TrainingSession } from '../domain';
import { addDays, weekStart } from './dates';
import { tonnage } from './load';
import { cycleGoal, skipStands, workoutDate } from './plan';
import { workingSets } from './progressMuscles';
import { runTotals } from './running';
import { records } from './strength';

/**
 * Seria tygodni z wykonanym planem + podsumowanie tygodnia (aplikacja podopiecznego, zakładka Postępy i „Dziś”).
 * Tydzień (pon–niedz) jest „zaliczony”, gdy zrobiono co najmniej tyle treningów, ile plan miał w tym tygodniu.
 * Tydzień bez zaplanowanych treningów albo w całości na zgłoszonej nieobecności jest neutralny (nie przerywa serii).
 * Bieżący tydzień nie przerywa serii, dopóki trwa.
 */
export type WeekState = 'ok' | 'miss' | 'skip' | 'live';
export interface WeekCell {
  monday: ISODate;
  planned: number;
  done: number;
  state: WeekState;
}
export interface WeekStreak {
  /** Ostatnie tygodnie (najstarszy pierwszy), do rzędu kropek. */
  cells: WeekCell[];
  /** Bieżąca seria zaliczonych tygodni z rzędu (tygodnie neutralne pomijane, bieżący liczy się, gdy już zaliczony). */
  current: number;
  /** Najdłuższa seria w historii. */
  best: number;
  thisWeek: WeekCell;
}

/** Zaplanowane treningi w tygodniach: z aktywnych planów (bez dodatkowych) oraz każdy z zapisanym treningiem w dowolnym planie. */
function plannedByWeek(plans: Plan[], sessions: TrainingSession[]): Map<ISODate, number> {
  const doneIds = new Set(sessions.map((s) => s.workoutId).filter((x): x is string => !!x));
  const seen = new Set<string>();
  const out = new Map<ISODate, number>();
  for (const p of plans) {
    if (p.template || p.extra) continue;
    p.weeks.forEach((w, wi) => {
      for (const k of w.workouts) {
        if (!k.exercises.some((e) => e.name.trim())) continue;
        if (!p.active && !doneIds.has(k.id)) continue;
        const d = workoutDate(p, wi, k);
        if (!d || seen.has(k.id)) continue;
        // jednostka sprzed startu planu i odpuszczona („Nie dam rady”) nie są zaplanowane w tym tygodniu
        if ((p.startDate && d < p.startDate) || skipStands(p, k, sessions)) continue;
        seen.add(k.id);
        const mon = weekStart(d);
        out.set(mon, (out.get(mon) ?? 0) + 1);
      }
    });
  }
  return out;
}

export function weekStreak(plans: Plan[], sessions: TrainingSession[], today: ISODate, absent?: (monday: ISODate) => boolean, show = 10, /** Ile treningów ma tydzień planu, który podopieczny teraz realizuje (plan po terminie: daty z kalendarza już minęły). */ liveGoal = 0): WeekStreak {
  const planned = plannedByWeek(plans, sessions);
  const doneBy = new Map<ISODate, number>();
  for (const s of sessions) if (s.date && s.date <= today) doneBy.set(weekStart(s.date), (doneBy.get(weekStart(s.date)) ?? 0) + 1);
  const thisMon = weekStart(today);
  const firstMon = [...planned.keys(), ...doneBy.keys()].reduce((a, m) => (m < a ? m : a), thisMon);
  const all: WeekCell[] = [];
  for (let m = firstMon; m <= thisMon; m = addDays(m, 7)) {
    // po pierwszym przejściu planu (plan się powtarza) cel tygodnia = liczba treningów powtarzanego tygodnia planu
    const p = (planned.get(m) ?? 0) || (m === thisMon && liveGoal) || plans.reduce((a, pl) => a + cycleGoal(pl, m), 0);
    const d = doneBy.get(m) ?? 0;
    const state: WeekState = p === 0 || absent?.(m) ? 'skip' : d >= p ? 'ok' : m === thisMon ? 'live' : 'miss';
    all.push({ monday: m, planned: p, done: d, state });
  }
  let run = 0;
  let best = 0;
  for (const c of all) {
    if (c.state === 'ok') best = Math.max(best, ++run);
    else if (c.state === 'miss') run = 0;
  }
  let current = 0;
  for (let i = all.length - 1; i >= 0; i--) {
    const c = all[i];
    if (c.state === 'ok') current++;
    else if (c.state === 'miss') break;
  }
  return { cells: all.slice(-show), current, best, thisWeek: all[all.length - 1] };
}

/* ---------- podsumowanie tygodnia ---------- */

export interface WeekStat {
  monday: ISODate;
  sessions: number;
  minutes: number;
  tonnage: number;
  sets: number;
  km: number;
  records: number;
}
export interface WeekSummary {
  now: WeekStat;
  prev: WeekStat;
  /** Treningi dzień po dniu bieżącego tygodnia (pon–niedz): minuty (0 = brak). */
  days: { date: ISODate; minutes: number; sessions: number }[];
  /** Serie robocze na dzień tygodnia: bieżący i poprzedni (do wykresu słupkowego). */
  setsByDay: { now: number[]; prev: number[] };
}

function statOf(sessions: TrainingSession[], monday: ISODate, recDates: ISODate[]): WeekStat {
  const end = addDays(monday, 6);
  const ss = sessions.filter((s) => s.date >= monday && s.date <= end);
  return {
    monday,
    sessions: ss.length,
    minutes: ss.reduce((a, s) => a + (s.duration ?? 0), 0),
    tonnage: ss.reduce((a, s) => a + tonnage(s), 0),
    sets: ss.reduce((a, s) => a + s.exercises.reduce((b, e) => b + workingSets(e), 0), 0),
    km: ss.reduce((a, s) => a + (runTotals(s, true)?.km ?? 0), 0),
    records: recDates.filter((d) => d >= monday && d <= end).length,
  };
}

export function weekSummary(sessions: TrainingSession[], today: ISODate): WeekSummary {
  const mon = weekStart(today);
  const prevMon = addDays(mon, -7);
  const recDates = records(sessions).map((r) => r.date);
  const dayVals = (monday: ISODate) =>
    Array.from({ length: 7 }, (_, i) => {
      const d = addDays(monday, i);
      return sessions.filter((s) => s.date === d);
    });
  const nowDays = dayVals(mon);
  return {
    now: statOf(sessions, mon, recDates),
    prev: statOf(sessions, prevMon, recDates),
    days: nowDays.map((ss, i) => ({ date: addDays(mon, i), minutes: ss.reduce((a, s) => a + (s.duration ?? 0), 0), sessions: ss.length })),
    setsByDay: {
      now: nowDays.map((ss) => ss.reduce((a, s) => a + s.exercises.reduce((b, e) => b + workingSets(e), 0), 0)),
      prev: dayVals(prevMon).map((ss) => ss.reduce((a, s) => a + s.exercises.reduce((b, e) => b + workingSets(e), 0), 0)),
    },
  };
}
