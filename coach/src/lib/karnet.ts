import type { Client, ISODate, TrainingSession } from '../domain';
import { plural } from '../format';
import { packageValidTo } from './athletePay';
import { packageStatus } from './billing';
import { addDays, daysBetween } from './dates';

/*
 * Karnet: licznik wejść z pakietu i data ważności (ustawiana przy sprzedaży pakietu). Data jest tylko informacją:
 * po terminie nic samo nie znika z pakietu, decyzję podejmuje trener. Rozliczenia pakietu liczy lib/billing.ts.
 */

export const KARNET_WEEKS = [4, 8, 12] as const;
export const KARNET_REMIND_DAYS = 7;

export interface Karnet {
  /** Rozmiar ostatnio kupionego pakietu. */
  size: number;
  /** Ile wejść zostało (ujemne = ponad pakiet). */
  left: number;
  validTo?: ISODate;
  /** Dni do końca ważności (0 = dziś ostatni dzień, ujemne = po terminie). */
  daysLeft?: number;
  expired: boolean;
  /** Ważność kończy się w ciągu 7 dni (a przypomnienie jest włączone). */
  soon: boolean;
}

/** Data ważności liczona od dnia sprzedaży: `weeks` tygodni, ostatni dzień włącznie. */
export const validToFor = (date: ISODate, weeks: number): ISODate => addDays(date, weeks * 7 - 1);

/** Karnet podopiecznego; null, gdy nie ma żadnego pakietu albo rozlicza się inaczej. */
export function karnetOf(client: Client, sessions: TrainingSession[], today: ISODate): Karnet | null {
  if (client.billing && client.billing !== 'pakiet') return null;
  const st = packageStatus(client, sessions);
  if (!st) return null;
  const validTo = packageValidTo(client.payments ?? []);
  const daysLeft = validTo ? daysBetween(today, validTo) : undefined;
  const expired = daysLeft != null && daysLeft < 0;
  return { size: st.left > st.size ? st.total : st.size, left: st.left, validTo, daysLeft, expired, soon: client.pkgRemind !== false && daysLeft != null && daysLeft >= 0 && daysLeft <= KARNET_REMIND_DAYS && st.left > 0 };
}

/** Czy pokazać karnet podopiecznemu na ekranie Dziś (trener może wyłączyć). */
export const karnetVisible = (client: Pick<Client, 'pkgShow'>, k: Karnet | null): k is Karnet => !!k && client.pkgShow !== false;

/** „Zostały 34 dni.”, „Ważny do dziś.”, „Termin minął 3 dni temu. Zapytaj trenera.” — pusty tekst bez daty. */
export function karnetDaysText(k: Pick<Karnet, 'daysLeft'>): string {
  const d = k.daysLeft;
  if (d == null) return '';
  if (d < 0) return `Termin minął ${-d} ${plural(-d, 'dzień', 'dni', 'dni')} temu. Zapytaj trenera, co dalej.`;
  if (d === 0) return 'Ważny do dziś.';
  return `${plural(d, 'Został', 'Zostały', 'Zostało')} ${d} ${plural(d, 'dzień', 'dni', 'dni')}.`;
}

/** „3 z 10 zostały”, „1 z 10 został”, „wykorzystany”. */
export function karnetLeftText(k: Pick<Karnet, 'left' | 'size'>): string {
  if (k.left <= 0) return 'wykorzystany';
  return `z ${k.size} ${k.left === 1 ? 'został' : plural(k.left, 'został', 'zostały', 'zostało')}`;
}
