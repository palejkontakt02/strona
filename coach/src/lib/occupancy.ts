import type { Appointment, ISODate } from '../domain';
import { addDays } from './dates';
import { busyOn, freeSlots, spansOn, type Span, type WorkHours } from './freeSlots';

/* Obłożenie tygodnia: ile godzin pracy zajmują wizyty w każdym dniu i gdzie są największe wolne okna. */

type Busy = Pick<Appointment, 'date' | 'time' | 'duration' | 'status'>;

export interface DayLoad {
  date: ISODate;
  /** Minuty pracy tego dnia (godziny pracy bez przerw i czasu prywatnego). */
  work: number;
  /** Minuty zajęte wizytami (w godzinach pracy). */
  busy: number;
  /** Wolne okna od `minWindow` minut. */
  windows: Span[];
}

export interface WeekLoad {
  days: DayLoad[];
  busy: number;
  free: number;
  /** 0–100, zaokrąglone. */
  pct: number;
  /** Największe wolne okna tygodnia (najdłuższe najpierw, najwyżej 3). */
  top: { date: ISODate; slot: Span; min: number }[];
}

/** Część wspólna przedziałów `spans` z `within`, w minutach. */
const overlap = (spans: Span[], within: Span) => spans.reduce((a, s) => a + Math.max(0, Math.min(s.to, within.to) - Math.max(s.from, within.from)), 0);

/**
 * Tydzień od poniedziałku `monday`: dni pracy z profilu, wizyty (`visits`) i bloki bez podopiecznego (`blocks`).
 * Urlop (`off`) i dni bez godzin pracy nie liczą się do obłożenia. `from` — nie pokazuj wolnych okien sprzed tego dnia.
 */
export function weekLoad(visits: Busy[], blocks: Busy[], monday: ISODate, wh?: WorkHours | null, opts: { off?: { from: ISODate; to: ISODate } | null; minWindow?: number; from?: ISODate; /** Minuty od północy: w dniu `from` bez godzin, które już minęły. */ nowMin?: number } = {}): WeekLoad {
  const minWindow = opts.minWindow ?? 180;
  const days: DayLoad[] = [];
  for (let i = 0; i < 7; i++) {
    const date = addDays(monday, i);
    const spans = spansOn(date, wh);
    const onLeave = !!opts.off && date >= opts.off.from && date <= opts.off.to;
    if (!spans.length || onLeave) continue;
    const sum = (f: (s: Span) => number) => spans.reduce((a, s) => a + f(s), 0);
    const off = busyOn(blocks, date);
    const taken = busyOn(visits, date);
    const work = Math.max(0, sum((h) => h.to - h.from - overlap(off, h)));
    const busy = Math.min(work, sum((h) => overlap(taken, h)));
    const windows = opts.from && date < opts.from ? [] : freeSlots([...visits, ...blocks], date, wh, { min: minWindow, notBefore: date === opts.from ? opts.nowMin : undefined });
    days.push({ date, work, busy, windows });
  }
  const busy = days.reduce((a, d) => a + d.busy, 0);
  const work = days.reduce((a, d) => a + d.work, 0);
  const top = days
    .flatMap((d) => d.windows.map((slot) => ({ date: d.date, slot, min: slot.to - slot.from })))
    .sort((a, b) => b.min - a.min || a.date.localeCompare(b.date))
    .slice(0, 3);
  return { days, busy, free: work - busy, pct: work ? Math.round((busy / work) * 100) : 0, top };
}

/** 330 → „5,5 h”, 360 → „6 h”. */
export const hoursText = (min: number) => `${(Math.round((min / 60) * 2) / 2).toLocaleString('pl-PL')} h`;
