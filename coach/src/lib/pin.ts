import type { Client, ISODate } from '../domain';
import { addDays } from './dates';

/* Informacja przypięta przez trenera na górze rozmowy (np. zalecenia na urlop). Podopieczny widzi ją zawsze, bez przewijania, do ustawionej daty. */

export interface ChatPin {
  id: string;
  text: string;
  /** Kiedy przypięta (ISO). */
  at: string;
  /** Wisi do tego dnia włącznie; brak = do odpięcia. */
  until?: ISODate;
  /** Poproś o potwierdzenie: przycisk „Przeczytałem” u podopiecznego. */
  ack?: boolean;
}

export const PIN_MAX = 600;
export type PinSpan = 'open' | 'week' | 'date';

/** Przypięta informacja, która jeszcze obowiązuje. */
export function activePin(c: Pick<Client, 'pin'>, today: ISODate): ChatPin | null {
  const p = c.pin;
  if (!p || !p.text?.trim()) return null;
  return p.until && p.until < today ? null : p;
}

export function makePin(text: string, span: PinSpan, today: ISODate, id: string, opts: { until?: ISODate; ack?: boolean; now?: Date } = {}): ChatPin | null {
  const t = text.trim().slice(0, PIN_MAX);
  if (!t) return null;
  const until = span === 'week' ? addDays(today, 7) : span === 'date' ? opts.until : undefined;
  if (span === 'date' && (!until || until < today)) return null;
  return { id, text: t, at: (opts.now ?? new Date()).toISOString(), ...(until ? { until } : {}), ...(opts.ack ? { ack: true } : {}) };
}

/** Pierwsza linia (do pierwszej kropki albo 60 znaków) jako tytuł, reszta jako treść. */
export function pinParts(text: string): { title: string; body: string } {
  const t = text.trim();
  const nl = t.indexOf('\n');
  if (nl > 0 && nl <= 80) return { title: t.slice(0, nl).trim(), body: t.slice(nl + 1).trim() };
  const m = /^(.{8,80}?[.:!?])\s+(.+)$/s.exec(t);
  return m ? { title: m[1].replace(/[.:]$/, ''), body: m[2] } : { title: '', body: t };
}

/** Wiadomość potwierdzenia od podopiecznego. */
export const ackText = (p: ChatPin) => `Przeczytałem: ${(pinParts(p.text).title || p.text).slice(0, 80)}`;
export const ackKey = (clientId: string, p: ChatPin) => `fitowa-pin-ack:${clientId}:${p.id}`;
