import type { ISODate, TrainerNotes } from '../domain';
import type { Db } from '../data/db';

/** Dopisuje prywatną notatkę do notatek z wizyt tej osoby; `undo` zdejmuje tylko ją (reszta mogła się zmienić). */
export function addVisitNote(db: Db, clientId: string, text: string, id: string, date: ISODate): { item: TrainerNotes; undo: (now: Db) => TrainerNotes } {
  const row = (d: Db): TrainerNotes => d.trainer_notes.find((n) => n.id === clientId) ?? { id: clientId, clientId };
  const tn = row(db);
  return {
    item: { ...tn, visits: [...(tn.visits ?? []), { id, date, text: text.trim().slice(0, 2000) }] },
    undo: (now) => ({ ...row(now), visits: (row(now).visits ?? []).filter((v) => v.id !== id) }),
  };
}
