/**
 * 230. Dzień trenera jako jedna oś: wizyty, przerwy i wolne okna w stałej skali (godzina ma zawsze tę samą wysokość).
 * Wolne okna liczy lib/freeSlots.ts (godziny pracy, blokady, urlop); tu tylko układ. Czyste funkcje, testy obok.
 */
import type { Db } from '../data/db';
import type { Appointment, Client, ISODate } from '../domain';
import { fmtShort } from '../format';
import { isAbsent } from './absence';
import { DEFAULT_APPT_MIN } from './calendar';
import { hhmm, lanes, type Span } from './freeSlots';
import { offerRefused } from './moveAnswer';
import { isBlockAppt } from './timeBlocks';

/** Najkrótsza przerwa, którą warto podpisać na osi. */
export const MIN_GAP = 30;

export interface LineVisit {
  appt: Appointment;
  /** Partnerzy z pary (ta sama godzina): jeden wiersz na osi. */
  with: Appointment[];
  from: number;
  to: number;
  lane: number;
  of: number;
  block: boolean;
}
export interface LineGap {
  from: number;
  to: number;
  past: boolean;
  /** Wolny czas do wzięcia (w godzinach pracy); bez niego to zwykła przerwa. */
  free?: Span;
}
export interface DayLine {
  from: number;
  to: number;
  visits: LineVisit[];
  gaps: LineGap[];
  /** Wolne przed pierwszą i po ostatniej pozycji. */
  before?: Span;
  after?: Span;
  /** Najdłuższe wolne okno, do nagłówka. */
  widest?: Span;
  /** Wysokość godziny w px: najkrótsza wizyta musi zmieścić palec. */
  hour: number;
}

/** „7:00”, „15:30”. */
export const clock = (min: number) => hhmm(min).replace(/^0/, '');

/** 210 → „3 h 30 min”, 45 → „45 min”. */
export function spanText(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ') || '0 min';
}

/** `items`: dzisiejsze wizyty (bez odwołanych) i blokady; `free`: wolne okna od teraz. Null, gdy dzień jest pusty. */
export function dayLine(items: Appointment[], free: Span[], nowMin: number): DayLine | null {
  const pairs = new Map<string, Appointment[]>();
  for (const a of items) {
    const k = a.groupId ? `${a.groupId}|${a.time}` : a.id;
    pairs.set(k, [...(pairs.get(k) ?? []), a]);
  }
  const heads = [...pairs.values()].map((g) => ({ time: g[0].time, duration: Math.max(...g.map((a) => a.duration || DEFAULT_APPT_MIN)), g }));
  if (!heads.length) return null;
  const visits = lanes(heads).map((x): LineVisit => ({ appt: x.item.g[0], with: x.item.g.slice(1), from: x.from, to: x.to, lane: x.lane, of: x.of, block: isBlockAppt(x.item.g[0]) }));
  const from = Math.min(...visits.map((v) => v.from));
  const to = Math.max(...visits.map((v) => v.to));
  const inside = (a: number, b: number): Span | undefined =>
    free
      .map((f) => ({ from: Math.max(f.from, a), to: Math.min(f.to, b) }))
      .filter((s) => s.to - s.from >= MIN_GAP)
      .sort((x, y) => y.to - y.from - (x.to - x.from))[0];
  const gaps: LineGap[] = [];
  let end = from;
  for (const v of visits) {
    if (v.from > end) {
      const past = Math.min(v.from, nowMin);
      if (past - end >= MIN_GAP) gaps.push({ from: end, to: past, past: true });
      const start = Math.max(end, nowMin);
      if (v.from - start >= MIN_GAP) gaps.push({ from: start, to: v.from, past: false, free: inside(start, v.from) });
    }
    end = Math.max(end, v.to);
  }
  const shortest = Math.min(...visits.map((v) => v.to - v.from));
  const len = (s: Span) => s.to - s.from;
  return {
    from,
    to,
    visits,
    gaps,
    before: nowMin < from ? inside(0, from) : undefined,
    after: inside(to, 24 * 60),
    // najpierw okna między wizytami, dopiero potem czas po ostatniej
    widest: gaps.flatMap((g) => (g.free ? [g.free] : [])).sort((a, b) => len(b) - len(a))[0] ?? inside(0, from) ?? inside(to, 24 * 60),
    hour: Math.min(88, Math.max(52, Math.ceil((44 * 60) / Math.max(1, shortest)))),
  };
}

export interface GapPerson {
  client: Client;
  why: string;
}

/**
 * Kto mógłby wejść w wolną godzinę: najpierw osoby, którym nie pasował zaproponowany termin, potem aktywni
 * bez żadnej zaplanowanej wizyty (od ostatnio widzianych). Bez osób na urlopie i na chorobowym tego dnia
 * oraz bez prowadzonych tylko na odległość (nigdy nie miały wizyty, a trenują).
 */
export function gapPeople(db: Pick<Db, 'clients' | 'appointments' | 'sessions'>, date: ISODate): GapPerson[] {
  const last = new Map<string, ISODate>();
  const planned = new Map<string, Appointment[]>();
  for (const a of db.appointments) {
    if (a.status === 'cancel') continue;
    if (a.status === 'planned' && a.date >= date) planned.set(a.clientId, [...(planned.get(a.clientId) ?? []), a]);
    else if (a.date <= date && a.date > (last.get(a.clientId) ?? '')) last.set(a.clientId, a.date);
  }
  const trains = new Set(db.sessions.map((s) => s.clientId));
  const ok = db.clients.filter((c) => c.status === 'aktywny' && !isAbsent(c.absences, date));
  const refused = ok.flatMap((client) => {
    const a = (planned.get(client.id) ?? []).find((x) => offerRefused(client, x.id));
    return a && a.date !== date ? [{ client, why: `nie pasuje termin ${fmtShort(a.date)}` }] : [];
  });
  const none = ok
    .filter((c) => !planned.has(c.id) && (last.has(c.id) || !trains.has(c.id)))
    .sort((a, b) => (last.get(b.id) ?? '').localeCompare(last.get(a.id) ?? '') || a.name.localeCompare(b.name, 'pl'))
    .map((client) => ({ client, why: last.has(client.id) ? `bez terminu, ostatnio ${fmtShort(last.get(client.id)!)}` : 'bez terminu, jeszcze bez wizyty' }));
  return [...refused, ...none];
}

/** „od 11:00, zostało 40 min”, „za 25 min” albo pusto. */
export function visitTiming(from: number, to: number, nowMin: number): string {
  if (nowMin >= from && nowMin < to) return `od ${clock(from)}, zostało ${spanText(to - nowMin)}`;
  const d = from - nowMin;
  return d > 0 && d <= 180 ? `za ${spanText(d)}` : '';
}
