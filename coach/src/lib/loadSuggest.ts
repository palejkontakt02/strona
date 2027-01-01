import type { ISODate, Plan, PlanExercise, SessionExercise, SetGroup, TrainingSession } from '../domain';
import { daysBetween } from './dates';
import { num } from './parse';
import { expandSets, nextWorkout, planSequence } from './plan';
import { cardioByName, isTimed, loadPerOf } from './run';
import { judgeRule, type RuleDay } from './loadRule';
import { recentE1, resolveLoad, roundReal, stepLoad } from './strength';

/** add — dołóż ciężar, hold — utrzymaj, cut — zmniejsz o 5%. */
export type SuggestKind = 'add' | 'hold' | 'cut';

export interface LoadSuggestion {
  /** Klucz pozycji (ćwiczenie albo jednostka + ćwiczenie przy dniu ciężkim i lekkim). */
  key: string;
  exercise: string;
  /** Jednostka planu, gdy to samo ćwiczenie jest w kilku różnych jednostkach (np. dzień ciężki i lekki) — sugestia tylko dla niej. */
  workout?: string;
  kind: SuggestKind;
  /** Ciężar roboczy z ostatniego treningu (najwyższy w seriach roboczych). */
  last: number;
  /** Ciężar w planie na tydzień docelowy (kg wpisane albo dobrane z historii); null — nie da się ustalić (np. % bez maksa). */
  planned: number | null;
  /** Proponowany ciężar. */
  next: number;
  /** Jednozdaniowe uzasadnienie. */
  why: string;
  /** Data ostatniego treningu z tym ćwiczeniem. */
  date: ISODate;
  /** Da się wpisać w plan (w tygodniu docelowym jest seria z kg albo bez ciężaru). */
  applicable: boolean;
  /** Plan na ten tydzień już zakłada taki ruch (np. wyższy ciężar) — domyślnie bez zaznaczenia. */
  already: boolean;
  /** Tydzień planu, w którym to ćwiczenie wystąpi najbliżej od następnego treningu (tam trafia sugestia). */
  weekIndex: number;
  /** Powód wstrzymania progresji: tydzień deload albo ból w ostatnich treningach. */
  reason?: 'deload' | 'pain';
  /** Krótki opis do etykiety: „dodaj +2 kg”, „utrzymaj (deload)”, „utrzymaj (ból)”, „zmniejsz −5%”. */
  tag: string;
}

const MAIN = new Set(['Robocze', 'Top set', 'AMRAP']);
const ABS = /^\s*\d+(?:[.,]\d+)?\s*(kg)?\s*$/i;
const fmt = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',');

/** „8–10” → [8, 10]; „5” → [5, 5]; „8/str.” → [8, 8]; AMRAP, czas, kompleks, puste → null. */
export function repRange(reps: string | undefined): [number, number] | null {
  const t = String(reps ?? '').trim();
  if (!t || /\+|amrap|max|s\b|min|sek/i.test(t)) return null;
  const m = t.match(/^(\d+)\s*(?:[-–—]\s*(\d+))?/);
  if (!m) return null;
  const a = Number(m[1]);
  const b = m[2] ? Number(m[2]) : a;
  return [Math.min(a, b), Math.max(a, b)];
}

interface DoneSet {
  load: number;
  reps: number;
  rpe: number | null;
  /** Z podsumowania (serie × powt. × kg), nie seria po serii — porównujemy z pierwszą serią roboczą planu. */
  summary?: boolean;
}

/** Serie robocze z zapisu (bez rozgrzewek, niezaliczonych, kompleksów i serii na czas). */
function doneSets(e: SessionExercise): DoneSet[] {
  if (e.setsLog?.length) {
    return e.setsLog
      .filter((s) => !s.warmup && s.done !== false && !s.complex && !s.unit && (s.load ?? 0) > 0 && s.reps != null)
      .map((s) => ({ load: s.load!, reps: s.repsR != null ? Math.min(s.reps!, s.repsR) : s.reps!, rpe: s.rpe ?? null }));
  }
  const n = num(e.sets) ?? 1;
  const load = num(e.load);
  const reps = num(e.reps);
  if (!load || reps == null || String(e.reps ?? '').includes('+')) return [];
  return Array.from({ length: Math.max(1, Math.min(10, n)) }, () => ({ load, reps, rpe: num(e.rpe), summary: true }));
}

interface Verdict {
  missed: { reps: number; min: number } | null;
  top: boolean;
  rpeOver: { rpe: number; target: number } | null;
  rpeHigh: { rpe: number; target: number } | null;
  maxRpe: number | null;
  topRange: [number, number] | null;
}

/** Porównanie serii z celem planu: seria n ↔ n-ta seria robocza planu (ostatnia, gdy zrobiono więcej). */
function judge(sets: DoneSet[], groups: SetGroup[]): Verdict {
  const work = expandSets(groups.filter((g) => g.type !== 'Rozgrzewka'));
  // podsumowanie (np. „3 × 5 · 150 kg”) opisuje serie główne — cel z pierwszej serii roboczej planu
  const main = work.find((g) => MAIN.has(g.type)) ?? work[0];
  const plan = sets.some((s) => s.summary) && main ? [main] : work;
  const rpeAll = num(plan.find((g) => num(g.rpe) != null)?.rpe);
  const v: Verdict = { missed: null, top: true, rpeOver: null, rpeHigh: null, maxRpe: null, topRange: null };
  let compared = 0;
  sets.forEach((s, i) => {
    const g = plan[Math.min(i, plan.length - 1)];
    const range = g ? repRange(g.reps) : null;
    const tRpe = (g && num(g.rpe)) ?? rpeAll;
    if (range) {
      compared++;
      if (!v.topRange) v.topRange = range;
      if (s.reps < range[0] && !v.missed) v.missed = { reps: s.reps, min: range[0] };
      if (s.reps < range[1]) v.top = false;
    }
    if (s.rpe != null) {
      v.maxRpe = Math.max(v.maxRpe ?? 0, s.rpe);
      if (tRpe != null && s.rpe > tRpe && (!v.rpeOver || s.rpe - tRpe > v.rpeOver.rpe - v.rpeOver.target)) v.rpeOver = { rpe: s.rpe, target: tRpe };
      if (tRpe != null && s.rpe > tRpe + 1 && !v.rpeHigh) v.rpeHigh = { rpe: s.rpe, target: tRpe };
    }
  });
  if (!compared) v.top = false;
  return v;
}

/** Trening z ćwiczeniem w postaci dla zasady dokładania. */
function ruleDay(sets: DoneSet[], groups: SetGroup[]): RuleDay {
  const v = judge(sets, groups);
  return { load: Math.max(...sets.map((x) => x.load)), sets: sets.length, planSets: sets.some((s) => s.summary) ? 0 : workSetCount(groups), hasGoal: !!v.topRange, missed: !!v.missed, top: v.top && !v.missed, maxRpe: v.maxRpe };
}
/** Własny krok trenera (np. 1 kg, 1,25 kg) zostaje dokładny, bez zaokrąglania do sprzętu. */
const round25 = (v: number) => Math.round(v * 4) / 4;

/**
 * Tydzień do sugestii: następny po tygodniu ostatnio wykonanej jednostki planu; po ostatnim tygodniu — pierwszy
 * (plan idzie w kółko, jak „następny trening”). Brak historii → null.
 */
export function targetWeekIndex(plan: Plan, sessions: TrainingSession[]): number | null {
  let last: { date: string; wi: number } | null = null;
  for (const s of sessions) {
    if (s.planId !== plan.id || !s.workoutId) continue;
    const wi = plan.weeks.findIndex((w) => w.workouts.some((k) => k.id === s.workoutId));
    if (wi < 0) continue;
    if (!last || s.date > last.date || (s.date === last.date && wi > last.wi)) last = { date: s.date, wi };
  }
  if (!last) return null;
  return (last.wi + 1) % plan.weeks.length;
}

const strengthEx = (e: PlanExercise) => !!e.name.trim() && !(e.cardio ?? cardioByName(e.name)) && !isTimed(e);

/** Cel planu dla treningu: ćwiczenie z jednostki, z której pochodzi zapis; inaczej z tygodnia docelowego. */
function targetGroups(plan: Plan, s: TrainingSession, name: string, fallback: SetGroup[]): SetGroup[] {
  if (s.planId === plan.id && s.workoutId) {
    for (const w of plan.weeks) {
      const k = w.workouts.find((x) => x.id === s.workoutId);
      const e = k?.exercises.find((x) => x.name === name);
      if (e) return e.groups;
    }
  }
  return fallback;
}

const workSetCount = (groups: SetGroup[]) => groups.filter((g) => g.type !== 'Rozgrzewka').reduce((a, g) => a + (parseInt(g.sets || '1', 10) || 1), 0);
const maxRpe = (groups: SetGroup[]) => Math.max(-1, ...groups.filter((g) => g.type !== 'Rozgrzewka').map((g) => num(g.rpe) ?? -1));

/** Tydzień deload dla ćwiczenia: nazwa tygodnia z „deload” albo wyraźnie mniej serii (≥ 25%) / RPE niższe o ≥ 1 niż tydzień wcześniej. */
export function isDeloadFor(plan: Plan, weekIndex: number, name: string): boolean {
  const w = plan.weeks[weekIndex];
  if (!w) return false;
  if (w.lighter || /deload|rozładow/i.test(w.name) || w.workouts.some((k) => /deload/i.test(k.name))) return true;
  const find = (wi: number) => plan.weeks[wi]?.workouts.flatMap((k) => k.exercises).find((e) => e.name === name);
  const cur = find(weekIndex);
  const prev = weekIndex > 0 ? find(weekIndex - 1) : undefined;
  if (!cur || !prev) return false;
  const a = workSetCount(prev.groups);
  const b = workSetCount(cur.groups);
  if (a > 0 && b < a && (a - b) / a >= 0.25) return true;
  const ra = maxRpe(prev.groups);
  const rb = maxRpe(cur.groups);
  return ra >= 0 && rb >= 0 && rb <= ra - 1;
}

/** Ból ≥ 5 (albo przerwanie z bólu) w ostatnich 2 treningach klienta lub w 2 ostatnich z tym ćwiczeniem. */
function painRecent(sorted: TrainingSession[], name: string): number | null {
  const withEx = sorted.filter((s) => s.exercises.some((e) => e.name === name) || s.stoppedForPain?.exName === name).slice(0, 2);
  let worst: number | null = null;
  for (const s of new Set([...sorted.slice(0, 2), ...withEx])) {
    const p = Math.max(s.pain ?? 0, s.stoppedForPain?.level ?? 0);
    if (p >= 5 && (worst == null || p > worst)) worst = p;
  }
  return worst;
}

/**
 * Sugestie ciężaru dla ćwiczeń siłowych — każde ćwiczenie na tydzień, w którym wystąpi najbliżej od następnego
 * treningu (`weekIndex` w wyniku = tydzień następnego treningu; podany parametr ogranicza do jednego tygodnia):
 * „dodaj” (o jeden realny krok: sztanga 2,5 kg, hantle 1–2 kg) — wszystkie serie z górnym zakresem powtórzeń przy RPE ≤ cel;
 * „zmniejsz” (−5%) — niedobrane powtórzenia albo RPE > cel + 1 dwa treningi z rzędu; inaczej „utrzymaj”.
 * Tydzień deload albo ból ≥ 5 w ostatnich 2 treningach — nigdy „dodaj”. Historia ćwiczenia po nazwie ze wszystkich
 * podanych treningów (też z poprzedniego bloku), z ostatnich 6 tygodni (od `today`).
 */
export function suggestLoads(plan: Plan, sessions: TrainingSession[], today: ISODate, weekIndex?: number | null): { weekIndex: number; items: LoadSuggestion[] } | null {
  const seq = planSequence(plan);
  const nx = nextWorkout(plan, sessions);
  if (!nx || !seq.length) return null;
  const nextWi = plan.weeks.indexOf(nx.week);
  if (weekIndex != null && !plan.weeks[weekIndex]) return null;
  // kolejność od następnego treningu, w kółko
  const order = weekIndex != null ? seq.filter((x) => x.week === plan.weeks[weekIndex]) : [...seq.slice(nx.index), ...seq.slice(0, nx.index)];
  const seen = new Set<string>();
  const items: LoadSuggestion[] = [];
  const sorted = [...sessions].sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || ''));
  // ćwiczenie w kilku różnych jednostkach (dzień ciężki i lekki) — historia i sugestia osobno dla każdej jednostki
  const unitsOf = new Map<string, Set<string>>();
  for (const w of plan.weeks) for (const k of w.workouts) for (const e of k.exercises) unitsOf.set(e.name, (unitsOf.get(e.name) ?? new Set()).add(k.name));
  const wName = new Map(plan.weeks.flatMap((w) => w.workouts.map((k) => [k.id, k.name] as const)));
  const unitOfSession = (s: TrainingSession) => (s.planId === plan.id && s.workoutId ? wName.get(s.workoutId) : undefined) ?? s.workoutName;
  for (const step of order)
    for (const pe of step.workout.exercises) {
      const split = (unitsOf.get(pe.name)?.size ?? 0) > 1;
      const key = split ? `${step.workout.name}|${pe.name}` : pe.name;
      if (!strengthEx(pe) || seen.has(key)) continue;
      seen.add(key);
      // zasada „Ręcznie”: ciężar zmienia tylko trener, aplikacja niczego nie proponuje
      if (pe.rule?.kind === 'manual') continue;
      const wi = plan.weeks.indexOf(step.week);
      const all = sorted
        // przerwany w połowie („Źle się czuję”) nie mówi nic o doborze ciężaru
        .filter((s) => !s.stopped && daysBetween(s.date, today) <= 42)
        .flatMap((s) => {
          const e = s.exercises.find((x) => x.name === pe.name);
          const sets = e ? doneSets(e) : [];
          return sets.length ? [{ s, sets }] : [];
        });
      const own = split ? all.filter((h) => unitOfSession(h.s) === step.workout.name) : all;
      const hist = own.length ? own : all;
      if (!hist.length) continue;
      const [cur, prev] = hist;
      const vc = judge(cur.sets, targetGroups(plan, cur.s, pe.name, pe.groups));
      const vp = prev ? judge(prev.sets, targetGroups(plan, prev.s, pe.name, pe.groups)) : null;
      const last = Math.max(...cur.sets.map((x) => x.load));
      const per = loadPerOf(pe);
      const round = (v: number) => roundReal(v, pe.name, per);
      const deload = isDeloadFor(plan, wi, pe.name);
      const pain = painRecent(sorted, pe.name);
      let kind: SuggestKind = 'hold';
      let reason: LoadSuggestion['reason'];
      let next = last;
      let why: string;
      if (vc.missed && vp?.missed) {
        kind = 'cut';
        why = `Dwa treningi z rzędu niedobrane powtórzenia (ostatnio ${vc.missed.reps} z ${vc.missed.min}).`;
      } else if (vc.rpeHigh && vp?.rpeHigh) {
        kind = 'cut';
        why = `Dwa treningi z rzędu RPE powyżej celu o więcej niż 1 (ostatnio ${fmt(vc.rpeHigh.rpe)} przy celu ${fmt(vc.rpeHigh.target)}).`;
      } else if (vc.top && !vc.missed && !vc.rpeOver) {
        kind = 'add';
        const r = vc.topRange!;
        why = `Wszystkie serie z górnym zakresem (${r[1]} powt.)${vc.maxRpe != null ? ` przy RPE do ${fmt(vc.maxRpe)}` : ''}. Czas na więcej.`;
      } else if (vc.missed) {
        why = `Raz zabrakło powtórzeń (${vc.missed.reps} z ${vc.missed.min}). Jeszcze tydzień na tym ciężarze.`;
      } else if (vc.rpeOver) {
        why = `RPE ${fmt(vc.rpeOver.rpe)} przy celu ${fmt(vc.rpeOver.target)}. Utrzymaj, aż będzie lżej.`;
      } else {
        why = vc.topRange ? `Powtórzenia w zakresie, jeszcze nie górna granica (${vc.topRange[1]}). Utrzymaj.` : 'Brak celu powtórzeń w planie. Utrzymaj.';
      }
      // zasada wybrana przez trenera przy ćwiczeniu zastępuje domyślną ocenę (ból i lżejszy tydzień dalej wstrzymują)
      const rule = pe.rule;
      if (rule) {
        const rv = judgeRule(rule, hist.map((h) => ruleDay(h.sets, targetGroups(plan, h.s, pe.name, pe.groups))));
        kind = rv.kind;
        why = rv.why;
      }
      if (kind === 'add' && pain != null) {
        kind = 'hold';
        reason = 'pain';
        why = `Ból ${fmt(pain)}/10 w ostatnich treningach. Utrzymaj ciężar, bez progresji.`;
      } else if (kind === 'cut' && pain != null) {
        reason = 'pain';
        why = `${why} Do tego ból ${fmt(pain)}/10.`;
      }
      const main = pe.groups.find((g) => MAIN.has(g.type)) ?? pe.groups.find((g) => g.type !== 'Rozgrzewka');
      const planned = main ? resolveLoad(main.load, recentE1(sessions, pe.name), main.reps, main.rpe, null, { round }).load : null;
      if (deload && kind !== 'cut') {
        kind = 'hold';
        reason = 'deload';
        why = `Tydzień deload, bez dokładania${planned != null && planned !== last ? `, w planie ${fmt(planned)} kg` : ''}.`;
      }
      if (kind === 'add') {
        next = rule?.step ? round25(last + rule.step) : stepLoad(last, pe.name, per, 1);
        if (rule) why = `${why} Czas na więcej (+${fmt(next - last)} kg).`;
        why = why.replace(/\. Czas na więcej\.$/, `. Czas na więcej (+${fmt(next - last)} kg).`);
      }
      if (kind === 'cut') {
        next = round(last * (1 - (rule?.back?.pct ?? 5) / 100));
        if (next >= last) next = stepLoad(last, pe.name, per, -1);
      }
      // deload: zostaje ciężar z planu (zastosowanie nic nie podbija)
      if (reason === 'deload' && planned != null) next = planned;
      const applicable = pe.groups.some((g) => MAIN.has(g.type) && (ABS.test(g.load) || !g.load.trim()));
      const already = reason === 'deload' || (planned != null && ((kind === 'add' && planned >= next) || (kind === 'cut' && planned <= next) || (kind === 'hold' && planned === next)));
      const tag = kind === 'add' ? `dodaj +${fmt(next - last)} kg` : kind === 'cut' ? `zmniejsz −${fmt(rule?.back?.pct ?? 5)}%${reason === 'pain' ? ' (ból)' : ''}` : reason === 'deload' ? 'utrzymaj (deload)' : reason === 'pain' ? 'utrzymaj (ból)' : 'utrzymaj';
      items.push({ key, exercise: pe.name, workout: split ? step.workout.name : undefined, kind, last, planned, next, why, date: cur.s.date, applicable, already, weekIndex: wi, reason, tag });
    }
  return { weekIndex: weekIndex ?? nextWi, items };
}

/** Najwyższy ciężar w kg wpisany w seriach głównych; null — plan nie podaje kg (puste, %, −10%). */
export function mainKg(groups: SetGroup[]): number | null {
  const v = groups.filter((g) => MAIN.has(g.type) && ABS.test(g.load)).map((g) => num(g.load) ?? 0);
  return v.length ? Math.max(...v) : null;
}

/** Serie ćwiczenia po ustawieniu ciężaru głównego na `next`: pozostałe serie z kg przesuwają się o tyle samo. */
function shiftLoads(e: PlanExercise, next: number, fallback: number): SetGroup[] {
  const round = (v: number) => (e.rule?.step ? round25(v) : roundReal(v, e.name, loadPerOf(e)));
  const delta = next - (mainKg(e.groups) ?? fallback);
  return e.groups.map((g) => {
    if (g.type === 'Rozgrzewka') return g;
    if (ABS.test(g.load)) return { ...g, load: String(Math.max(0, round((num(g.load) ?? 0) + delta))) };
    if (MAIN.has(g.type) && !g.load.trim()) return { ...g, load: String(next) };
    return g;
  });
}

/** Zasada w trakcie treningu: ciężar na dziś, następny po dołożeniu i wcześniejsze schodki. */
export interface RuleToday {
  /** Ćwiczenie z ciężarem z zasady (bez zmian, gdy zasada dziś nie zmienia planu). */
  exercise: PlanExercise;
  /** Krótka podpowiedź przy pierwszej serii; puste — ciężar jest z planu. */
  sug: string;
  /** Wcześniejsze ciężary od najstarszego (kolejne treningi na tym samym ciężarze = jeden schodek). */
  steps: { date: ISODate; load: number }[];
  /** Ile treningów z rzędu na bieżącym ciężarze już spełniło warunek. */
  streak: number;
}

/**
 * Zasada przy ćwiczeniu w odtwarzaczu (podopieczny i trener na żywo): ta sama decyzja co w propozycjach trenera.
 * Wygrywa jednak kg z planu, gdy: nie ma jeszcze treningu z tego planu, trener zmienił kg po ostatnim treningu
 * (`kgAt`), jest lżejszy tydzień, a także gdy plan liczy ciężar z % albo zmienia go tylko trener.
 */
export function ruleToday(plan: Plan, workoutId: string, e: PlanExercise, sessions: TrainingSession[], today: ISODate): RuleToday | null {
  const wi = plan.weeks.findIndex((w) => w.workouts.some((k) => k.id === workoutId));
  const k = plan.weeks[wi]?.workouts.find((x) => x.id === workoutId);
  if (!e.rule || e.rule.kind === 'manual' || !k || !strengthEx(e)) return null;
  const unit = (s: TrainingSession) => (s.planId === plan.id && s.workoutId ? plan.weeks.flatMap((w) => w.workouts).find((x) => x.id === s.workoutId)?.name : undefined) ?? s.workoutName;
  const split = new Set(plan.weeks.flatMap((w) => w.workouts.filter((x) => x.exercises.some((y) => y.name === e.name)).map((x) => x.name))).size > 1;
  const all = [...sessions]
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || ''))
    .flatMap((s) => {
      const x = s.exercises.find((y) => y.name === e.name);
      const sets = x ? doneSets(x) : [];
      return sets.length ? [{ s, load: Math.max(...sets.map((y) => y.load)), sets }] : [];
    });
  const own = split ? all.filter((h) => unit(h.s) === k.name) : all;
  const hist = own.length ? own : all;
  const steps: RuleToday['steps'] = [];
  for (const h of [...hist].reverse()) {
    if (steps.at(-1)?.load === h.load) continue;
    steps.push({ date: h.s.date, load: h.load });
  }
  const plain: RuleToday = { exercise: e, sug: '', steps: steps.slice(-3), streak: 0 };
  const main = e.groups.find((g) => MAIN.has(g.type));
  if (!main || (main.load.trim() && !ABS.test(main.load)) || !hist.length) return plain;
  // sugestia tylko dla tej jednostki: plan zawężony do niej, a cele wcześniejszych treningów z całego planu
  const it = suggestLoads(plan, sessions, today, wi)?.items.find((x) => x.exercise === e.name && (!x.workout || x.workout === k.name));
  if (!it) return plain;
  const days = hist.map((h) => ruleDay(h.sets, targetGroups(plan, h.s, e.name, e.groups)));
  const streak = it.kind === 'add' ? 0 : judgeRule(e.rule, days).streak;
  const last = hist[0].s;
  const planKg = mainKg(e.groups);
  const byTrainer = planKg != null && (last.planId !== plan.id || (!!e.kgAt && e.kgAt > (last.createdAt || `${last.date}T23:59:59`)));
  if (byTrainer || it.reason === 'deload') return { ...plain, streak: 0 };
  const diff = it.next - it.last;
  const sug = it.kind === 'add' ? `zasada trenera: +${fmt(diff)} kg` : it.kind === 'cut' ? `zasada trenera: −${fmt(-diff)} kg` : 'zasada trenera: ten sam ciężar';
  return { ...plain, streak, sug, exercise: { ...e, groups: shiftLoads(e, it.next, it.planned ?? it.last) } };
}

/**
 * Wpisuje ciężary w tygodniu `weekIndex` (albo w tygodniu z sugestii — `weekIndex` pozycji). Najcięższa seria główna z kg
 * dostaje nowy ciężar, a wszystkie serie z kg przesuwają się o tyle samo (rampa 80/85/90 zostaje rampą, back-off
 * zostaje lżejszy od top setu). Serie główne bez ciężaru → nowy ciężar. Zapis względny („-10%”, „75%”) zostaje.
 * Pozycja z `workout` (dzień ciężki / lekki) zmienia tylko tę jednostkę.
 */
export function applySuggestions(plan: Plan, weekIndex: number, items: (Pick<LoadSuggestion, 'exercise' | 'next' | 'planned' | 'last'> & { weekIndex?: number; workout?: string })[]): Plan {
  const out: Plan = structuredClone(plan);
  for (const it of items) {
    // sugestia per ćwiczenie ma własny tydzień docelowy
    const week = out.weeks[it.weekIndex ?? weekIndex];
    if (!week) continue;
    for (const k of week.workouts) {
      if (it.workout && k.name !== it.workout) continue;
      for (const e of k.exercises) {
        if (e.name !== it.exercise) continue;
        e.groups = shiftLoads(e, it.next, it.planned ?? it.last);
      }
    }
  }
  return out;
}
