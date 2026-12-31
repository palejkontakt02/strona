import type { Client, DayLog, ISODate } from '../domain';
import { addDays, weekStart } from './dates';

/*
 * Sen (suwak na ekranie Dziś) i proste cele żywieniowe do odhaczenia. Wpis dnia `DayExtra` leży w `client.dayExtra`
 * (zapisuje podopieczny przez save_day_extra, sekcja 61); kroki zostają w `dayLog` jak dotąd.
 * Proste cele (`client.simpleFood`) włącza trener dla wybranej osoby: zamiast liczenia kalorii kilka rzeczy do odhaczenia.
 */

export interface DayExtra {
  date: ISODate;
  /** Sen ostatniej nocy w minutach. */
  sleepMin?: number;
  /** Proste cele: id celu → ile razy odhaczono (np. szklanki wody, posiłki z białkiem). */
  food?: Record<string, number>;
}

export interface SimpleGoal {
  id: string;
  title: string;
  /** Podpowiedź pod tytułem, np. „porcja wielkości dłoni”. */
  hint?: string;
  /** Ile razy dziennie (1 = jedno odhaczenie, więcej = licznik). */
  target: number;
  /** Jednostka licznika, np. „szklanek”, „posiłki”. */
  unit?: string;
}

export interface SimpleFood {
  on: boolean;
  goals: SimpleGoal[];
}

/** Gotowe cele do wyboru przez trenera. */
export const SIMPLE_PRESETS: SimpleGoal[] = [
  { id: 'bialko', title: 'Białko w każdym posiłku', hint: 'porcja wielkości dłoni', target: 3, unit: 'posiłki' },
  { id: 'woda', title: 'Woda', hint: 'szklanka to około 250 ml', target: 8, unit: 'szklanek' },
  { id: 'warzywa', title: 'Warzywa', hint: 'pół talerza', target: 2, unit: 'posiłki' },
  { id: 'napoje', title: 'Bez słodkich napojów', target: 1 },
];
export const MAX_SIMPLE_GOALS = 6;

export const SLEEP_GOAL_MIN = 450;
export const SLEEP_MIN = 180;
export const SLEEP_MAX = 720;
export const STEPS_MAX = 20000;
export const STEPS_STEP = 500;

/** Porządkuje ustawienie prostych celów (dane z formularza). */
export function cleanSimpleFood(f: SimpleFood | undefined): SimpleFood | undefined {
  if (!f) return undefined;
  const seen = new Set<string>();
  const goals = (f.goals ?? [])
    .filter((g) => g && typeof g.id === 'string' && /^[a-z0-9-]{1,24}$/.test(g.id) && g.title?.trim() && !seen.has(g.id) && !!seen.add(g.id))
    .slice(0, MAX_SIMPLE_GOALS)
    .map((g) => ({ id: g.id, title: g.title.trim().slice(0, 60), ...(g.hint?.trim() ? { hint: g.hint.trim().slice(0, 60) } : {}), target: Math.min(12, Math.max(1, Math.round(g.target) || 1)), ...(g.unit?.trim() ? { unit: g.unit.trim().slice(0, 20) } : {}) }));
  return { on: !!f.on && goals.length > 0, goals };
}

export const simpleGoals = (c: Pick<Client, 'simpleFood'>): SimpleGoal[] => (c.simpleFood?.on ? c.simpleFood.goals : []);
export const extraOn = (list: DayExtra[] | undefined, date: ISODate): DayExtra | undefined => (list ?? []).find((x) => x.date === date);
export const goalCount = (e: DayExtra | undefined, g: SimpleGoal) => Math.min(g.target, Math.max(0, e?.food?.[g.id] ?? 0));
export const goalDone = (e: DayExtra | undefined, g: SimpleGoal) => goalCount(e, g) >= g.target;

/** Ile celów dnia zrobionych. */
export function foodScore(goals: SimpleGoal[], e: DayExtra | undefined): { done: number; total: number } {
  return { done: goals.filter((g) => goalDone(e, g)).length, total: goals.length };
}

/** Wpis dnia po dotknięciu celu: licznik +1 (po dojściu do celu wraca do zera), odhaczenie przełącza się. */
export function tapGoal(e: DayExtra | undefined, date: ISODate, g: SimpleGoal, to?: number): DayExtra {
  const cur = goalCount(e, g);
  const next = to != null ? Math.min(g.target, Math.max(0, to)) : cur >= g.target ? 0 : cur + 1;
  return { ...(e ?? {}), date, food: { ...(e?.food ?? {}), [g.id]: next } };
}

/** Pełne dni z rzędu (wszystkie cele zrobione), licząc od dziś albo od wczoraj, gdy dzisiejszy jeszcze trwa. */
export function foodStreak(goals: SimpleGoal[], list: DayExtra[] | undefined, today: ISODate): number {
  if (!goals.length) return 0;
  const full = (d: ISODate) => goals.every((g) => goalDone(extraOn(list, d), g));
  let n = 0;
  for (let d = full(today) ? today : addDays(today, -1), i = 0; i < 400 && full(d); d = addDays(d, -1), i++) n++;
  return n;
}

/** Tydzień pon–nd: które dni pełne, które przed nami. */
export function foodWeek(goals: SimpleGoal[], list: DayExtra[] | undefined, today: ISODate): { date: ISODate; full: boolean; future: boolean }[] {
  const mon = weekStart(today);
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(mon, i);
    return { date, full: goals.length > 0 && goals.every((g) => goalDone(extraOn(list, date), g)), future: date > today };
  });
}

/** Trener: w ilu procentach dni z ostatnich `days` cel był zrobiony (dni bez żadnego wpisu też się liczą). */
export function goalRate(g: SimpleGoal, list: DayExtra[] | undefined, today: ISODate, days = 28): number {
  let ok = 0;
  for (let i = 0; i < days; i++) if (goalDone(extraOn(list, addDays(today, -i)), g)) ok++;
  return Math.round((ok / days) * 100);
}

/** 405 → „6 h 45 min”, 420 → „7 h”. */
export function fmtSleep(min: number | undefined): string {
  if (min == null) return '';
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return m ? `${h} h ${String(m).padStart(2, '0')} min` : `${h} h`;
}

export const sleepGoal = (c: Pick<Client, 'sleepGoalMin'>) => (c.sleepGoalMin && c.sleepGoalMin >= SLEEP_MIN && c.sleepGoalMin <= SLEEP_MAX ? c.sleepGoalMin : SLEEP_GOAL_MIN);

/** Średnia z dni tygodnia (pon–dziś), w których jest wpis; null bez wpisów. */
export function weekAverages(dayLog: DayLog[] | undefined, extra: DayExtra[] | undefined, today: ISODate): { steps: number | null; sleepMin: number | null } {
  const mon = weekStart(today);
  const steps = (dayLog ?? []).filter((d) => d.date >= mon && d.date <= today && d.steps != null).map((d) => d.steps!);
  const sleep = (extra ?? []).filter((d) => d.date >= mon && d.date <= today && d.sleepMin != null).map((d) => d.sleepMin!);
  const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const s = avg(steps);
  const z = avg(sleep);
  return { steps: s == null ? null : Math.round(s / 100) * 100, sleepMin: z == null ? null : Math.round(z / 5) * 5 };
}
