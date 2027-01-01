import { localDay } from './dates';
import type { Client } from '../domain';
import type { Lead } from './leads';

/*
 * „Poleć znajomego”: podopieczny dostaje swój link i gotowy tekst. Kto wejdzie z linku i zostawi kontakt, trafia
 * do „Zainteresowanych” ze źródłem „polecenie” i dopiskiem, kto polecił (w wiadomości zgłoszenia: „Poleca: <kod>”).
 */

const strip = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l')
    .replace(/[^a-z0-9]+/g, '');

/** Kod polecenia: imię i krótki skrót id („kacper-3f2a”). Stały dla osoby, bez danych wrażliwych. */
export function refCode(c: Pick<Client, 'id' | 'name'>): string {
  let h = 0;
  for (let i = 0; i < c.id.length; i++) h = (h * 31 + c.id.charCodeAt(i)) >>> 0;
  return `${strip(c.name.trim().split(/\s+/)[0] || 'znajomy').slice(0, 16) || 'znajomy'}-${h.toString(36).slice(0, 4).padStart(4, '0')}`;
}

export const REF_PARAM = 'od';
export const refLink = (appUrl: string, code: string) => `${appUrl.replace(/[?#].*$/, '')}?${REF_PARAM}=${encodeURIComponent(code)}`;

/** Kod z adresu („?od=kacper-3f2a”); null, gdy brak albo zły format. */
export function refFromSearch(search: string): string | null {
  const v = new URLSearchParams(search).get(REF_PARAM);
  return v && /^[a-z0-9]{1,16}-[a-z0-9]{4}$/.test(v) ? v : null;
}

export function refText(trainerFirst: string, link: string): string {
  return `Cześć! Trenuję z ${trainerFirst || 'moim trenerem'} i mogę polecić. Tu zostawisz kontakt i umówisz pierwszy trening: ${link}`;
}

export const REF_MARK = 'Poleca:';
/** Dopisek do wiadomości zgłoszenia. */
export const refNote = (code: string) => `${REF_MARK} ${code}`;

/** Kto polecił zgłoszenie: kod albo imię i nazwisko po „Poleca:” w wiadomości lub notatce. */
export function referrerOf<C extends Pick<Client, 'id' | 'name'>>(l: Pick<Lead, 'message' | 'note'>, clients: readonly C[]): C | undefined {
  const m = /Poleca:\s*([^\n]+)/.exec(`${l.note ?? ''}\n${l.message ?? ''}`);
  if (!m) return undefined;
  const v = m[1].trim();
  return clients.find((c) => refCode(c) === v) ?? clients.find((c) => c.name.toLowerCase() === v.toLowerCase());
}

export interface ReferralStats {
  /** Zgłoszenia z polecenia. */
  total: number;
  /** Ile z nich już trenuje. */
  started: number;
  /** Kto poleca najczęściej (malejąco). */
  top: { clientId: string; name: string; n: number }[];
}

export function referralStats<C extends Pick<Client, 'id' | 'name'>>(leads: readonly Lead[], clients: readonly C[]): ReferralStats {
  const ref = leads.filter((l) => l.source === 'polecenie');
  const count = new Map<string, number>();
  for (const l of ref) {
    const by = referrerOf(l, clients);
    if (by) count.set(by.id, (count.get(by.id) ?? 0) + 1);
  }
  const top = [...count.entries()]
    .map(([clientId, n]) => ({ clientId, name: clients.find((c) => c.id === clientId)!.name, n }))
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, 'pl'));
  return { total: ref.length, started: ref.filter((l) => l.status === 'podopieczny').length, top };
}

export interface ReferredPerson {
  name: string;
  state: 'zgłoszenie' | 'trenuje';
}

/**
 * „Twoje polecenia” u podopiecznego (63): tylko imię i prosty stan, najnowsze pierwsze. Liczą się wyłącznie zgłoszenia
 * z jego własnym kodem. W chmurze to samo zwraca funkcja client_referrals (sekcja 65 w hardening.sql).
 */
export function referredBy(leads: readonly Lead[], me: Pick<Client, 'id' | 'name'>): ReferredPerson[] {
  const code = refCode(me);
  return leads
    .filter((l) => l.source === 'polecenie' && /Poleca:\s*([^\n]+)/.exec(`${l.note ?? ''}\n${l.message ?? ''}`)?.[1].trim() === code)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 50)
    .map((l) => ({ name: l.name.trim().split(/\s+/)[0].slice(0, 40), state: l.status === 'podopieczny' ? 'trenuje' : 'zgłoszenie' }));
}

/** Polecenia tej osoby widoczne u niej: bez nazwisk i danych kontaktowych, tylko imię, data i stan. */
export function myReferrals(leads: readonly Lead[], me: Pick<Client, 'id' | 'name'>): { name: string; at: string; state: 'trenuje' | 'umówiona' | 'zgłoszenie' }[] {
  return leads
    .filter((l) => l.source === 'polecenie' && referrerOf(l, [me]))
    .map((l) => ({ name: l.name.trim().split(/\s+/)[0], at: localDay(l.createdAt), state: l.status === 'podopieczny' ? ('trenuje' as const) : l.status === 'konsultacja' ? ('umówiona' as const) : ('zgłoszenie' as const) }));
}
