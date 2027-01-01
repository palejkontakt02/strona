import type { Client } from '../domain';
import { del, type Change, type Db } from '../data/db';
import { dropHistory } from './planHistory';

/** Zmiany usuwające podopiecznego razem z planami, treningami, wizytami i prywatnymi notatkami (do Kosza: useTrash). */
export function clientDeleteChanges(db: Db, client: Client): Change[] {
  const plans = db.plans.filter((p) => p.clientId === client.id);
  return [
    del('clients', client.id),
    ...plans.map((p) => del('plans', p.id)),
    ...db.sessions.filter((s) => s.clientId === client.id).map((s) => del('sessions', s.id)),
    ...db.appointments.filter((a) => a.clientId === client.id).map((a) => del('appointments', a.id)),
    ...db.trainer_notes.filter((n) => n.clientId === client.id).map((n) => del('trainer_notes', n.id)),
    ...plans.flatMap((p) => dropHistory(db, p.id)),
  ];
}
