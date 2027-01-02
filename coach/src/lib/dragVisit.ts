/**
 * 238. Przenoszenie wizyty palcem: gdzie są wolne miejsca, czy pod palcem jest wolno i jaka jest najbliższa wolna godzina.
 * Liczy się godziny pracy na dany dzień (lib/workWeek.ts), dzień wolny, inne wizyty i blokady, a między różnymi
 * miejscami także czas dojazdu z profilu. Czyste funkcje, testy obok.
 */
import type { Appointment, ISODate } from '../domain';
import { DEFAULT_APPT_MIN } from './calendar';
import { toMinutes } from './dates';
import { hhmm, spansOn, type Span, type WorkHours } from './freeSlots';
import { travelMin, type TravelTable } from './hourlyRate';

export const SNAP = 15;

export interface DragDay {
  date: ISODate;
  today: ISODate;
  nowMin: number;
  /** Wszystkie wizyty i blokady (`blockAppts`), także ukryte filtrem. */
  appts: Appointment[];
  workHours?: WorkHours | null;
  vacation?: { from: ISODate; to: ISODate } | null;
  travel?: TravelTable;
}

export type DropState = 'same' | 'ok' | 'busy' | 'travel' | 'off' | 'past';

export interface DropInfo {
  state: DropState;
  /** Wizyty, na które wjeżdża (kolizja albo za krótki dojazd). */
  hits: string[];
  /** Do kiedy zajęte (minuty). */
  until?: number;
  /** Najbliższa wolna godzina tego dnia (minuty). */
  suggest?: number;
}

const dur = (a: Pick<Appointment, 'duration'>) => a.duration || DEFAULT_APPT_MIN;
/** Wizyty tego dnia, które coś zajmują; przenoszona wizyta (i jej para) się nie liczy. */
const others = (a: Appointment, d: DragDay) =>
  d.appts.filter((o) => o.date === d.date && o.time && o.status !== 'cancel' && o.id !== a.id && !(a.groupId && o.groupId === a.groupId));

const inVacation = (d: DragDay) => !!d.vacation?.from && !!d.vacation.to && d.date >= d.vacation.from && d.date <= d.vacation.to;

/** Zajęte przedziały razem z dojazdem między różnymi miejscami. */
function busy(a: Appointment, d: DragDay): (Span & { id: string; hard: Span })[] {
  return others(a, d)
    .map((o) => {
      const from = toMinutes(o.time);
      const to = from + dur(o);
      const t = travelMin(d.travel, a.locationId, o.locationId);
      return { id: o.id, from: from - t, to: to + t, hard: { from, to } };
    })
    .sort((x, y) => x.from - y.from);
}

/** Wolne przedziały dnia dla tej wizyty (w godzinach pracy, dziś od teraz). */
export function dragGaps(a: Appointment, d: DragDay): Span[] {
  if (d.date < d.today || inVacation(d)) return [];
  const out: Span[] = [];
  for (const h of spansOn(d.date, d.workHours)) {
    let cur = d.date === d.today ? Math.max(h.from, Math.ceil(d.nowMin / SNAP) * SNAP) : h.from;
    for (const b of busy(a, d)) {
      if (b.to <= cur) continue;
      if (b.from >= h.to) break;
      if (b.from - cur >= dur(a)) out.push({ from: cur, to: b.from });
      cur = Math.max(cur, b.to);
    }
    if (h.to - cur >= dur(a)) out.push({ from: cur, to: h.to });
  }
  return out;
}

/** Miejsca do pokazania: jedno po drugim w każdej przerwie; bez tego, w którym wizyta już stoi. */
export function freeStarts(a: Appointment, d: DragDay): number[] {
  const own = a.date === d.date ? toMinutes(a.time) : null;
  return dragGaps(a, d).flatMap((g) => {
    const out: number[] = [];
    // przerwa, w której stoi ta wizyta, dzieli się na miejsca przed nią i za nią
    const parts = own != null && own >= g.from && own + dur(a) <= g.to ? [{ from: g.from, to: own }, { from: own + dur(a), to: g.to }] : [g];
    for (const p of parts) for (let m = p.from; m + dur(a) <= p.to; m += dur(a)) out.push(m);
    return out;
  });
}

/** Co będzie po puszczeniu wizyty o tej godzinie. */
export function dropAt(a: Appointment, d: DragDay, start: number): DropInfo {
  if (a.date === d.date && toMinutes(a.time) === start) return { state: 'same', hits: [] };
  if (d.date < d.today || (d.date === d.today && start < d.nowMin)) return { state: 'past', hits: [] };
  const end = start + dur(a);
  const all = busy(a, d);
  const over = (s: Span) => s.from < end && start < s.to;
  const gaps = dragGaps(a, d);
  // najbliższa wolna: najpierw ta po zajętym czasie, potem najbliższa w ogóle
  const near = gaps.map((g) => Math.min(Math.max(start, g.from), g.to - dur(a))).sort((x, y) => Math.abs(x - start) - Math.abs(y - start) || y - x)[0];
  const hard = all.filter((b) => over(b.hard));
  if (hard.length) {
    let until = Math.max(...hard.map((b) => b.hard.to));
    for (const b of all) if (b.hard.from <= until && b.hard.to > until && b.hard.from >= start) until = b.hard.to;
    const after = gaps.find((g) => until >= g.from && until + dur(a) <= g.to) ? until : gaps.map((g) => g.from).find((f) => f >= until && f - until <= 60);
    return { state: 'busy', hits: hard.map((b) => b.id), until, suggest: after ?? near };
  }
  const soft = all.filter(over);
  if (soft.length) return { state: 'travel', hits: soft.map((b) => b.id), suggest: near };
  if (inVacation(d) || !spansOn(d.date, d.workHours).some((h) => start >= h.from && end <= h.to)) return { state: 'off', hits: [], suggest: near };
  return { state: 'ok', hits: [] };
}

/** Minuty pod palcem przyciągnięte do kwadransa i trzymane w osi dnia. */
export const snapTo = (m: number, range: Span, duration: number) => Math.min(Math.max(Math.round(m / SNAP) * SNAP, range.from), Math.max(range.from, Math.min(range.to, 24 * 60) - duration));

export const clockOf = (m: number) => hhmm(m).replace(/^0/, '');
export const durOf = dur;
