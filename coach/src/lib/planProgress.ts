/**
 * Propozycja progresji wiersz po wierszu: przy każdym ćwiczeniu wynik z ostatniego treningu, powód i propozycja
 * ciężaru oraz powtórzeń na najbliższy tydzień. Ciężary liczy lib/loadSuggest.ts; tu dochodzą ćwiczenia bez ciężaru
 * (masa ciała: +1 powtórzenie) i zapis wybranych wierszy w planie (także po poprawce trenera).
 */
import type { ISODate, Plan, PlanExercise, SessionExercise, SetGroup, TrainingSession } from '../domain';
import { daysBetween } from './dates';
import { applySuggestions, repRange, suggestLoads, type SuggestKind } from './loadSuggest';
import { nextWorkout, planSequence } from './plan';
import { sameExercise } from './planBulk';
import { cardioByName, isTimed } from './run';

export interface ProgressRow {
  key: string;
  exercise: string;
  /** Jednostka, gdy ćwiczenie jest w kilku różnych (dzień ciężki i lekki). */
  workout?: string;
  weekIndex: number;
  kind: SuggestKind;
  /** Wynik z ostatniego treningu: „100 kg × 5, 5, 5, 5”. */
  lastText: string;
  /** Krótko, jak poszło: „wszystko zrobione, RPE 8”. */
  lastNote: string;
  lastDate: ISODate;
  /** Ostatni ciężar roboczy (kg); null — ćwiczenie bez ciężaru. */
  last: number | null;
  /** Proponowany ciężar (kg); null — bez ciężaru. */
  load: number | null;
  /** Ciężar wpisany teraz w planie na ten tydzień. */
  planned: number | null;
  /** Powtórzenia w planie na ten tydzień i proponowane. */
  planReps: string;
  reps: string;
  why: string;
  /** Da się wpisać w plan. */
  applicable: boolean;
  /** Plan już to zakłada — domyślnie bez decyzji. */
  already: boolean;
}

const WORK = (g: SetGroup) => g.type !== 'Rozgrzewka' && g.type !== 'Schłodzenie' && g.type !== 'Przerwa';
const nf = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',');

/** Wynik ćwiczenia jednym wierszem: „100 kg × 5, 5, 4”, „masa ciała × 6, 6, 6”, różne ciężary: „100×5, 97,5×5”. */
export function resultText(e: SessionExercise): string {
  const sets = (e.setsLog ?? []).filter((s) => !s.warmup && s.done !== false && s.reps != null);
  if (!sets.length) {
    const parts = [e.sets && e.reps ? `${e.sets} × ${e.reps}` : e.reps, e.load ? `${String(e.load).replace('.', ',')} kg` : ''].filter(Boolean);
    return parts.join(' · ') || 'bez zapisanych serii';
  }
  const loads = [...new Set(sets.map((s) => s.load ?? 0))];
  if (loads.length === 1) return `${loads[0] > 0 ? `${nf(loads[0])} kg` : 'masa ciała'} × ${sets.map((s) => s.reps).join(', ')}`;
  return sets.map((s) => `${s.load ? nf(s.load) : '0'}×${s.reps}`).join(', ');
}

const maxRpe = (e: SessionExercise) => {
  const v = (e.setsLog ?? []).filter((s) => !s.warmup && s.rpe != null).map((s) => s.rpe!);
  const sum = e.rpe ? parseFloat(String(e.rpe).replace(',', '.')) : NaN;
  return v.length ? Math.max(...v) : Number.isFinite(sum) ? sum : null;
};

const mainReps = (e: PlanExercise) => e.groups.find(WORK)?.reps ?? '';
const strength = (e: PlanExercise) => !!e.name.trim() && !(e.cardio ?? cardioByName(e.name)) && !isTimed(e);

function lastOf(sorted: TrainingSession[], name: string, today: ISODate): { s: TrainingSession; e: SessionExercise } | null {
  for (const s of sorted) {
    if (daysBetween(s.date, today) > 42) break;
    const e = s.exercises.find((x) => x.name === name);
    if (e && ((e.setsLog?.length ?? 0) > 0 || e.reps)) return { s, e };
  }
  return null;
}

/** Wiersze propozycji na najbliższe treningi (każde ćwiczenie w tygodniu, w którym wystąpi najbliżej). Brak historii — null. */
export function progressRows(plan: Plan, sessions: TrainingSession[], today: ISODate): { weekIndex: number; rows: ProgressRow[] } | null {
  const res = suggestLoads(plan, sessions, today);
  const nx = nextWorkout(plan, sessions);
  if (!nx) return null;
  const sorted = [...sessions].sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || ''));
  const rows: ProgressRow[] = [];
  const planEx = (wi: number, name: string, unit?: string) => plan.weeks[wi]?.workouts.filter((k) => !unit || k.name === unit).flatMap((k) => k.exercises).find((e) => e.name === name);
  for (const s of res?.items ?? []) {
    const last = lastOf(sorted, s.exercise, today);
    const pe = planEx(s.weekIndex, s.exercise, s.workout);
    const rpe = last ? maxRpe(last.e) : null;
    const note = s.reason === 'pain' ? 'ból w ostatnich treningach' : s.reason === 'deload' ? 'lżejszy tydzień' : s.kind === 'add' ? 'wszystko zrobione' : s.kind === 'cut' ? 'drugi raz za ciężko' : /zabrakło/i.test(s.why) ? 'zabrakło powtórzeń' : /RPE/.test(s.why) ? 'ciężej niż w planie' : 'w zakresie';
    const planReps = pe ? mainReps(pe) : '';
    rows.push({
      key: s.key,
      exercise: s.exercise,
      workout: s.workout,
      weekIndex: s.weekIndex,
      kind: s.kind,
      lastText: last ? resultText(last.e) : `${nf(s.last)} kg`,
      lastNote: `${note}${rpe != null ? `, RPE ${nf(rpe)}` : ''}`,
      lastDate: s.date,
      last: s.last,
      load: s.next,
      planned: s.planned,
      planReps,
      reps: planReps,
      why: s.why,
      applicable: s.applicable,
      already: s.already,
    });
  }
  // ćwiczenia bez ciężaru (masa ciała): wszystkie serie z górną granicą powtórzeń → jedno powtórzenie więcej
  const seq = planSequence(plan);
  const order = [...seq.slice(nx.index), ...seq.slice(0, nx.index)];
  const seen = new Set(rows.map((r) => r.exercise));
  for (const step of order)
    for (const pe of step.workout.exercises) {
      if (!strength(pe) || seen.has(pe.name) || pe.rule?.kind === 'manual') continue;
      seen.add(pe.name);
      if (pe.groups.filter(WORK).some((g) => g.load.trim())) continue;
      const last = lastOf(sorted, pe.name, today);
      const sets = (last?.e.setsLog ?? []).filter((x) => !x.warmup && x.done !== false && x.reps != null && !x.unit && !x.complex);
      if (!last || !sets.length || sets.some((x) => (x.load ?? 0) > 0)) continue;
      const planReps = mainReps(pe);
      const range = repRange(planReps);
      if (!range) continue;
      const rpe = maxRpe(last.e);
      const all = sets.every((x) => x.reps! >= range[1]);
      const hard = rpe != null && rpe >= 9.5;
      const add = all && !hard;
      const m = planReps.trim().match(/^(\d+)(\s*\/\s*str\.?)?$/i);
      const reps = add && m ? `${Number(m[1]) + 1}${m[2] ?? ''}` : planReps;
      rows.push({
        key: `bw|${pe.name}`,
        exercise: pe.name,
        weekIndex: plan.weeks.indexOf(step.week),
        kind: add && reps !== planReps ? 'add' : 'hold',
        lastText: resultText(last.e),
        lastNote: `${all ? 'wszystko zrobione' : 'zabrakło powtórzeń'}${rpe != null ? `, RPE ${nf(rpe)}` : ''}`,
        lastDate: last.s.date,
        last: null,
        load: null,
        planned: null,
        planReps,
        reps,
        why: add ? `Wszystkie serie po ${range[1]} powt. Czas na jedno więcej.` : all ? 'Powtórzenia zrobione, ale było bardzo ciężko. Jeszcze tydzień na tej liczbie.' : `Jeszcze nie wszystkie serie po ${range[1]} powt. Utrzymaj.`,
        applicable: true,
        already: reps === planReps,
      });
    }
  if (!rows.length) return null;
  return { weekIndex: res?.weekIndex ?? plan.weeks.indexOf(nx.week), rows };
}

/** Zmiana względem ostatniego treningu słownie: „+2,5 kg”, „−5 kg”, „+1 powtórzenie”, „utrzymaj”. */
export function changeText(r: Pick<ProgressRow, 'last' | 'planReps'>, load: number | null, reps: string): string {
  const parts: string[] = [];
  if (r.last != null && load != null && load !== r.last) parts.push(`${load > r.last ? '+' : '−'}${nf(Math.abs(load - r.last))} kg`);
  const a = repRange(r.planReps);
  const b = repRange(reps);
  if (a && b && b[1] !== a[1]) {
    const d = b[1] - a[1];
    parts.push(`${d > 0 ? '+' : '−'}${Math.abs(d)} ${Math.abs(d) === 1 ? 'powtórzenie' : 'powt.'}`);
  } else if (!a !== !b || (!a && reps !== r.planReps)) parts.push('inne powtórzenia');
  return parts.length ? parts.join(', ') : 'utrzymaj';
}

export interface ProgressChoice {
  row: ProgressRow;
  load: number | null;
  reps: string;
}

/** Plan z przyjętymi wierszami: ciężar jak przy sugestiach (rampa zostaje rampą), powtórzenia w seriach roboczych z tą samą liczbą co seria główna. */
export function applyProgress(plan: Plan, weekIndex: number, choices: ProgressChoice[]): Plan {
  const loads = choices.filter((c) => c.load != null && c.row.last != null && c.row.applicable);
  const out = applySuggestions(plan, weekIndex, loads.map((c) => ({ exercise: c.row.exercise, next: c.load!, planned: c.row.planned, last: c.row.last!, weekIndex: c.row.weekIndex, workout: c.row.workout })));
  for (const c of choices) {
    const reps = c.reps.trim();
    if (!reps || reps === c.row.planReps) continue;
    const week = out.weeks[c.row.weekIndex];
    if (!week) continue;
    for (const k of week.workouts) {
      if (c.row.workout && k.name !== c.row.workout) continue;
      for (const e of k.exercises) {
        if (!sameExercise(e.name, c.row.exercise)) continue;
        e.groups = e.groups.map((g) => (WORK(g) && g.reps === c.row.planReps ? { ...g, reps } : g));
      }
    }
  }
  return out;
}
