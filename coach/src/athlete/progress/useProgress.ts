/** Dane do ekranów postępu jednej osoby (ten sam zestaw u podopiecznego i u trenera). */
import { useMemo } from 'react';
import type { Client, Plan } from '../../domain';
import type { Db } from '../../data/db';
import { allMeasurements, sessionsOf } from '../../data/ops';
import { useStore } from '../../data/store';
import { todayISO } from '../../lib/dates';
import { currentPlan, nextWorkout } from '../../lib/plan';
import type { ProgressData } from '../../lib/progressTrend';

export function progressDataOf(db: Db, client: Client): ProgressData & { plan: Plan | null } {
  const sessions = sessionsOf(db, client.id);
  const plans = db.plans.filter((p) => p.clientId === client.id && !p.template);
  const plan = currentPlan(plans.filter((p) => !p.extra && !p.parallel));
  const liveGoal = nextWorkout(plan, sessions)?.week.workouts.filter((k) => k.exercises.some((e) => e.name.trim())).length ?? 0;
  return { sessions, plans, measurements: allMeasurements(client), absences: client.absences, goals: client.goals, goalText: client.goal, daysPerWeek: client.daysPerWeek, liveGoal, plan };
}

export function useProgress(client: Client) {
  const { db } = useStore();
  const today = todayISO();
  return useMemo(() => {
    const data = progressDataOf(db, client);
    const next = nextWorkout(data.plan, data.sessions);
    return { data, today, plan: data.plan, next, sessions: data.sessions };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db.sessions, db.plans, client, today]);
}
