/** Nowa odznaka na ekranie po treningu (48): tylko gdy właśnie ten trening ją dał. Logika: lib/badges.ts. */
import { useMemo } from 'react';
import { sessionsOf } from '../../data/ops';
import { useStore } from '../../data/store';
import { badges, newBadges } from '../../lib/badges';
import { todayISO } from '../../lib/dates';
import { Medal } from './parts';

export function NewBadge({ clientId, sessionId }: { clientId: string; sessionId: string }) {
  const { db } = useStore();
  const sessions = sessionsOf(db, clientId);
  const client = db.clients.find((c) => c.id === clientId);
  const today = todayISO();
  const fresh = useMemo(() => newBadges(sessions, sessionId, today, client?.absences), [sessions, sessionId, today, client?.absences]);
  const all = useMemo(() => badges(sessions, today, client?.absences), [sessions, today, client?.absences]);
  if (!fresh.length) return null;
  return (
    <div className="mp mp-newbadge" role="status">
      {fresh.slice(0, 2).map((b) => (
        <div key={b.id} className="mp-card mp-newbadge-card">
          <Medal badge={{ ...b, earned: today }} size="lg" />
          <span className="mp-eyebrow">Nowa odznaka</span>
          <b className="mp-goal-title">{b.title}</b>
        </div>
      ))}
      <p className="mp-muted mp-small">
        Masz {all.earned.length} z {all.total} odznak. Wszystkie są w zakładce Postępy.
      </p>
    </div>
  );
}
