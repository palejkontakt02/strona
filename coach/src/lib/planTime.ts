/**
 * „Ile potrwa ten trening” w edytorze planu: ten sam wzór co na ekranie Dziś (athlete/estimate.ts), rozbity na
 * ćwiczenia i poprawiony o to, ile podobne treningi naprawdę zajmowały tej osobie.
 */
import { exerciseSec } from '../athlete/estimate';
import type { Appointment, Plan, PlanExercise, PlanWorkout, RunProfile, TrainingSession } from '../domain';
import { usualSlot } from './apptSuggest';
import { parseRest, repsN } from './parse';
import { groupsText } from './planMerge';

const MIN_REAL = 15;
const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor((v.length - 1) / 2)];
const named = (k: Pick<PlanWorkout, 'exercises'>) => k.exercises.filter((e) => e.name.trim());
const formulaMin = (k: Pick<PlanWorkout, 'exercises'>, run?: RunProfile) => named(k).reduce((a, e) => a + exerciseSec(e, run).total, 0) / 60;

/**
 * Ile razy dłużej (albo krócej) niż wzór trwają zapisane treningi: najpierw ta sama jednostka, bez niej ostatnie
 * treningi z planów tej osoby. Bez zapisów 1. Zakres 0,6 do 1,6, żeby jeden dziwny zapis nie zepsuł szacunku.
 */
export function timeFactor(k: Pick<PlanWorkout, 'id' | 'name'>, sessions: TrainingSession[], plans: Pick<Plan, 'id' | 'weeks'>[], run?: RunProfile): { factor: number; from: number } {
  const units = new Map(plans.flatMap((p) => p.weeks.flatMap((w) => w.workouts.map((x) => [`${p.id}|${x.id}`, x] as const))));
  const rows = sessions
    .filter((s) => (s.duration ?? 0) >= MIN_REAL && !s.stoppedForPain && s.planId && s.workoutId)
    .sort((a, b) => b.date.localeCompare(a.date))
    .flatMap((s) => {
      const u = units.get(`${s.planId}|${s.workoutId}`);
      const f = u ? formulaMin(u, run) : 0;
      return u && f >= 5 ? [{ same: u.id === k.id || u.name === k.name, r: s.duration! / f }] : [];
    });
  const own = rows.filter((r) => r.same).slice(0, 5);
  const use = own.length ? own : rows.slice(0, 8);
  if (!use.length) return { factor: 1, from: 0 };
  return { factor: Math.min(1.6, Math.max(0.6, median(use.map((r) => r.r)))), from: use.length };
}

export interface TimeRow {
  id: string;
  name: string;
  /** „5 × 5, przerwa 4 min”. */
  desc: string;
  min: number;
  restMin: number;
}

const restText = (sec: number) => (sec % 60 === 0 ? `${sec / 60} min` : sec % 30 === 0 && sec > 60 ? `${String(sec / 60).replace('.', ',')} min` : sec < 60 ? `${sec} s` : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`);

/** Minuty całości i ćwiczeń; minuty ćwiczeń sumują się do całości. Null, gdy nie ma ćwiczeń. */
export function workoutTime(k: Pick<PlanWorkout, 'exercises'>, factor: number, run?: RunProfile): { min: number; rows: TimeRow[] } | null {
  const ex = named(k);
  if (!ex.length) return null;
  const parts = ex.map((e) => {
    const s = exerciseSec(e, run);
    return { e, s, raw: (s.total / 60) * factor };
  });
  const min = Math.max(1, Math.round(parts.reduce((a, p) => a + p.raw, 0)));
  const mins = parts.map((p) => Math.floor(p.raw));
  // reszta z zaokrągleń idzie do ćwiczeń z największą końcówką, więc suma zgadza się z liczbą przy nazwie
  let left = min - mins.reduce((a, b) => a + b, 0);
  for (const i of parts.map((p, i) => [p.raw - mins[i], i] as const).sort((a, b) => b[0] - a[0]).map((x) => x[1])) {
    if (left <= 0) break;
    mins[i]++;
    left--;
  }
  return {
    min,
    rows: parts.map((p, i) => {
      const work = p.e.groups.filter((g) => g.type !== 'Rozgrzewka' && g.type !== 'Schłodzenie' && g.type !== 'Przerwa');
      const reps = [...new Set(work.map((g) => g.reps.trim()).filter(Boolean))];
      const n = work.reduce((a, g) => a + Math.max(1, Math.round(repsN(g.sets) ?? 1)), 0);
      const rest = parseRest(p.e.rest);
      const desc = p.s.sets ? `${n} × ${reps.length === 1 ? reps[0] : reps.length ? 'różnie' : '?'}${n > 1 && rest ? `, przerwa ${restText(rest)}` : ''}` : groupsText(p.e.groups).slice(0, 60);
      return { id: p.e.id, name: p.e.name, desc, min: mins[i], restMin: Math.min(mins[i], Math.round((p.s.rest / 60) * factor)) };
    }),
  };
}

/** Długość wizyty: najbliższa zaplanowana na tę jednostkę, potem typowa dla osoby, a bez nich 60 minut. */
export function visitMinutes(appts: Appointment[], clientId: string, planId: string, workoutId: string): number {
  const own = appts.find((a) => a.clientId === clientId && a.planRef?.planId === planId && a.planRef.workoutId === workoutId && a.status === 'planned');
  return own?.duration || usualSlot(appts, clientId)?.duration || 60;
}

export interface TimeFix {
  kind: 'rest' | 'drop';
  exId: string;
  label: string;
  save: number;
  /** Nowa przerwa („3:00”). */
  rest?: string;
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Podpowiedzi skrócenia: krótsza przerwa w ćwiczeniu, które zabiera najwięcej, i trening bez ostatniego ćwiczenia. */
export function timeFixes(k: Pick<PlanWorkout, 'exercises'>, factor: number, run?: RunProfile): TimeFix[] {
  const now = workoutTime(k, factor, run);
  if (!now || now.rows.length < 2) return [];
  const out: TimeFix[] = [];
  const top = [...now.rows].sort((a, b) => b.min - a.min)[0];
  const e = k.exercises.find((x) => x.id === top.id)!;
  const sec = parseRest(e.rest) || 0;
  const cut = sec >= 180 ? 60 : sec >= 90 ? 30 : 0;
  if (cut && !e.groups.some((g) => g.rest)) {
    const rest = mmss(sec - cut);
    const after = workoutTime({ exercises: k.exercises.map((x): PlanExercise => (x.id === e.id ? { ...x, rest } : x)) }, factor, run)!;
    if (now.min - after.min > 0) out.push({ kind: 'rest', exId: e.id, rest, save: now.min - after.min, label: `Przerwa ${restText(sec - cut)}` });
  }
  const last = now.rows[now.rows.length - 1];
  const after = workoutTime({ exercises: k.exercises.filter((x) => x.id !== last.id) }, factor, run);
  if (after) out.push({ kind: 'drop', exId: last.id, save: now.min - after.min, label: `Bez: ${last.name}` });
  return out;
}
