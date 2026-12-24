/**
 * Zainteresowani (leady): zgłoszenia z formularza na stronie, polecenia, Instagram, wpisy ręczne trenera.
 * Czysta logika: statusy, licznik nowych, walidacja, mapowanie na podopiecznego i na wiersz tabeli `leads`
 * (supabase/hardening.sql, sekcja 43).
 */
import type { Client } from '../domain';
import { isEmail, normalizePhone } from './onboarding';

export const LEAD_STATUSES = ['nowe', 'kontakt', 'konsultacja', 'podopieczny', 'bez odpowiedzi', 'odrzucone'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const LEAD_SOURCES = ['strona', 'polecenie', 'instagram', 'reczne'] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];

export interface Lead {
  id: string;
  /** ISO z godziną. */
  createdAt: string;
  name: string;
  email?: string;
  phone?: string;
  /** Cel / temat zgłoszenia (np. „Wracam po kontuzji”). */
  goal?: string;
  message?: string;
  source: LeadSource;
  status: LeadStatus;
  /** Notatka trenera. */
  note?: string;
  /** Podopieczny utworzony z tego zgłoszenia. */
  clientId?: string;
}

export const LEAD_STATUS_LABEL: Record<LeadStatus, string> = {
  nowe: 'Nowe',
  kontakt: 'W kontakcie',
  konsultacja: 'Konsultacja',
  podopieczny: 'Podopieczny',
  'bez odpowiedzi': 'Bez odpowiedzi',
  odrzucone: 'Odrzucone',
};

/** Kolor kropki statusu (klasy .dot-*). */
export const LEAD_STATUS_TONE: Record<LeadStatus, 'accent' | 'ok' | 'warn' | 'danger' | 'muted' | 'neutral'> = {
  nowe: 'accent',
  kontakt: 'warn',
  konsultacja: 'warn',
  podopieczny: 'ok',
  'bez odpowiedzi': 'muted',
  odrzucone: 'muted',
};

export const LEAD_SOURCE_LABEL: Record<LeadSource, string> = {
  strona: 'Strona',
  polecenie: 'Polecenie',
  instagram: 'Instagram',
  reczne: 'Inne',
};

export const LIMITS = { name: 120, email: 200, phone: 40, goal: 200, message: 2000, note: 2000 } as const;

const isStatus = (x: unknown): x is LeadStatus => (LEAD_STATUSES as readonly unknown[]).includes(x);
const isSource = (x: unknown): x is LeadSource => (LEAD_SOURCES as readonly unknown[]).includes(x);

/** Zgłoszenie wciąż „w grze” (nie zamienione na podopiecznego i nie odrzucone). */
export function isOpenLead(l: Pick<Lead, 'status'>): boolean {
  return l.status !== 'podopieczny' && l.status !== 'odrzucone';
}

export function countNew(leads: readonly Pick<Lead, 'status'>[] | null | undefined): number {
  return (leads ?? []).filter((l) => l.status === 'nowe').length;
}

/** Kolejność listy: nowe na górze, potem otwarte, na końcu zamknięte; w grupie najnowsze pierwsze. */
export function sortLeads<T extends Pick<Lead, 'status' | 'createdAt'>>(leads: readonly T[]): T[] {
  const rank = (l: T) => (l.status === 'nowe' ? 0 : isOpenLead(l) ? 1 : 2);
  return [...leads].sort((a, b) => rank(a) - rank(b) || b.createdAt.localeCompare(a.createdAt));
}

/** Dane wpisane przez trenera („Dodaj ręcznie” / edycja). null = w porządku, inaczej komunikat. */
export function validateLead(l: Partial<Pick<Lead, 'name' | 'email' | 'phone' | 'goal' | 'message' | 'note'>>): string | null {
  const name = (l.name ?? '').trim();
  const email = (l.email ?? '').trim();
  const phone = (l.phone ?? '').trim();
  if (!name) return 'Wpisz imię.';
  if (name.length > LIMITS.name) return `Imię może mieć najwyżej ${LIMITS.name} znaków.`;
  if (!email && !phone) return 'Wpisz telefon albo e-mail.';
  if (email && (email.length > LIMITS.email || !isEmail(email))) return 'Sprawdź adres e-mail.';
  if (phone) {
    const digits = phone.replace(/\D/g, '');
    if (phone.length > LIMITS.phone || digits.length < 7 || digits.length > 15 || /[^\d\s+()-]/.test(phone)) return 'Sprawdź numer telefonu.';
  }
  if ((l.goal ?? '').length > LIMITS.goal) return `Cel może mieć najwyżej ${LIMITS.goal} znaków.`;
  if ((l.message ?? '').length > LIMITS.message) return `Wiadomość może mieć najwyżej ${LIMITS.message} znaków.`;
  if ((l.note ?? '').length > LIMITS.note) return `Notatka może mieć najwyżej ${LIMITS.note} znaków.`;
  return null;
}

/** Nowy zainteresowany wpisany przez trenera (pola przycięte, telefon w jednolitym zapisie). */
export function newLead(input: { name: string; email?: string; phone?: string; goal?: string; message?: string; note?: string; source?: LeadSource }, id: string, now = new Date()): Lead {
  const t = (s?: string) => (s ?? '').trim() || undefined;
  const phone = t(input.phone);
  return {
    id,
    createdAt: now.toISOString(),
    name: input.name.trim(),
    email: t(input.email)?.toLowerCase(),
    phone: phone ? normalizePhone(phone) ?? phone : undefined,
    goal: t(input.goal),
    message: t(input.message),
    note: t(input.note),
    source: input.source && isSource(input.source) ? input.source : 'reczne',
    status: 'nowe',
  };
}

/** Pola nowego podopiecznego z zgłoszenia (okno „Nowy podopieczny” wypełnione z góry). */
export function leadToClientPrefill(l: Lead): Partial<Client> {
  const phone = l.phone ? normalizePhone(l.phone) ?? l.phone : undefined;
  return {
    name: l.name.trim(),
    email: l.email?.trim().toLowerCase() || undefined,
    phone,
    goal: l.goal?.trim() || undefined,
    status: 'aktywny',
  };
}

/** Zgłoszenie po dodaniu podopiecznego. */
export function convertedLead(l: Lead, clientId: string): Lead {
  return { ...l, status: 'podopieczny', clientId };
}

/** Podopieczny, który już ma ten e-mail albo telefon (żeby nie dodać drugi raz tej samej osoby). */
export function matchingClient<C extends Pick<Client, 'id' | 'name' | 'email' | 'phone'>>(l: Pick<Lead, 'email' | 'phone'>, clients: readonly C[]): C | undefined {
  const em = l.email?.trim().toLowerCase();
  const digits = (p?: string) => (p ?? '').replace(/\D/g, '').slice(-9);
  const ph = digits(l.phone);
  return clients.find((c) => (!!em && c.email?.trim().toLowerCase() === em) || (ph.length === 9 && digits(c.phone) === ph));
}

/** „dziś 14:20”, „wczoraj”, „3 dni temu”, a starsze datą. */
export function leadWhen(createdAt: string, now = new Date()): string {
  const d = new Date(createdAt);
  if (Number.isNaN(d.getTime())) return '';
  const day = (x: Date) => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate());
  const diff = Math.round((day(now) - day(d)) / 86_400_000);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (diff <= 0) return `dziś ${hm}`;
  if (diff === 1) return `wczoraj ${hm}`;
  if (diff < 7) return `${diff} dni temu`;
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
}

/* ---------- wiersz tabeli public.leads ↔ Lead ---------- */

export interface LeadRow {
  id: string;
  created_at: string;
  name: string;
  email: string | null;
  phone: string | null;
  goal: string | null;
  message: string | null;
  source: string;
  status: string;
  note: string | null;
  client_id: string | null;
}

type Rec = Record<string, unknown>;
const str = (x: unknown): string | undefined => (typeof x === 'string' && x.trim() ? x : undefined);

/** Wiersz z bazy (albo z localStorage) → Lead; śmieci pomija (null). */
export function leadFromRow(r: unknown): Lead | null {
  if (!r || typeof r !== 'object') return null;
  const o = r as Rec;
  const id = str(o.id);
  const name = str(o.name);
  if (!id || !name) return null;
  return {
    id,
    createdAt: str(o.created_at) ?? str(o.createdAt) ?? new Date(0).toISOString(),
    name,
    email: str(o.email),
    phone: str(o.phone),
    goal: str(o.goal),
    message: str(o.message),
    source: isSource(o.source) ? o.source : 'reczne',
    status: isStatus(o.status) ? o.status : 'nowe',
    note: str(o.note),
    clientId: str(o.client_id) ?? str(o.clientId),
  };
}

export function leadToRow(l: Lead): LeadRow {
  const n = (s?: string) => (s && s.trim() ? s : null);
  return {
    id: l.id,
    created_at: l.createdAt,
    name: l.name,
    email: n(l.email),
    phone: n(l.phone),
    goal: n(l.goal),
    message: n(l.message),
    source: l.source,
    status: l.status,
    note: n(l.note),
    client_id: n(l.clientId),
  };
}

export function normalizeLeads(list: unknown): Lead[] {
  return (Array.isArray(list) ? list : []).map(leadFromRow).filter((l): l is Lead => !!l);
}

/** Identyfikator zgodny z kolumną uuid w bazie. */
export function newLeadId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  const h = () => Math.floor(Math.random() * 0x10000).toString(16).padStart(4, '0');
  return `${h()}${h()}-${h()}-4${h().slice(1)}-${((Math.random() * 4) | 8).toString(16)}${h().slice(1)}-${h()}${h()}${h()}`;
}
