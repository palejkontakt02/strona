import type { Checkin, ISODate, TrainingSession, Wellness } from '../domain';
import { addDays, todayISO } from './dates';

/** Opisy końców skali 1–5 przy każdym pytaniu (żeby nikt nie zaznaczył 5 przy dużym stresie). */
export const WELLNESS_ENDS: Record<keyof Wellness, [string, string]> = {
  sleep: ['bardzo słaby sen', 'świetnie'],
  energy: ['brak sił', 'pełno energii'],
  muscle: ['bardzo obolałe', 'świeże'],
  stress: ['duży stres', 'spokój'],
  mood: ['zły', 'świetny'],
};

export const WELLNESS_ITEMS: [keyof Wellness, string][] = [
  ['sleep', 'Sen'],
  ['energy', 'Energia'],
  ['muscle', 'Mięśnie'],
  // skala odwrócona względem nazwy „stres”: 5 = spokój — dlatego pytanie brzmi „Spokój”
  ['stress', 'Spokój'],
  ['mood', 'Nastrój'],
];

function values(w: Wellness | undefined): number[] | null {
  const v = WELLNESS_ITEMS.map(([k]) => w?.[k]).filter((x): x is number => x != null);
  return v.length === WELLNESS_ITEMS.length ? v : null;
}

/** Wellness = suma 5 pozycji (5–25), tylko gdy wszystkie wypełnione. */
export function wellnessTotal(w: Wellness | undefined): number | null {
  const v = values(w);
  return v ? v.reduce((a, b) => a + b, 0) : null;
}

/** Gotowość = średnia 5 pozycji (1–5). */
export function readiness(w: Wellness | undefined): number | null {
  const v = values(w);
  return v ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

/** Norma gotowości: średnia z 28 dni przed dziś (check-iny + wellness z sesji, bez duplikatu dnia). */
export function readinessNorm(
  checkins: Checkin[],
  sessions: TrainingSession[],
  today: ISODate = todayISO(),
): number | null {
  const from = addDays(today, -28);
  const vals: number[] = [];
  const days = new Set<string>();
  for (const c of checkins) {
    if (c.date >= from && c.date < today) {
      const a = readiness(c);
      if (a != null) {
        vals.push(a);
        days.add(c.date);
      }
    }
  }
  for (const s of sessions) {
    if (s.date >= from && s.date < today && !days.has(s.date)) {
      const a = readiness(s.wellness);
      if (a != null) vals.push(a);
    }
  }
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}

export interface WellnessItemRow {
  key: keyof Wellness;
  label: string;
  /** Średnia z ostatnich 7 dni (1–5). */
  now: number | null;
  /** Norma: średnia z 28 dni przed nimi. */
  norm: number | null;
  /** Wpisy w normie (mniej niż 8 — „zbieram dane”). */
  n: number;
}

/**
 * Samopoczucie pytanie po pytaniu: ostatnie 7 dni wobec własnej normy z 28 dni przed nimi.
 * Źródło na dzień: check-in, a bez niego ankieta z treningu. Pokazuje, które pytanie ciągnie wynik w dół.
 */
export function wellnessItems(checkins: Checkin[], sessions: TrainingSession[], today: ISODate = todayISO()): WellnessItemRow[] {
  const byDay = new Map<string, Wellness>();
  for (const s of sessions) if (s.wellness && values(s.wellness)) byDay.set(s.date, s.wellness);
  for (const c of checkins) if (values(c)) byDay.set(c.date, c);
  const from7 = addDays(today, -6);
  const from35 = addDays(today, -34);
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  return WELLNESS_ITEMS.map(([key, label]) => {
    const now: number[] = [];
    const norm: number[] = [];
    for (const [d, w] of byDay) {
      const v = w[key];
      if (v == null || d > today) continue;
      if (d >= from7) now.push(v);
      else if (d >= from35) norm.push(v);
    }
    return { key, label, now: avg(now), norm: avg(norm), n: norm.length };
  });
}
