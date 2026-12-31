import type { Appointment, ISODate } from '../domain';
import { DEFAULT_APPT_MIN } from './calendar';
import { addDays, toMinutes } from './dates';
import { freeSlots, hhmm, type WorkHours } from './freeSlots';

/* Dni ustawowo wolne od pracy w Polsce (kalendarz trenera) i podpowiedź przełożenia wizyt, które na nie wypadają. */

export interface Holiday {
  date: ISODate;
  name: string;
  /** Krótka nazwa do nagłówka dnia w kalendarzu. */
  short: string;
}

const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** Niedziela wielkanocna (algorytm Meeusa / Jonesa / Butchera, kalendarz gregoriański). */
export function easter(year: number): ISODate {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return iso(year, month, day);
}

/** Dni wolne w danym roku (Wigilia jest wolna od 2025 r.). Rosnąco po dacie. */
export function holidaysOf(year: number): Holiday[] {
  const e = easter(year);
  const list: Holiday[] = [
    { date: iso(year, 1, 1), name: 'Nowy Rok', short: 'Nowy Rok' },
    { date: iso(year, 1, 6), name: 'Trzech Króli', short: '3 Króli' },
    { date: e, name: 'Wielkanoc', short: 'Wielkanoc' },
    { date: addDays(e, 1), name: 'Poniedziałek Wielkanocny', short: 'Pon. Wielk.' },
    { date: iso(year, 5, 1), name: 'Święto Pracy', short: '1 Maja' },
    { date: iso(year, 5, 3), name: 'Święto Konstytucji 3 Maja', short: '3 Maja' },
    { date: addDays(e, 49), name: 'Zielone Świątki', short: 'Ziel. Św.' },
    { date: addDays(e, 60), name: 'Boże Ciało', short: 'Boże Ciało' },
    { date: iso(year, 8, 15), name: 'Wniebowzięcie NMP', short: '15 sierpnia' },
    { date: iso(year, 11, 1), name: 'Wszystkich Świętych', short: 'Wsz. Św.' },
    { date: iso(year, 11, 11), name: 'Święto Niepodległości', short: '11 listop.' },
    ...(year >= 2025 ? [{ date: iso(year, 12, 24), name: 'Wigilia', short: 'Wigilia' }] : []),
    { date: iso(year, 12, 25), name: 'Boże Narodzenie', short: 'Boże Nar.' },
    { date: iso(year, 12, 26), name: 'Drugi dzień świąt', short: '2. dzień' },
  ];
  return list.sort((a, b) => a.date.localeCompare(b.date));
}

const cache = new Map<number, Map<ISODate, Holiday>>();
/** Święto w danym dniu albo null. */
export function holidayOn(date: ISODate): Holiday | null {
  const y = Number(date.slice(0, 4));
  if (!y) return null;
  let m = cache.get(y);
  if (!m) cache.set(y, (m = new Map(holidaysOf(y).map((h) => [h.date, h]))));
  return m.get(date) ?? null;
}

/** Zaplanowane wizyty wypadające w dni wolne (od `from` do `to` włącznie), bez dni oznaczonych „pracuję”. Rosnąco. */
export function holidayVisits<A extends Pick<Appointment, 'date' | 'time' | 'status'>>(appts: A[], from: ISODate, to: ISODate, working: readonly ISODate[] = []): A[] {
  return appts
    .filter((a) => a.status === 'planned' && a.date >= from && a.date <= to && !!holidayOn(a.date) && !working.includes(a.date))
    .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
}

export interface MoveProposal<A> {
  appt: A;
  date: ISODate;
  time: string;
}

type Busy = Pick<Appointment, 'date' | 'time' | 'duration' | 'status'>;

/**
 * Najbliższy wolny termin dla każdej wizyty ze święta: najpierw dzień roboczy tuż przed (nie wcześniej niż dziś),
 * potem kolejne dni po święcie (do 14 dni). Ta sama godzina, jeśli wolna, inaczej pierwsze okno, w którym mieści się wizyta.
 * Kolejne propozycje nie wchodzą sobie w drogę. Wizyty bez wolnego terminu są pomijane.
 */
export function proposeMoves<A extends Pick<Appointment, 'id' | 'date' | 'time' | 'duration' | 'status'>>(
  visits: A[],
  all: Busy[],
  today: ISODate,
  wh?: WorkHours | null,
  off?: { from: ISODate; to: ISODate } | null,
): MoveProposal<A>[] {
  const taken: Busy[] = [...all];
  const out: MoveProposal<A>[] = [];
  for (const v of visits) {
    const dur = v.duration || DEFAULT_APPT_MIN;
    const want = toMinutes(v.time);
    const days: ISODate[] = [];
    for (let d = addDays(v.date, -1), n = 0; n < 3 && d > today; d = addDays(d, -1), n++) if (!holidayOn(d)) { days.push(d); break; }
    for (let d = addDays(v.date, 1), n = 0; n < 14; d = addDays(d, 1), n++) if (!holidayOn(d)) days.push(d);
    let hit: { date: ISODate; time: string } | null = null;
    for (const d of days) {
      const slots = freeSlots(taken, d, wh, { min: dur, off });
      const same = slots.find((s) => s.from <= want && want + dur <= s.to);
      const pick = same ? want : slots[0]?.from;
      if (pick != null) {
        hit = { date: d, time: hhmm(pick) };
        break;
      }
    }
    if (!hit) continue;
    out.push({ appt: v, ...hit });
    taken.push({ date: hit.date, time: hit.time, duration: dur, status: 'planned' });
  }
  return out;
}
