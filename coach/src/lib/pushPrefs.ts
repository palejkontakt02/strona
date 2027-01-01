/** Cisza nocna i wybór powiadomień (185, 186). Decyduje baza (sekcja 72: push_send); tu są opisy i rachunek do ekranu. */

export interface PushPrefs {
  quiet: boolean;
  /** Minuta doby, czas polski. */
  from: number;
  to: number;
  urgent: boolean;
  off: PushCat[];
  visits: 'all' | 'cancel' | 'off';
}

export type PushCat = 'messages' | 'training' | 'habits' | 'payments' | 'reports' | 'leads';

export const DEFAULT_PREFS: PushPrefs = { quiet: false, from: 21 * 60 + 30, to: 6 * 60 + 30, urgent: true, off: [], visits: 'all' };

const CATS: PushCat[] = ['messages', 'training', 'habits', 'payments', 'reports', 'leads'];
const minute = (v: unknown, d: number) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 1440 ? v : d);

export function normalizePrefs(raw: unknown): PushPrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<PushPrefs>;
  const from = minute(r.from, DEFAULT_PREFS.from);
  const to = minute(r.to, DEFAULT_PREFS.to);
  return {
    quiet: r.quiet === true,
    from: from === to ? DEFAULT_PREFS.from : from,
    to: from === to ? DEFAULT_PREFS.to : to,
    urgent: r.urgent !== false,
    off: Array.isArray(r.off) ? CATS.filter((c) => (r.off as string[]).includes(c)) : [],
    visits: r.visits === 'cancel' || r.visits === 'off' ? r.visits : 'all',
  };
}

export const minText = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;

/** Ile minut trwa cisza (przez północ też). */
export const quietLength = (p: Pick<PushPrefs, 'from' | 'to'>) => (p.to - p.from + 1440) % 1440;

/** „9 godz.” / „8 godz. 30 min”. */
export function lengthText(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return [h ? `${h} godz.` : '', m ? `${m} min` : ''].filter(Boolean).join(' ');
}

/** Czy o tej minucie doby trwa cisza (ten sam warunek co push_quiet_at w bazie). */
export const quietAt = (p: PushPrefs, m: number) => p.quiet && (p.from < p.to ? m >= p.from && m < p.to : m >= p.from || m < p.to);

/** Kąt (stopnie, 0 = północ u góry) ↔ minuta doby; uchwyt skacze co 15 minut. */
export const angleOf = (m: number) => (m / 1440) * 360;
export const minuteAt = (deg: number) => (Math.round((((deg % 360) + 360) % 360) / 360 * 96) % 96) * 15;

/** Nowe ustawienie jednego uchwytu; cisza ma od 1 do 16 godzin, drugi uchwyt zostaje. */
export function moveHandle(p: PushPrefs, which: 'from' | 'to', m: number): PushPrefs {
  const next = { ...p, [which]: m };
  const len = quietLength(next);
  return len < 60 || len > 16 * 60 ? p : next;
}

export interface CatRow {
  id: PushCat | 'visits';
  name: string;
  /** Prawdziwy przykład treści, którą wysyła baza. */
  example: string;
}

/** Rodzaje powiadomień, które aplikacja naprawdę wysyła. */
export function catRows(role: 'trainer' | 'client', coach = 'Trener'): CatRow[] {
  return role === 'client'
    ? [
        { id: 'messages', name: 'Wiadomości', example: `„${coach}: w środę zaczynamy od przysiadu”` },
        { id: 'visits', name: 'Wizyty', example: '„Jutro trening o 17:00 w Studio”' },
        { id: 'training', name: 'Trening', example: '„Masz dziś trening: Trening A”' },
        { id: 'habits', name: 'Poranna ankieta', example: '„Jak się dziś czujesz? 10 sekund”' },
        { id: 'payments', name: 'Płatności', example: '„W pakiecie zostały 2 treningi”' },
      ]
    : [
        { id: 'messages', name: 'Wiadomości', example: '„Kacper: dziś poszło lekko”' },
        { id: 'visits', name: 'Wizyty', example: '„Odwołanie: Zofia, jutro 16:30”' },
        { id: 'reports', name: 'Raporty i ankiety', example: '„Raport tygodniowy: Zofia”' },
        { id: 'training', name: 'Zmiany w planie', example: '„Przeniesiony trening: Paweł, Trening A”' },
        { id: 'leads', name: 'Nowe osoby', example: '„Chce dołączyć: Anna”' },
      ];
}
