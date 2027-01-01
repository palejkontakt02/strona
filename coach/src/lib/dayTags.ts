/**
 * 195. „Co było inaczej”: znaczniki dnia (alkohol, podróż, nocna zmiana, stres), które tłumaczą słabszy trening pod
 * wykresem ćwiczenia. Dane poza profilem podopiecznego, w osobnej tabeli (sekcja 74), bo profil trener czyta
 * w całości. Alkohol ma własną zgodę, domyślnie wyłączoną. Czyste funkcje, testy w dayTags.test.ts.
 */
import type { ISODate } from '../domain';
import { addDays, daysBetween } from './dates';

export const DAY_TAGS = ['alkohol', 'podroz', 'nocna', 'stres'] as const;
export type DayTag = (typeof DAY_TAGS)[number];
export const TAG_LABEL: Record<DayTag, string> = { alkohol: 'Alkohol', podroz: 'Podróż', nocna: 'Nocna zmiana', stres: 'Stres' };

export interface DayTags {
  date: ISODate;
  tags: DayTag[];
  /** Trener widzi zwykłe znaczniki. */
  share: boolean;
  /** Osobna zgoda na alkohol. */
  shareAlcohol: boolean;
}

export function cleanTags(x: unknown): DayTags | null {
  const r = (x ?? {}) as { date?: unknown; tags?: unknown; share?: unknown; shareAlcohol?: unknown; share_alcohol?: unknown };
  if (typeof r.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) return null;
  const tags = DAY_TAGS.filter((t) => Array.isArray(r.tags) && r.tags.includes(t));
  return { date: r.date, tags, share: r.share !== false, shareAlcohol: r.shareAlcohol === true || r.share_alcohol === true };
}
/** Lista z nowym wpisem dnia (pusty dzień znika). */
export function withTags(list: DayTags[], e: DayTags): DayTags[] {
  return [...list.filter((x) => x.date !== e.date), ...(e.tags.length ? [e] : [])].sort((a, b) => a.date.localeCompare(b.date));
}
/** To samo, co oddaje trenerowi baza (day_tags_for_trainer): bez niczego, na co nie ma zgody. */
export function forTrainer(list: DayTags[]): DayTags[] {
  return list
    .map((d) => ({ ...d, tags: d.tags.filter((t) => (t === 'alkohol' ? d.shareAlcohol : d.share)) }))
    .filter((d) => d.tags.length > 0);
}

/* ---------- pod wykresem ---------- */

export interface TagMark {
  /** Dzień treningu, pod którym stoi symbol. */
  date: ISODate;
  tags: DayTag[];
  /** Znacznik z dnia treningu (0) albo z dnia przed (1). */
  before: 0 | 1;
}
/** Znaczniki przypięte do treningów: z tego samego dnia albo z dnia przed. */
export function marksFor(dates: ISODate[], list: DayTags[]): TagMark[] {
  const by = new Map(list.map((d) => [d.date, d.tags]));
  return dates.flatMap((date): TagMark[] => {
    const same = by.get(date);
    if (same?.length) return [{ date, tags: same, before: 0 }];
    const prev = by.get(addDays(date, -1));
    return prev?.length ? [{ date, tags: prev, before: 1 }] : [];
  });
}
const kg = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',');
const WORD = ['', 'Dzień', 'Dwa dni', 'Trzy dni', 'Cztery dni', 'Pięć dni', 'Sześć dni'];
const later = (n: number) => (n < WORD.length ? `${WORD[n]} później` : n === 7 ? 'Tydzień później' : `${n} dni później`);

/** „Dzień wcześniej: alkohol. Dwa dni później było już 80 kg, więc to nie spadek siły.” */
export function markText(m: TagMark, pts: { date: ISODate; load: number }[]): string {
  const what = m.tags.map((t) => TAG_LABEL[t].toLowerCase()).join(', ');
  const head = `${m.before ? 'Dzień wcześniej' : 'Tego dnia'}: ${what}.`;
  const i = pts.findIndex((p) => p.date === m.date);
  if (i < 0) return head;
  const here = pts[i].load;
  const prev = pts.slice(0, i).reduce((a, p) => Math.max(a, p.load), 0);
  const back = pts.slice(i + 1).find((p) => p.load > here && daysBetween(m.date, p.date) <= 21);
  // spadek i powrót: dopiero wtedy wolno napisać, że to nie spadek siły
  if (prev > here && back) {
    const n = daysBetween(m.date, back.date);
    return `${head} ${later(n)} było już ${kg(back.load)} kg${back.load >= prev ? ', więc to nie spadek siły' : ''}.`;
  }
  return head;
}
/** Kierunek z zakresu: najlepszy wynik z drugiej połowy wobec pierwszej. */
export function trendWord(pts: { load: number }[]): string {
  if (pts.length < 3) return 'Za wcześnie na ocenę';
  const half = Math.ceil(pts.length / 2);
  const a = Math.max(...pts.slice(0, half).map((p) => p.load));
  const b = Math.max(...pts.slice(half).map((p) => p.load));
  return b > a ? 'Forma rośnie' : b === a ? 'Forma stoi' : 'Ciężary są niższe';
}

/* ---------- pamięć urządzenia: tryb demo (bez chmury) ---------- */

export const localTagsKey = (clientId: string) => `fitowa-daytags:${clientId}`;
export function readLocalTags(clientId: string): DayTags[] {
  try {
    const v = JSON.parse(localStorage.getItem(localTagsKey(clientId)) ?? '[]') as unknown;
    return Array.isArray(v) ? v.map(cleanTags).filter((x): x is DayTags => !!x) : [];
  } catch {
    return [];
  }
}
export function writeLocalTags(clientId: string, e: DayTags): void {
  localStorage.setItem(localTagsKey(clientId), JSON.stringify(withTags(readLocalTags(clientId), e)));
}
