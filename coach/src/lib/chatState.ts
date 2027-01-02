/**
 * 244. Co się dzieje z moją ostatnią wiadomością: tylko stany, które aplikacja naprawdę zna. Godziny przeczytania
 * i „pisze…” baza nie zapisuje, a podopieczny czyta odpowiedzi tylko na swoim urządzeniu, więc trener widzi
 * „Wysłane”, nie „Przeczytane”. Czyste funkcje, testy obok.
 */
import type { Rejected } from '../data/callQueue';
import { changeKey } from '../data/outbox';
import type { WorkHours } from './freeSlots';
import { hhmm, spansOn } from './freeSlots';
import type { ChatMsg } from './comms';

export type MsgState = 'sending' | 'waiting' | 'failed' | 'sent' | 'read';
export const STATE_TEXT: Record<MsgState, string> = { sending: 'Wysyłam', waiting: 'Czeka w telefonie', failed: 'Nie wysłane', sent: 'Wysłane', read: 'Przeczytane' };

/** `side`: kto napisał (wiadomość podopiecznego ma w kolejce klucz `note:…`, trenera: całą kartę osoby). */
export function msgState(m: ChatMsg, side: 'client' | 'coach', clientId: string, q: { busy: boolean; unsent: ReadonlySet<string>; rejected: readonly Rejected[] }): MsgState {
  const key = side === 'client' ? `note:${m.id}` : `clients:${clientId}`;
  if (q.rejected.some((r) => (r.change ? changeKey(r.change) : r.call?.key) === key)) return 'failed';
  if (side === 'client' && m.read) return 'read';
  if (q.busy) return 'sending';
  return q.unsent.has(key) ? 'waiting' : 'sent';
}

/** Reakcje trenera: w bazie zostaje krótki znak (także w powiadomieniu), na ekranie ikona. */
export const REACTS = [
  { value: '👍', icon: 'check', name: 'zgoda' },
  { value: '❤️', icon: 'heart', name: 'serce' },
  { value: '🔥', icon: 'flame', name: 'ogień' },
  { value: '⭐', icon: 'star', name: 'gwiazda' },
] as const;
/** Ikona zapisanej reakcji (wcześniejsze „💪” też). */
export const reactOf = (v: string): { icon: string; name: string } => REACTS.find((r) => r.value === v) ?? { icon: 'dumbbell', name: 'siła' };

/** „dziś pracuje do 20:00” z godzin pracy trenera; null, gdy ich nie podał albo dziś już nie pracuje. */
export function workLine(wh: WorkHours | undefined, today: string, nowMin: number): string | null {
  if (!wh) return null;
  const s = spansOn(today, wh).find((x) => x.to > nowMin);
  const t = (m: number) => hhmm(m).replace(/^0/, '');
  return s ? (s.from <= nowMin ? `dziś pracuje do ${t(s.to)}` : `dziś pracuje od ${t(s.from)}`) : null;
}
