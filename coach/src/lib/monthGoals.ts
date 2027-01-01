import type { ISODate, YearMonth } from '../domain';
import { shiftMonth } from './billing';
import { bizStats, type BizInput } from './bizStats';
import { addDays, daysBetween, localDay } from './dates';

/*
 * „Twoje cele na miesiąc”: trener ustawia cele na bieżący miesiąc (przychód, wizyty, nowi podopieczni,
 * prośby o opinię w Google), karta pokazuje paski i ile dni zostało. Zapis: profil trenera (monthGoals).
 * Postęp liczony z tych samych danych co Płatności → Liczby (lib/bizStats.ts).
 */

export type GoalKey = 'revenue' | 'visits' | 'newClients' | 'reviews';
export const GOAL_KEYS: readonly GoalKey[] = ['revenue', 'visits', 'newClients', 'reviews'];

export const GOAL_LABEL: Record<GoalKey, string> = {
  revenue: 'Przychód',
  visits: 'Odbyte wizyty',
  newClients: 'Nowi podopieczni',
  reviews: 'Prośby o opinię w Google',
};

export interface MonthGoals {
  month: YearMonth;
  revenue?: number;
  visits?: number;
  newClients?: number;
  reviews?: number;
}

const MAX: Record<GoalKey, number> = { revenue: 10_000_000, visits: 10_000, newClients: 1000, reviews: 1000 };

/** Porządkuje zapis celów (profil trenera): miesiąc RRRR-MM, liczby dodatnie; bez żadnego celu = brak. */
export function normalizeGoals(raw: unknown): MonthGoals | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(r.month)) return undefined;
  const g: MonthGoals = { month: r.month };
  let any = false;
  for (const k of GOAL_KEYS) {
    const v = r[k];
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) continue;
    g[k] = Math.min(MAX[k], k === 'revenue' ? Math.round(v * 100) / 100 : Math.round(v));
    any = true;
  }
  return any ? g : undefined;
}

/** Cele na dany miesiąc (stare cele z poprzednich miesięcy nie przechodzą same). */
export function goalsFor(g: MonthGoals | undefined | null, month: YearMonth): MonthGoals | null {
  return g && g.month === month && GOAL_KEYS.some((k) => g[k]) ? g : null;
}

/** Propozycja do formularza: cele z bieżącego miesiąca, a gdy ich nie ma, z ostatnio ustawionego. */
export function goalsDraft(g: MonthGoals | undefined | null, month: YearMonth): MonthGoals {
  return g ? { ...g, month } : { month };
}

const MONTH_GEN = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];

/** „Cele stycznia”. */
export const goalsTitle = (month: YearMonth) => `Cele ${MONTH_GEN[Number(month.slice(5, 7)) - 1] ?? ''}`.trim();

export interface GoalItem {
  key: GoalKey;
  label: string;
  target: number;
  value: number;
  /** 0–100 (pasek); powyżej celu = 100. */
  pct: number;
  done: boolean;
}

export interface GoalsProgress {
  month: YearMonth;
  title: string;
  /** Ile dni zostało do końca miesiąca, licząc dziś. */
  daysLeft: number;
  /** Jaka część miesiąca minęła (0–100), do znacznika „tempo” na paskach. */
  elapsedPct: number;
  items: GoalItem[];
  doneCount: number;
}

/** Wartości miesiąca: przychód, odbyte wizyty, nowi (wg startu współpracy), wysłane prośby o opinię. */
export function monthValues(input: BizInput, today: ISODate): Record<GoalKey, number> {
  const month = today.slice(0, 7);
  const s = bizStats(input, 'month', today);
  return {
    revenue: s.revenue.total,
    visits: s.visits,
    newClients: s.newClients,
    reviews: input.clients.filter((c) => localDay(c.reviewAskedAt ?? '').startsWith(month)).length,
  };
}

export function goalsProgress(input: BizInput, goals: MonthGoals | undefined | null, today: ISODate): GoalsProgress | null {
  const month = today.slice(0, 7);
  const g = goalsFor(goals, month);
  if (!g) return null;
  const vals = monthValues(input, today);
  const first = `${month}-01`;
  const last = addDays(`${shiftMonth(month, 1)}-01`, -1);
  const len = daysBetween(first, last) + 1;
  const items: GoalItem[] = GOAL_KEYS.filter((k) => g[k]).map((k) => {
    const target = g[k]!;
    const value = vals[k];
    return { key: k, label: GOAL_LABEL[k], target, value, pct: Math.min(100, Math.round((value / target) * 100)), done: value >= target };
  });
  return {
    month,
    title: goalsTitle(month),
    daysLeft: Math.max(0, daysBetween(today, last) + 1),
    elapsedPct: Math.min(100, Math.round((daysBetween(first, today) / len) * 100)),
    items,
    doneCount: items.filter((i) => i.done).length,
  };
}

/** „zostało 8 dni”, „ostatni dzień”. */
export function daysLeftText(n: number): string {
  if (n <= 1) return 'ostatni dzień miesiąca';
  const last = n % 10;
  const teen = n % 100 >= 12 && n % 100 <= 14;
  return `${!teen && last >= 2 && last <= 4 ? 'zostały' : 'zostało'} ${n} dni`;
}
