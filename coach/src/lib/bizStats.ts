import type { Appointment, Client, ClientSource, ISODate, Location, TrainerNotes, TrainingSession, YearMonth } from '../domain';
import { shiftMonth } from './billing';
import { addDays, daysBetween } from './dates';
import { paidRows } from './paymentsReport';
import { coopStart } from './coopSummary';

/* „Liczby Twojego biznesu”: podopieczni, retencja, odejścia, przychód, treningi, źródła — tylko odczyt istniejących danych. */

export type BizPeriod = 'month' | 'quarter' | 'year';
export const BIZ_PERIOD_LABEL: Record<BizPeriod, string> = { month: 'Miesiąc', quarter: 'Kwartał', year: 'Rok' };

export const SOURCES: readonly ClientSource[] = ['polecenie', 'strona', 'instagram', 'google', 'inne'];
export const SOURCE_LABEL: Record<ClientSource, string> = { polecenie: 'Polecenie', strona: 'Strona', instagram: 'Instagram', google: 'Google', inne: 'Inne' };

export const END_REASONS = ['Cel osiągnięty', 'Brak czasu', 'Finanse', 'Przeprowadzka', 'Zdrowie', 'Brak motywacji', 'Inne'] as const;

export interface Range {
  from: ISODate;
  to: ISODate;
}

export interface PeriodRange extends Range {
  prev: Range;
  /** Miesiące okresu (do sumowania wpłat). */
  months: YearMonth[];
  prevMonths: YearMonth[];
}

const monthEnd = (ym: YearMonth): ISODate => addDays(`${shiftMonth(ym, 1)}-01`, -1);
const monthsOf = (first: YearMonth, n: number) => Array.from({ length: n }, (_, i) => shiftMonth(first, i));

/** Bieżący okres kalendarzowy (miesiąc / kwartał / rok) i poprzedni tej samej długości. */
export function periodRange(kind: BizPeriod, today: ISODate): PeriodRange {
  const ym = today.slice(0, 7);
  const m = Number(ym.slice(5, 7));
  const n = kind === 'month' ? 1 : kind === 'quarter' ? 3 : 12;
  const first = kind === 'month' ? ym : kind === 'quarter' ? shiftMonth(ym, -((m - 1) % 3)) : `${ym.slice(0, 4)}-01`;
  const months = monthsOf(first, n);
  const prevMonths = monthsOf(shiftMonth(first, -n), n);
  return {
    from: `${months[0]}-01`,
    to: monthEnd(months[n - 1]),
    prev: { from: `${prevMonths[0]}-01`, to: monthEnd(prevMonths[n - 1]) },
    months,
    prevMonths,
  };
}

/** Koniec współpracy: data zapisana przy zakończeniu, a dla starszych wpisów ostatni trening (szacunek). */
export function coopEnd(c: Pick<Client, 'status' | 'endedAt'>, sessions: Pick<TrainingSession, 'date'>[], start: ISODate | null): { date: ISODate; estimated: boolean } | null {
  if (c.status !== 'zakończony') return null;
  if (c.endedAt) return { date: c.endedAt, estimated: false };
  const last = sessions.map((s) => s.date).sort().pop();
  const d = last ?? start;
  return d ? { date: d, estimated: true } : null;
}

interface Life {
  client: Client;
  start: ISODate | null;
  end: { date: ISODate; estimated: boolean } | null;
}

function lives(clients: Client[], sessions: TrainingSession[]): Life[] {
  const by = new Map<string, TrainingSession[]>();
  for (const s of sessions) {
    const l = by.get(s.clientId);
    if (l) l.push(s);
    else by.set(s.clientId, [s]);
  }
  return clients.map((client) => {
    const ss = by.get(client.id) ?? [];
    const start = coopStart(client, ss);
    return { client, start, end: coopEnd(client, ss, start) };
  });
}

/** W trakcie współpracy danego dnia (zaczęli wcześniej, nie zakończyli do tego dnia). */
const activeOn = (l: Life, d: ISODate) => !!l.start && l.start <= d && (!l.end || l.end.date > d);

export interface BizInput {
  clients: Client[];
  sessions: TrainingSession[];
  appointments?: Appointment[];
  locations?: Location[];
  /** Prywatne notatki trenera — stąd powód zakończenia współpracy (endReason). */
  trainerNotes?: TrainerNotes[];
}

/** Powód zakończenia: z notatek trenera, a dla starszych zapisów z danych klienta. */
export function endReasonOf(client: Pick<Client, 'id' | 'endReason'>, notes: TrainerNotes[] = []): string | undefined {
  const r = notes.find((n) => n.clientId === client.id)?.endReason ?? client.endReason;
  return r?.trim() || undefined;
}

export interface SourceBar {
  key: ClientSource;
  label: string;
  count: number;
}

export interface BizStats {
  range: PeriodRange;
  /** Dzień, do którego liczony jest okres (dziś albo koniec okresu). */
  asOf: ISODate;
  active: { now: number; atStart: number; diff: number };
  /** Spośród tych, którzy zaczęli ≥ 6 mies. temu: ilu zostało co najmniej 6 miesięcy. */
  retention6: { eligible: number; stayed: number; pct: number | null };
  ended: { count: number; estimated: number; topReason: { reason: string; count: number } | null };
  revenue: { total: number; prev: number; diff: number; pct: number | null };
  /** Średni czas współpracy w miesiącach (wszyscy z datą startu). */
  avgMonths: number | null;
  sessions: { count: number; prev: number };
  /** Odbyte wizyty w kalendarzu w okresie. */
  visits: number;
  /** Nowi w okresie (wg startu współpracy). */
  newClients: number;
  /** Źródła: nowi w okresie oraz wszyscy podopieczni. */
  sources: { period: SourceBar[]; all: SourceBar[]; periodUnknown: number; allUnknown: number };
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const pctOf = (a: number, b: number) => (b ? Math.round(((a - b) / b) * 1000) / 10 : null);
const inRange = (d: string | undefined, r: Range) => !!d && d >= r.from && d <= r.to;

function bars(list: Client[]): { bars: SourceBar[]; unknown: number } {
  const counts = new Map<ClientSource, number>();
  let unknown = 0;
  for (const c of list) {
    if (c.source && (SOURCES as readonly string[]).includes(c.source)) counts.set(c.source, (counts.get(c.source) ?? 0) + 1);
    else unknown++;
  }
  return {
    bars: SOURCES.map((k) => ({ key: k, label: SOURCE_LABEL[k], count: counts.get(k) ?? 0 }))
      .filter((b) => b.count > 0)
      .sort((a, b) => b.count - a.count),
    unknown,
  };
}

export function bizStats(input: BizInput, kind: BizPeriod, today: ISODate): BizStats {
  const range = periodRange(kind, today);
  const asOf = today < range.to ? today : range.to;
  const cur: Range = { from: range.from, to: asOf };
  const ls = lives(input.clients, input.sessions);

  // aktywni: teraz wg statusu (bez pauzy), na początku okresu wg dat współpracy (bez osób dziś na pauzie — nie wiemy, od kiedy)
  const now = input.clients.filter((c) => c.status === 'aktywny').length;
  const atStart = ls.filter((l) => l.client.status !== 'pauza' && activeOn(l, addDays(range.from, -1))).length;

  const sixAgo = addDays(today, -182);
  const eligible = ls.filter((l) => l.start && l.start <= sixAgo);
  const stayed = eligible.filter((l) => daysBetween(l.start!, l.end?.date ?? today) >= 182).length;

  const endedL = ls.filter((l) => l.end && inRange(l.end.date, cur));
  const reasons = new Map<string, number>();
  for (const l of endedL) {
    const r = endReasonOf(l.client, input.trainerNotes);
    if (r) reasons.set(r, (reasons.get(r) ?? 0) + 1);
  }
  const topReason = [...reasons.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pl'))[0];

  const label = () => '';
  const sumMonths = (ms: YearMonth[]) => round2(ms.reduce((a, m) => a + paidRows(input, m, label).reduce((x, r) => x + r.amount, 0), 0));
  const total = sumMonths(range.months);
  const prev = sumMonths(range.prevMonths);

  const withStart = ls.filter((l) => l.start && l.start <= today);
  const avgDays = withStart.length ? withStart.reduce((a, l) => a + Math.max(0, daysBetween(l.start!, l.end?.date ?? today)), 0) / withStart.length : null;

  const newL = ls.filter((l) => inRange(l.start ?? undefined, cur));
  const p = bars(newL.map((l) => l.client));
  const a = bars(input.clients);

  return {
    range,
    asOf,
    active: { now, atStart, diff: now - atStart },
    retention6: { eligible: eligible.length, stayed, pct: eligible.length ? Math.round((stayed / eligible.length) * 100) : null },
    ended: { count: endedL.length, estimated: endedL.filter((l) => l.end!.estimated).length, topReason: topReason ? { reason: topReason[0], count: topReason[1] } : null },
    revenue: { total, prev, diff: round2(total - prev), pct: pctOf(total, prev) },
    avgMonths: avgDays == null ? null : Math.round((avgDays / 30.44) * 10) / 10,
    sessions: { count: input.sessions.filter((s) => inRange(s.date, cur)).length, prev: input.sessions.filter((s) => inRange(s.date, range.prev)).length },
    visits: (input.appointments ?? []).filter((x) => x.status === 'done' && inRange(x.date, cur)).length,
    newClients: newL.length,
    sources: { period: p.bars, all: a.bars, periodUnknown: p.unknown, allUnknown: a.unknown },
  };
}
