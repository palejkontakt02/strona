/**
 * „Bez trudnych słów”: ten sam plan pokazany początkującemu jako obraz i zwykłe zdanie. RPE staje się liczbą
 * powtórzeń w zapasie, a tempo opisem ruchu. Trener włącza to osobie, a podopieczny sam może przejść na pełny zapis.
 */
import type { Client } from '../domain';
import { plural } from '../format';
import { num } from './parse';
import { uiPref } from './uiPrefs';

export const simpleOn = (c: Pick<Client, 'simpleWords' | 'uiPrefs'> | null | undefined): boolean => !!c?.simpleWords?.on && uiPref(c, 'fullWords') !== '1';

/** RPE → powtórzenia w zapasie (RPE 8 = 2). Poniżej 5 zapas jest zbyt duży, żeby go liczyć. */
export function reserveOf(rpe: string | number | null | undefined): number | null {
  const r = num(rpe);
  if (r == null || r < 5 || r > 10) return null;
  return Math.round((10 - r) * 2) / 2;
}

export function reserveText(rpe: string | number | null | undefined): string {
  const r = num(rpe);
  if (r == null) return '';
  if (r < 5) return 'lekko, z dużym zapasem';
  const z = reserveOf(r);
  if (z == null) return '';
  if (z === 0) return 'aż nie dasz rady zrobić następnego';
  if (z === 0.5) return 'zostaw najwyżej 1 w zapasie';
  return Number.isInteger(z) ? `zostaw ${z} w zapasie` : `zostaw ${Math.floor(z)} lub ${Math.ceil(z)} w zapasie`;
}

/** Ile kratek narysować: powtórzenia do zrobienia i te w zapasie (najwyżej 20 razem). Null — nie ma czego liczyć. */
export function repBlocks(reps: string | number | undefined, rpe: string | number | null | undefined): { todo: number; spare: number } | null {
  const t = String(reps ?? '').trim();
  const m = t.match(/^(\d+)(?:\s*[-–]\s*(\d+))?(?:\s*\/\s*str\.?)?$/i);
  if (!m) return null;
  const todo = Number(m[2] ?? m[1]);
  const spare = Math.ceil(reserveOf(rpe) ?? 0);
  return todo > 0 && todo + spare <= 20 ? { todo, spare } : null;
}

const sec = (n: number) => `${n} ${plural(n, 'sekunda', 'sekundy', 'sekund')}`;

/** Tempo słowami, po kolei: w dół, na dole, w górę, na górze. 0 = bez zatrzymania. */
export function tempoWords(t: [number, number, number, number] | null | undefined): { down: string; bottom: string; up: string; top: string; label: string } | null {
  if (!t) return null;
  const [d, b, u, p] = t;
  const down = d > 0 ? `${sec(d)} w dół` : 'szybko w dół';
  const bottom = b > 0 ? `${sec(b)} na dole` : '';
  const up = u > 0 ? `${u} w górę` : 'szybko w górę';
  const top = p > 0 ? `${sec(p)} na górze` : '';
  return { down, bottom, up, top, label: [down, bottom, u > 0 ? `${sec(u)} w górę` : up, top].filter(Boolean).join(', ') };
}

const T3 = /(?:tempo\s*:?\s*)?\b([0-9xX])\s*-\s*([0-9xX])\s*-\s*([0-9xX])\b(?!\s*-)/i;
/** Tempo ćwiczenia: z planu (4 liczby), a krótki zapis „3-1-1” (bez ostatniej) z uwag. Druga wartość: uwagi bez tempa. */
export function tempoOf(e: { tempo?: [number, number, number, number] | null; notes?: string }): { tempo: [number, number, number, number] | null; notes: string } {
  const notes = e.notes ?? '';
  if (e.tempo) return { tempo: e.tempo, notes };
  const m = notes.match(T3);
  if (!m) return { tempo: null, notes };
  const v = (x: string) => (/x/i.test(x) ? 1 : Number(x));
  return { tempo: [v(m[1]), v(m[2]), v(m[3]), 0], notes: notes.replace(T3, '').replace(/^[\s.,;·-]+|[\s,;·-]+$/g, '') };
}
