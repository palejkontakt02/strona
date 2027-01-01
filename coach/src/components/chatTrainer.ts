import { put, type Db } from '../data/db';
import { useStore } from '../data/store';
import type { TrainerNotes } from '../domain';

export const notesOf = (db: Db, clientId: string): TrainerNotes => db.trainer_notes.find((n) => n.clientId === clientId) ?? { id: clientId, clientId };

/**
 * Zapis w prywatnych notatkach trenera (trainer_notes): „Odpisz później”, prywatne punkty, „Obiecane”.
 * Ta tabela nie jest czytana przez aplikację podopiecznego ani współpracownika (sekcja 15). Zmiana liczona z danych
 * z tej chwili, żeby dwa szybkie zapisy się nie skasowały.
 */
export function useTrainerNotes() {
  const { latestDb, apply } = useStore();
  return (clientId: string, change: (tn: TrainerNotes) => TrainerNotes, message?: string) => apply([put('trainer_notes', change(notesOf(latestDb(), clientId)))], message);
}
