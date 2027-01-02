/**
 * 224. Pierścień tygodnia: tyle odcinków, ile treningów ma ten tydzień. Zrobione są grube, brakujące cienkie,
 * a po ostatnim krąg jest pełny. Liczby w jednostkach obwodu RING_LEN (pathLength). Czyste funkcje, testy obok.
 */
import { plural } from '../format';

export const RING_LEN = 300;

export interface RingSeg {
  /** Długość kreski. */
  dash: number;
  /** Obrót początku odcinka (0 = prawa strona, -90 = góra). */
  rotate: number;
  done: boolean;
}

export function ringSegments(goal: number, done: number): RingSeg[] {
  const n = Math.max(0, Math.min(21, Math.floor(goal)));
  if (!n) return [];
  const step = RING_LEN / n;
  // zaokrąglone końce zabierają z przerwy ok. 8 jednostek, więc przerwa nigdy nie jest mniejsza niż 11
  const gap = Math.min(15, Math.max(11, step * 0.4));
  return Array.from({ length: n }, (_, i) => ({
    dash: Math.max(0.5, step - gap),
    rotate: -90 + ((i * step + gap / 2) * 360) / RING_LEN,
    done: i < done,
  }));
}

/** „brakuje jednego”, „brakuje 2”, „tydzień zamknięty”. */
export function ringText(goal: number, done: number): string {
  const left = goal - done;
  if (left <= 0) return 'tydzień zamknięty';
  return left === 1 ? 'brakuje jednego' : `brakuje ${left}`;
}

export const ringLabel = (goal: number, done: number) => `Ten tydzień: ${done} z ${goal} ${plural(goal, 'treningu', 'treningów', 'treningów')}, ${ringText(goal, done)}`;

/**
 * Ile treningów było widać na pierścieniu ostatnio (zapis w telefonie „poniedziałek|liczba”).
 * Inny tydzień albo brak zapisu: null, czyli nic się nie dorysowuje.
 */
export function seenDone(raw: string | null, monday: string): number | null {
  const [m, n] = (raw ?? '').split('|');
  const v = Number(n);
  return m === monday && n !== undefined && Number.isFinite(v) ? v : null;
}
