/**
 * Historia treningów jako oś czasu (aplikacja podopiecznego → Plan → Historia): podział na miesiące z licznikiem,
 * rekordy przy treningu, przerwy jako osobny wpis z powodem (gdy była zgłoszona nieobecność).
 * Czyste funkcje, testy w historyTimeline.test.ts.
 */
import type { Absence, ISODate, TrainingSession, YearMonth } from '../domain';
import { plural } from '../format';
import { ABSENCE_REASONS, validAbsences } from './absence';
import { addDays, daysBetween } from './dates';
import { num } from './parse';
import type { PersonalRecord } from './strength';

export const HISTORY_FILTERS = ['wszystko', 'rekordy', 'z trenerem'] as const;
export type HistoryFilter = (typeof HISTORY_FILTERS)[number];

export type TimelineItem =
  | { kind: 'session'; session: TrainingSession; /** „rekord 100 kg” */ record?: string; withTrainer: boolean }
  | { kind: 'gap'; from: ISODate; to: ISODate; days: number; reason?: string };

export interface MonthGroup {
  month: YearMonth;
  /** „Grudzień 2026”. */
  title: string;
  sessions: number;
  records: number;
  /** „9 treningów · 2 rekordy”. */
  summary: string;
  items: TimelineItem[];
}

/** Od ilu dni bez treningu przerwa dostaje własny wpis. */
export const GAP_DAYS = 8;

const monthTitle = (ym: YearMonth) => {
  const t = new Date(`${ym}-15T12:00:00`).toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' });
  return t.charAt(0).toLocaleUpperCase('pl') + t.slice(1);
};

/** Rekord treningu: najcięższa rekordowa seria z tego dnia w ćwiczeniach tego treningu. */
export function sessionRecord(s: TrainingSession, recs: PersonalRecord[]): string | undefined {
  const names = new Set(s.exercises.map((e) => e.name));
  let best: number | null = null;
  for (const r of recs) {
    if (r.date !== s.date || !names.has(r.name)) continue;
    const l = num(r.load);
    if (l != null && (best == null || l > best)) best = l;
  }
  return best == null ? undefined : `rekord ${best.toLocaleString('pl-PL', { maximumFractionDigits: 2 })} kg`;
}

/** Powód przerwy: zgłoszona nieobecność, która pokrywa się z przerwą. */
function gapReason(from: ISODate, to: ISODate, absences: Absence[]): string | undefined {
  const a = absences.find((x) => x.from <= to && x.to >= from);
  return a ? ABSENCE_REASONS.find(([k]) => k === a.reason)?.[1]?.toLocaleLowerCase('pl') : undefined;
}

/**
 * Miesiące od najnowszego, w każdym treningi od najnowszego. Przerwy (co najmniej `GAP_DAYS` dni bez treningu)
 * tylko w widoku „wszystko”; wpis przerwy trafia do miesiąca, w którym się skończyła.
 */
export function historyTimeline(sessions: TrainingSession[], recs: PersonalRecord[], absences: Absence[] | undefined, filter: HistoryFilter, isSolo: (s: TrainingSession) => boolean): MonthGroup[] {
  const desc = [...sessions].filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s.date)).sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  const abs = validAbsences(absences);
  const groups = new Map<YearMonth, MonthGroup>();
  const groupOf = (ym: YearMonth) => {
    let g = groups.get(ym);
    if (!g) {
      g = { month: ym, title: monthTitle(ym), sessions: 0, records: 0, summary: '', items: [] };
      groups.set(ym, g);
    }
    return g;
  };
  desc.forEach((s, i) => {
    const record = sessionRecord(s, recs);
    const withTrainer = !isSolo(s);
    const g = groupOf(s.date.slice(0, 7));
    g.sessions++;
    if (record) g.records++;
    const show = filter === 'wszystko' || (filter === 'rekordy' ? !!record : withTrainer);
    if (show) g.items.push({ kind: 'session', session: s, record, withTrainer });
    const older = desc[i + 1];
    if (filter === 'wszystko' && older) {
      const days = daysBetween(older.date, s.date) - 1;
      if (days >= GAP_DAYS) {
        const from = addDays(older.date, 1);
        const to = addDays(s.date, -1);
        groupOf(to.slice(0, 7)).items.push({ kind: 'gap', from, to, days, reason: gapReason(from, to, abs) });
      }
    }
  });
  const out = [...groups.values()].sort((a, b) => b.month.localeCompare(a.month));
  for (const g of out) {
    // przerwa dopisana do wcześniejszego miesiąca przed jego treningami: ustaw kolejność po dacie
    g.items.sort((a, b) => (b.kind === 'gap' ? b.to : b.session.date).localeCompare(a.kind === 'gap' ? a.to : a.session.date));
    g.summary = `${g.sessions} ${plural(g.sessions, 'trening', 'treningi', 'treningów')}${g.records ? ` · ${g.records} ${plural(g.records, 'rekord', 'rekordy', 'rekordów')}` : ''}`;
  }
  return out.filter((g) => g.items.length > 0);
}

/** „10–18 gru”, „28 lis – 6 gru”. */
export function gapRange(from: ISODate, to: ISODate): string {
  const d = (iso: ISODate) => new Date(`${iso}T12:00:00`);
  const mon = (iso: ISODate) => d(iso).toLocaleDateString('pl-PL', { month: 'short' }).replace('.', '');
  if (from.slice(0, 7) === to.slice(0, 7)) return `${d(from).getDate()}–${d(to).getDate()} ${mon(to)}`;
  return `${d(from).getDate()} ${mon(from)} – ${d(to).getDate()} ${mon(to)}`;
}
