/** 222. „Co u Ciebie”: osiem skrótów na dole ekranu Dziś. Szczegół ikony ma kolor tylko, gdy coś czeka (lib/whatsNew.ts). */
import { useMemo } from 'react';
import { LiveIcon, type LiveName } from '../components/LiveIcon';
import { useAthleteUnread } from '../components/Chat';
import type { Client, Plan } from '../domain';
import type { Db } from '../data/db';
import { useStore } from '../data/store';
import { weightHidden } from '../lib/athletePrefs';
import { addDays, todayISO, weekStart } from '../lib/dates';
import { goalKindLabel, goalProgress, goalTitle, goalValue } from '../lib/goals';
import type { PlanDayItem } from './PlanWeek';
import { nextWorkout } from '../lib/plan';
import { num } from '../lib/parse';
import { records } from '../lib/strength';
import { newsTiles } from '../lib/whatsNew';
import { usePlanDot } from './b5/TodayExtras';
import { upcomingVisits } from './History';
import { progressDataOf } from './progress/useProgress';
import { useProgressDot } from './progress/useProgressDot';

/** Najbliższy cel w toku (albo właśnie osiągnięty) z krótkim opisem. */
export function currentGoal(db: Db, client: Client, today: string) {
  const g = (client.goals ?? []).filter((x) => x.due >= today).sort((a, b) => a.due.localeCompare(b.due))[0];
  if (!g) return null;
  const p = goalProgress(g, progressDataOf(db, client), today);
  const hidden = g.kind === 'weight' && weightHidden(client);
  const text = p.state === 'done' ? 'osiągnięty' : hidden ? goalKindLabel(g) : p.current == null ? goalKindLabel(g) : `${goalValue(g, p.current)}, cel ${goalValue(g, g.target)}`;
  return { goal: g, done: p.state === 'done', text, title: hidden ? 'Masa ciała' : goalTitle(g) };
}

export function WhatsNew({ client, plan, runName, nextDay, planned, onGo }: { client: Client; plan: Plan | null | undefined; runName?: string | null; /** Dzień następnego treningu (jak na karcie treningu). */ nextDay?: string; planned: Map<string, PlanDayItem[]>; onGo: (k: LiveName) => void }) {
  const { db } = useStore();
  const today = todayISO();
  const unread = useAthleteUnread(client);
  const planNew = usePlanDot(client.id, false);
  const fresh = useProgressDot(client, false);
  const tiles = useMemo(() => {
    const d = progressDataOf(db, client);
    const nx = nextWorkout(plan ?? null, d.sessions);
    const todo = (day: string) => (planned.get(day) ?? []).filter((x) => x.kind !== 'visit' && !x.skipped).length;
    const rec = records(d.sessions)[0];
    const w = [...d.measurements].filter((m) => m.weight != null && m.date <= today).sort((a, b) => b.date.localeCompare(a.date))[0];
    const visit = upcomingVisits(db.appointments, client.id)[0];
    let weekLeft = 0;
    for (let x = today; x < addDays(weekStart(today), 7); x = addDays(x, 1)) weekLeft += todo(x);
    return newsTiles({
      today,
      run: runName,
      next: nx && { name: nx.workout.name, date: nextDay },
      waiting: todo(today) > 0 && !d.sessions.some((s) => s.date === today),
      unread,
      visit: visit && { date: visit.date, time: visit.time },
      plan: nx && plan ? { week: plan.weeks.indexOf(nx.week) + 1, weeks: plan.weeks.length } : null,
      planNew,
      weekLeft,
      record: rec && { name: rec.name, kg: num(rec.load as string) || null },
      fresh,
      goal: currentGoal(db, client, today),
      measure: w && { kg: w.weight!, date: w.date, hidden: weightHidden(client) },
    });
  }, [db, client, plan, runName, nextDay, planned, unread, planNew, fresh, today]);
  return (
    <section className="cu" aria-labelledby="cu-h">
      <h2 id="cu-h">Co u Ciebie</h2>
      <div className="cu-grid">
        {tiles.map((t) => (
          <button key={t.key} type="button" className="cu-tile" data-on={t.on ? '' : undefined} onClick={() => onGo(t.key)}>
            <LiveIcon name={t.key} on={t.on} />
            <b>{t.title}</b>
            <span>{t.sub}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
