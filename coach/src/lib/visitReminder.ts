/**
 * Przypomnienie podopiecznego o wizycie (push). Trener wybiera tryb w Ustawieniach → Mój profil → „Wizyty i godziny pracy”:
 * - „rano tego dnia” (domyślnie) — poranne „Masz dziś trening” o 7:00 (push_daily_reminders, sekcje 20/26);
 * - „2 godziny przed” — push, gdy do wizyty zostało od 1 do 3 godzin (pierwsze sprawdzenie o pełnej godzinie,
 *   zwykle dokładnie 2 godziny przed), raz na wizytę;
 * - „wieczorem dzień wcześniej” — o 20:00 push o jutrzejszych wizytach, raz na dzień.
 * Przy trybie 2 h / wieczór poranne przypomnienie dotyczy tylko treningów z planu (bez wizyt), żeby się nie dublowało.
 * Tę samą regułę liczy baza (hardening.sql, sekcja 42, push_visit_reminders, harmonogram co godzinę).
 * Tu: podgląd treści w profilu trenera i testy.
 */
import type { Appointment, ISODate, Location } from '../domain';
import { addDays, daysBetween, todayISO, toMinutes } from './dates';

export type VisitReminderMode = 'morning' | 'before2h' | 'evening';

export const VISIT_REMINDER_OPTIONS: { mode: VisitReminderMode; label: string; hint: string }[] = [
  { mode: 'morning', label: 'Rano tego dnia', hint: 'O 7:00 w dniu wizyty, razem z treningiem z planu.' },
  { mode: 'before2h', label: '2 godziny przed', hint: 'Około 2 godziny przed wizytą (sprawdzamy o pełnych godzinach).' },
  { mode: 'evening', label: 'Wieczorem dzień wcześniej', hint: 'O 20:00 dzień przed wizytą.' },
];

/** Godzina porannego przypomnienia i wieczornego (czas lokalny). */
export const MORNING_HOUR = 7;
export const EVENING_HOUR = 20;
/** „2 godziny przed”: push, gdy do wizyty zostało od MIN do MAX minut (liczone od pełnej godziny sprawdzenia). */
export const BEFORE_MIN = 60;
export const BEFORE_MAX = 180;

export const isVisitReminderMode = (x: unknown): x is VisitReminderMode => x === 'morning' || x === 'before2h' || x === 'evening';

/** Tryb z profilu trenera (brak / zły zapis = rano). */
export const visitReminderMode = (p: { visitReminder?: unknown } | null | undefined): VisitReminderMode => (isVisitReminderMode(p?.visitReminder) ? p!.visitReminder : 'morning');

/** Czy poranne przypomnienie obejmuje wizyty (tylko w trybie „rano”). */
export const morningIncludesVisits = (mode: VisitReminderMode) => mode === 'morning';

/** Wizyta, o której można przypominać (zaplanowana, bez zapisanego treningu, poprawna data i godzina). */
export const remindable = (a: Pick<Appointment, 'status' | 'sessionId' | 'date' | 'time'>) =>
  a.status === 'planned' && !a.sessionId && /^\d{4}-\d{2}-\d{2}$/.test(a.date) && /^\d{1,2}:\d{2}$/.test(a.time ?? '');

/** Minuty od pełnej godziny `now` (moment sprawdzenia) do początku wizyty. */
export function minutesUntil(a: Pick<Appointment, 'date' | 'time'>, now: Date): number {
  const today = todayISO(now);
  return daysBetween(today, a.date) * 1440 + toMinutes(a.time) - now.getHours() * 60;
}

/** Czy przy sprawdzeniu o tej godzinie (`now`) wysłać przypomnienie o tej wizycie (bez deduplikacji). */
export function reminderDue(a: Pick<Appointment, 'status' | 'sessionId' | 'date' | 'time'>, mode: VisitReminderMode, now: Date): boolean {
  if (!remindable(a)) return false;
  const today = todayISO(now);
  const h = now.getHours();
  if (mode === 'morning') return h === MORNING_HOUR && a.date === today;
  if (mode === 'evening') return h === EVENING_HOUR && a.date === addDays(today, 1);
  const m = minutesUntil(a, now);
  return m >= BEFORE_MIN && m < BEFORE_MAX;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Kiedy pójdzie przypomnienie: data i godzina („2026-10-26”, „15:00”). */
export function reminderSendAt(a: Pick<Appointment, 'date' | 'time'>, mode: VisitReminderMode): { date: ISODate; time: string } {
  if (mode === 'morning') return { date: a.date, time: `${pad(MORNING_HOUR)}:00` };
  if (mode === 'evening') return { date: addDays(a.date, -1), time: `${pad(EVENING_HOUR)}:00` };
  // pierwsza pełna godzina, gdy do wizyty zostaje mniej niż BEFORE_MAX minut
  const t = toMinutes(a.time) - BEFORE_MAX;
  const hourMin = Math.floor(t / 60) * 60 + 60;
  const dayShift = Math.floor(hourMin / 1440);
  const inDay = hourMin - dayShift * 1440;
  return { date: addDays(a.date, dayShift), time: `${pad(Math.floor(inDay / 60))}:00` };
}

/** „godzinę”, „2 godziny”, „2,5 godziny”, „1 godz. 45 min”. */
export function inHours(min: number): string {
  if (min === 60) return 'godzinę';
  if (min % 60 === 0) return `${min / 60} godziny`;
  if (min % 60 === 30) return `${Math.floor(min / 60)},5 godziny`;
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} godz. ${min % 60} min`;
}

/** „09:00” → „9:00”. */
export const shortTime = (t: string) => t.replace(/^0(\d)/, '$1');

/** Miejsce wizyty: nazwa z listy miejsc, a bez niej opis miejsca. */
export function placeName(a: Pick<Appointment, 'locationId' | 'location'>, locations: Pick<Location, 'id' | 'name'>[] = []): string {
  const byId = a.locationId ? locations.find((l) => l.id === a.locationId)?.name?.trim() : '';
  return byId || a.location?.trim() || '';
}

type ApptLike = Pick<Appointment, 'date' | 'time' | 'kind' | 'locationId' | 'location'>;

/** „Trening o 17:00 w Studio” (rodzaj wizyty zamiast „Trening”, gdy to np. konsultacja). */
export function visitLine(a: ApptLike, locations: Pick<Location, 'id' | 'name'>[] = []): string {
  const kind = a.kind?.trim() || 'Trening';
  const place = placeName(a, locations);
  return `${kind} o ${shortTime(a.time)}${place ? ` w ${place}` : ''}`;
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** Treść push o wizycie w danym trybie (title + body), tak jak wysyła ją baza. */
export function reminderText(a: ApptLike, mode: VisitReminderMode, locations: Pick<Location, 'id' | 'name'>[] = []): { title: string; body: string } {
  const line = visitLine(a, locations);
  if (mode === 'morning') {
    const other = !!a.kind?.trim();
    return { title: other ? 'Masz dziś wizytę' : 'Masz dziś trening', body: other ? `${a.kind!.trim()} o ${a.time}` : `Wizyta o ${a.time}` };
  }
  if (mode === 'evening') return { title: 'Jutro wizyta', body: `Jutro ${lowerFirst(line)}.` };
  const send = reminderSendAt(a, mode);
  const left = daysBetween(send.date, a.date) * 1440 + toMinutes(a.time) - toMinutes(send.time);
  return { title: 'Niedługo wizyta', body: `${line}. Za ${inHours(left)}.` };
}

/** Wieczorem: kilka jutrzejszych wizyt jednego podopiecznego w jednym powiadomieniu. */
export function eveningText(appts: ApptLike[], locations: Pick<Location, 'id' | 'name'>[] = []): { title: string; body: string } | null {
  const list = [...appts].sort((x, y) => toMinutes(x.time) - toMinutes(y.time));
  if (!list.length) return null;
  if (list.length === 1) return reminderText(list[0], 'evening', locations);
  return { title: 'Jutro wizyty', body: `Jutro: ${list.map((a) => lowerFirst(visitLine(a, locations))).join(', ')}.` };
}
