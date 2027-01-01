import { parseRest } from './parse';
import { DEFAULT_REST_SEC, SWITCH_SEC, workSec } from './playerFocus';
import { exerciseBlocks, exerciseLabels } from './plan';
import type { Run, RunExercise } from './run';

/*
 * „Mało czasu” (152): trener podaje, ile minut zostało, a aplikacja proponuje, co zostaje bez zmian, co robicie na zmianę
 * i co odpada. Dotyczy tylko tej wizyty: zmienia się trening w toku (`Run`), plan zostaje. Układ sprzed skrócenia leży
 * w `run.cut.full`, więc każdą pozycję można przywrócić, a zaliczone serie nigdy nie znikają.
 * Czyste funkcje (testy: shortTime.test.ts).
 */

export const SHORT_MINUTES = [10, 15, 20, 25, 30] as const;

/** Jedna pozycja z tego, co zostało: ćwiczenie albo blok (superseria) z planu. */
export interface CutRow {
  /** Indeksy ćwiczeń w pełnym układzie. */
  idx: number[];
  keep: boolean;
  /** Na zmianę z poprzednią zostawioną pozycją. */
  pair: boolean;
  /** Ile serii roboczych zrobić z pozostałych (brak = wszystkie). */
  sets?: number;
}

/** Kilka pozycji robionych razem (albo jedna) z czasem. */
export interface CutGroup {
  rows: number[];
  sec: number;
}

const left = (e: RunExercise) => e.sets.filter((s) => !s.done);
const workLeft = (e: RunExercise) => left(e).filter((s) => !s.warmup).length;
const restOf = (e: RunExercise, s?: { rest: string }) => parseRest(s?.rest || e.rest) || (e.cardio ? 0 : DEFAULT_REST_SEC);

/** Pełny układ treningu (sprzed skrócenia) z tym, co zaliczono do tej pory. */
export function restoreCut(run: Run): Run {
  if (!run.cut) return run;
  const full = run.cut.full;
  const ex: RunExercise[] = full.map((o, i) => {
    const cur = run.ex.find((e) => e.cutKey === i);
    if (!cur) return { ...o, cutKey: undefined };
    // odcięte serie (niezaliczone, z końca) wracają na swoje miejsce; przerwa i połączenie jak przed skróceniem
    const missing = o.sets.length - cur.sets.length;
    const tail = missing > 0 ? o.sets.filter((s) => !s.done).slice(-missing) : [];
    return { ...cur, rest: o.rest, linked: o.linked, cutKey: undefined, sets: [...cur.sets, ...tail] };
  });
  // ćwiczenia dodane już po skróceniu zostają na końcu
  const extra = run.ex.filter((e) => e.cutKey === undefined);
  const all = [...ex, ...extra];
  const at = run.ex[run.idx];
  const idx = at ? (at.cutKey ?? full.length + extra.indexOf(at)) : 0;
  return { ...run, cut: undefined, ex: label(all), idx: Math.max(0, Math.min(idx, all.length - 1)) };
}

function label(ex: RunExercise[]): RunExercise[] {
  const fixed = ex.map((e, i) => (i === 0 && e.linked ? { ...e, linked: undefined } : e));
  const labels = exerciseLabels(fixed);
  return fixed.map((e, i) => ({ ...e, label: labels[i] }));
}

/** To, co zostało do zrobienia w pełnym układzie (bloki bez skończonych). */
export function remainingRows(full: Run): CutRow[] {
  return exerciseBlocks(full.ex)
    .filter((b) => b.some((k) => left(full.ex[k]).length))
    .map((idx) => ({ idx, keep: true, pair: false }));
}

/** Pozycje, które da się robić na zmianę: pojedyncze ćwiczenia siłowe albo na czas (bez cardio i gotowych bloków). */
export const canPair = (full: Run, r: CutRow) => r.idx.length === 1 && !full.ex[r.idx[0]].cardio && workLeft(full.ex[r.idx[0]]) > 0;

/** Poprzednia zostawiona pozycja (z nią łączy się „na zmianę”). */
export const prevKept = (rows: CutRow[], i: number): number => {
  for (let j = i - 1; j >= 0; j--) if (rows[j].keep) return j;
  return -1;
};

/** Czy pozycję można teraz robić na zmianę z poprzednią. */
export function pairable(full: Run, rows: CutRow[], i: number): boolean {
  const j = prevKept(rows, i);
  return j >= 0 && canPair(full, rows[i]) && canPair(full, rows[j]) && !rows[j].pair;
}

/** Serie do zrobienia po skróceniu: rozgrzewka i pierwsze `n` roboczych. */
function setsToDo(e: RunExercise, n?: number) {
  let work = 0;
  return left(e).filter((s) => s.warmup || n == null || work++ < n);
}

/** Przerwa po rundzie dwóch ćwiczeń na zmianę: połowa zwykłej (drugie ćwiczenie to odpoczynek dla pierwszego), 45–90 s. */
export const pairRest = (a: number, b: number) => Math.min(90, Math.max(45, Math.round(Math.max(a, b) / 2 / 15) * 15));

function groupSec(full: Run, rows: CutRow[], g: number[]): number {
  const parts = g.flatMap((i) => rows[i].idx.map((k) => ({ e: full.ex[k], sets: setsToDo(full.ex[k], rows[i].sets) })));
  const work = parts.reduce((a, p) => a + p.sets.reduce((b, s) => b + workSec(p.e, s) + (s.warmup ? Math.min(restOf(p.e, s), 45) : 0), 0), 0);
  let rest = 0;
  if (parts.length === 1) {
    const w = parts[0].sets.filter((s) => !s.warmup);
    rest = w.slice(0, -1).reduce((a, s) => a + restOf(parts[0].e, s), 0);
  } else {
    const rounds = Math.max(0, ...parts.map((p) => p.sets.filter((s) => !s.warmup).length));
    const per = g.length > 1 ? pairRest(restOf(parts[0].e), restOf(parts[parts.length - 1].e)) : restOf(parts[parts.length - 1].e);
    rest = Math.max(0, rounds - 1) * per;
  }
  return work + rest + SWITCH_SEC;
}

/** Zostawione pozycje w grupach (robione na zmianę razem) i ich czas. */
export function cutGroups(full: Run, rows: CutRow[]): CutGroup[] {
  const out: number[][] = [];
  rows.forEach((r, i) => {
    if (!r.keep) return;
    if (r.pair && out.length && pairable(full, rows, i)) out[out.length - 1].push(i);
    else out.push([i]);
  });
  return out.map((g) => ({ rows: g, sec: groupSec(full, rows, g) }));
}

export const totalSec = (full: Run, rows: CutRow[]): number => cutGroups(full, rows).reduce((a, g) => a + g.sec, 0);
export const toMin = (sec: number): number => (sec > 0 ? Math.max(1, Math.round(sec / 60)) : 0);

/** Pół minuty ponad cel to dalej „mieści się” (szacunek i tak jest w pełnych minutach). */
const SLACK = 30;

/**
 * Propozycja na `min` minut: zaczęte i najważniejsze (gwiazdka w planie) najpierw, potem w kolejności treningu.
 * Każda pozycja: bez zmian, a gdy się nie mieści, na zmianę z poprzednią, potem z mniejszą liczbą serii, na końcu odpada.
 */
export function proposeCut(full: Run, min: number, stars: ReadonlySet<string> = new Set()): CutRow[] {
  const all = remainingRows(full);
  const goal = min * 60 + SLACK;
  if (totalSec(full, all) <= goal) return all;
  const started = (r: CutRow) => r.idx.some((k) => full.ex[k].sets.some((s) => s.done));
  const starred = (r: CutRow) => r.idx.some((k) => stars.has(full.ex[k].planExId ?? ''));
  const order = all.map((_, i) => i).sort((a, b) => Number(started(all[b])) - Number(started(all[a])) || Number(starred(all[b])) - Number(starred(all[a])) || a - b);
  let rows = all.map((r) => ({ ...r, keep: false }));
  const first = order[0];
  for (const i of order) {
    const set = (patch: Partial<CutRow>) => rows.map((r, j) => (j === i ? { ...r, keep: true, ...patch } : r));
    const fits = (x: CutRow[]) => totalSec(full, x) <= goal;
    const plain = set({});
    if (fits(plain)) {
      rows = plain;
      continue;
    }
    // na zmianę z poprzednią zostawioną (główne ćwiczenie zostaje samo)
    const p = prevKept(rows, i);
    if (p >= 0 && p !== first) {
      const paired = set({ pair: true });
      if (pairable(full, paired, i) && fits(paired)) {
        rows = paired;
        continue;
      }
    }
    // mniej serii: co najmniej 2, a w pierwszym ćwiczeniu nawet jedna (coś musi zostać)
    const most = Math.max(...all[i].idx.map((k) => workLeft(full.ex[k])));
    const least = i === first ? 1 : 2;
    let done = false;
    for (let n = most - 1; n >= least && !done; n--) {
      const less = set({ sets: n });
      if (fits(less)) {
        rows = less;
        done = true;
      }
    }
    if (!done && i === first) rows = set(most > 1 ? { sets: 1 } : {});
  }
  return rows;
}

/** Nazwy ćwiczeń pozycji: „Wiosłowanie”, a w bloku „Pompki + Deska”. */
export const rowName = (full: Run, r: CutRow) => r.idx.map((k) => full.ex[k].name).join(' + ');

/** Skraca trening w toku. `run` może być już skrócony: wtedy liczy od pełnego układu. */
export function applyCut(run: Run, rows: CutRow[], min: number): Run {
  const full = restoreCut(run);
  const before = full.ex.map((e) => ({ ...e }));
  const groups = cutGroups(full, rows);
  const rowOf = new Map<number, number>();
  rows.forEach((r, i) => r.idx.forEach((k) => rowOf.set(k, i)));
  const ex: RunExercise[] = [];
  before.forEach((e, k) => {
    const i = rowOf.get(k);
    if (i == null) return void ex.push({ ...e, cutKey: k }); // skończone wcześniej
    const r = rows[i];
    const g = groups.find((x) => x.rows.includes(i));
    if (!r.keep || !g) {
      // odpada: zaliczone serie zostają w zapisie
      const done = e.sets.filter((s) => s.done);
      if (done.length) ex.push({ ...e, cutKey: k, linked: undefined, sets: done });
      return;
    }
    const keepSets = new Set(setsToDo(e, r.sets));
    const sets = e.sets.filter((s) => s.done || keepSets.has(s));
    const pos = g.rows.indexOf(i);
    if (g.rows.length > 1) {
      const a = full.ex[rows[g.rows[0]].idx[0]];
      const b = full.ex[rows[g.rows[g.rows.length - 1]].idx[0]];
      const sec = pairRest(restOf(a), restOf(b));
      const last = pos === g.rows.length - 1;
      ex.push({ ...e, cutKey: k, linked: pos > 0 ? true : undefined, rest: last ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : '', sets });
    } else ex.push({ ...e, cutKey: k, sets });
  });
  // para stoi obok siebie, nawet gdy między nimi było coś zrobionego wcześniej
  for (const g of groups.filter((x) => x.rows.length > 1)) {
    const a = ex.findIndex((e) => e.cutKey === rows[g.rows[0]].idx[0]);
    for (const i of g.rows.slice(1)) {
      const b = ex.findIndex((e) => e.cutKey === rows[i].idx[0]);
      if (b > a + 1) ex.splice(a + 1, 0, ex.splice(b, 1)[0]);
    }
  }
  const out = label(ex);
  const nowIdx = out.findIndex((e) => e.sets.some((s) => !s.done));
  return { ...full, cut: { min, full: before }, ex: out, idx: nowIdx >= 0 ? nowIdx : Math.max(0, out.length - 1) };
}

/** Dopisek do zapisu treningu: na ile minut skrócono i co odpadło. */
export function cutMark(run: Run): { min: number; dropped: string[] } | undefined {
  if (!run.cut) return undefined;
  return { min: run.cut.min, dropped: run.cut.full.filter((_, i) => !run.ex.some((e) => e.cutKey === i)).map((e) => e.name) };
}

/** Domyślna liczba minut: tyle, ile zostało do końca wizyty (gdy wychodzi 8–32 min), inaczej 20. */
export function minutesToEnd(now: Date, visit?: { date: string; time: string; duration?: number }): number {
  if (visit) {
    const end = new Date(`${visit.date}T${visit.time}:00`).getTime() + (visit.duration ?? 60) * 60000;
    const m = (end - now.getTime()) / 60000;
    if (m >= 8 && m <= 32) return SHORT_MINUTES.reduce((a, b) => (Math.abs(b - m) < Math.abs(a - m) ? b : a));
  }
  return 20;
}
