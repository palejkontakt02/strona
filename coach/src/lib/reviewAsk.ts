import type { Client, ISODate, TrainingSession } from '../domain';
import { packageStatus, PACKAGE_WARN_AT } from './billing';
import { addDays, daysBetween, localDay } from './dates';
import { num } from './parse';
import { records } from './strength';

/* „Dobry moment na opinię”: komu i kiedy poprosić o opinię w Google. Logika bez Reacta (testy: reviewAsk.test.ts). */

export type ReviewReason = 'record' | 'halfYear' | 'package';

export interface ReviewCandidate {
  client: Client;
  reason: ReviewReason;
  /** Krótki opis powodu do karty na pulpicie. */
  label: string;
  /** Zdanie do wiadomości (gratulacje, staż, pakiet). */
  sentence: string;
}

/** Kolejność ważności powodów: rekord > pół roku współpracy > kończący się pakiet. */
const RANK: Record<ReviewReason, number> = { record: 0, halfYear: 1, package: 2 };
/** Ile dni wstecz liczy się świeży rekord. */
export const RECORD_DAYS = 3;
/** Ile dni bez zgłoszonego bólu. */
export const PAIN_DAYS = 7;
/** Od jakiej oceny (0–10) ból się liczy: 1–2/10 to zwykłe zmęczenie po treningu, nie powód, żeby czekać. */
export const PAIN_MIN = 3;
/** Ile dni karta nie pokazuje osoby po „Później”. */
export const SNOOZE_DAYS = 14;
const HALF_YEAR_DAYS = 182;

const GOOGLE_HOSTS = /^(g\.page|search\.google\.com|(www\.)?google\.[a-z.]+|maps\.app\.goo\.gl|goo\.gl|g\.co)$/i;

/** Poprawny link do opinii Google (https, adres Google). Pusty = brak linku (bez błędu). */
export function reviewLinkProblem(link: string | undefined): string | null {
  const v = (link ?? '').trim();
  if (!v) return null;
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return 'Link do opinii Google: wklej cały adres zaczynający się od https://';
  }
  if (u.protocol !== 'https:') return 'Link do opinii Google musi zaczynać się od https://';
  if (!GOOGLE_HOSTS.test(u.hostname)) return 'Link do opinii Google: użyj adresu z Google (np. g.page/r/…/review albo search.google.com/local/writereview…).';
  return null;
}

const kg = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',');
const monthsWord = (n: number) => (n === 1 ? 'miesiąc' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'miesiące' : 'miesięcy');

/** Ból zgłoszony w ostatnich dniach: ból na treningu albo następnego dnia (od 3/10), mapa bólu, nowa kontuzja. */
export function recentPain(client: Pick<Client, 'injuryLog'>, sessions: TrainingSession[], today: ISODate, days = PAIN_DAYS): boolean {
  const from = addDays(today, -days);
  const s = sessions.some((x) => x.date >= from && x.date <= today && ((x.pain ?? 0) >= PAIN_MIN || (x.painNext?.level ?? 0) >= PAIN_MIN || (x.painMap?.length ?? 0) > 0));
  const inj = (client.injuryLog ?? []).some((i) => i.date >= from && i.date <= today && i.status !== 'wyleczony');
  return s || inj;
}

/** Najlepszy powód dla jednej osoby (null = nie teraz). Nie sprawdza pominięć (status, ból, wysłana prośba). */
export function reviewReason(client: Client, sessions: TrainingSession[], today: ISODate): Omit<ReviewCandidate, 'client'> | null {
  const from = addDays(today, -RECORD_DAYS);
  const rec = records(sessions).find((r) => r.date >= from && r.date <= today);
  if (rec) {
    const load = num(rec.load);
    const what = load ? `${rec.name} ${kg(load)} kg` : rec.name;
    return { reason: 'record', label: `Rekord: ${what}`, sentence: `Gratuluję nowego rekordu: ${what}!` };
  }
  // początek współpracy: data rozpoczęcia z profilu, a bez niej pierwszy trening
  const start = client.startDate ?? sessions.map((s) => s.date).sort()[0];
  if (start && start <= today && daysBetween(start, today) >= HALF_YEAR_DAYS) {
    const m = Math.floor(daysBetween(start, today) / 30.44);
    return { reason: 'halfYear', label: `Trenujecie razem ${m} ${monthsWord(m)}`, sentence: `Trenujemy razem już ${m} ${monthsWord(m)}, dzięki za ten czas!` };
  }
  if (!client.billing || client.billing === 'pakiet') {
    const pk = packageStatus(client, sessions);
    if (pk && pk.left >= 0 && pk.left <= PACKAGE_WARN_AT) {
      const left = pk.left === 0 ? 'Pakiet właśnie się skończył' : `W pakiecie ${pk.left === 1 ? 'został 1 trening' : `zostały ${pk.left} treningi`}`;
      return { reason: 'package', label: left, sentence: 'Zbliżamy się do końca pakietu, to dobry moment, żeby podsumować wspólną pracę.' };
    }
  }
  return null;
}

/**
 * Jedna osoba do prośby o opinię (najlepszy powód), albo null.
 * Pomija: status inny niż „aktywny”, osoby z wysłaną prośbą (reviewAskedAt), ból w ostatnich 7 dniach i odłożone („Później”).
 */
export function reviewCandidate(
  clients: Client[],
  sessionsOf: (clientId: string) => TrainingSession[],
  today: ISODate,
  snoozed: Record<string, ISODate> = {},
): ReviewCandidate | null {
  const list: ReviewCandidate[] = [];
  for (const c of clients) {
    if (c.status !== 'aktywny' || c.reviewAskedAt) continue;
    const until = snoozed[c.id];
    if (until && until > today) continue;
    const ss = sessionsOf(c.id);
    if (recentPain(c, ss, today)) continue;
    const r = reviewReason(c, ss, today);
    if (r) list.push({ client: c, ...r });
  }
  list.sort((a, b) => RANK[a.reason] - RANK[b.reason] || a.client.name.localeCompare(b.client.name, 'pl'));
  return list[0] ?? null;
}

/** Gotowa wiadomość z prośbą o opinię. */
export function reviewMessage(cand: Pick<ReviewCandidate, 'client' | 'sentence'>, link: string): string {
  const first = cand.client.name.trim().split(/\s+/)[0] || cand.client.name;
  return `Cześć ${first}! ${cand.sentence} Mam małą prośbę: jeśli dobrze Ci się ze mną trenuje, zostaw proszę krótką opinię w Google. To dla mnie duża pomoc i zajmie minutę. Dzięki!\n${link.trim()}`;
}

/** Ile próśb o opinię wysłano w ostatnich `days` dniach (domyślnie 3 miesiące). */
export function reviewAsksSent(clients: Pick<Client, 'reviewAskedAt'>[], today: ISODate, days = 91): number {
  const from = addDays(today, -days);
  return clients.filter((c) => c.reviewAskedAt && localDay(c.reviewAskedAt) >= from).length;
}

/* ---------- „Później” (localStorage, tylko to urządzenie) ---------- */

export const SNOOZE_KEY = 'fitowa-review-snooze';

export function loadSnoozed(): Record<string, ISODate> {
  try {
    const raw = JSON.parse(localStorage.getItem(SNOOZE_KEY) ?? '{}');
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, ISODate>) : {};
  } catch {
    return {};
  }
}

/** Odkłada osobę na 14 dni; przy okazji usuwa przeterminowane wpisy. */
export function snoozeClient(map: Record<string, ISODate>, clientId: string, today: ISODate, days = SNOOZE_DAYS): Record<string, ISODate> {
  const next: Record<string, ISODate> = {};
  for (const [k, v] of Object.entries(map)) if (v > today) next[k] = v;
  next[clientId] = addDays(today, days);
  return next;
}
