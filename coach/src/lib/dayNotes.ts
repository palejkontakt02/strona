import type { ISODate } from '../domain';

/*
 * Notatka przypięta do dnia kalendarza. Jedna krótka linijka na dzień, widzi ją tylko trener:
 * leży w prywatnej części profilu (trainer_private), której nie czyta ani podopieczny, ani współpracownik.
 */

export interface DayNote {
  text: string;
  /** Załatwione (ptaszek na Pulpicie). */
  done?: boolean;
}
export type DayNotes = Record<ISODate, DayNote>;

export const DAY_NOTE_MAX = 140;
/** Ile dni z notatką trzymamy (najnowsze). */
export const DAY_NOTES_KEEP = 400;

const isDate = (x: string) => /^\d{4}-\d{2}-\d{2}$/.test(x);
const clean = (x: unknown) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, DAY_NOTE_MAX) : '');

/** Porządkuje notatki z bazy; puste i źle opisane znikają. */
export function cleanDayNotes(raw: unknown): DayNotes | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const rows = Object.entries(raw as Record<string, unknown>)
    .filter(([d, n]) => isDate(d) && !!n && typeof n === 'object')
    .map(([d, n]) => [d, { text: clean((n as DayNote).text), ...((n as DayNote).done === true ? { done: true } : {}) }] as [string, DayNote])
    .filter(([, n]) => n.text)
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-DAY_NOTES_KEEP);
  return rows.length ? Object.fromEntries(rows) : undefined;
}

/** Notatki po zmianie jednego dnia. Pusty tekst = notatka znika; nowa treść zdejmuje ptaszek. */
export function withDayNote(notes: DayNotes | undefined, date: ISODate, change: Partial<DayNote>): DayNotes | undefined {
  const cur = notes?.[date];
  const text = change.text !== undefined ? clean(change.text) : (cur?.text ?? '');
  const done = change.done ?? (change.text !== undefined && text !== cur?.text ? false : cur?.done);
  const { [date]: _old, ...rest } = notes ?? {};
  return cleanDayNotes(text ? { ...rest, [date]: { text, ...(done ? { done: true } : {}) } } : rest);
}
