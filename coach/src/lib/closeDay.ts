import type { Db } from '../data/db';
import { extraPlanOf, extraState, groupOf, plansOf, sessionsOf, sessionToWorkout } from '../data/ops';
import type { Appointment, Client, ClientNote, ISODate, PlanWorkout, SessionExercise, SetLog, TrainingSession } from '../domain';
import { defaultCharge } from './billing';
import { DEFAULT_APPT_MIN } from './calendar';
import { addDays, toMinutes } from './dates';
import { num, numIn, repsN, secOf, sidesOf, timeUnit } from './parse';
import { currentPlan, exerciseLabels, exerciseSummary, nextWorkout } from './plan';
import { buildRunExercise } from './run';
import { parseDur, parseKm } from './running';

/* „Zamknij dzień”: co z dzisiejszych wizyt i wiadomości zostało bez zapisu, i z czym zaczyna się jutro. */

export type VisitState = 'done' | 'gap' | 'ahead';
export interface DayVisit {
  appt: Appointment;
  state: VisitState;
}
export type Gap =
  /** Wizyta po czasie, dalej „zaplanowana”: czy ktoś był. */
  | { id: string; kind: 'attend'; appt: Appointment; client: Client }
  /** Był(a), ale nie ma zapisanego treningu. */
  | { id: string; kind: 'record'; appt: Appointment; client: Client; workout: PlannedWorkout | null }
  /** Podopieczny czeka na odpowiedź (`note` = najstarsza nieprzeczytana). */
  | { id: string; kind: 'message'; client: Client; note: ClientNote; count: number };

export interface DayClose {
  visits: DayVisit[];
  gaps: Gap[];
  /** Ile treningów ma zapis. */
  saved: number;
  next: { appt: Appointment; client?: Client } | null;
}

export interface PlannedWorkout {
  workout: PlanWorkout;
  planId?: string;
  repeatOf?: TrainingSession['repeatOf'];
}

/** Trening przypisany do wizyty: przypięty w „Terminie”, powtórka, zadany na ten dzień albo następny z planu. */
export function workoutFor(db: Db, a: Appointment): PlannedWorkout | null {
  const named = (k: PlanWorkout | undefined) => (k && k.exercises.some((e) => e.name.trim()) ? k : undefined);
  if (a.planRef) {
    const k = named(db.plans.find((p) => p.id === a.planRef!.planId)?.weeks.flatMap((w) => w.workouts).find((w) => w.id === a.planRef!.workoutId));
    if (k) return { workout: k, planId: a.planRef.planId };
  }
  if (a.repeatOf) {
    const s = db.sessions.find((x) => x.id === a.repeatOf);
    if (s?.exercises.length) return { workout: sessionToWorkout(s, db.plans), repeatOf: { sessionId: s.id, date: s.date } };
  }
  const ss = sessionsOf(db, a.clientId);
  const extra = extraPlanOf(db, a.clientId);
  const due = extra?.weeks.flatMap((w) => w.workouts).find((k) => k.date === a.date && named(k) && extraState(k, extra.id, ss, a.date).state !== 'done');
  if (due) return { workout: due, planId: extra!.id };
  const plan = currentPlan(plansOf(db, a.clientId), a.date);
  const nx = named(nextWorkout(plan, ss)?.workout);
  return nx ? { workout: nx, planId: plan!.id } : null;
}

/**
 * Stan dnia o godzinie `nowMin`. `skip` = luki, które trener świadomie zostawił bez zapisu („appt:<id>”).
 * Wizyta dopiero przed trenerem nie jest luką.
 */
export function dayClose(db: Db, today: ISODate, nowMin: number, skip: readonly string[] = []): DayClose {
  const client = new Map(db.clients.map((c) => [c.id, c]));
  const list = db.appointments.filter((a) => a.date === today && a.status !== 'cancel' && client.has(a.clientId)).sort((a, b) => a.time.localeCompare(b.time));
  const has = (a: Appointment) => !!a.sessionId && db.sessions.some((s) => s.id === a.sessionId);
  const gaps: Gap[] = [];
  let saved = 0;
  const visits = list.map((appt): DayVisit => {
    const c = client.get(appt.clientId)!;
    if (has(appt)) {
      saved++;
      return { appt, state: 'done' };
    }
    if (appt.status === 'noshow' || (appt.kind && appt.status === 'done') || skip.includes(`appt:${appt.id}`)) return { appt, state: 'done' };
    if (appt.status === 'planned' && toMinutes(appt.time) + (appt.duration || DEFAULT_APPT_MIN) > nowMin) return { appt, state: 'ahead' };
    if (appt.status === 'done') gaps.push({ id: `appt:${appt.id}`, kind: 'record', appt, client: c, workout: workoutFor(db, appt) });
    else gaps.push({ id: `appt:${appt.id}`, kind: 'attend', appt, client: c });
    return { appt, state: 'gap' };
  });
  for (const c of db.clients) {
    const waiting = (c.inbox ?? []).filter((n) => !n.read && !n.hidden).sort((a, b) => (a.at || '').localeCompare(b.at || ''));
    if (waiting.length) gaps.push({ id: `msg:${c.id}`, kind: 'message', client: c, note: waiting[waiting.length - 1], count: waiting.length });
  }
  const upcoming = db.appointments
    .filter((a) => a.date > today && a.date <= addDays(today, 14) && a.status === 'planned' && client.has(a.clientId))
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0];
  return { visits, gaps, saved, next: upcoming ? { appt: upcoming, client: client.get(upcoming.clientId) } : null };
}

/** Serie z planu jako wykonane: ciężary jak w treningu na żywo, bez wymyślania RPE. */
function asDone(sets: ReturnType<typeof buildRunExercise>['sets'], cardio: boolean, timed: boolean): SetLog[] {
  return sets
    .map((x) => {
      const out: SetLog = {};
      if (cardio) {
        const min = parseDur(x.reps);
        const km = parseKm(x.dist);
        if (min != null) out.reps = Math.round(min * 10000) / 10000;
        if (km != null) out.dist = km;
        out.unit = 'min';
      } else {
        const unit = timed ? 's' : timeUnit(x.reps);
        const lr = sidesOf(x.reps);
        const reps = lr ? lr[0] : timed ? secOf(x.reps) : repsN(x.reps);
        const load = num(x.load);
        if (unit) out.unit = unit;
        if (reps != null && numIn(reps, 0, 10000) != null) out.reps = reps;
        if (lr && lr[1] !== lr[0]) out.repsR = lr[1];
        if (load != null) out.load = load;
      }
      if (x.warmup) out.warmup = true;
      if (x.label && x.label !== 'Robocze') out.label = x.label;
      return out;
    })
    .filter((x) => x.reps != null || x.load != null || x.dist != null);
}

/** Trening zapisany „jak w planie”: te same serie i ciężary, rozliczenie domyślne podopiecznego. Zapis idzie dalej przez saveSession. */
export function sessionAsPlanned(db: Db, a: Appointment, w: PlannedWorkout, id: string): TrainingSession {
  const client = db.clients.find((c) => c.id === a.clientId)!;
  const history = sessionsOf(db, a.clientId);
  const list = w.workout.exercises.filter((e) => e.name.trim());
  const labels = exerciseLabels(list);
  const exercises = list.map((e, i): SessionExercise => {
    const run = buildRunExercise(e, history, undefined, client.tests ?? []);
    const sum = exerciseSummary(e.groups);
    const log = asDone(run.sets, !!run.cardio, !!run.timed);
    const first = log.find((x) => !x.warmup);
    return {
      name: e.name.trim(),
      label: labels[i],
      sets: String(log.filter((x) => !x.warmup).length || sum.sets),
      reps: sum.reps,
      load: first?.load != null ? String(first.load).replace('.', ',') : sum.load,
      rpe: '',
      rest: e.rest || undefined,
      setsLog: log.length ? log : undefined,
      timed: run.timed || undefined,
      perSide: run.perSide || undefined,
      loadPer: run.loadPer,
      cardio: run.cardio || undefined,
    };
  });
  const withIds = groupOf(db.appointments, a).filter((x) => x.id !== a.id && x.status !== 'cancel' && x.status !== 'noshow').map((x) => x.clientId);
  return {
    id,
    clientId: a.clientId,
    date: a.date,
    workoutName: w.workout.name,
    charge: defaultCharge(client, history),
    duration: a.duration ?? DEFAULT_APPT_MIN,
    notes: 'Zapisane jak w planie.',
    locationId: a.locationId ?? client.locationId,
    planId: w.planId,
    workoutId: w.planId ? w.workout.id : undefined,
    ...(w.repeatOf ? { repeatOf: w.repeatOf } : {}),
    solo: false,
    ...(withIds.length ? { withIds } : {}),
    exercises,
  };
}

const WORDS = ['', 'jedna', 'dwie', 'trzy', 'cztery', 'pięć', 'sześć', 'siedem', 'osiem', 'dziewięć'];
/** „Została jedna rzecz”, „Zostały trzy rzeczy”, „Zostało pięć rzeczy”. */
export function leftText(n: number): string {
  if (n === 1) return 'Została jedna rzecz';
  const few = n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20);
  return `${few ? 'Zostały' : 'Zostało'} ${WORDS[n] ?? n} rzeczy`;
}

/** „cały piątek”, „całą środę”. */
export const wholeDay = (date: ISODate) => ['całą niedzielę', 'cały poniedziałek', 'cały wtorek', 'całą środę', 'cały czwartek', 'cały piątek', 'całą sobotę'][new Date(date + 'T12:00:00').getDay()];
