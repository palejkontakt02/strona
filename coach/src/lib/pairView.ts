import { nSets } from '../format';
import { nextBlockSet, runBlocks, type Run } from './run';

/**
 * Widok treningu dla pary (PairBoard): który układ pokazać i co jest teraz „na tapecie” u każdej osoby.
 * Czyste funkcje (testy: pairView.test.ts).
 */

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

export type PairVariant = 'A' | 'B' | 'C';

/**
 * A: różne ćwiczenia, kolumny obok siebie (telefon). B: te same ćwiczenia, jedna osoba pod drugą, aktywna większa.
 * C: szeroki ekran (tablet poziomo, komputer), kolumny z całą tabelą serii.
 */
export function pairVariant(exNames: string[][], wide: boolean): PairVariant {
  if (wide) return 'C';
  const lists = exNames.filter((l) => l.length > 0).map((l) => [...new Set(l.map(norm))].sort().join('|'));
  return lists.length >= 2 && lists.every((l) => l === lists[0]) ? 'B' : 'A';
}

export interface PairTarget {
  /** Indeks ćwiczenia i serii do zrobienia teraz. */
  k: number;
  i: number;
  name: string;
  label?: string;
  /** Numer serii roboczej (rozgrzewka: 0) i liczba serii roboczych ćwiczenia. */
  setNo: number;
  setTotal: number;
  warmup: boolean;
  /** Numer bloku (od 1) i liczba bloków: „ćwiczenie 2 z 6”. */
  block: number;
  blocks: number;
}

/** Seria do zrobienia teraz: od bieżącego bloku w przód (potem wcześniejsze, jeśli coś zostało); null = wszystko zrobione. */
export function pairTarget(run: Run | null): PairTarget | null {
  if (!run || !run.ex.length) return null;
  const blocks = runBlocks(run);
  const cur = Math.max(0, blocks.findIndex((b) => b.includes(run.idx)));
  const order = [...blocks.slice(cur), ...blocks.slice(0, cur)];
  for (const b of order) {
    let k = -1;
    let i = -1;
    if (b.length > 1) {
      const ns = nextBlockSet(run, b);
      if (ns) ({ k, i } = ns);
    }
    if (k < 0) {
      k = b.find((x) => run.ex[x].sets.some((s) => !s.done)) ?? -1;
      i = k >= 0 ? run.ex[k].sets.findIndex((s) => !s.done) : -1;
    }
    if (k < 0 || i < 0) continue;
    const e = run.ex[k];
    const s = e.sets[i];
    return {
      k,
      i,
      name: e.name,
      label: e.label,
      setNo: s.warmup ? 0 : e.sets.slice(0, i + 1).filter((x) => !x.warmup).length,
      setTotal: e.sets.filter((x) => !x.warmup).length,
      warmup: s.warmup,
      block: blocks.indexOf(b) + 1,
      blocks: blocks.length,
    };
  }
  return null;
}

/** Ćwiczenie po bieżącym („zaraz”): pierwszy późniejszy blok z niezaliczoną serią. */
export function pairNext(run: Run | null, t: PairTarget | null): { name: string; text: string } | null {
  if (!run || !t) return null;
  const blocks = runBlocks(run);
  for (const b of blocks.slice(t.block)) {
    if (!b.some((k) => run.ex[k].sets.some((s) => !s.done))) continue;
    const e = run.ex[b[0]];
    const work = e.sets.filter((s) => !s.warmup);
    const reps = work[0]?.reps.trim();
    return { name: b.map((k) => run.ex[k].name).join(' + '), text: reps ? `${work.length}×${reps}${work[0]?.unit === 's' ? ' s' : ''}` : nSets(work.length) };
  }
  return null;
}

/** Postęp osoby: zaliczone i wszystkie serie robocze. */
export function pairProgress(run: Run | null): { done: number; total: number } {
  if (!run) return { done: 0, total: 0 };
  const work = run.ex.flatMap((e) => e.sets.filter((s) => !s.warmup));
  return { done: work.filter((s) => s.done).length, total: work.length };
}

/** Kto następny przy jednym stanowisku (wariant B): kolejna osoba z niezaliczoną serią; brak innych = ta sama. */
export function nextTurn(ids: string[], current: string, hasWork: (id: string) => boolean): string {
  const at = ids.indexOf(current);
  for (let j = 1; j <= ids.length; j++) {
    const id = ids[(at + j) % ids.length];
    if (id !== current && hasWork(id)) return id;
  }
  return current;
}

/** Przerwa wspólna: komu ustawić ten sam koniec odliczania (wszyscy poza źródłem, którzy mają inny koniec). */
export function sharedRestTargets(rests: Record<string, number | null | undefined>, ids: string[], from: string, end: number): string[] {
  return ids.filter((id) => id !== from && rests[id] !== end);
}

export const fmtClock = (sec: number) => `${Math.floor(Math.max(0, sec) / 60)}:${String(Math.max(0, sec) % 60).padStart(2, '0')}`;

/** Nazwa ćwiczenia w środku zdania: mała pierwsza litera, skróty (CMJ, RDL) bez zmian. */
export const midName = (n: string) => (/^\p{Lu}[\p{Lu}\d]/u.test(n) ? n : n.charAt(0).toLowerCase() + n.slice(1));
