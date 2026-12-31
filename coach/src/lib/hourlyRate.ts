import type { Appointment, Client, ISODate, Location } from '../domain';
import { periodRange, type BizPeriod } from './bizStats';
import { toMinutes } from './dates';

/*
 * „Realna stawka za godzinę” (Płatności → Liczby): przychód w okresie podzielony przez czas pracy.
 * Czas pracy = wizyty (czas z kalendarza) + dojazdy między różnymi miejscami w ciągu dnia (tabela w „Miejsca i kluby”)
 * + odwołane bez opłaty (zarezerwowany czas) + przerwy między wizytami krótsze niż 60 min.
 * Tylko odczyt płatności i kalendarza: nic tu nie zmienia rozliczeń.
 */

/** Czasy dojazdu w minutach: klucz `travelKey(a, b)` (para miejsc, kolejność bez znaczenia). */
export type TravelTable = Record<string, number>;

/** Przerwa krótsza niż tyle minut liczy się jako czas pracy (dłuższa to czas wolny). */
export const GAP_LIMIT = 60;
const DEFAULT_MIN = 60;

export const travelKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Czas dojazdu między miejscami (0, gdy nie ustawiony albo to samo miejsce). */
export function travelMin(t: TravelTable | undefined, a: string | undefined, b: string | undefined): number {
  if (!t || !a || !b || a === b) return 0;
  const v = t[travelKey(a, b)];
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;
}

/** Porządkuje tabelę dojazdów (zapis w profilu trenera): liczby całkowite 0–600 min, puste pary znikają. */
export function cleanTravel(raw: unknown): TravelTable | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: TravelTable = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const [a, b, ...rest] = k.split('|');
    if (!a || !b || rest.length || a === b || k.length > 200) continue;
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) continue;
    out[travelKey(a, b)] = Math.min(600, Math.round(v));
  }
  return Object.keys(out).length ? out : undefined;
}

/** Jeden zajęty termin w kalendarzu (wizyta w parze = jeden termin). */
export interface Block {
  date: ISODate;
  start: number;
  end: number;
  /** visit — odbyta / nieobecność / odwołana z opłatą (późno); cancel — odwołana bez opłaty. */
  kind: 'visit' | 'cancel';
  loc: string;
}

export interface TimeSplit {
  visits: number;
  travel: number;
  cancelled: number;
  gaps: number;
}

const emptySplit = (): TimeSplit => ({ visits: 0, travel: 0, cancelled: 0, gaps: 0 });
export const splitTotal = (s: TimeSplit) => s.visits + s.travel + s.cancelled + s.gaps;

/** Odwołana bez opłaty: odwołanie wcześniej niż 24 h przed wizytą (albo przez trenera). Późne odwołanie jest płatne. */
const paidCancel = (a: Appointment) => a.status === 'cancel' && !!a.reply?.late;

/** Terminy z kalendarza w dniach od–do (bez zaplanowanych: liczy się to, co się wydarzyło). */
export function blocks(appointments: Appointment[], from: ISODate, to: ISODate, clientLoc: (id: string) => string | undefined = () => undefined): Block[] {
  const by = new Map<string, Block>();
  for (const a of appointments) {
    if (a.date < from || a.date > to || a.status === 'planned' || !a.time) continue;
    const kind: Block['kind'] = a.status === 'cancel' && !paidCancel(a) ? 'cancel' : 'visit';
    const start = toMinutes(a.time);
    const dur = a.duration && a.duration > 0 ? a.duration : DEFAULT_MIN;
    const key = a.groupId ? `${a.groupId}|${a.date}|${a.time}` : a.id;
    const prev = by.get(key);
    const b: Block = { date: a.date, start, end: start + dur, kind, loc: a.locationId ?? clientLoc(a.clientId) ?? '' };
    if (!prev) by.set(key, b);
    else if (prev.kind === 'cancel' && kind === 'visit') by.set(key, { ...b, end: Math.max(b.end, prev.end) });
    else prev.end = Math.max(prev.end, b.end);
  }
  return [...by.values()].sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start || (a.kind === 'visit' ? -1 : 1));
}

/**
 * Czas pracy jednego dnia (bloki z tego samego dnia, posortowane). Nakładające się terminy liczą się raz.
 * Dojazd: między kolejnymi odbytymi wizytami w różnych miejscach (najwyżej tyle, ile było przerwy).
 * Przerwa: to, co zostaje z odstępu po dojeździe, jeśli krótsze niż 60 min.
 * `perLoc` dostaje minuty przypisane do miejsca: wizyta i odwołana swojemu, dojazd i przerwa następnemu terminowi.
 */
export function dayTime(day: Block[], travel?: TravelTable, perLoc?: (loc: string, part: keyof TimeSplit, min: number) => void): TimeSplit {
  const s = emptySplit();
  const add = (loc: string, part: keyof TimeSplit, min: number) => {
    if (min <= 0) return;
    s[part] += min;
    perLoc?.(loc, part, min);
  };
  let cursor: number | null = null;
  let lastLoc: string | undefined;
  for (const b of day) {
    if (cursor != null && b.start > cursor) {
      const gap = b.start - cursor;
      const tr = b.kind === 'visit' ? Math.min(gap, travelMin(travel, lastLoc, b.loc)) : 0;
      add(b.loc, 'travel', tr);
      const rest = gap - tr;
      if (rest < GAP_LIMIT) add(b.loc, 'gaps', rest);
    }
    const from = cursor != null ? Math.max(b.start, cursor) : b.start;
    add(b.loc, b.kind === 'visit' ? 'visits' : 'cancelled', b.end - from);
    cursor = cursor != null ? Math.max(cursor, b.end) : b.end;
    if (b.kind === 'visit' && b.loc) lastLoc = b.loc;
  }
  return s;
}

export interface LocRate {
  id: string;
  name: string;
  hue?: number;
  revenue: number;
  minutes: number;
  /** zł/h; null bez czasu pracy w tym miejscu. */
  rate: number | null;
}

export interface HourlyRate {
  range: { from: ISODate; to: ISODate };
  revenue: number;
  split: TimeSplit;
  totalMin: number;
  /** Przychód ÷ godziny pracy (zł/h); null, gdy brak czasu pracy. */
  real: number | null;
  /** Stawka „z cennika”: średnia cena za wizytę z płatności, przeliczona na godzinę wizyty. */
  list: number | null;
  listSource: 'payments' | 'profile' | null;
  /** Średnia cena za wizytę (zł). */
  perVisit: number | null;
  avgVisitMin: number;
  visits: number;
  cancelled: number;
  /**
   * Liczniki wizyt z kalendarza (każda osoba osobno, jak kafelek „odbyte wizyty” w Liczbach):
   * odbyte, nieobecności razem z późnymi odwołaniami (płatne) i odwołane bez opłaty.
   */
  counts: { done: number; absent: number; cancelled: number };
  days: number;
  byLocation: LocRate[];
}

export interface HourlyInput {
  clients: Client[];
  appointments: Appointment[];
  locations?: Location[];
  travel?: TravelTable;
  /** Cena pojedynczej wizyty z profilu (gdy w okresie nie ma wpłat za pojedyncze wizyty ani pakiety). */
  listPrice?: number;
  defaultDuration?: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function hourlyRate(input: HourlyInput, kind: BizPeriod, today: ISODate): HourlyRate {
  const range = periodRange(kind, today);
  const to = today < range.to ? today : range.to;
  const clientLoc = new Map(input.clients.map((c) => [c.id, c.locationId] as const));
  const bs = blocks(input.appointments, range.from, to, (id) => clientLoc.get(id));

  // czas pracy: dzień po dniu
  const split = emptySplit();
  const locMin = new Map<string, number>();
  const byDay = new Map<string, Block[]>();
  for (const b of bs) {
    const l = byDay.get(b.date);
    if (l) l.push(b);
    else byDay.set(b.date, [b]);
  }
  for (const day of byDay.values()) {
    const d = dayTime(day, input.travel, (loc, _p, min) => locMin.set(loc, (locMin.get(loc) ?? 0) + min));
    for (const k of Object.keys(split) as (keyof TimeSplit)[]) split[k] += d[k];
  }
  const totalMin = splitTotal(split);

  // przychód: jak w kafelku „Przychód w okresie” (wpłaty według daty wpłaty + wypłaty klubów, całe miesiące okresu)
  const inMonths = (d: string | undefined) => !!d && range.months.includes(d.slice(0, 7));
  let revenue = 0;
  const locRev = new Map<string, number>();
  const addRev = (loc: string, v: number) => locRev.set(loc, (locRev.get(loc) ?? 0) + v);
  // przychód podopiecznego dzielimy na miejsca jego odbytych wizyt w okresie (bez wizyt: jego miejsce z profilu)
  const visitLocs = new Map<string, string[]>();
  for (const a of input.appointments)
    if (a.date >= range.from && a.date <= to && (a.status === 'done' || a.status === 'noshow' || paidCancel(a))) {
      const l = visitLocs.get(a.clientId) ?? [];
      l.push(a.locationId ?? clientLoc.get(a.clientId) ?? '');
      visitLocs.set(a.clientId, l);
    }
  // średnia cena za wizytę: pojedyncze wizyty, pakiety (cena ÷ liczba sesji), wypłaty klubów (kwota ÷ treningi)
  let units = 0;
  let unitSum = 0;
  for (const c of input.clients)
    for (const p of c.payments) {
      if (p.status !== 'paid' || !inMonths(p.paidDate || p.date)) continue;
      revenue += p.amount;
      const ls = visitLocs.get(c.id) ?? [c.locationId ?? ''];
      for (const l of ls) addRev(l, p.amount / ls.length);
      if (p.type === 'pojedyncza') (units += 1), (unitSum += p.amount);
      else if (p.type === 'pakiet' && p.sessions && p.sessions > 0) (units += p.sessions), (unitSum += p.amount);
    }
  for (const l of input.locations ?? [])
    for (const po of l.payouts ?? [])
      if (inMonths(po.paidDate)) {
        revenue += po.amount;
        addRev(l.id, po.amount);
        if (po.sessions > 0) (units += po.sessions), (unitSum += po.amount);
      }

  const counts = { done: 0, absent: 0, cancelled: 0 };
  for (const a of input.appointments) {
    if (a.date < range.from || a.date > to) continue;
    if (a.status === 'done') counts.done++;
    else if (a.status === 'noshow' || paidCancel(a)) counts.absent++;
    else if (a.status === 'cancel') counts.cancelled++;
  }

  const visitBlocks = bs.filter((b) => b.kind === 'visit');
  const avgVisitMin = visitBlocks.length ? visitBlocks.reduce((a, b) => a + (b.end - b.start), 0) / visitBlocks.length : input.defaultDuration || DEFAULT_MIN;
  const perVisit = units ? unitSum / units : input.listPrice && input.listPrice > 0 ? input.listPrice : null;
  const listSource = units ? 'payments' : perVisit != null ? 'profile' : null;

  const locName = new Map((input.locations ?? []).map((l) => [l.id, l] as const));
  const keys = new Set([...locMin.keys(), ...locRev.keys()]);
  const byLocation: LocRate[] = [...keys]
    .map((id) => {
      const minutes = locMin.get(id) ?? 0;
      const rev = round2(locRev.get(id) ?? 0);
      const l = locName.get(id);
      return { id, name: l?.name ?? 'Bez miejsca', hue: l?.hue, revenue: rev, minutes, rate: minutes ? round2(rev / (minutes / 60)) : null };
    })
    .filter((x) => x.minutes > 0 || x.revenue > 0)
    .sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1) || b.revenue - a.revenue);

  revenue = round2(revenue);
  return {
    range: { from: range.from, to },
    revenue,
    split,
    totalMin,
    real: totalMin ? round2(revenue / (totalMin / 60)) : null,
    list: perVisit != null ? round2((perVisit * 60) / avgVisitMin) : null,
    listSource,
    perVisit: perVisit != null ? round2(perVisit) : null,
    avgVisitMin: Math.round(avgVisitMin),
    visits: visitBlocks.length,
    cancelled: bs.length - visitBlocks.length,
    counts,
    days: byDay.size,
    byLocation,
  };
}

/** „12 h 30 min”, „45 min”. */
export function fmtHours(min: number): string {
  const m = Math.round(min);
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (!h) return `${r} min`;
  return r ? `${h} h ${r} min` : `${h} h`;
}
