/** Wspólne dane do testów narzędzi planu (runda 5): plan 4 tygodnie × 2 jednostki. Tylko dla plików *.test.ts. */
import type { Client, Plan, PlanExercise, TrainingSession } from '../domain';
import type { Db } from '../data/db';

export const fx = (name: string, groups: [string, string, string][], extra: Partial<PlanExercise> = {}): PlanExercise => ({ id: `e-${name}`, name, groups: groups.map(([sets, reps, load]) => ({ type: 'Robocze', sets, reps, load, rpe: '8' })), ...extra });

export const fxPlan = (weeks = 4, start = '2027-01-04'): Plan => ({
  id: 'p1',
  clientId: 'c1',
  name: 'Siła 3 dni',
  startDate: start,
  active: true,
  weeks: Array.from({ length: weeks }, (_, i) => ({
    id: `w${i + 1}`,
    name: `Tydzień ${i + 1}`,
    workouts: [
      { id: `a${i + 1}`, name: 'A – Siła dół', day: 1, exercises: [fx('Wyciskanie na suwnicy', [['4', '10', String(130 + i * 5)]]), fx('Podciąganie', [['4', '6', '']])] },
      { id: `b${i + 1}`, name: 'B – Siła góra', day: 3, exercises: [fx('Wyciskanie leżąc', [['4', '6', String(80 + i * 2.5)]]), fx('Wiosłowanie hantlą', [['3', '10', '24']])] },
    ],
  })),
});

export const fxClient = (over: Partial<Client> = {}): Client => ({ id: 'c1', name: 'Kacper Nowak', status: 'aktywny', payments: [], measurements: [], tests: [], injuryLog: [], checkins: [], ...over });

export const fxSession = (id: string, date: string, workoutId: string, exercises: TrainingSession['exercises'], over: Partial<TrainingSession> = {}): TrainingSession => ({ id, clientId: 'c1', date, charge: 'brak', planId: 'p1', workoutId, exercises, ...over });

export const fxDb = (over: Partial<Db> = {}): Db => ({ clients: [fxClient()], plans: [fxPlan()], sessions: [], appointments: [], library: [], locations: [], trainer_notes: [], ...over });
