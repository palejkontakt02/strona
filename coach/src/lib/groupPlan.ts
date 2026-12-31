import type { GroupException, GroupExercise, GroupPlan, GroupWorkout, ISODate, PlanExercise, PlanWorkout } from '../domain';
import { daysBetween } from './dates';

/*
 * Jeden plan grupy: ćwiczenia, serie i powtórzenia wspólne, ciężar osobno dla każdej osoby, wyjątki (zamiennik albo
 * pominięcie) tylko dla jednej osoby. `workoutForMember` oddaje zwykłą jednostkę planu (PlanWorkout), więc trening
 * na żywo i odtwarzacz mogą ją prowadzić jak każdy inny trening. Opis: budowa/GRUPY-model.md.
 */

/** „tydzień 6 z 8”: który tydzień bloku wypada dziś (po końcu bloku zostaje ostatni). */
export function planWeek(plan: Pick<GroupPlan, 'weeks' | 'startDate'>, today: ISODate): { week: number; of: number } | null {
  if (!plan.startDate || !plan.weeks) return null;
  const w = Math.floor(daysBetween(plan.startDate, today) / 7) + 1;
  return { week: Math.min(Math.max(1, w), plan.weeks), of: plan.weeks };
}

/** „4 × 5 · przerwa 2:30”, „3 × 40 s”. */
export function exLine(ex: Pick<GroupExercise, 'sets' | 'reps' | 'rest' | 'timed'>): string {
  const reps = ex.timed && /^\d+$/.test(ex.reps.trim()) ? `${ex.reps.trim()} s` : ex.reps;
  return [`${ex.sets || '1'} × ${reps || '?'}`, ex.rest ? `przerwa ${ex.rest}` : ''].filter(Boolean).join(' · ');
}

export const loadOf = (ex: GroupExercise, clientId: string) => (ex.noLoad ? '' : (ex.loads?.[clientId] ?? '').trim());

/** „72,5 kg”; pusty ciężar → „?”. */
export const fmtLoad = (load: string) => (load ? `${load.replace('.', ',')}${/^[\d.,]+$/.test(load) ? ' kg' : ''}` : '?');

export const exceptionFor = (plan: GroupPlan, exId: string, clientId: string) => (plan.exceptions ?? []).find((x) => x.exId === exId && x.clientId === clientId);

export interface MemberCell {
  /** Tekst w komórce: „100 kg”, „Hip thrust 90 kg”, „pomija”. */
  text: string;
  load: string;
  exception?: GroupException;
  skip?: boolean;
}

/** Co dana osoba robi w tym wierszu planu: swój ciężar, zamiennik albo pominięcie. */
export function memberCell(plan: GroupPlan, ex: GroupExercise, clientId: string): MemberCell {
  const x = exceptionFor(plan, ex.id, clientId);
  if (x && !x.swapName) return { text: 'pomija', load: '', exception: x, skip: true };
  if (x) return { text: [x.swapName, x.swapLoad ? fmtLoad(x.swapLoad) : ''].filter(Boolean).join(' '), load: x.swapLoad ?? '', exception: x };
  const load = loadOf(ex, clientId);
  return { text: fmtLoad(load), load };
}

const mapEx = (plan: GroupPlan, exId: string, f: (e: GroupExercise) => GroupExercise): GroupPlan => ({ ...plan, workouts: plan.workouts.map((w) => ({ ...w, exercises: w.exercises.map((e) => (e.id === exId ? f(e) : e)) })) });

/** Ciężar jednej osoby w jednym ćwiczeniu (pusty tekst usuwa wpis). */
export function setLoad(plan: GroupPlan, exId: string, clientId: string, load: string): GroupPlan {
  const v = load.trim().replace(',', '.');
  return mapEx(plan, exId, (e) => {
    const loads = { ...e.loads };
    if (v) loads[clientId] = v;
    else delete loads[clientId];
    return { ...e, loads };
  });
}

/** Ten sam ciężar dla wszystkich z listy (np. start nowego ćwiczenia). */
export const setLoadForAll = (plan: GroupPlan, exId: string, ids: string[], load: string) => ids.reduce((p, id) => setLoad(p, exId, id, load), plan);

/** „30” + 2,5 → „32.5”; nie schodzi poniżej zera; tekst bez liczby zostaje. */
export function stepLoad(load: string, step: number): string {
  const n = Number(load.replace(',', '.'));
  if (!load.trim() || !Number.isFinite(n)) return load.trim() ? load : String(Math.max(0, step));
  return String(Math.max(0, Math.round((n + step) * 100) / 100));
}

/** Wyjątek osoby w ćwiczeniu: zamiennik (`swapName`) albo pominięcie; zastępuje poprzedni wyjątek tej osoby w tym wierszu. */
export function setException(plan: GroupPlan, x: Omit<GroupException, 'id' | 'at'>, now = new Date(), id = `gx-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 6)}`): GroupPlan {
  const swapName = x.swapName?.trim().slice(0, 80);
  const swapLoad = x.swapLoad?.trim().replace(',', '.').slice(0, 12);
  const note = x.note?.trim().slice(0, 200);
  const e: GroupException = { id, clientId: x.clientId, exId: x.exId, ...(swapName ? { swapName } : {}), ...(swapName && swapLoad ? { swapLoad } : {}), ...(note ? { note } : {}), at: now.toISOString() };
  return { ...plan, exceptions: [...(plan.exceptions ?? []).filter((o) => !(o.exId === x.exId && o.clientId === x.clientId)), e] };
}

export const clearException = (plan: GroupPlan, id: string): GroupPlan => ({ ...plan, exceptions: (plan.exceptions ?? []).filter((x) => x.id !== id) });

/** „bez martwego ciągu (odcinek lędźwiowy), zamiast tego hip thrust.” */
export function exceptionText(plan: GroupPlan, x: GroupException): string {
  const ex = plan.workouts.flatMap((w) => w.exercises).find((e) => e.id === x.exId);
  const name = (ex?.name ?? 'ćwiczenie').toLowerCase();
  return `bez: ${name}${x.note ? ` (${x.note})` : ''}${x.swapName ? `, zamiast tego ${x.swapName.toLowerCase()}` : ''}.`;
}

export function addExercise(plan: GroupPlan, workoutId: string, ex: Omit<GroupExercise, 'id'>, id = `ge-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`): GroupPlan {
  return { ...plan, workouts: plan.workouts.map((w) => (w.id === workoutId ? { ...w, exercises: [...w.exercises, { ...ex, id }] } : w)) };
}

export const updateExercise = (plan: GroupPlan, exId: string, patch: Partial<Omit<GroupExercise, 'id'>>) => mapEx(plan, exId, (e) => ({ ...e, ...patch }));

/** Usuwa ćwiczenie razem z jego wyjątkami. */
export const removeExercise = (plan: GroupPlan, exId: string): GroupPlan => ({
  ...plan,
  workouts: plan.workouts.map((w) => ({ ...w, exercises: w.exercises.filter((e) => e.id !== exId) })),
  exceptions: (plan.exceptions ?? []).filter((x) => x.exId !== exId),
});

/**
 * Jednostka planu grupy jako zwykły trening jednej osoby: jej ciężary, zamienniki wstawione, pominięte ćwiczenia usunięte.
 * Id ćwiczeń zostają (zamiennik: `<id>~<clientId>`), więc wynik da się odnieść do wiersza planu grupy.
 */
export function workoutForMember(plan: GroupPlan, workoutId: string, clientId: string): PlanWorkout | null {
  const w = plan.workouts.find((x) => x.id === workoutId);
  if (!w) return null;
  const exercises = w.exercises
    .map((e): PlanExercise | null => {
      const c = memberCell(plan, e, clientId);
      if (c.skip) return null;
      const swap = c.exception?.swapName;
      return {
        id: swap ? `${e.id}~${clientId}` : e.id,
        name: swap ?? e.name,
        ...(e.rest ? { rest: e.rest } : {}),
        ...(e.notes || c.exception?.note ? { notes: [e.notes, c.exception?.note].filter(Boolean).join(' · ') } : {}),
        ...(e.timed && !swap ? { timed: true } : {}),
        groups: [{ type: 'Robocze', sets: e.sets || '1', reps: e.reps, load: c.load, rpe: '', ...(e.rest ? { rest: e.rest } : {}) }],
      };
    })
    .filter((e): e is PlanExercise => !!e);
  return { id: w.id, name: w.name, exercises };
}

/** Plan grupy dla jednej osoby: tylko jej ciężary i jej wyjątki (cudzych nie widać). */
export function planForMember(plan: GroupPlan, clientId: string): GroupPlan {
  return {
    name: plan.name,
    ...(plan.weeks ? { weeks: plan.weeks } : {}),
    ...(plan.startDate ? { startDate: plan.startDate } : {}),
    workouts: plan.workouts.map((w): GroupWorkout => ({ ...w, exercises: w.exercises.map(({ loads, ...e }) => ({ ...e, ...(loads?.[clientId] ? { loads: { [clientId]: loads[clientId] } } : {}) })) })),
    exceptions: (plan.exceptions ?? []).filter((x) => x.clientId === clientId),
  };
}

export const newGroupPlan = (name: string, today: ISODate, id: () => string): GroupPlan => ({ name, weeks: 8, startDate: today, workouts: [{ id: id(), name: 'A', exercises: [] }], exceptions: [] });
