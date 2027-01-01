import type { Run, RunExercise, RunSet } from './run';

/*
 * „Wszystko zgodnie z planem” (159): po treningu zapisuje wszystkie niezaliczone serie z wartościami z planu, a trener
 * poprawia tylko te, które poszły inaczej. Serie dostają znacznik `bulk`, więc zapis jest oznaczony jako zbiorczy.
 * Czyste funkcje (testy: bulkSave.test.ts).
 */

/** Poprawki z tabeli: klucz „ćwiczenie-seria”. */
export type BulkEdits = Record<string, { load?: string; reps?: string }>;
export const cellKey = (k: number, i: number) => `${k}-${i}`;

export interface BulkCell {
  k: number;
  i: number;
  /** Numer serii roboczej (od 1). */
  n: number;
  load: string;
  reps: string;
  /** Wartości z planu, gdy trener je zmienił. */
  was?: { load: string; reps: string };
  /** Zaliczona wcześniej seria po serii. */
  done: boolean;
  /** Brak wyniku do zapisania (w planie nie ma liczby powtórzeń ani czasu). */
  empty: boolean;
}

const kg = (v: string) => v.replace(',', '.').trim();
const same = (a: string, b: string) => kg(a) === kg(b);

const hasResult = (e: RunExercise, s: Pick<RunSet, 'reps' | 'dist'>) => /[1-9]/.test(s.reps) || (!!e.cardio && /[1-9]/.test(s.dist ?? ''));

/** Wiersze tabeli: serie robocze każdego ćwiczenia (rozgrzewka poza zapisem zbiorczym). */
export function bulkRows(run: Run, edits: BulkEdits = {}): { k: number; name: string; cells: BulkCell[] }[] {
  return run.ex
    .map((e, k) => {
      let n = 0;
      const cells = e.sets.flatMap((s, i): BulkCell[] => {
        if (s.warmup) return [];
        const ed = s.done ? undefined : edits[cellKey(k, i)];
        const load = ed?.load ?? s.load;
        const reps = ed?.reps ?? s.reps;
        const changed = !!ed && (!same(load, s.load) || !same(reps, s.reps));
        return [{ k, i, n: ++n, load, reps, ...(changed ? { was: { load: s.load, reps: s.reps } } : {}), done: s.done, empty: !hasResult(e, { reps, dist: s.dist }) }];
      });
      return { k, name: e.name, cells };
    })
    .filter((r) => r.cells.length);
}

export interface BulkCount {
  /** Serie do zapisania teraz zgodnie z planem i zmienione. */
  asPlan: number;
  changed: number;
  /** Zaliczone wcześniej i bez wyniku. */
  before: number;
  empty: number;
}

export function bulkCount(run: Run, edits: BulkEdits): BulkCount {
  const c = bulkRows(run, edits).flatMap((r) => r.cells);
  const now = c.filter((x) => !x.done && !x.empty);
  return { asPlan: now.filter((x) => !x.was).length, changed: now.filter((x) => x.was).length, before: c.filter((x) => x.done).length, empty: c.filter((x) => !x.done && x.empty).length };
}

/** „6 powtórzeń zamiast 8”, „70 kg zamiast 80”. */
export function changeText(c: BulkCell, timed?: boolean): string {
  if (!c.was) return '';
  const u = timed ? ' s' : ' powt.';
  return [!same(c.reps, c.was.reps) && `${c.reps}${u}${c.was.reps ? ` zamiast ${c.was.reps}` : ''}`, !same(c.load, c.was.load) && `${c.load || 'bez'} kg${c.was.load ? ` zamiast ${c.was.load}` : ''}`].filter(Boolean).join(', ');
}

/** Zalicza wszystkie serie z tabeli. Serie bez wyniku zostają niezaliczone. */
export function applyBulk(run: Run, edits: BulkEdits): Run {
  const cells = new Map(bulkRows(run, edits).flatMap((r) => r.cells.map((c) => [cellKey(c.k, c.i), c] as const)));
  return {
    ...run,
    ex: run.ex.map((e, k) => ({
      ...e,
      sets: e.sets.map((s, i) => {
        const c = cells.get(cellKey(k, i));
        if (!c || c.done || c.empty) return s;
        return { ...s, load: c.load.trim(), reps: c.reps.trim(), done: true, bulk: true, ...(c.was ? { edited: true, entered: true } : {}) };
      }),
    })),
  };
}

/** Cofa zapis zbiorczy (serie zaliczone pojedynczo zostają). */
export const undoBulk = (run: Run): Run => ({ ...run, ex: run.ex.map((e) => ({ ...e, sets: e.sets.map((s) => (s.bulk ? { ...s, done: false, bulk: undefined } : s)) })) });

export const bulkSets = (run: Run): number => run.ex.reduce((a, e) => a + e.sets.filter((s) => s.done && s.bulk).length, 0);
