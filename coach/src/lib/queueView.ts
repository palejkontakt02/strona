import type { Change } from '../data/db';
import type { QueuedCall, Rejected } from '../data/callQueue';
import { changeKey } from '../data/outbox';
import { addDays, localDay } from './dates';

/**
 * Co czeka w telefonie (funkcje 212 i 249): czytelny widok kolejek offline. Tylko odczyt:
 * kolejność, scalanie i wysyłka zostają w data/outbox.ts i data/callQueue.ts.
 */
export type WaitIcon = 'dumbbell' | 'chat' | 'heart' | 'cal' | 'clipboard' | 'edit' | 'users';

export interface WaitItem {
  /** Klucz rekordu albo wywołania (jak w kolejce). */
  key: string;
  icon: WaitIcon;
  label: string;
  /** Kiedy trafiło do kolejki; brak = zapisane wcześniejszą wersją aplikacji. */
  at?: string;
}
export interface SentItem extends WaitItem {
  sentAt: string;
}

const COL: Record<string, [WaitIcon, string]> = {
  sessions: ['dumbbell', 'Trening'],
  clients: ['users', 'Karta'],
  plans: ['clipboard', 'Plan'],
  appointments: ['cal', 'Wizyta'],
  library: ['dumbbell', 'Ćwiczenie'],
  locations: ['clipboard', 'Miejsce'],
  trainer_notes: ['clipboard', 'Notatka'],
  groups: ['users', 'Grupa'],
  group_classes: ['cal', 'Zajęcia'],
};
const day = (iso: string) => `${Number(iso.slice(8, 10))}.${iso.slice(5, 7)}`;
const cut = (t: string, n = 60) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);

export function changeItem(c: Change, at?: string, nameOf: (clientId: string) => string | undefined = () => undefined): WaitItem {
  const [icon, word] = COL[c.col] ?? ['clipboard', 'Zmiana'];
  const key = changeKey(c);
  if (c.op === 'del') return { key, icon, label: `${word}: usunięcie`, at };
  const it = c.item as { name?: string; workoutName?: string; title?: string; date?: string; clientId?: string };
  const who = it.clientId ? nameOf(it.clientId) : undefined;
  const what = it.workoutName ?? it.name ?? it.title ?? (it.date ? day(it.date) : undefined);
  return { key, icon, label: cut([word, what, who].filter(Boolean).join(', ')), at };
}

export function callItem(c: QueuedCall): WaitItem {
  const icon: WaitIcon = c.method === 'addClientNote' ? 'chat' : c.method === 'saveCheckin' || c.method === 'saveHabitDay' ? 'heart' : c.method === 'addMeasurement' ? 'edit' : 'clipboard';
  // „Samopoczucie · 2027-01-14” → „Samopoczucie, 14.01”
  return { key: c.key, icon, label: cut(c.label.replace(/ · (\d{4}-\d{2}-\d{2})/, (_, d: string) => `, ${day(d)}`)), at: c.at };
}

const DAYS = ['od niedzieli', 'od poniedziałku', 'od wtorku', 'od środy', 'od czwartku', 'od piątku', 'od soboty'];
/** „od 14:20”, „od wczoraj”, „od środy”, „od 3.01”. */
export function sinceText(at: string | undefined, now = new Date()): string {
  const d = at ? new Date(at) : null;
  if (!d || Number.isNaN(d.getTime())) return 'od dawna';
  const iso = localDay(d.toISOString());
  const today = localDay(now.toISOString());
  if (iso >= today) return `od ${clock(at!)}`;
  if (iso === addDays(today, -1)) return 'od wczoraj';
  return iso > addDays(today, -7) ? DAYS[d.getDay()] : `od ${day(iso)}`;
}
export const clock = (at: string) => new Date(at).toLocaleTimeString('pl-PL', { hour: 'numeric', minute: '2-digit' });

/** Czasy wejścia do kolejki: zostają te, które wciąż czekają; nowym wpisom dopisujemy chwilę. */
export function stampTimes(prev: Record<string, string>, keys: readonly string[], now = new Date()): Record<string, string> {
  return Object.fromEntries(keys.map((k) => [k, prev[k] ?? now.toISOString()]));
}

/** Gdzie jest zapis: w telefonie (czeka, leci albo odrzucony) czy już u trenera. */
export type Where = 'empty' | 'phone' | 'sent';
export const whereIs = (key: string, unsent: ReadonlySet<string>, rejected: readonly Rejected[]): Where =>
  unsent.has(key) || rejected.some((r) => (r.change ? changeKey(r.change) : r.call?.key) === key) ? 'phone' : 'sent';

/** Odmowa bazy po ludzku; treść techniczna zostaje w pliku do pobrania. */
export function reasonText(error: string): string {
  if (/42501|permission|row-level|Brak dostępu/i.test(error)) return 'Brak zgody na ten zapis. Być może zmienił się dostęp do tej osoby.';
  if (/22001|too long|za dług|limit|payload|413|za duż/i.test(error)) return 'Za duże. Serwer nie przyjmuje takiego rozmiaru.';
  if (/23503|violates foreign key|nie istnieje/i.test(error)) return 'Tej osoby albo planu już nie ma w aplikacji.';
  if (/PGRST2|42883|42P01|OUTDATED/i.test(error)) return 'Aplikacja trenera wymaga aktualizacji. Spróbuj później.';
  return 'Nie przeszło. Spróbuj jeszcze raz albo pobierz kopię.';
}
