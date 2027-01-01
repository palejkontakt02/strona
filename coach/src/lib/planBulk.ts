/**
 * Zmiany w całym planie naraz: zamiana ćwiczenia i zmiana ciężarów o procent, z dokładnym wyborem zakresu
 * (tygodnie, dni tygodnia, jednostki, ćwiczenia) i podglądem przed zapisem. Czyste funkcje: zwracają nowy plan.
 */
import type { Plan, PlanExercise, PlanWorkout, SetGroup, TrainingSession } from '../domain';
import { normalize, plural } from '../format';
import { mergeGroups, workoutDate } from './plan';
import { cardioByName, loadPerOf } from './run';
import { fmtDur, fmtKm, parseDur, parseKm } from './running';
import { roundReal, scaleLoad } from './strength';

/** Zakres zmiany. `null` w polu = bez ograniczenia. */
export interface PlanScope {
  /** Indeksy tygodni planu. */
  weeks: number[] | null;
  /** Dni tygodnia 1 (pon.) … 7 (niedz.). */
  days: number[] | null;
  /** Nazwy jednostek („A – Siła dół”). */
  units: string[] | null;
  /** Nazwy ćwiczeń (tylko zmiana ciężarów). */
  exercises?: string[] | null;
}

export const ALL_SCOPE: PlanScope = { weeks: null, days: null, units: null, exercises: null };

const key = (s: string) => normalize(s).replace(/\s+/g, ' ').trim();
export const sameExercise = (a: string, b: string) => key(a) === key(b);
const isoDay = (iso: string) => ((new Date(`${iso}T12:00:00`).getDay() + 6) % 7) + 1;
const ABS = /^\s*\d+(?:[.,]\d+)?\s*(kg)?\s*$/i;
const RANGE = /^\s*(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)\s*(kg)?\s*$/i;
const n = (t: string) => parseFloat(t.replace(',', '.'));
const fmt = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',');
export const kgText = (v: number) => `${fmt(v)} kg`;
const WORK = (g: SetGroup) => g.type !== 'Rozgrzewka' && g.type !== 'Schłodzenie' && g.type !== 'Przerwa';

/** Dzień tygodnia jednostki: ustawiony w planie albo z wpisanej daty; brak — undefined. */
export function workoutDay(plan: Plan, wi: number, k: PlanWorkout): number | undefined {
  if (k.day) return k.day;
  const d = k.date ?? workoutDate(plan, wi, k);
  return d ? isoDay(d) : undefined;
}

/** Nazwy jednostek planu w kolejności pierwszego wystąpienia. */
export function unitNames(plan: Plan): string[] {
  return [...new Set(plan.weeks.flatMap((w) => w.workouts.map((k) => k.name)))];
}

/** Dni tygodnia, na które wypadają jednostki planu (rosnąco). */
export function planDays(plan: Plan): number[] {
  const out = new Set<number>();
  plan.weeks.forEach((w, wi) => w.workouts.forEach((k) => { const d = workoutDay(plan, wi, k); if (d) out.add(d); }));
  return [...out].sort((a, b) => a - b);
}

/** Nazwy ćwiczeń planu (bez pustych), w kolejności pierwszego wystąpienia. */
export function exerciseNames(plan: Plan): string[] {
  const seen = new Map<string, string>();
  for (const w of plan.weeks) for (const k of w.workouts) for (const e of k.exercises) if (e.name.trim() && !seen.has(key(e.name))) seen.set(key(e.name), e.name.trim());
  return [...seen.values()];
}

export function inScope(plan: Plan, scope: PlanScope, wi: number, k: PlanWorkout): boolean {
  if (scope.weeks && !scope.weeks.includes(wi)) return false;
  if (scope.units && !scope.units.includes(k.name)) return false;
  if (scope.days) {
    const d = workoutDay(plan, wi, k);
    if (!d || !scope.days.includes(d)) return false;
  }
  return true;
}

/** Bieg / cardio: w „powtórzeniach” jest czas, a w „ciężarze” dystans, więc to nie kilogramy. */
export const isCardioEx = (e: Partial<Pick<PlanExercise, 'name' | 'cardio'>>): boolean => !!(e.cardio ?? (e.name ? cardioByName(e.name) : false));
/** Odcinki biegu jednym zdaniem: „6 × 800 m + 20 min”. */
function segmentsShort(e: Pick<PlanExercise, 'groups'>): string {
  return mergeGroups(e.groups.filter(WORK).map((g) => ({ ...g })))
    .map((g) => {
      const d = parseDur(g.reps);
      const km = parseKm(g.load);
      const what = [d != null ? fmtDur(d) : g.reps.trim(), km != null ? fmtKm(km) : g.load.trim()].filter(Boolean).join(', ') || '?';
      return `${(parseInt(g.sets || '1', 10) || 1) > 1 ? `${g.sets} × ` : ''}${what}${g.pace?.trim() ? ` (${g.pace.trim()})` : ''}`;
    })
    .join(' + ');
}

type ExShort = Pick<PlanExercise, 'groups'> & Partial<Pick<PlanExercise, 'name' | 'cardio'>>;

/** „4 × 10” z serii roboczych (te same serie razem; różne: „4 + 2 serie”). */
export function setsShort(e: ExShort): string {
  if (isCardioEx(e)) return segmentsShort(e);
  const work = mergeGroups(e.groups.filter(WORK).map((g) => ({ ...g })));
  if (!work.length) return '';
  if (work.length === 1) return `${work[0].sets || '1'} × ${work[0].reps || '?'}`;
  const total = work.reduce((a, g) => a + (parseInt(g.sets || '1', 10) || 1), 0);
  const reps = [...new Set(work.map((g) => g.reps || '?'))];
  return `${total} × ${reps.length === 1 ? reps[0] : reps.join(' / ')}`;
}

/** Najcięższa seria robocza wpisana w kg; brak — null. */
export function topKg(e: ExShort): number | null {
  if (isCardioEx(e)) return null;
  const v = e.groups.filter(WORK).flatMap((g) => (ABS.test(g.load) ? [n(g.load)] : RANGE.test(g.load) ? [n(g.load.match(RANGE)![2])] : []));
  return v.length ? Math.max(...v) : null;
}

/** Tekst ciężaru ćwiczenia do podglądu: „130 kg”, „75%”, „—”. */
export function loadShort(e: ExShort): string {
  if (isCardioEx(e)) return '—';
  const kg = topKg(e);
  if (kg != null) return kgText(kg);
  const other = e.groups.filter(WORK).map((g) => g.load.trim()).find(Boolean);
  return other ?? '—';
}

/** Ostatni ciężar roboczy ćwiczenia z historii (najwyższy w ostatnim treningu z tym ćwiczeniem); brak — null. */
export function lastWorkKg(sessions: TrainingSession[], name: string): number | null {
  const sorted = [...sessions].sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  for (const s of sorted) {
    const e = s.exercises.find((x) => sameExercise(x.name, name));
    if (!e) continue;
    const logs = (e.setsLog ?? []).filter((x) => !x.warmup && x.done !== false && (x.load ?? 0) > 0).map((x) => x.load!);
    if (logs.length) return Math.max(...logs);
    const v = e.load ? parseFloat(String(e.load).replace(',', '.')) : NaN;
    if (Number.isFinite(v) && v > 0) return v;
  }
  return null;
}

/** Co zrobić z ciężarem po zamianie ćwiczenia. */
export type SwapLoad = 'history' | 'empty' | 'keep';

export interface SwapPlace {
  wi: number;
  week: string;
  unit: string;
  sets: string;
  before: string;
  after: string;
  lighter: boolean;
}

export interface SwapResult {
  plan: Plan;
  places: SwapPlace[];
  /** Liczba różnych tygodni, w których coś się zmienia. */
  weeks: number;
  /** Przeliczenie z historii niemożliwe (brak zapisów nowego ćwiczenia albo ciężaru w kg w planie) — ciężar zostaje pusty. */
  noHistory: boolean;
}

/**
 * Zamiana ćwiczenia `from` na `to` w zakresie. Serie, powtórzenia i przerwy zostają. Ciężar: „history” — przeliczony
 * proporcjonalnie do ostatniego ciężaru roboczego nowego ćwiczenia (pierwsze miejsce w zakresie = ten ciężar, kolejne
 * zachowują progresję), „empty” — puste pola, „keep” — bez zmian. Zapis w % zostaje zawsze.
 */
export function swapExercise(plan: Plan, from: string, to: string, scope: PlanScope, load: SwapLoad, sessions: TrainingSession[] = []): SwapResult {
  const next: Plan = structuredClone(plan);
  const places: SwapPlace[] = [];
  const target = to.trim();
  const hist = load === 'history' ? lastWorkKg(sessions, target) : null;
  let anchor: number | null = null;
  if (hist != null) {
    outer: for (let wi = 0; wi < plan.weeks.length; wi++)
      for (const k of plan.weeks[wi].workouts) {
        if (!inScope(plan, scope, wi, k)) continue;
        for (const e of k.exercises) {
          const t = sameExercise(e.name, from) ? topKg(e) : null;
          if (t) { anchor = t; break outer; }
        }
      }
  }
  const ratio = hist != null && anchor ? hist / anchor : null;
  const noHistory = load === 'history' && ratio == null;
  next.weeks.forEach((w, wi) =>
    w.workouts.forEach((k) => {
      if (!inScope(plan, scope, wi, k)) return;
      k.exercises.forEach((e) => {
        if (!sameExercise(e.name, from) || !target) return;
        const before = loadShort(e);
        const per = loadPerOf({ name: target, cardio: e.cardio });
        const run = isCardioEx(e) || isCardioEx({ name: target, cardio: e.cardio });
        e.name = target;
        e.loadPer = undefined;
        // bieg: dystans odcinków to nie ciężar
        if (load !== 'keep' && !run)
          e.groups = e.groups.map((g) => {
            if (ABS.test(g.load)) return { ...g, load: ratio != null ? fmt(roundReal(n(g.load) * ratio, target, per)) : '' };
            const r = g.load.match(RANGE);
            if (r) return { ...g, load: ratio != null ? `${fmt(roundReal(n(r[1]) * ratio, target, per))}–${fmt(roundReal(n(r[2]) * ratio, target, per))}` : '' };
            return g;
          });
        places.push({ wi, week: w.name || `Tydzień ${wi + 1}`, unit: k.name, sets: setsShort(e), before, after: loadShort(e), lighter: !!w.lighter || /deload/i.test(w.name) });
      });
    }),
  );
  return { plan: next, places, weeks: new Set(places.map((p) => p.wi)).size, noHistory };
}

export interface ScaleRow {
  wi: number;
  week: string;
  unit: string;
  name: string;
  before: string;
  after: string;
  changed: boolean;
}

/** Ciężar po zmianie o `pct` procent, zaokrąglony do tego, co da się założyć (sztanga 2,5 kg, hantle 1–2 kg). */
export function scaleKg(kg: number, pct: number, name: string, per?: 'one' | 'sum'): number {
  return pct === 0 ? kg : scaleLoad(kg, pct / 100, name, per);
}

/**
 * Zmiana ciężarów o `pct` procent w zakresie (tygodnie, dni, jednostki, ćwiczenia). Zmieniają się serie robocze wpisane
 * w kg (także zakres „60–65”); rozgrzewki, zapis w % i puste pola zostają. `rows` — każde ćwiczenie w zakresie, przed i po.
 */
export function scaleLoads(plan: Plan, scope: PlanScope, pct: number): { plan: Plan; rows: ScaleRow[]; changed: number } {
  const next: Plan = structuredClone(plan);
  const rows: ScaleRow[] = [];
  next.weeks.forEach((w, wi) =>
    w.workouts.forEach((k) => {
      if (!inScope(plan, scope, wi, k)) return;
      k.exercises.forEach((e) => {
        if (!e.name.trim() || isCardioEx(e)) return;
        if (scope.exercises && !scope.exercises.some((x) => sameExercise(x, e.name))) return;
        const before = loadShort(e);
        const per = loadPerOf(e);
        e.groups = e.groups.map((g) => {
          if (!WORK(g)) return g;
          if (ABS.test(g.load)) return { ...g, load: fmt(scaleKg(n(g.load), pct, e.name, per)) };
          const r = g.load.match(RANGE);
          if (r) return { ...g, load: `${fmt(scaleKg(n(r[1]), pct, e.name, per))}–${fmt(scaleKg(n(r[2]), pct, e.name, per))}` };
          return g;
        });
        const after = loadShort(e);
        rows.push({ wi, week: w.name || `Tydzień ${wi + 1}`, unit: k.name, name: e.name, before, after, changed: before !== after });
      });
    }),
  );
  return { plan: next, rows, changed: rows.filter((r) => r.changed).length };
}

/** Opis zakresu jednym zdaniem: „tygodnie 6–8, jednostka A”. */
export function scopeText(plan: Plan, scope: PlanScope): string {
  const parts: string[] = [];
  if (scope.weeks) {
    const s = [...scope.weeks].sort((a, b) => a - b);
    const run = s.every((v, i) => i === 0 || v === s[i - 1] + 1);
    parts.push(!s.length ? 'żaden tydzień' : s.length === 1 ? `tydzień ${s[0] + 1}` : run ? `tygodnie ${s[0] + 1}–${s[s.length - 1] + 1}` : `tygodnie ${s.map((v) => v + 1).join(', ')}`);
  } else parts.push(plan.weeks.length === 1 ? 'cały plan' : 'wszystkie tygodnie');
  if (scope.units) parts.push(scope.units.length === 1 ? `jednostka ${scope.units[0]}` : `jednostki: ${scope.units.join(', ')}`);
  if (scope.days) parts.push(`dni: ${scope.days.map((d) => DAY_SHORT[d - 1]).join(', ')}`);
  if (scope.exercises) parts.push(scope.exercises.length === 1 ? scope.exercises[0] : `${scope.exercises.length} ${plural(scope.exercises.length, 'ćwiczenie', 'ćwiczenia', 'ćwiczeń')}`);
  return parts.join(', ');
}

export const DAY_SHORT = ['pon', 'wt', 'śr', 'czw', 'pt', 'sob', 'niedz'];
