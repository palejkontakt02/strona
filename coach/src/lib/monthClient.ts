import type { Client, ISODate, TrainingSession, YearMonth } from '../domain';
import { fmtLifted } from './athleteWeek';
import { localDay } from './dates';
import { records } from './strength';
import { tonnage } from './load';

/*
 * Raport miesięczny dla podopiecznego: frekwencja, podniesiony ciężar, rekordy, pomiary i ból w jednym miesiącu.
 * Gotowy 1. dnia kolejnego miesiąca; osoby z mniej niż 2 treningami w miesiącu są pomijane.
 */

export const MONTH_MIN_SESSIONS = 2;

export interface MonthClient {
  clientId: string;
  name: string;
  month: YearMonth;
  done: number;
  /** Zakładana liczba treningów (dni w tygodniu × tygodnie miesiąca), gdy trener ją ustawił. */
  goal?: number;
  kg: number;
  records: { name: string; load: string; reps: string }[];
  measures: { label: string; from: number; to: number; unit: string }[];
  /** Najwyższy zgłoszony ból w miesiącu (0–10). */
  painMax?: number;
  paid: number;
  ready: boolean;
}

const num = (v: unknown) => String(v ?? '').replace('.', ',');
export const prevMonth = (today: ISODate): YearMonth => {
  const d = new Date(`${today.slice(0, 7)}-15T12:00:00`);
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
export const monthName = (m: YearMonth) => new Date(`${m}-15T12:00:00`).toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' });

export function monthClient(client: Client, sessions: TrainingSession[], month: YearMonth): MonthClient {
  const mine = sessions.filter((s) => s.clientId === client.id);
  const inMonth = mine.filter((s) => s.date.startsWith(month));
  const recs = records(mine).filter((r) => r.date.startsWith(month));
  const byName = new Map<string, (typeof recs)[number]>();
  for (const r of recs) if (!byName.has(r.name) || r.e1 > byName.get(r.name)!.e1) byName.set(r.name, r);
  const ms = [...(client.measurements ?? []), ...(client.selfMeasurements ?? []).filter((m) => !m.hidden)].filter((m) => m.date.startsWith(month)).sort((a, b) => a.date.localeCompare(b.date));
  const measures: MonthClient['measures'] = [];
  for (const [k, label, unit] of [['weight', 'Masa ciała', 'kg'], ['waist', 'Obwód pasa', 'cm']] as const) {
    const vals = ms.map((m) => m[k]).filter((v): v is number => typeof v === 'number');
    if (vals.length >= 2 && vals[0] !== vals[vals.length - 1]) measures.push({ label, from: vals[0], to: vals[vals.length - 1], unit });
  }
  const pains = inMonth.map((s) => s.pain).filter((p): p is number => typeof p === 'number' && p > 0);
  const goal = client.daysPerWeek ? Math.round(client.daysPerWeek * 4.3) : undefined;
  return {
    clientId: client.id,
    name: client.name,
    month,
    done: inMonth.length,
    goal,
    kg: Math.round(inMonth.reduce((a, s) => a + tonnage(s), 0)),
    records: [...byName.values()].sort((a, b) => b.gain - a.gain).slice(0, 5).map((r) => ({ name: r.name, load: num(r.load), reps: num(r.reps) })),
    measures,
    painMax: pains.length ? Math.max(...pains) : undefined,
    paid: (client.payments ?? []).filter((p) => p.status === 'paid' && (p.paidDate || p.date).startsWith(month)).reduce((a, p) => a + p.amount, 0),
    ready: inMonth.length >= MONTH_MIN_SESSIONS,
  };
}

/** Treść raportu do rozmowy (zwykły tekst, kilka linii). */
export function monthMessage(r: MonthClient, comment = ''): string {
  const lines = [`Raport miesięczny: ${monthName(r.month)}`, `Treningi: ${r.done}${r.goal ? ` z ${r.goal}` : ''}${r.kg > 0 ? `, łączny ciężar ${fmtLifted(r.kg)}` : ''}.`];
  if (r.records.length) lines.push(`Rekordy: ${r.records.map((x) => `${x.name} ${x.load} kg × ${x.reps}`).join('; ')}.`);
  if (r.measures.length) lines.push(`Pomiary: ${r.measures.map((m) => `${m.label.toLowerCase()} ${num(m.from)} → ${num(m.to)} ${m.unit}`).join('; ')}.`);
  if (comment.trim()) lines.push(comment.trim());
  return lines.join('\n');
}

/** Czy raport tego miesiąca poszedł już w rozmowie. */
export const monthSent = (c: Pick<Client, 'replies'>, month: YearMonth) => (c.replies ?? []).some((x) => x.text.startsWith(`Raport miesięczny: ${monthName(month)}`));

/** Ile dni temu zrobiono kopię (null = nigdy na tym urządzeniu). */
export function backupAge(lastISO: string | null | undefined, today: ISODate): number | null {
  if (!lastISO || !/^\d{4}-\d{2}-\d{2}/.test(lastISO)) return null;
  return Math.max(0, Math.round((new Date(`${today}T12:00:00`).getTime() - new Date(`${localDay(lastISO)}T12:00:00`).getTime()) / 864e5));
}
/** Przypomnienie: 1. dnia miesiąca albo gdy kopia ma ponad 31 dni (i w tym miesiącu jeszcze jej nie było). */
export function backupDue(lastISO: string | null | undefined, today: ISODate, remind: boolean): boolean {
  if (!remind) return false;
  const age = backupAge(lastISO, today);
  if (age == null) return true;
  return localDay(lastISO!).slice(0, 7) < today.slice(0, 7) && (today.slice(8, 10) === '01' || age > 31);
}
