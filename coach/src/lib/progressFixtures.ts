/** Dane do testów ekranów postępu (nie używane w aplikacji). */
import type { Measurement, Plan, TrainingSession } from '../domain';

export const lift = (date: string, name: string, load: number, reps: number[], extra: Partial<TrainingSession> = {}, rpe?: number): TrainingSession =>
  ({ id: `s-${date}-${name}`, clientId: 'c', date, charge: 'pakiet', duration: 60, exercises: [{ name, setsLog: reps.map((r) => ({ load, reps: r, done: true, ...(rpe != null ? { rpe } : {}) })) }], ...extra }) as TrainingSession;

export const meas = (date: string, weight?: number, waist?: number, extra: Partial<Measurement> = {}): Measurement => ({ id: `m-${date}`, date, ...(weight != null ? { weight } : {}), ...(waist != null ? { waist } : {}), ...extra });

/** Plan od poniedziałku `start`: `weeks` tygodni, w każdym treningi w podane dni tygodnia (1 = pon). */
export const planOf = (start: string, weeks: number, days: number[], exName = 'Przysiad'): Plan =>
  ({
    id: 'p',
    clientId: 'c',
    name: 'Plan',
    active: true,
    startDate: start,
    weeks: Array.from({ length: weeks }, (_x, w) => ({
      id: `w${w}`,
      name: `Tydzień ${w + 1}`,
      workouts: days.map((d) => ({ id: `k${w}-${d}`, name: `Trening ${d}`, day: d, exercises: [{ id: `e${w}-${d}`, name: exName, groups: [{ type: 'Rozgrzewka', sets: '1', reps: '5', load: '40', rpe: '' }, { type: 'Robocze', sets: '4', reps: '5', load: '100', rpe: '8' }] }] })),
    })),
  }) as Plan;
