/**
 * Automatyczne wiadomości od trenera do podopiecznego (wyzwalane zdarzeniem).
 * Czysta logika „co należy dziś wysłać” — tę samą regułę liczy baza (hardening.sql, sekcja 25,
 * funkcja auto_messages_run, codziennie o 9:00 czasu polskiego). Tu: podgląd w aplikacji i testy.
 *
 * Zasady wspólne (TS i SQL):
 * - tylko podopieczni z e-mailem (konto w aplikacji); status „zakończony” — nic, „pauza” — tylko urodziny;
 * - zdarzenia jednorazowe (pierwszy trening, N-ty trening, rekord) liczą się, gdy wypadły w ciągu ostatnich
 *   2 dni (OKNO_DNI) — włączenie reguły nie wysyła zaległych gratulacji sprzed miesięcy; to samo okno ma
 *   rocznica współpracy (3, 6, 12 miesięcy, potem co rok), żeby jeden dzień przerwy w harmonogramie jej nie zgubił;
 * - każde zdarzenie (klient + reguła + klucz) wysyłane raz (dziennik wysłanych);
 * - najwyżej jedna automatyczna wiadomość na podopiecznego dziennie (kolejność: PRIORYTET);
 *   pozostałe, jeśli wciąż aktualne, pójdą kolejnego dnia.
 */
import type { Client, ISODate, TrainingSession } from '../domain';
import { packageStatus } from './billing';
import { karnetOf } from './karnet';
import { validAbsences } from './absence';
import { addDays, daysBetween, todayISO } from './dates';
import { records } from './strength';
import { plural } from '../format';

export type AutoKind = 'first' | 'inactive' | 'record' | 'package' | 'birthday' | 'milestone' | 'anniversary' | 'pkgExpiry';

export interface AutoRule {
  on: boolean;
  text: string;
  /** inactive: liczba dni bez treningu (domyślnie 7). */
  days?: number;
  /** package: wysyłka, gdy w pakiecie zostało ≤ N treningów (domyślnie 2). */
  left?: number;
  /** milestone: które treningi z kolei (domyślnie 10, 25, 50, 100). */
  counts?: number[];
  /** anniversary: po ilu miesiącach współpracy (domyślnie 3, 6, 12); potem zawsze co 12 miesięcy (24, 36…). */
  months?: number[];
}

export type AutoRules = Record<AutoKind, AutoRule>;

/** Wpis dziennika wysłanych (tabela auto_message_log). */
export interface AutoSent {
  clientId: string;
  kind: AutoKind;
  key: string;
  at: string;
  text?: string;
}

export interface AutoDue {
  clientId: string;
  kind: AutoKind;
  /** Klucz zdarzenia (deduplikacja): np. data ostatniego treningu, id pakietu, rok urodzin. */
  key: string;
  text: string;
}

export const AUTO_KINDS: AutoKind[] = ['first', 'inactive', 'record', 'package', 'pkgExpiry', 'birthday', 'milestone', 'anniversary'];

/** Kolejność, gdy jednego dnia pasuje kilka reguł (wysyłamy jedną). */
export const PRIORITY: AutoKind[] = ['birthday', 'first', 'milestone', 'anniversary', 'record', 'package', 'pkgExpiry', 'inactive'];

export const OKNO_DNI = 2;
/** „X dni bez treningu” wysyłamy, gdy przerwa ma od X do X + 30 dni (dawno nieaktywni — bez wiadomości). */
export const INACTIVE_SPAN = 30;
/** Rekord: nie częściej niż co tyle dni u jednego podopiecznego. */
export const RECORD_GAP_DAYS = 2;

export const AUTO_META: Record<AutoKind, { title: string; when: string; fields: string[] }> = {
  first: { title: 'Pierwszy trening', when: 'Po pierwszym zapisanym treningu podopiecznego.', fields: ['imię'] },
  inactive: { title: 'Przerwa w treningach', when: 'Po X dniach bez treningu. Nie idzie przy pauzie, zakończonej współpracy ani gdy w tym czasie była zgłoszona nieobecność.', fields: ['imię', 'dni'] },
  record: { title: 'Nowy rekord', when: 'Po treningu z rekordem (szacowany 1RM wyższy niż dotąd).', fields: ['imię', 'ćwiczenie', 'wynik'] },
  package: { title: 'Kończy się pakiet', when: 'Gdy w pakiecie zostało N treningów lub mniej. Raz na pakiet.', fields: ['imię', 'zostało'] },
  pkgExpiry: {
    title: 'Kończy się ważność pakietu',
    when: 'Na 7 dni przed datą ważności pakietu, jeśli zostały w nim treningi. Raz na pakiet. Nie idzie, gdy przy pakiecie wyłączysz „Przypomnij 7 dni przed końcem”.',
    fields: ['imię', 'data', 'dni', 'zostało'],
  },
  birthday: { title: 'Urodziny', when: 'Rano w dniu urodzin (data urodzenia w profilu).', fields: ['imię'] },
  milestone: { title: 'Okrągła liczba treningów', when: 'Po 10., 25., 50., 100. treningu (liczby do zmiany).', fields: ['imię', 'liczba'] },
  anniversary: {
    title: 'Rocznica współpracy',
    when: 'W dniu, gdy od początku współpracy mija 3, 6 lub 12 miesięcy, potem co rok. Początek: data rozpoczęcia z profilu, a bez niej pierwszy trening. Nie idzie przy pauzie ani zakończonej współpracy.',
    fields: ['imię', 'miesiące', 'treningi'],
  },
};

export const DEFAULT_TEXT: Record<AutoKind, string> = {
  first: '{imię}, pierwszy trening za Tobą. Dobra robota! Daj znać, jak się czujesz i czy coś było niejasne.',
  inactive: '{imię}, minęło {dni} dni od ostatniego treningu. Wszystko w porządku? Napisz, jeśli coś się zmieniło, razem ustalimy, jak wrócić do rytmu.',
  record: '{imię}, nowy rekord: {ćwiczenie}, {wynik}. Świetna robota, tak trzymaj.',
  package: '{imię}, w pakiecie masz jeszcze {zostało}. Jeśli chcesz trenować dalej bez przerwy, daj znać, przygotuję kolejny.',
  pkgExpiry: '{imię}, Twój pakiet jest ważny do {data}, a masz w nim jeszcze {zostało}. Umówmy się, żeby nic nie przepadło. Jeśli chcesz trenować dalej, przygotuję kolejny.',
  birthday: '{imię}, wszystkiego najlepszego z okazji urodzin! Dużo zdrowia i siły, na treningu i poza nim.',
  milestone: '{imię}, to był Twój {liczba}. trening. Kawał solidnej pracy, tak trzymaj.',
  anniversary: '{imię}, to już {miesiące} razem! W tym czasie: {treningi}. Dzięki za zaufanie.',
};

export const DEFAULT_RULES: AutoRules = {
  first: { on: false, text: DEFAULT_TEXT.first },
  inactive: { on: false, text: DEFAULT_TEXT.inactive, days: 7 },
  record: { on: false, text: DEFAULT_TEXT.record },
  package: { on: false, text: DEFAULT_TEXT.package, left: 2 },
  pkgExpiry: { on: false, text: DEFAULT_TEXT.pkgExpiry },
  birthday: { on: false, text: DEFAULT_TEXT.birthday },
  milestone: { on: false, text: DEFAULT_TEXT.milestone, counts: [10, 25, 50, 100] },
  anniversary: { on: false, text: DEFAULT_TEXT.anniversary, months: [3, 6, 12] },
};

/** Progi rocznicy do wyboru (miesiące). Po 12 miesiącach wiadomość idzie co rok. */
export const ANNIVERSARY_OPTIONS = [1, 3, 6, 9, 12];

const intIn = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : d);

/** Liczby kolejnych treningów z tekstu („10, 25, 50”) — rosnąco, bez powtórzeń, 2–1000. */
export function parseCounts(v: unknown): number[] {
  const list = Array.isArray(v) ? v : String(v ?? '').split(/[^\d]+/);
  return [...new Set(list.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n >= 2 && n <= 1000))].sort((a, b) => a - b).slice(0, 20);
}

/** Progi rocznicy (miesiące 1–12) — rosnąco, bez powtórzeń. */
export function parseMonths(v: unknown): number[] {
  const list = Array.isArray(v) ? v : String(v ?? '').split(/[^\d]+/);
  return [...new Set(list.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n >= 1 && n <= 12))].sort((a, b) => a - b);
}

/** Reguły z bazy / localStorage uzupełnione domyślnymi (brak albo zły zapis = reguła wyłączona). */
export function normalizeRules(raw: unknown): AutoRules {
  const r = (raw && typeof raw === 'object' ? (raw as { rules?: unknown }).rules ?? raw : {}) as Record<string, Partial<AutoRule> | undefined>;
  const out = {} as AutoRules;
  for (const k of AUTO_KINDS) {
    const x = r[k] && typeof r[k] === 'object' ? r[k]! : {};
    const text = typeof x.text === 'string' && x.text.trim() ? x.text.slice(0, 1000) : DEFAULT_TEXT[k];
    out[k] = { ...DEFAULT_RULES[k], on: x.on === true, text };
    if (k === 'inactive') out[k].days = intIn(x.days, 3, 90, 7);
    if (k === 'package') out[k].left = intIn(x.left, 1, 10, 2);
    if (k === 'milestone') {
      const c = parseCounts(x.counts);
      out[k].counts = c.length ? c : DEFAULT_RULES.milestone.counts;
    }
    if (k === 'anniversary') {
      const m = parseMonths(x.months);
      out[k].months = m.length ? m : DEFAULT_RULES.anniversary.months;
    }
  }
  return out;
}

/** Zapis reguł (to samo trafia do bazy, kolumna data tabeli auto_message_rules). */
export const rulesPayload = (rules: AutoRules) => ({ v: 1, rules });

export type AutoVars = Partial<Record<'imię' | 'dni' | 'ćwiczenie' | 'wynik' | 'zostało' | 'liczba' | 'miesiące' | 'treningi' | 'data', string | number>>;

const ALIASES: Record<string, keyof AutoVars> = { imie: 'imię', cwiczenie: 'ćwiczenie', zostalo: 'zostało', miesiace: 'miesiące' };

/** Wstawia pola {imię}, {dni}… (także bez polskich znaków: {imie}, {cwiczenie}, {zostalo}). Nieznane pola zostają. */
export function fillTemplate(text: string, vars: AutoVars): string {
  return text.replace(/\{([^{}]{1,20})\}/g, (all, name: string) => {
    const k = (ALIASES[name.trim().toLowerCase()] ?? name.trim().toLowerCase()) as keyof AutoVars;
    const v = vars[k];
    return v == null ? all : String(v);
  }).trim();
}

/** Liczba po polsku: „102,5”, „100”. */
export const fmtNum = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');

/** „15.01”. */
const dayMonth = (d: ISODate) => `${d.slice(8, 10)}.${d.slice(5, 7)}`;

/** „2 treningi”, „1 trening”, „5 treningów”. */
export const treningi = (n: number) => `${n} ${plural(n, 'trening', 'treningi', 'treningów')}`;

export const firstName = (c: Pick<Client, 'name'>) => c.name.trim().split(/\s+/)[0] || 'Cześć';

/**
 * Zgłoszona nieobecność (client.absences, „Wypadam z planu”) w ostatnich `days` dniach (do dziś włącznie) —
 * przerwa jest wyjaśniona, bez wiadomości. Odwołane nieobecności (to < from) się nie liczą.
 */
export function absentRecently(c: Pick<Client, 'absences'>, today: ISODate, days = 1): boolean {
  const since = addDays(today, -Math.max(1, days) + 1);
  return validAbsences(c.absences).some((a) => a.from <= today && a.to >= since);
}

/** Urodziny dziś (29 lutego — 28 lutego w latach nieprzestępnych). */
export function isBirthday(dob: string | undefined, today: ISODate): boolean {
  if (!dob || !/^\d{4}-\d{2}-\d{2}/.test(dob)) return false;
  const md = dob.slice(5, 10);
  const t = today.slice(5, 10);
  if (md === t) return true;
  const y = Number(today.slice(0, 4));
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  return md === '02-29' && t === '02-28' && !leap;
}

const inWindow = (d: string, today: ISODate) => d <= today && d >= addDays(today, -OKNO_DNI);

/** Data + N miesięcy; koniec miesiąca przycinany (31.01 + 1 mies. = 28/29.02), jak `date + interval` w bazie. */
export function addMonths(iso: ISODate, m: number): ISODate {
  const y = Number(iso.slice(0, 4));
  const mo = Number(iso.slice(5, 7)) - 1 + m;
  const d = Number(iso.slice(8, 10));
  const ty = y + Math.floor(mo / 12);
  const tm = ((mo % 12) + 12) % 12;
  const last = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  return `${String(ty).padStart(4, '0')}-${String(tm + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

/** „3 miesiące”, „pół roku”, „półtora roku”, „rok”, „2 lata”, „5 lat”. */
export function monthsText(m: number): string {
  if (m === 6) return 'pół roku';
  if (m === 18) return 'półtora roku';
  if (m === 12) return 'rok';
  if (m > 12 && m % 12 === 0) {
    const y = m / 12;
    return `${y} ${plural(y, 'rok', 'lata', 'lat')}`;
  }
  return `${m} ${plural(m, 'miesiąc', 'miesiące', 'miesięcy')}`;
}

/** Początek współpracy: data rozpoczęcia z profilu (startDate), a bez niej data pierwszego treningu. */
export function cooperationStart(c: Pick<Client, 'startDate'>, asc: Pick<TrainingSession, 'date'>[]): ISODate | null {
  const sd = c.startDate?.slice(0, 10);
  if (sd && /^\d{4}-\d{2}-\d{2}$/.test(sd) && addDays(sd, 0) === sd) return sd; // zła data (np. 13. miesiąc) — jak bez niej
  return asc.length ? asc[0].date.slice(0, 10) : null;
}

/** Progi rocznicy do dziś: wybrane (np. 3, 6, 12) i co 12 miesięcy od 24. */
export function anniversaryMonths(chosen: number[], start: ISODate, today: ISODate): number[] {
  const out = new Set(chosen);
  for (let m = 24; addMonths(start, m) <= today; m += 12) out.add(m);
  return [...out].sort((a, b) => a - b);
}

/** Rocznica, która wypadła w ostatnich OKNO_DNI dniach (liczba miesięcy) albo null. */
export function anniversaryDue(start: ISODate, chosen: number[], today: ISODate): number | null {
  if (start >= today) return null;
  const hits = anniversaryMonths(chosen, start, today).filter((m) => inWindow(addMonths(start, m), today));
  return hits.length ? hits[hits.length - 1] : null;
}

/** Zdarzenia, które pasują dziś dla jednego podopiecznego (bez deduplikacji), w kolejności PRIORYTET. */
export function clientEvents(c: Client, sessions: TrainingSession[], rules: AutoRules, today: ISODate, sent: AutoSent[] = [], now = new Date()): AutoDue[] {
  if (c.status === 'zakończony' || !c.email?.trim()) return [];
  const paused = c.status === 'pauza';
  const name = firstName(c);
  const asc = sessions.filter((s) => s.clientId === c.id && /^\d{4}-\d{2}-\d{2}/.test(s.date) && s.date <= today).sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
  const out: AutoDue[] = [];
  const add = (kind: AutoKind, key: string, vars: AutoVars) => out.push({ clientId: c.id, kind, key, text: fillTemplate(rules[kind].text, { imię: name, ...vars }) });

  if (rules.birthday.on && isBirthday(c.dob, today)) add('birthday', today.slice(0, 4), {});
  if (paused) return out;

  if (rules.first.on && asc.length >= 1 && inWindow(asc[0].date, today)) add('first', 'first', {});

  if (rules.milestone.on) {
    const m = [...(rules.milestone.counts ?? [])].reverse().find((n) => asc.length >= n && inWindow(asc[n - 1].date, today));
    if (m) add('milestone', String(m), { liczba: m });
  }

  if (rules.anniversary.on && asc.length) {
    const start = cooperationStart(c, asc);
    const m = start ? anniversaryDue(start, rules.anniversary.months ?? [], today) : null;
    if (start && m) add('anniversary', String(m), { miesiące: monthsText(m), treningi: treningi(asc.filter((s) => s.date.slice(0, 10) >= start).length) });
  }

  if (rules.record.on) {
    const recent = sent.some((x) => x.clientId === c.id && x.kind === 'record' && now.getTime() - new Date(x.at).getTime() < RECORD_GAP_DAYS * 86_400_000);
    if (!recent) {
      // rekordy z ostatnich dni — najnowszy trening; w nim rekord o największym przyroście
      const hits = records(asc).filter((r) => inWindow(r.date, today));
      if (hits.length) {
        const day = hits[0].date;
        const best = hits.filter((r) => r.date === day).sort((a, b) => b.gain - a.gain)[0];
        const sid = [...asc].reverse().find((s) => s.date === day && s.exercises.some((e) => e.name === best.name))?.id ?? day;
        const load = typeof best.load === 'number' ? best.load : Number(String(best.load ?? '').replace(',', '.'));
        const reps = typeof best.reps === 'number' ? best.reps : parseInt(String(best.reps ?? ''), 10);
        const wynik = Number.isFinite(load) && load > 0 ? `${fmtNum(load)} kg${Number.isFinite(reps) && reps > 0 ? ` × ${reps}` : ''}` : `szac. 1RM ${fmtNum(Math.round(best.e1 * 10) / 10)} kg`;
        add('record', sid, { ćwiczenie: best.name, wynik });
      }
    }
  }

  if (rules.package.on) {
    const pk = packageStatus(c, sessions.filter((s) => s.clientId === c.id));
    const last = [...c.payments.filter((p) => p.type === 'pakiet')].sort((a, b) => (b.date || '').localeCompare(a.date || ''))[0];
    if (pk && last && pk.left >= 1 && pk.left <= (rules.package.left ?? 2)) add('package', last.id || last.date, { zostało: treningi(pk.left) });
  }

  if (rules.pkgExpiry.on) {
    // ta sama zasada co „karnet kończy się” u trenera (lib/karnet.ts): do 7 dni, zostały wejścia, przypomnienie włączone
    const k = karnetOf(c, sessions.filter((s) => s.clientId === c.id), today);
    const last = [...c.payments.filter((p) => p.type === 'pakiet')].sort((a, b) => (b.date || '').localeCompare(a.date || ''))[0];
    if (k?.soon && last) add('pkgExpiry', last.id || last.date, { data: dayMonth(k.validTo!), dni: k.daysLeft!, zostało: treningi(k.left) });
  }

  if (rules.inactive.on && asc.length && !absentRecently(c, today, rules.inactive.days ?? 7)) {
    const X = rules.inactive.days ?? 7;
    const lastDate = asc[asc.length - 1].date.slice(0, 10);
    const d = daysBetween(lastDate, today);
    if (d >= X && d <= X + INACTIVE_SPAN) add('inactive', lastDate, { dni: d });
  }

  return out.sort((a, b) => PRIORITY.indexOf(a.kind) - PRIORITY.indexOf(b.kind));
}

/**
 * Co wysłać dziś: dla każdego podopiecznego pierwsze (wg PRIORYTET) zdarzenie, którego jeszcze nie wysłano
 * (klient + reguła + klucz). Najwyżej jedna wiadomość na podopiecznego.
 */
export function dueMessages(db: { clients: Client[]; sessions: TrainingSession[] }, rules: AutoRules, today: ISODate, sent: AutoSent[] = [], now = new Date()): AutoDue[] {
  const done = new Set(sent.map((s) => `${s.clientId}|${s.kind}|${s.key}`));
  // dziś już coś poszło (np. drugie „Sprawdź teraz”) — kolejna wiadomość dopiero jutro
  const today_ = new Set(sent.filter((s) => s.at && todayISO(new Date(s.at)) === today).map((s) => s.clientId));
  const out: AutoDue[] = [];
  for (const c of db.clients) {
    if (today_.has(c.id)) continue;
    const ev = clientEvents(c, db.sessions, rules, today, sent, now).find((e) => !done.has(`${e.clientId}|${e.kind}|${e.key}`));
    if (ev) out.push(ev);
  }
  return out;
}

/** Przykładowe wartości pól do podglądu treści. */
export function sampleVars(kind: AutoKind, rules: AutoRules, name = 'Ania'): AutoVars {
  return {
    imię: name,
    dni: kind === 'pkgExpiry' ? 7 : rules.inactive.days ?? 7,
    ćwiczenie: 'Przysiad ze sztangą',
    wynik: '100 kg × 5',
    zostało: treningi(Math.min(rules.package.left ?? 2, 2)),
    liczba: kind === 'milestone' ? rules.milestone.counts?.[0] ?? 10 : 10,
    miesiące: monthsText(rules.anniversary.months?.includes(6) ? 6 : rules.anniversary.months?.[0] ?? 6),
    treningi: treningi(24),
    data: dayMonth(addDays(todayISO(), 7)),
  };
}
