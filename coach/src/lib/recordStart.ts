/**
 * 193. Od kiedy liczą się rekordy poszczególnych osób (nowy start po długiej przerwie). Mały rejestr bez zależności
 * (jak partie z biblioteki: setMuscleLibrary), bo rekordy liczy wiele ekranów z samych treningów. Ustawia go magazyn
 * danych (data/store.tsx). Reszta logiki: lib/newStart.ts.
 */
import type { Client, ISODate, TrainingSession } from '../domain';
import { newStartOf } from './athletePrefs';

let starts = new Map<string, ISODate>();
/** Z kim liczyć rekordy od nowa (tylko osoby z włączonymi gratulacjami od nowego startu). */
export function setNewStarts(clients: Pick<Client, 'id' | 'prefs'>[]): void {
  starts = new Map();
  for (const c of clients) {
    const s = newStartOf(c);
    if (s && s.praise !== false) starts.set(c.id, s.from);
  }
}
/** Trening sprzed nowego startu: nie liczy się do bieżących rekordów. */
export function beforeStart(s: Pick<TrainingSession, 'clientId' | 'date'>): boolean {
  const from = starts.get(s.clientId);
  return !!from && s.date < from;
}
/** Treningi, które liczą się do rekordów (bez nowego startu: wszystkie). */
export const countedSessions = <T extends Pick<TrainingSession, 'clientId' | 'date'>>(sessions: T[]): T[] => (starts.size && sessions.some(beforeStart) ? sessions.filter((s) => !beforeStart(s)) : sessions);
