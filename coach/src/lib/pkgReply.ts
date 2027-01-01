import type { Client, ISODate } from '../domain';
import { addDays, localDay } from './dates';

/*
 * Przypomnienie o końcu pakietu z odpowiedzią jednym dotknięciem: pod automatyczną wiadomością „Kończy się pakiet”
 * albo „Kończy się ważność pakietu” podopieczny ma dwa przyciski. „Chcę kolejny pakiet” trafia do trenera na listę „Kto wymaga uwagi” z akcją „Przygotuj”.
 */

export const PKG_YES = 'Chcę kolejny pakiet';
export const PKG_TALK = 'Porozmawiajmy o kolejnym pakiecie';
const DAYS = 14;

/** Id automatycznej wiadomości o pakiecie, pod którą pokazać przyciski (null = nie pokazuj). */
export function pkgButtonsFor(c: Pick<Client, 'replies' | 'inbox'>, today: ISODate): string | null {
  const last = [...(c.replies ?? [])].filter((r) => (r.auto === 'package' || r.auto === 'pkgExpiry') && localDay(r.at) >= addDays(today, -DAYS)).sort((a, b) => b.at.localeCompare(a.at))[0];
  if (!last) return null;
  const answered = (c.inbox ?? []).some((n) => n.at > last.at && (n.text === PKG_YES || n.text === PKG_TALK));
  return answered ? null : last.id;
}

/** Kiedy podopieczny odpowiedział „Chcę kolejny pakiet” (ISO), jeśli od tego czasu nie dostał nowego pakietu. */
export function wantsPackageAt(c: Pick<Client, 'inbox' | 'payments'>, today: ISODate): string | null {
  const yes = [...(c.inbox ?? [])].filter((n) => !n.hidden && n.text === PKG_YES && localDay(n.at) >= addDays(today, -DAYS)).sort((a, b) => b.at.localeCompare(a.at))[0];
  if (!yes) return null;
  const sold = (c.payments ?? []).some((p) => p.type === 'pakiet' && p.date >= localDay(yes.at));
  return sold ? null : yes.at;
}
