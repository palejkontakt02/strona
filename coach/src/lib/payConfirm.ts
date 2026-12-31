import type { Client, Payment } from '../domain';

/*
 * Potwierdzenie wpłaty dla podopiecznego: krótka wiadomość w rozmowie i ekran z danymi wpłaty (bez PDF).
 * Tylko prezentacja istniejącej, opłaconej pozycji. Nie jest fakturą ani paragonem.
 */

const dmy = (d?: string) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '');
const zl = (n: number) => `${n.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} zł`;
const METHOD: Record<string, string> = { gotówka: 'gotówka', przelew: 'przelew', blik: 'BLIK', karta: 'karta', inna: 'inna forma' };

export const payDay = (p: Pick<Payment, 'paidDate' | 'date'>) => p.paidDate || p.date;

/** Co opłacono: nazwa własna albo opis z rodzaju („Pakiet 10 treningów”, „Abonament 2026-12”). */
export function paidFor(p: Pick<Payment, 'type' | 'desc' | 'sessions' | 'month'>): string {
  if (p.desc?.trim()) return p.desc.trim();
  if (p.type === 'pakiet') return `Pakiet ${p.sessions || ''} treningów`.replace('  ', ' ');
  if (p.type === 'abonament') return p.month ? `Abonament ${p.month.slice(5, 7)}.${p.month.slice(0, 4)}` : 'Abonament';
  return p.type === 'pojedyncza' ? 'Sesja pojedyncza' : 'Płatność';
}

/** Numer potwierdzenia „12/2026”: która to opłacona pozycja tej osoby w roku wpłaty (wg daty wpłaty). */
export function confirmNumber(payments: Payment[], p: Payment): string {
  const year = payDay(p).slice(0, 4);
  const paid = payments
    .filter((x) => x.status === 'paid' && payDay(x).slice(0, 4) === year)
    .sort((a, b) => payDay(a).localeCompare(payDay(b)) || a.id.localeCompare(b.id));
  return `${Math.max(1, paid.findIndex((x) => x.id === p.id) + 1)}/${year}`;
}

/** Wiersze ekranu potwierdzenia: etykieta i wartość. */
export function confirmRows(client: Pick<Client, 'name'>, p: Payment, trainer?: string): [string, string][] {
  const rows: [string, string][] = [];
  if (trainer) rows.push(['Przyjmujący', trainer]);
  rows.push(['Wpłacający', client.name], ['Za', paidFor(p)]);
  if (p.method) rows.push(['Forma', METHOD[p.method] ?? p.method]);
  rows.push(['Data wpłaty', dmy(payDay(p))], ['Kwota', zl(p.amount)]);
  return rows;
}

/** Początek wiadomości z potwierdzeniem (po nim rozpoznajemy ją w rozmowie). */
export const CONFIRM_PREFIX = 'Potwierdzenie wpłaty';

/** Wiadomość do rozmowy: „Potwierdzenie wpłaty nr 12/2026: Pakiet 10 treningów, 1 400,00 zł, BLIK, 28.12.2026. Dziękuję.” */
export function confirmMessage(client: Pick<Client, 'payments'>, p: Payment): string {
  const parts = [paidFor(p), zl(p.amount), ...(p.method ? [METHOD[p.method] ?? p.method] : []), dmy(payDay(p))];
  return `${CONFIRM_PREFIX} nr ${confirmNumber(client.payments, p)}: ${parts.join(', ')}. Dziękuję.`;
}

/** Czy potwierdzenie tej wpłaty poszło już w rozmowie. */
export const confirmSent = (client: Pick<Client, 'payments' | 'replies'>, p: Payment) => (client.replies ?? []).some((r) => r.text === confirmMessage(client, p));
