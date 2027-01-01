import type { ISODate } from '../domain';
import { addDays } from './dates';

/*
 * „Kto wymaga uwagi” jako jedna lista: jedna pozycja na osobę, od najpilniejszej, z powodem i gotową akcją.
 * Pulpit zbiera sygnały z istniejących źródeł (alerty, wiadomości, plany, pakiety, płatności) i podaje je tutaj.
 */

export type AttnKind = 'pain' | 'wantsPackage' | 'moveVisit' | 'message' | 'payment' | 'alert' | 'idle' | 'package' | 'karnet' | 'renew';

/** Kolejność pilności rodzajów (mniejsza liczba = wyżej). */
export const ATTN_ORDER: Record<AttnKind, number> = { pain: 0, wantsPackage: 1, moveVisit: 1.5, payment: 2, message: 3, alert: 4, idle: 5, package: 6, karnet: 7, renew: 8 };

export interface AttnSignal {
  clientId: string;
  name: string;
  kind: AttnKind;
  /** Krótki powód, np. „ból pleców”, „8 dni przerwy”. */
  reason: string;
  /** Dopowiedzenie, np. „po martwym ciągu”, „od 22 grudnia”. */
  sub?: string;
  /** Pilne (czerwone): idzie przed zwykłymi w swojej grupie i przed „do obserwacji”. */
  urgent?: boolean;
  /** Dodatkowy odnośnik do akcji (np. id treningu, id płatności). */
  ref?: string;
}

export interface AttnPerson extends AttnSignal {
  /** Ile innych spraw ma ta osoba (poza pokazaną). */
  more: number;
  /** Pozostałe powody (do podpowiedzi). */
  others: string[];
}

/** Zgoda na nowy termin wizyty stoi zaraz po pilnym bólu: trener ma jeden ruch do zrobienia, a termin czeka. */
const rank = (s: AttnSignal) => (s.kind === 'moveVisit' ? 0.5 : (s.urgent ? 0 : 10) + ATTN_ORDER[s.kind]);

/**
 * Jedna pozycja na osobę (najpilniejsza sprawa), posortowane od najpilniejszej. `later` — osoby odłożone
 * przyciskiem „Później” (id → do którego dnia włącznie); pilnych (ból, czerwone) nie da się odłożyć.
 * Zgoda na nowy termin wizyty ma zawsze osobną pozycję, żeby przycisk „Przenieś wizytę” nie chował się za inną sprawą.
 */
export function attentionList(signals: AttnSignal[], later: Record<string, ISODate> = {}, today: ISODate = ''): AttnPerson[] {
  const by = new Map<string, AttnSignal[]>();
  for (const s of signals) {
    const key = s.kind === 'moveVisit' ? `${s.clientId}|${s.ref ?? ''}` : s.clientId;
    by.set(key, [...(by.get(key) ?? []), s]);
  }
  const out: AttnPerson[] = [];
  for (const list of by.values()) {
    const sorted = [...list].sort((a, b) => rank(a) - rank(b));
    const top = sorted[0];
    if (top.kind !== 'moveVisit' && !top.urgent && later[top.clientId] && today && later[top.clientId] >= today) continue;
    out.push({ ...top, more: sorted.length - 1, others: sorted.slice(1).map((x) => x.reason) });
  }
  return out.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'pl'));
}

/** „Później”: odkłada osobę na `days` dni; stare wpisy znikają. */
export function snooze(later: Record<string, ISODate>, clientId: string, today: ISODate, days = 3): Record<string, ISODate> {
  const next: Record<string, ISODate> = {};
  for (const [k, v] of Object.entries(later)) if (v >= today) next[k] = v;
  next[clientId] = addDays(today, days - 1);
  return next;
}

/** Akcje przy pozycji: pierwsza główna, druga poboczna. `first` — imię w odpowiedniej formie nie jest odmieniane. */
export function attnActions(p: Pick<AttnSignal, 'kind' | 'urgent'>): [string, string] {
  switch (p.kind) {
    case 'pain':
      return ['Napisz', 'Zobacz trening'];
    case 'wantsPackage':
      return ['Przygotuj pakiet', 'Odpowiedz'];
    case 'moveVisit':
      return ['Przenieś wizytę', 'Odpowiedz'];
    case 'message':
      return ['Odpowiedz', 'Później'];
    case 'payment':
      return ['Przypomnij', 'Później'];
    case 'idle':
      return ['Wyślij „Co słychać?”', 'Później'];
    case 'package':
    case 'karnet':
      return ['Nowy pakiet', 'Później'];
    case 'renew':
      return ['Przedłuż plan', 'Później'];
    default:
      return ['Zobacz kartę', p.urgent ? 'Napisz' : 'Później'];
  }
}
