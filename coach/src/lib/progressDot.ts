/**
 * 56: kropka „nowy wynik” przy zakładce Postępy u podopiecznego: nowy rekord (najcięższa seria w głównym ćwiczeniu)
 * albo nowy raport miesiąca od trenera. Co już widział, pamięta telefon; tu tylko porównanie. Testy: progressDot.test.ts.
 */
import type { ISODate, TrainingSession } from '../domain';
import type { MonthReport } from './monthReport';
import { recordBoard } from './recordBoard';

export interface ProgressMark {
  /** Data najnowszego rekordu na tablicy („” gdy brak). */
  record: string;
  /** Najnowszy raport od trenera: „miesiąc|kiedy wysłany” („” gdy brak). */
  report: string;
}

export function progressMark(sessions: TrainingSession[], reports: MonthReport[] | undefined, today: ISODate): ProgressMark {
  // rekord liczy się od drugiego treningu z ćwiczeniem (pierwszy zapis to punkt startu, nie rekord)
  const record = recordBoard(sessions, today, 8).reduce((a, r) => (r.date > r.firstDate && r.date > a ? r.date : a), '');
  const last = [...(reports ?? [])].sort((a, b) => b.sentAt.localeCompare(a.sentAt))[0];
  return { record, report: last ? `${last.id}|${last.sentAt}` : '' };
}

export const markText = (m: ProgressMark) => JSON.stringify([m.record, m.report]);
export function parseMark(raw: string | null): ProgressMark | null {
  try {
    const v = JSON.parse(raw ?? 'null') as unknown;
    return Array.isArray(v) && typeof v[0] === 'string' && typeof v[1] === 'string' ? { record: v[0], report: v[1] } : null;
  } catch {
    return null;
  }
}

/** Co nowego od ostatniej wizyty w Postępach; null: nic (albo pierwsze uruchomienie na tym telefonie). */
export function progressNews(seen: ProgressMark | null, now: ProgressMark): 'rekord' | 'raport' | null {
  if (!seen) return null;
  if (now.report && now.report !== seen.report) return 'raport';
  if (now.record && now.record > seen.record) return 'rekord';
  return null;
}
