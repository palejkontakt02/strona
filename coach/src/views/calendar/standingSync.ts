import { useEffect } from 'react';
import { put, type Change } from '../../data/db';
import { useStore } from '../../data/store';
import { useAccess } from '../../data/access';
import { uid } from '../../format';
import { todayISO } from '../../lib/dates';
import { standingDue } from '../../lib/standing';

let running = false;

/**
 * Dopisuje wizyty stałych terminów (lib/standing.ts) przy wejściu trenera na Pulpit albo do Kalendarza.
 * Tylko trener, tylko na świeżych danych z chmury; jeden zapis naraz.
 */
export function useStandingSync(): void {
  const { db, apply, fresh, cloud } = useStore();
  const trainer = useAccess().kind !== 'staff';
  useEffect(() => {
    if (running || !trainer || (cloud && !fresh)) return;
    const today = todayISO();
    const changes: Change[] = [];
    for (const c of db.clients) {
      const due = standingDue(c, today, uid, new Date().toTimeString().slice(0, 5));
      if (!due) continue;
      changes.push(put('clients', due.client), ...due.appts.map((a) => put('appointments', a)));
    }
    if (!changes.length) return;
    running = true;
    void apply(changes).finally(() => {
      running = false;
    });
  }, [db.clients, apply, fresh, cloud, trainer]);
}
