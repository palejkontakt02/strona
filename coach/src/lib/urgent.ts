/**
 * Pilna wiadomość od podopiecznego (ból, odwołanie dziś): na górze skrzynki trenera, z telefonem i odpowiedzią.
 * Limit: najwyżej 3 pilne w ciągu 7 dni od jednej osoby (po przekroczeniu wiadomość idzie jako zwykła z dopiskiem).
 * Ten sam limit sprawdza baza (hardening.sql, sekcja 47).
 */
import type { Client, ClientNote } from '../domain';
import { phoneDigits } from './onboarding';

export const URGENT_PER_WEEK = 3;
const WEEK_MS = 7 * 24 * 3600 * 1000;

/** Pilne wysłane w ostatnich 7 dniach (licząc od `now`). */
export function urgentUsed(inbox: ClientNote[] | undefined, now = new Date()): number {
  const from = now.getTime() - WEEK_MS;
  return (inbox ?? []).filter((n) => n.urgent && Date.parse(n.at) > from).length;
}

/** Ile pilnych zostało w tym tygodniu (0 — wiadomość pójdzie jako zwykła). */
export const urgentLeft = (c: Pick<Client, 'inbox'> | undefined, now = new Date()) => Math.max(0, URGENT_PER_WEEK - urgentUsed(c?.inbox, now));

/** Dopisek do treści, gdy limit pilnych się skończył. */
export const URGENT_OVER_NOTE = '(Oznaczone jako pilne, ale limit 3 pilnych na tydzień już wykorzystany.)';

/**
 * Wiadomość do wysłania: z flagą „Pilne”, gdy limit pozwala; po przekroczeniu zwykła z informacją w treści.
 * `over` — limit przekroczony (aplikacja pokazuje komunikat).
 */
export function urgentNote(c: Pick<Client, 'inbox'> | undefined, text: string, want: boolean, now = new Date()): { text: string; urgent?: true; over: boolean } {
  if (!want) return { text, over: false };
  if (urgentLeft(c, now) > 0) return { text, urgent: true, over: false };
  return { text: `${text.trim()}\n\n${URGENT_OVER_NOTE}`.trim(), over: true };
}

export interface UrgentItem {
  client: Client;
  note: ClientNote;
}

/** Nieprzeczytane pilne od wszystkich, najnowsze na górze. */
export function urgentInbox(clients: Client[]): UrgentItem[] {
  return clients
    .flatMap((client) => (client.inbox ?? []).filter((n) => n.urgent && !n.read && !n.hidden).map((note) => ({ client, note })))
    .sort((a, b) => (b.note.at || '').localeCompare(a.note.at || ''));
}

/** Nieprzeczytane pilne jednej osoby. */
export const urgentUnread = (c: Pick<Client, 'inbox'>) => (c.inbox ?? []).filter((n) => n.urgent && !n.read && !n.hidden).length;

/** Link „Zadzwoń” (tel:) z numeru podopiecznego; null — brak poprawnego numeru. */
export function telHref(phone: string | undefined | null): string | null {
  const d = phoneDigits(phone);
  return d ? `tel:+${d}` : null;
}
