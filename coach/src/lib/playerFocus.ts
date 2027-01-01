/**
 * Odtwarzacz treningu podopiecznego w widoku „jedno ćwiczenie na ekranie”:
 * która seria jest teraz, pasek postępu z szacowanym czasem do końca, punkt wznowienia przerwanego treningu,
 * porównanie ćwiczeń z poprzednim wykonaniem i ocena treningu. Same czyste funkcje (testy: playerFocus.test.ts).
 */
import type { SetLog, TrainingSession } from '../domain';
import { plural } from '../format';
import { lastExerciseLog } from './lastResult';
import { num, parseRest, secOf, sidesOf } from './parse';
import { parseDur } from './running';
import { nextBlockSet, runBlocks, type Run, type RunExercise, type RunSet } from './run';

const nf = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 2 });
const fmt = (n: number) => nf.format(n);
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** Czas pracy jednej serii siłowej (s) i zmiany ćwiczenia (s) — te same założenia co szacunek na ekranie Dziś. */
const SET_WORK_SEC = 40;
export const SWITCH_SEC = 60;
export const DEFAULT_REST_SEC = 90;

/* ---------- która seria jest teraz ---------- */

export interface FocusTarget {
  /** Indeks ćwiczenia i serii. */
  k: number;
  i: number;
  /** Numer serii roboczej (1…) i liczba serii roboczych; rozgrzewka: n = null. */
  n: number | null;
  total: number;
  /** Superseria / obwód: runda (od 0) i liczba rund. */
  round?: number;
  rounds?: number;
}

/**
 * Seria „teraz” w bloku: pojedyncze ćwiczenie — pierwsza niezaliczona; superseria — kolejność rund
 * (A1 → A2 → przerwa → A1), chyba że odtwarzacz wskazał konkretną (`prefer`). Null: blok zrobiony.
 */
export function focusTarget(run: Run, block: number[], prefer?: { k: number; i: number } | null): FocusTarget | null {
  const of = (k: number, i: number, extra: Partial<FocusTarget> = {}): FocusTarget | null => {
    const e = run.ex[k];
    const s = e?.sets[i];
    if (!e || !s || s.done) return null;
    const work = e.sets.filter((x) => !x.warmup).length;
    return { k, i, n: s.warmup ? null : e.sets.slice(0, i + 1).filter((x) => !x.warmup).length, total: work, ...extra };
  };
  if (prefer && block.includes(prefer.k)) {
    const p = of(prefer.k, prefer.i);
    // superseria: runda także przy serii wskazanej przez odtwarzacz (numer serii roboczej = numer rundy)
    if (p && block.length > 1 && p.n != null) return { ...p, round: p.n - 1, rounds: Math.max(...block.map((k) => run.ex[k].sets.filter((x) => !x.warmup).length)) };
    if (p) return p;
  }
  if (block.length > 1) {
    // rozgrzewki bloku przed rundami
    for (const k of block) {
      const w = run.ex[k].sets.findIndex((x) => x.warmup && !x.done);
      if (w >= 0) return of(k, w);
    }
    const nb = nextBlockSet(run, block);
    return nb ? of(nb.k, nb.i, { round: nb.round, rounds: nb.rounds }) : null;
  }
  const k = block[0];
  if (k == null || !run.ex[k]) return null;
  return of(k, run.ex[k].sets.findIndex((x) => !x.done));
}

/** Cel serii dużymi liczbami: „24 kg × 10”, „× 8”, „45 s”, „30/25 s”. */
export function setTargetText(s: Pick<RunSet, 'load' | 'reps' | 'unit'>, bare = false): string {
  const kg = bare ? null : num(s.load);
  const unit = s.unit === 's' ? ' s' : s.unit === 'min' ? ' min' : '';
  const reps = s.reps.trim();
  if (kg != null && kg > 0) return reps ? `${fmt(kg)} kg × ${reps}${unit}` : `${fmt(kg)} kg`;
  if (!reps) return '';
  return unit ? `${reps}${unit}` : `× ${reps}`;
}

/** Litera bloku z oznaczenia ćwiczenia: „A1” → „A”. */
export const blockLetter = (label?: string): string => (label ?? '').replace(/\d+$/, '').trim();

/* ---------- pasek postępu ---------- */

export interface RunProgress {
  /** Bieżące ćwiczenie (blok) od 1 i liczba bloków. */
  blockNo: number;
  blockTotal: number;
  /** Serie robocze. */
  setsDone: number;
  setsTotal: number;
  /** Bloki zrobione w całości. */
  blocksDone: number;
  /** Szacowane minuty do końca (0 = wszystko zrobione). */
  minLeft: number;
}

export function workSec(e: RunExercise, s: RunSet): number {
  if (e.cardio) return Math.round((parseDur(s.reps) ?? 0) * 60) || SET_WORK_SEC;
  if (s.unit) {
    const side = sidesOf(s.reps);
    const one = side ? side[0] + side[1] : (s.unit === 'min' ? (num(s.reps) ?? 0) * 60 : secOf(s.reps) ?? num(s.reps) ?? 0);
    const sec = Math.round(one * (e.perSide && !side ? 2 : 1));
    return sec > 0 ? sec : SET_WORK_SEC;
  }
  return SET_WORK_SEC * (e.perSide ? 1.5 : 1);
}

export function runProgress(run: Run): RunProgress {
  const blocks = runBlocks(run);
  const bi = Math.max(0, blocks.findIndex((b) => b.includes(run.idx)));
  let setsDone = 0;
  let setsTotal = 0;
  let sec = 0;
  let blocksDone = 0;
  for (const b of blocks) {
    let left = 0;
    for (const k of b) {
      const e = run.ex[k];
      for (const s of e.sets) {
        if (!s.warmup) {
          setsTotal++;
          if (s.done) setsDone++;
        }
        if (s.done) continue;
        left++;
        // superseria: pełna przerwa dopiero po rundzie (po ostatnim ćwiczeniu bloku)
        const rest = b.length > 1 && k !== b[b.length - 1] ? 0 : parseRest(s.rest || e.rest) || (e.cardio ? 0 : DEFAULT_REST_SEC);
        sec += workSec(e, s) + (s.warmup ? Math.min(rest, 45) : rest);
      }
    }
    if (left > 0) sec += SWITCH_SEC;
    else if (b.length) blocksDone++;
  }
  return { blockNo: blocks.length ? bi + 1 : 0, blockTotal: blocks.length, setsDone, setsTotal, blocksDone, minLeft: sec > 0 ? Math.max(1, Math.round(sec / 60)) : 0 };
}

/* ---------- wznowienie przerwanego treningu ---------- */

export interface ResumePoint {
  /** Numer ćwiczenia (bloku) od 1, do którego się wraca, i liczba bloków. */
  exNo: number;
  exTotal: number;
  /** Bloki zrobione w całości. */
  exDone: number;
  /** Indeks pierwszego ćwiczenia bloku (do ustawienia `run.idx`). */
  idx: number;
  name: string;
  setNo: number | null;
  setTotal: number;
  /** „24 kg × 10”. */
  target: string;
  setsDone: number;
  setsTotal: number;
}

/** Od którego ćwiczenia i której serii wraca się do przerwanego treningu (null: wszystko zaliczone albo brak ćwiczeń). */
export function resumePoint(run: Run): ResumePoint | null {
  const blocks = runBlocks(run);
  if (!blocks.length) return null;
  const p = runProgress(run);
  // pierwsze ćwiczenie z niezaliczoną serią w kolejności planu (pominięte wcześniej też wracają)
  for (let j = 0; j < blocks.length; j++) {
    const t = focusTarget(run, blocks[j]);
    if (!t) continue;
    const e = run.ex[t.k];
    return {
      exNo: j + 1,
      exTotal: blocks.length,
      exDone: p.blocksDone,
      idx: blocks[j][0],
      name: e.name,
      setNo: t.n,
      setTotal: t.total,
      target: setTargetText(e.sets[t.i]),
      setsDone: p.setsDone,
      setsTotal: p.setsTotal,
    };
  }
  return null;
}

/** „przed chwilą”, „42 min temu”, „3 godz. temu”, „wczoraj”, „4 dni temu”. */
export function agoText(ms: number): string {
  const min = Math.floor(ms / 60000);
  if (!Number.isFinite(min) || min < 2) return 'przed chwilą';
  if (min < 60) return `${min} min temu`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} godz. temu`;
  const d = Math.floor(h / 24);
  return d === 1 ? 'wczoraj' : `${d} dni temu`;
}

/* ---------- podsumowanie: lepiej niż ostatnio ---------- */

export interface BetterItem {
  name: string;
  /** „+2,5 kg”, „+1 powt.”, „+10 s”. */
  text: string;
}

/**
 * Ćwiczenia, w których poszło lepiej niż ostatnim razem, gdy to ćwiczenie było robione (ta sama historia, z której
 * odtwarzacz bierze „ostatnio 60×8”): najpierw wyższy najcięższy ciężar, przy tym samym ciężarze więcej powtórzeń
 * łącznie (serie na czas: więcej sekund). `same`: ile ćwiczeń z historią nie wyszło lepiej.
 * `history`: wcześniejsze treningi podopiecznego (bez bieżącego).
 */
export function betterThanLast(cur: TrainingSession, history: TrainingSession[]): { items: BetterItem[]; same: number } {
  const items: BetterItem[] = [];
  let same = 0;
  const past = history.filter((s) => s.id !== cur.id);
  if (!past.length) return { items, same };
  const seen = new Set<string>();
  for (const e of cur.exercises) {
    const key = norm(e.name);
    if (!key || e.cardio || seen.has(key)) continue;
    seen.add(key);
    const a = lastExerciseLog([cur], e.name);
    const b = lastExerciseLog(past, e.name, { before: cur.date });
    if (!a.length || !b.length) continue;
    const top = (l: SetLog[]) => Math.max(0, ...l.map((x) => x.load ?? 0));
    const sum = (l: SetLog[]) => l.reduce((t, x) => t + (x.reps ?? 0) + (x.repsR ?? 0), 0);
    const timed = a.some((x) => x.unit) && b.some((x) => x.unit);
    const dKg = Math.round((top(a) - top(b)) * 100) / 100;
    const dReps = sum(a) - sum(b);
    if (dKg > 0) items.push({ name: e.name, text: `+${fmt(dKg)} kg` });
    else if (dKg === 0 && dReps > 0) items.push({ name: e.name, text: timed ? `+${fmt(dReps)} s` : `+${fmt(dReps)} powt.` });
    else same++;
  }
  return { items, same };
}

/** „Pozostałe 4 ćwiczenia podobnie jak ostatnio.” (pusty tekst przy zerze). */
export function sameText(same: number, better: number): string {
  if (same <= 0) return '';
  const what = `${same} ${plural(same, 'ćwiczenie', 'ćwiczenia', 'ćwiczeń')}`;
  return better > 0 ? `Pozostałe ${what} podobnie jak ostatnio.` : `${what} podobnie jak ostatnio.`;
}

/* ---------- ocena treningu (szczegóły do skali wysiłku) ---------- */

/** Szczegóły oceny treningu podopiecznego — dodatek do skali wysiłku 0–10. */
export interface WorkoutFeel {
  /** Ćwiczenie, które było najtrudniejsze. */
  hardest?: string;
  /** Energia na treningu 1–5. */
  energy?: number;
  /** Krótkie dopiski jednym dotknięciem (np. „mało snu”). */
  tags?: string[];
}

export const ENERGY_WORDS = ['', 'brak sił', 'słabo', 'normalnie', 'dobrze', 'pełna moc'];
export const FEEL_TAGS = ['mało snu', 'stres', 'mało jedzenia', 'za długi trening', 'za krótkie przerwy', 'super się czułem'];

/** Ocena bez pustych pól; undefined, gdy nic nie zaznaczono (nie zapisujemy pustego obiektu). */
export function cleanFeel(f: WorkoutFeel | undefined | null): WorkoutFeel | undefined {
  if (!f) return undefined;
  const out: WorkoutFeel = {};
  if (f.hardest?.trim()) out.hardest = f.hardest.trim().slice(0, 120);
  if (f.energy != null && f.energy >= 1 && f.energy <= 5) out.energy = Math.round(f.energy);
  const tags = [...new Set((f.tags ?? []).map((t) => t.trim()).filter(Boolean))].slice(0, 8);
  if (tags.length) out.tags = tags;
  return Object.keys(out).length ? out : undefined;
}

/** Jedna linia dla trenera: „najtrudniejsze: Przysiad · energia 2/5 (słabo) · mało snu”. */
export function feelText(f: WorkoutFeel | undefined | null): string {
  const c = cleanFeel(f);
  if (!c) return '';
  return [c.hardest && `najtrudniejsze: ${c.hardest}`, c.energy != null && `energia ${c.energy}/5 (${ENERGY_WORDS[c.energy]})`, ...(c.tags ?? [])].filter(Boolean).join(' · ');
}

/* ---------- stoper ćwiczeń na czas ---------- */

/** Sygnał „połowa za Tobą”: raz, gdy zostało nie więcej niż pół czasu (tylko przy seriach od 10 s). */
export const halfDue = (total: number, left: number): boolean => total >= 10 && left > 0 && left <= total / 2;

/* ---------- moje talerze ---------- */

export const ALL_PLATES = [25, 20, 15, 10, 5, 2.5, 1.25, 0.5] as const;
const DEFAULT_PLATES = [25, 20, 15, 10, 5, 2.5, 1.25];

/** Talerze zapisane na tym telefonie („moje talerze”); zły zapis albo pusta lista → domyślny zestaw. */
export function parsePlates(raw: string | null | undefined): number[] {
  try {
    const v = JSON.parse(raw || 'null') as unknown;
    if (!Array.isArray(v)) return [...DEFAULT_PLATES];
    const ok = (ALL_PLATES as readonly number[]).filter((p) => v.includes(p));
    return ok.length ? ok : [...DEFAULT_PLATES];
  } catch {
    return [...DEFAULT_PLATES];
  }
}
