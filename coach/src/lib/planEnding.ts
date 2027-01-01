import { isStopped } from './sessionMarks';
/**
 * Kończący się plan: ostrzeżenie 7 dni przed końcem i trzy drogi do wyboru. Czyste funkcje, zwracają nowy plan.
 */
import type { ISODate, Plan, PlanExercise, SetGroup, TrainingSession } from '../domain';
import { uid } from '../format';
import { addDays, daysBetween, weekStart } from './dates';
import { planStatus } from './plan';
import { nextBlock, planEnd } from './planShift';
import { cardioByName, isTimed, loadPerOf } from './run';
import { stepLoad } from './strength';
import { weekIndexAt } from './lighterWeek';

export interface EndingInfo {
  endDate: ISODate;
  /** Ile dni zostało do końca (0 = kończy się dziś). */
  daysLeft: number;
  /** Bieżący tydzień planu (1…N) i liczba tygodni. */
  week: number;
  weeks: number;
  /** Zrobione treningi tego planu i liczba jednostek. */
  done: number;
  total: number;
}

export const ENDING_DAYS = 7;

/** Aktywny plan główny, który kończy się w ciągu 7 dni (jeszcze trwa); inaczej null. */
export function planEnding(plan: Plan | null | undefined, sessions: TrainingSession[], today: ISODate): EndingInfo | null {
  if (!plan || !plan.active || plan.extra || plan.template || !plan.weeks.length) return null;
  const st = planStatus(plan, today);
  if (!st.endDate || st.ended) return null;
  const daysLeft = daysBetween(today, st.endDate);
  if (daysLeft > ENDING_DAYS) return null;
  const ids = new Set(plan.weeks.flatMap((w) => w.workouts.map((k) => k.id)));
  const done = new Set(sessions.filter((s) => s.planId === plan.id && s.workoutId && ids.has(s.workoutId) && !isStopped(s)).map((s) => s.workoutId));
  return { endDate: st.endDate, daysLeft, week: (weekIndexAt(plan, today) ?? plan.weeks.length - 1) + 1, weeks: plan.weeks.length, done: done.size, total: ids.size };
}

/** „Przedłuż o tydzień”: kopia ostatniego tygodnia dopisana na końcu (ten sam układ, daty o 7 dni później). */
export function extendWeek(plan: Plan): Plan {
  const last = plan.weeks[plan.weeks.length - 1];
  if (!last) return plan;
  const m = last.name.match(/^(\D*?)(\d+)(\D*)$/);
  const name = m ? `${m[1]}${Number(m[2]) + 1}${m[3]}` : `${last.name} (powtórka)`;
  const copy = structuredClone(last);
  return {
    ...plan,
    updatedAt: new Date().toISOString(),
    weeks: [
      ...plan.weeks,
      {
        ...copy,
        id: uid(),
        name: plan.weeks.some((w) => w.name === name) ? `Tydzień ${plan.weeks.length + 1}` : name,
        workouts: copy.workouts.map((k) => ({ ...k, id: uid(), date: k.date ? addDays(k.date, 7) : undefined, assignedAt: undefined, skipped: undefined, unskipped: undefined, redoFrom: undefined, moved: undefined, exercises: k.exercises.map((e) => ({ ...e, id: uid() })) })),
      },
    ],
  };
}

/** Nowy koniec planu po przedłużeniu o tydzień. */
export const extendedEnd = (plan: Plan): ISODate | undefined => planEnd(extendWeek(plan));

export interface CycleProgress {
  /** Jeden realny krok ciężaru w górę (sztanga 2,5 kg, hantle 1–2 kg). */
  load: boolean;
  /** Jedno powtórzenie więcej w seriach roboczych. */
  rep: boolean;
}

const ABS = /^\s*\d+(?:[.,]\d+)?\s*(kg)?\s*$/i;
const fmt = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',');

function progressed(e: PlanExercise, p: CycleProgress): SetGroup[] {
  if ((e.cardio ?? cardioByName(e.name)) || isTimed(e)) return e.groups;
  const per = loadPerOf(e);
  return e.groups.map((g) => {
    if (g.type === 'Rozgrzewka' || g.type === 'Schłodzenie' || g.type === 'Przerwa') return g;
    const out = { ...g };
    if (p.load && ABS.test(g.load)) out.load = fmt(stepLoad(parseFloat(g.load.replace(',', '.')), e.name, per, 1));
    if (p.rep) {
      const m = g.reps.trim().match(/^(\d+)(\s*\/\s*str\.?)?$/i);
      const r = g.reps.trim().match(/^(\d+)\s*[–-]\s*(\d+)(\s*\/\s*str\.?)?$/i);
      if (m) out.reps = `${Number(m[1]) + 1}${m[2] ?? ''}`;
      else if (r) out.reps = `${Number(r[1]) + 1}–${Number(r[2]) + 1}${r[3] ?? ''}`;
    }
    return out;
  });
}

/**
 * „Powtórz cykl z progresją”: kolejny blok (te same tygodnie od poniedziałku po końcu planu) z ciężarem o krok wyżej
 * i/lub jednym powtórzeniem więcej. Lżejszy tydzień zostaje lżejszy (też dostaje krok, bo liczy się od nowej bazy).
 */
export function repeatCycle(plan: Plan, p: CycleProgress, today: ISODate): Plan {
  const b = nextBlock(plan, today);
  return { ...b, weeks: b.weeks.map((w) => ({ ...w, workouts: w.workouts.map((k) => ({ ...k, exercises: k.exercises.map((e) => ({ ...e, groups: progressed(e, p) })) })) })) };
}

/** Pierwszy dzień kolejnego cyklu: poniedziałek po końcu planu. */
export const nextCycleStart = (plan: Plan): ISODate | undefined => {
  const end = planEnd(plan);
  return end ? addDays(weekStart(end), 7) : undefined;
};
