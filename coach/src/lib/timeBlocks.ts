import type { Appointment, ISODate } from '../domain';
import { addDays, toMinutes } from './dates';
import { dow } from './freeSlots';

/*
 * Przerwy i czas prywatny w grafiku trenera: blok bez podopiecznego (przerwa, własny trening, sprawy prywatne, dojazd).
 * Zajmuje czas jak wizyta: nie wpada tam podpowiedź wolnego terminu, a nowa wizyta w tym czasie zgłasza kolizję.
 * Bloki są w prywatnej części profilu trenera (podopieczny ich nie czyta). Do obliczeń zamieniamy je na
 * „wizyty” istniejące tylko w pamięci (`blockAppts`), nigdy nie są zapisywane w kalendarzu.
 */

export const BLOCK_KINDS = ['Przerwa', 'Mój trening', 'Prywatne', 'Dojazd'] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];

export interface TimeBlock {
  id: string;
  kind: BlockKind;
  from: string;
  to: string;
  /** Blok jednorazowy: tylko ten dzień. */
  date?: ISODate;
  /** Blok powtarzany: dni tygodnia (1 = pon … 7 = niedz.). */
  days?: number[];
  /** Powtarzany od tego dnia. */
  since?: ISODate;
  /** Dni, w których powtarzany blok jest pominięty. */
  skip?: ISODate[];
}

/** Identyfikator „podopiecznego” wizyt-bloków istniejących tylko w pamięci. */
export const BLOCK_CLIENT = '__block__';
export const isBlockAppt = (a: Pick<Appointment, 'clientId'>) => a.clientId === BLOCK_CLIENT;
/** Id bloku z id wizyty-bloku („blk:<id>:<data>”). */
export const blockIdOf = (apptId: string) => apptId.split(':')[1] ?? '';

const isTime = (x: unknown): x is string => typeof x === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(x);
const isDate = (x: unknown): x is string => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x);

/** Porządkuje listę bloków (dane z bazy / formularza); złe wpisy znikają. Najwyżej 100. */
export function cleanBlocks(raw: unknown): TimeBlock[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: TimeBlock[] = [];
  for (const r of raw as Record<string, unknown>[]) {
    if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !r.id || !isTime(r.from) || !isTime(r.to) || r.to <= r.from) continue;
    const kind = (BLOCK_KINDS as readonly string[]).includes(r.kind as string) ? (r.kind as BlockKind) : 'Przerwa';
    const b: TimeBlock = { id: r.id.slice(0, 40), kind, from: r.from, to: r.to };
    if (isDate(r.date)) b.date = r.date;
    else if (Array.isArray(r.days)) {
      const days = [...new Set(r.days.filter((d): d is number => Number.isInteger(d) && (d as number) >= 1 && (d as number) <= 7))].sort();
      if (!days.length) continue;
      b.days = days;
      if (isDate(r.since)) b.since = r.since;
      if (Array.isArray(r.skip)) b.skip = r.skip.filter(isDate).slice(-60);
    } else continue;
    out.push(b);
  }
  return out.length ? out.slice(0, 100) : undefined;
}

/** Bloki obowiązujące danego dnia, od najwcześniejszego. */
export function blocksOn(blocks: readonly TimeBlock[] | undefined, date: ISODate): TimeBlock[] {
  return (blocks ?? [])
    .filter((b) => (b.date ? b.date === date : !!b.days?.includes(dow(date)) && (!b.since || date >= b.since) && !b.skip?.includes(date)))
    .sort((a, b) => a.from.localeCompare(b.from));
}

/** Bloki z dni `from`–`to` jako wizyty tylko w pamięci (rodzaj = nazwa bloku), do kolizji, wolnych okien i rysowania. */
export function blockAppts(blocks: readonly TimeBlock[] | undefined, from: ISODate, to: ISODate): Appointment[] {
  if (!blocks?.length) return [];
  const out: Appointment[] = [];
  for (let d = from, n = 0; d <= to && n < 400; d = addDays(d, 1), n++)
    for (const b of blocksOn(blocks, d))
      out.push({ id: `blk:${b.id}:${d}`, clientId: BLOCK_CLIENT, date: d, time: b.from, duration: toMinutes(b.to) - toMinutes(b.from), status: 'planned', kind: b.kind });
  return out;
}

/** „pon–pt”, „wt, czw”, „tylko 13.01”. */
export function blockWhen(b: TimeBlock): string {
  if (b.date) return `tylko ${b.date.slice(8, 10)}.${b.date.slice(5, 7)}`;
  const d = b.days ?? [];
  const names = ['pon', 'wt', 'śr', 'czw', 'pt', 'sob', 'nd'];
  if (d.length === 7) return 'codziennie';
  if (d.length >= 3 && d.every((x, i) => i === 0 || x === d[i - 1] + 1)) return `${names[d[0] - 1]}–${names[d[d.length - 1] - 1]}`;
  return d.map((x) => names[x - 1]).join(', ');
}

/** Usuwa blok: jednorazowy albo cały powtarzany; `onlyDate` — tylko ten dzień powtarzanego. */
export function removeBlock(blocks: readonly TimeBlock[], id: string, onlyDate?: ISODate): TimeBlock[] {
  return blocks.flatMap((b) => {
    if (b.id !== id) return [b];
    if (onlyDate && !b.date) return [{ ...b, skip: [...(b.skip ?? []), onlyDate].slice(-60) }];
    return [];
  });
}
