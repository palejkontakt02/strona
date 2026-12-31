/**
 * „Lżejszy tydzień” (deload) na żądanie, dla każdej osoby: wybrany tydzień planu dostaje −40% serii roboczych,
 * −15% ciężaru albo oba, i znacznik `week.lighter` (etykieta u trenera i podopiecznego, progresja go nie podbija).
 * Pozostałe tygodnie bez zmian. Stały deload przy kopiowaniu tygodnia (−1 seria, −10%) jest w ops.ts (`progressGroup`).
 * Czyste funkcje, testy w lighterWeek.test.ts.
 */
import type { Plan, PlanExercise, SetGroup } from '../domain';
import { daysBetween, weekStart } from './dates';
import { cardioByName, isTimed, loadPerOf } from './run';
import { roundLoad } from './strength';
import { isLighterWeek } from './planCheck';
import { mergeGroups } from './plan';

export type LighterMode = 'sets' | 'load' | 'both';
export const LIGHTER_MODES: [LighterMode, string][] = [
  ['sets', '−40% serii'],
  ['load', '−15% ciężaru'],
  ['both', 'Oba'],
];
export const SETS_KEEP = 0.6;
export const LOAD_KEEP = 0.85;
export const LIGHTER_LABEL = 'Lżejszy tydzień';

const WORK = (g: SetGroup) => g.type !== 'Rozgrzewka' && g.type !== 'Schłodzenie' && g.type !== 'Przerwa';
const nOf = (g: SetGroup) => Math.max(1, parseInt(g.sets || '1', 10) || 1);
const fmt = (v: number) => String(Math.round(v * 10) / 10).replace('.', ',');

/** Mniej serii roboczych: z N zostaje round(N × 0,6), co najmniej 1; ubywa od końca (pierwsza seria główna zostaje). */
export function fewerSets(groups: SetGroup[]): SetGroup[] {
  const total = groups.filter(WORK).reduce((a, g) => a + nOf(g), 0);
  let remove = total - Math.max(1, Math.round(total * SETS_KEEP));
  const out = groups.map((g) => ({ ...g }));
  for (let i = out.length - 1; i >= 0 && remove > 0; i--) {
    const g = out[i];
    if (!WORK(g)) continue;
    const n = nOf(g);
    const take = Math.min(remove, n);
    remove -= take;
    if (take === n) out.splice(i, 1);
    else g.sets = String(n - take);
  }
  return out;
}

/** Ciężar −15%: kg wg sprzętu (sztanga co 2,5 kg, hantle 1 / 2 kg), % 1RM × 0,85 (co 0,5), zakres — oba końce. */
export function lighterLoad(load: string, e: Pick<PlanExercise, 'name' | 'loadPer' | 'cardio' | 'groups' | 'timed'>): string {
  const per = loadPerOf(e);
  const kg = load.match(/^\s*(\d+(?:[.,]\d+)?)\s*(kg)?\s*$/i);
  const rg = load.match(/^\s*(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)\s*(kg)?\s*$/i);
  const pc = load.match(/^\s*(\d+(?:[.,]\d+)?)\s*%\s*$/);
  const one = (s: string) => {
    const v = parseFloat(s.replace(',', '.'));
    const r = roundLoad(v * LOAD_KEEP, e.name, per);
    // mały ciężar (hantelka 2 kg): zaokrąglenie dałoby to samo albo zero — zostaje
    return r > 0 && r < v ? fmt(r) : fmt(v);
  };
  if (kg) return one(kg[1]);
  if (rg) return `${one(rg[1])}–${one(rg[2])}`;
  if (pc) return `${fmt(Math.round(parseFloat(pc[1].replace(',', '.')) * LOAD_KEEP * 2) / 2)}%`;
  return load;
}

/** Ćwiczenie w lżejszym tygodniu. Bieg: tylko mniej odcinków interwału; na czas: tylko mniej serii. */
export function lighterExercise(e: PlanExercise, mode: LighterMode): PlanExercise {
  const cardio = e.cardio ?? cardioByName(e.name);
  let groups = e.groups.map((g) => ({ ...g }));
  if (mode !== 'load') {
    if (cardio) groups = groups.map((g) => (g.type === 'Robocze' && nOf(g) > 1 ? { ...g, sets: String(Math.max(1, Math.round(nOf(g) * SETS_KEEP))) } : g));
    else groups = fewerSets(groups);
  }
  if (mode !== 'sets' && !cardio && !isTimed(e))
    groups = groups.map((g) => {
      if (g.type === 'Rozgrzewka') return g;
      const load = lighterLoad(g.load, e);
      // ciężar dobierany z RPE (puste pole) albo względny („-10%”): lżej = RPE o 1 niżej
      const rpe = parseFloat(String(g.rpe ?? '').replace(',', '.'));
      if (load === g.load && (!g.load.trim() || /^[+-]/.test(g.load.trim())) && rpe > 5) return { ...g, rpe: fmt(Math.max(5, rpe - 1)) };
      return { ...g, load };
    });
  return { ...e, groups };
}

/** Plan z lżejszym tygodniem `wi` (pozostałe tygodnie bez zmian). */
export function lighterWeekPlan(plan: Plan, wi: number, mode: LighterMode, at = new Date().toISOString()): Plan {
  return {
    ...plan,
    updatedAt: at,
    weeks: plan.weeks.map((w, i) => (i !== wi ? w : { ...w, lighter: { mode, at }, workouts: w.workouts.map((k) => ({ ...k, exercises: k.exercises.map((e) => lighterExercise(e, mode)) })) })),
  };
}

/** Krótki zapis serii do podglądu (te same serie razem): „4×8 100 kg + 1×10 80 kg”. */
export function setsText(e: PlanExercise): string {
  const work = mergeGroups(e.groups.filter(WORK).map((g) => ({ ...g })));
  if (!work.length) return '—';
  return work
    .map((g) => {
      const load = g.load.trim() ? (/^\s*[\d.,–-]+\s*$/.test(g.load) ? ` ${g.load.replace('.', ',')} kg` : ` ${g.load}`) : '';
      return `${nOf(g)}×${g.reps || '?'}${load}${g.rpe?.trim() ? ` @${g.rpe.replace('.', ',')}` : ''}`;
    })
    .join(' + ');
}

export interface LighterRow {
  workout: string;
  name: string;
  before: string;
  after: string;
  changed: boolean;
}

/** Podgląd zmian w tygodniu `wi`: ćwiczenie po ćwiczeniu, przed → po. */
export function lighterPreview(plan: Plan, wi: number, mode: LighterMode): LighterRow[] {
  const w = plan.weeks[wi];
  if (!w) return [];
  return w.workouts.flatMap((k) =>
    k.exercises
      .filter((e) => e.name.trim())
      .map((e) => {
        const before = setsText(e);
        const after = setsText(lighterExercise(e, mode));
        return { workout: k.name, name: e.name, before, after, changed: before !== after };
      }),
  );
}

/** Tydzień planu, w który wypada dzień `date` (od poniedziałku tygodnia startu); poza planem albo bez startu — null. */
export function weekIndexAt(plan: Pick<Plan, 'startDate' | 'weeks'>, date: string): number | null {
  if (!plan.startDate || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const i = Math.floor(daysBetween(weekStart(plan.startDate), date) / 7);
  return i >= 0 && i < plan.weeks.length ? i : null;
}

export type WeekPick = 'current' | 'next' | 'date';

/**
 * Wybrany tydzień: bieżący = tydzień następnego treningu (gdy go nie ma — z daty dzisiaj), następny = kolejny,
 * data = tydzień z daty startu. `nextWeek` — indeks tygodnia następnego treningu z planu (nextWorkout) albo null.
 */
export function pickWeek(plan: Plan, pick: WeekPick, today: string, nextWeek: number | null, date?: string): number | null {
  const cur = nextWeek ?? weekIndexAt(plan, today);
  if (pick === 'current') return cur;
  if (pick === 'next') return cur != null && cur + 1 < plan.weeks.length ? cur + 1 : null;
  return weekIndexAt(plan, date ?? '');
}

/** Dlaczego tydzień nie może być lżejszy (null — może). */
export function lighterBlocked(plan: Plan | null | undefined, wi: number | null): string | null {
  if (!plan) return 'brak aktywnego planu';
  if (wi == null || !plan.weeks[wi]) return 'ten tydzień jest poza planem';
  if (isLighterWeek(plan.weeks[wi])) return `${plan.weeks[wi].name} jest już lżejszy`;
  if (!plan.weeks[wi].workouts.some((k) => k.exercises.some((e) => e.name.trim()))) return `${plan.weeks[wi].name} nie ma ćwiczeń`;
  return null;
}
