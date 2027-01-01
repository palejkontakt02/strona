/**
 * „Odezwij się we wrześniu” (205): przypomnienie dla trenera po zakończeniu współpracy. Zapisane w prywatnych notatkach
 * (podopieczny ich nie czyta), tylko za zaznaczoną zgodą i z datą usunięcia danych. Nic nie kasuje się samo. Testy: recontact.test.ts.
 */
import type { Client, ISODate, TrainerNotes, YearMonth } from '../domain';
import { addDays } from './dates';

export interface Recontact {
  /** Miesiąc, w którym osoba wraca na Pulpit. */
  month: YearMonth;
  note?: string;
  /** Kiedy trener potwierdził zgodę na kontakt. */
  consentAt: ISODate;
  /** Do kiedy trzymamy dane; potem Pulpit prosi o usunięcie. */
  deleteAfter: ISODate;
  /** Kiedy zapisano notatkę. */
  at: ISODate;
  /** Rozmowa się odbyła: Pulpit już nie przypomina, ale data usunięcia danych dalej obowiązuje. */
  doneAt?: ISODate;
}

export const MONTHS_SHORT = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'];
const IN_MONTH = ['w styczniu', 'w lutym', 'w marcu', 'w kwietniu', 'w maju', 'w czerwcu', 'w lipcu', 'w sierpniu', 'we wrześniu', 'w październiku', 'w listopadzie', 'w grudniu'];
export const inMonth = (d: string) => IN_MONTH[Number(d.slice(5, 7)) - 1] ?? '';

export const nextMonth = (ym: YearMonth, n = 1): YearMonth => {
  const i = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1 + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
};

/** Najbliższe wystąpienie miesiąca `m` (1–12) po bieżącym; bieżący miesiąc nie jest do wyboru (null). */
export function monthOption(m: number, today: ISODate): YearMonth | null {
  const y = Number(today.slice(0, 4));
  const cur = Number(today.slice(5, 7));
  if (m === cur) return null;
  return `${m > cur ? y : y + 1}-${String(m).padStart(2, '0')}`;
}

/** Domyślna data usunięcia: koniec roku kontaktu; przy listopadzie i grudniu koniec marca, żeby był czas na rozmowę. */
export function defaultDeleteAfter(month: YearMonth): ISODate {
  const y = Number(month.slice(0, 4));
  return Number(month.slice(5, 7)) >= 11 ? `${y + 1}-03-31` : `${y}-12-31`;
}

export function recontactProblem(r: { month?: string; consent: boolean; deleteAfter: string; note?: string }): string | null {
  if (!r.month || !/^\d{4}-\d{2}$/.test(r.month)) return 'Wybierz miesiąc.';
  if (!r.consent) return 'Bez zgody na kontakt nie zapisujemy przypomnienia.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.deleteAfter)) return 'Podaj datę usunięcia danych.';
  if (r.deleteAfter < `${nextMonth(r.month as YearMonth)}-01`) return 'Data usunięcia musi być po miesiącu, w którym masz się odezwać.';
  if (r.deleteAfter > `${Number(r.month.slice(0, 4)) + 2}-12-31`) return 'Data usunięcia najwyżej dwa lata po kontakcie.';
  return null;
}

export const withRecontact = (tn: TrainerNotes, r: Recontact | null): TrainerNotes => {
  const { recontact: _r, ...rest } = tn;
  void _r;
  return r ? { ...rest, recontact: r } : rest;
};

/** „Za miesiąc”: następny miesiąc od dziś; null, gdy wypadłby po dacie usunięcia danych. */
export function laterRecontact(r: Recontact, today: ISODate): Recontact | null {
  const base = today.slice(0, 7) > r.month ? (today.slice(0, 7) as YearMonth) : r.month;
  const month = nextMonth(base);
  return `${month}-01` > r.deleteAfter ? null : { ...r, month };
}

export interface RecontactDue {
  client: Client;
  r: Recontact;
  kind: 'call' | 'delete';
}

/** Pulpit: kontakt od pierwszego dnia miesiąca; po dacie usunięcia już tylko prośba o usunięcie danych. */
export function recontactsDue(clients: Client[], notes: TrainerNotes[], today: ISODate): RecontactDue[] {
  const by = new Map(clients.map((c) => [c.id, c]));
  const out: RecontactDue[] = [];
  for (const n of notes) {
    const client = by.get(n.clientId);
    const r = n.recontact;
    if (!client || client.status !== 'zakończony' || !r?.month || !r.deleteAfter) continue;
    if (today > r.deleteAfter) out.push({ client, r, kind: 'delete' });
    else if (!r.doneAt && today >= `${r.month}-01`) out.push({ client, r, kind: 'call' });
  }
  return out.sort((a, b) => a.r.month.localeCompare(b.r.month) || a.client.name.localeCompare(b.client.name, 'pl'));
}

/** Data „do kiedy” nie wcześniej niż jutro (pole daty). */
export const minDelete = (today: ISODate) => addDays(today, 1);
