import type { ISODate, YearMonth } from './domain';
import { daysBetween, todayISO } from './lib/dates';

const at = (iso: ISODate) => new Date(iso + 'T12:00:00');

/** 13.10.2026 */
export const fmtDate = (iso?: ISODate) =>
  iso ? at(iso).toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—';
/** 13 paź */
export const fmtDay = (iso?: ISODate) => (iso ? at(iso).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' }) : '—');
/** 13.10 */
export const fmtShort = (iso: ISODate) => at(iso).toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' });
/** wtorek, 13 października */
export const fmtLong = (iso: ISODate) => at(iso).toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' });
/** wt */
export const fmtWeekday = (iso: ISODate) => at(iso).toLocaleDateString('pl-PL', { weekday: 'short' });
/** październik 2026 */
export const fmtMonth = (ym: YearMonth) => at(ym + '-15').toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' });

export const pln = (n?: number) => (Number(n) || 0).toLocaleString('pl-PL', { maximumFractionDigits: 2 }) + ' zł';
/** Liczba z przecinkiem i `d` miejscami po przecinku. */
export const fx = (v: number, d = 1) => v.toLocaleString('pl-PL', { minimumFractionDigits: d, maximumFractionDigits: d });
/** Liczba z przecinkiem, bez zbędnych zer. */
export const fnum = (v: number | undefined | null, d = 1) =>
  v == null ? '—' : v.toLocaleString('pl-PL', { maximumFractionDigits: d });

export function ago(iso?: ISODate | null): string {
  if (!iso) return 'brak treningów';
  const d = daysBetween(iso, todayISO());
  return d <= 0 ? 'dziś' : d === 1 ? 'wczoraj' : `${d} dni temu`;
}

export function ageOf(dob?: ISODate): number | null {
  if (!dob) return null;
  const d = at(dob);
  const n = new Date();
  let a = n.getFullYear() - d.getFullYear();
  if (n < new Date(n.getFullYear(), d.getMonth(), d.getDate())) a--;
  return a;
}

export function plural(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  const d = n % 10;
  const t = n % 100;
  return d >= 2 && d <= 4 && (t < 12 || t > 14) ? few : many;
}

/** „22 lata”, „25 lat”. */
export const yearsText = (n: number) => `${n} ${plural(n, 'rok', 'lata', 'lat')}`;

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');
}

export function normalize(s: string): string {
  return s.toLocaleLowerCase('pl-PL').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l');
}

/** Odległość edycyjna z limitem (0, 1, 2 albo „więcej”). */
function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/**
 * Wyszukiwanie odporne na literówki: każde słowo zapytania musi być w tekście jako fragment
 * albo różnić się od początku któregoś słowa o 1 znak (słowa od 4 liter; od 8 liter o 2 znaki).
 */
export function fuzzyMatch(text: string, query: string): boolean {
  const t = normalize(text);
  const words = t.split(/[^a-z0-9]+/).filter(Boolean);
  return normalize(query.trim())
    .split(/\s+/)
    .filter(Boolean)
    .every((q) => {
      if (t.includes(q)) return true;
      if (q.length < 4) return false;
      const max = q.length >= 8 ? 2 : 1;
      return words.some((w) => [q.length - 1, q.length, q.length + 1].some((n) => n > 0 && editDistance(w.slice(0, n), q, max) <= max));
    });
}

export function uid(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

export function slugify(s: string): string {
  return normalize(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** Przerwa czytelnie: „90” → „1:30 min”, „45” → „45 s”, „2:00” → „2:00 min”; inne zapisy bez zmian. */
export function fmtRest(r?: string): string {
  const t = String(r ?? '').trim();
  if (/^\d+$/.test(t)) {
    const n = parseInt(t, 10);
    if (n <= 5) return `${n} min`;
    return n < 60 ? `${n} s` : `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')} min`;
  }
  if (/^\d+:\d{2}$/.test(t)) return `${t} min`;
  return t;
}

/** „1 ćwiczenie”, „3 ćwiczenia”, „5 ćwiczeń”. */
export const nEx = (n: number) => `${n} ${plural(n, 'ćwiczenie', 'ćwiczenia', 'ćwiczeń')}`;
export const nSets = (n: number) => `${n} ${plural(n, 'seria', 'serie', 'serii')}`;

/** Link zewnętrzny tylko http(s) — bez „javascript:” itp. (np. wideo ćwiczenia z biblioteki). */
export const safeUrl = (u?: string): string | undefined => (u && /^https?:\/\//i.test(u.trim()) ? u.trim() : undefined);
