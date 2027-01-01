import type { ISODate, TrainingSession } from '../domain';
import { round25 } from './strength';

/*
 * „Próba maksa krok po kroku” (171): działa tylko po włączeniu przez trenera i po trzech potwierdzeniach. Aplikacja prowadzi
 * przez podejścia, po każdym pyta, jak poszło, i proponuje następny ciężar albo koniec. Progi procentowe jak w makiecie
 * (60% × 5, 75% × 3, 87,5% × 1, 95% × 1, 102,5% × 1). Czyste funkcje (testy: maxTry.test.ts).
 */

/** Zgoda trenera na jedną próbę. */
export interface MaxTryGrant {
  id: string;
  exercise: string;
  /** Dotychczasowe maksimum (kg), od którego liczą się podejścia. */
  max: number;
  /** Kiedy trener włączył (ISO). */
  at: string;
}

export type Feel = 'lekko' | 'dobrze' | 'ciezko';
export const FEELS: [Feel, string][] = [
  ['lekko', 'Lekko'],
  ['dobrze', 'Dobrze'],
  ['ciezko', 'Ciężko'],
];

export interface Attempt {
  kg: number;
  reps: number;
  /** false: ciężar nie podniesiony (nie trafia do zapisu). */
  ok: boolean;
  feel?: Feel;
}

export interface Step {
  kg: number;
  reps: number;
  /** Przerwa przed tym podejściem (s). */
  rest: number;
}

const LADDER: [number, number][] = [
  [0.6, 5],
  [0.75, 3],
  [0.875, 1],
  [0.95, 1],
  [1.025, 1],
];
/** Więcej podejść to już zmęczenie, a nie próba. */
export const MAX_ATTEMPTS = 8;
const HEAVY = 0.94;

const restFor = (kg: number, max: number) => (kg >= max * HEAVY ? 240 : kg >= max * 0.85 ? 180 : 120);

/** Pierwsze podejście: 60% dotychczasowego maksimum. */
export const firstStep = (max: number): Step => ({ kg: Math.max(2.5, round25(max * LADDER[0][0])), reps: LADDER[0][1], rest: 0 });

/** Co dalej po ostatnim podejściu: następny ciężar albo null (koniec próby). Ostatnie podejście musi mieć ocenę. */
export function nextStep(att: readonly Attempt[], max: number): Step | null {
  if (!att.length) return firstStep(max);
  const last = att[att.length - 1];
  if (!last.ok || !last.feel || att.length >= MAX_ATTEMPTS) return null;
  const heavy = last.kg >= max * HEAVY;
  const step = (kg: number, reps: number): Step => {
    const v = Math.max(round25(kg), last.kg + 2.5);
    return { kg: v, reps, rest: restFor(v, max) };
  };
  if (last.feel === 'ciezko') return heavy ? null : step(last.kg + Math.max(2.5, max * 0.05), 1);
  // ciężar z drabinki wyższy niż ostatni; po niej małe skoki
  const up = LADDER.find(([p]) => round25(max * p) > last.kg);
  if (up) return step(max * up[0] + (last.feel === 'lekko' && up[0] > 1 ? 2.5 : 0), up[1]);
  return step(last.kg + Math.max(2.5, max * (last.feel === 'lekko' ? 0.05 : 0.025)), 1);
}

/** Najlepszy udany ciężar. */
export const bestOf = (att: readonly Attempt[]): number => att.reduce((m, a) => (a.ok && a.kg > m ? a.kg : m), 0);

export const kgText = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',');

/** Zapis próby: osobny trening (bez planu), lżejsze podejścia jako rozgrzewka, nieudane pominięte. */
export function maxTrySession(o: { id: string; clientId: string; date: ISODate; grant: MaxTryGrant; att: readonly Attempt[]; spotter: string; minutes?: number; now: string }): TrainingSession | null {
  const ok = o.att.filter((a) => a.ok);
  if (!ok.length) return null;
  const warm = (a: Attempt) => a.kg < o.grant.max * 0.85;
  const top = ok.reduce((m, a) => (a.kg > m.kg ? a : m));
  const work = ok.filter((a) => !warm(a));
  return {
    id: o.id,
    clientId: o.clientId,
    date: o.date,
    workoutName: 'Próba maksa',
    charge: 'brak',
    solo: true,
    ...(o.minutes ? { duration: o.minutes } : {}),
    planId: '',
    workoutId: '',
    maxTry: { id: o.grant.id, exercise: o.grant.exercise },
    exercises: [
      {
        name: o.grant.exercise,
        label: 'A',
        sets: String(Math.max(1, work.length)),
        reps: String(top.reps),
        load: String(top.kg),
        ...(o.spotter.trim() ? { notes: `Asekuracja: ${o.spotter.trim().slice(0, 60)}` } : {}),
        setsLog: ok.map((a) => ({ load: a.kg, reps: a.reps, done: true, ...(warm(a) ? { warmup: true } : {}) })),
      },
    ],
    createdAt: o.now,
  };
}

/** Zapis próby z tej zgody (gdy jest, karta na „Dziś” znika). */
export const tryDone = (sessions: readonly TrainingSession[], grant: Pick<MaxTryGrant, 'id'>) => sessions.find((s) => s.maxTry?.id === grant.id);
export const tryBest = (s: TrainingSession) => Math.max(0, ...s.exercises.flatMap((e) => (e.setsLog ?? []).map((x) => x.load ?? 0)));
