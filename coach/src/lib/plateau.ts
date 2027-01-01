/**
 * Wykrywanie zastoju w ćwiczeniu: od około 4 tygodni nie drgnął ani ciężar, ani liczba powtórzeń.
 * Trener (karta osoby → Monitoring) dostaje trzy wyjścia i zmienia plan jednym dotknięciem; podopieczny widzi
 * spokojną informację dopiero razem z rozwiązaniem (`client.plateau[]`, zwykły zapis trenera).
 * Czyste funkcje, testy w plateau.test.ts.
 */
import type { ISODate, Plan, PlanExercise, SetGroup, TrainingSession } from '../domain';
import { addDays, daysBetween, localDay } from './dates';
import { lighterWeekPlan } from './lighterWeek';
import { repsN } from './parse';
import { kgPl, liftDays, liftKey, mainLifts, type LiftDay } from './progressBase';
import { roundLoad } from './strength';

export interface Plateau {
  name: string;
  /** Ile tygodni stoi (zaokrąglone). */
  weeks: number;
  since: ISODate;
  load: number;
  reps: number;
  /** Treningi, w których stoi (od najstarszego). */
  run: LiftDay[];
  /** Do wykresu: ostatnie treningi łącznie z tymi sprzed zastoju. */
  chart: LiftDay[];
  /** Średnia ocena wysiłku w najcięższych seriach (gdy wpisywana). */
  rpe: number | null;
  /** „67,5 kg × 5, 5, 4” z ostatniego treningu. */
  lastText: string;
}

/** Najkrótszy zastój: 25 dni między pierwszym a ostatnim treningiem na tym samym ciężarze, co najmniej 3 treningi. */
export const PLATEAU_DAYS = 25;

export function detectPlateau(days: LiftDay[], name: string, today: ISODate): Plateau | null {
  if (days.length < 3) return null;
  const last = days[days.length - 1];
  if (last.date < addDays(today, -21)) return null;
  let i = days.length - 1;
  while (i > 0 && days[i - 1].load === last.load) i--;
  const run = days.slice(i);
  if (run.length < 3) return null;
  const span = daysBetween(run[0].date, last.date);
  if (span < PLATEAU_DAYS) return null;
  // powtórzenia też nie rosną: ostatni trening nie lepszy niż pierwszy z tych na tym ciężarze
  if (last.reps > run[0].reps) return null;
  const rpes = run.flatMap((d) => d.sets.filter((s) => s.load === d.load && s.rpe != null).map((s) => s.rpe!));
  const top = last.sets.filter((s) => s.load === last.load).map((s) => s.reps);
  return {
    name,
    weeks: Math.round(span / 7),
    since: run[0].date,
    load: last.load,
    reps: last.reps,
    run,
    chart: days.slice(Math.max(0, i - 4)),
    rpe: rpes.length ? Math.round((rpes.reduce((a, b) => a + b, 0) / rpes.length) * 10) / 10 : null,
    lastText: `${kgPl(last.load)} kg × ${top.join(', ')}`,
  };
}

/** Zastoje w głównych ćwiczeniach (najdłuższy pierwszy). */
export function plateaus(sessions: TrainingSession[], today: ISODate): Plateau[] {
  const upTo = sessions.filter((s) => s.date <= today);
  return mainLifts(upTo, today, 8)
    .map((n) => detectPlateau(liftDays(upTo, n), n, today))
    .filter((p): p is Plateau => !!p)
    .sort((a, b) => b.weeks - a.weeks || a.name.localeCompare(b.name, 'pl'));
}

/* ---------- trzy wyjścia ---------- */

export type FixKind = 'reps' | 'lighter' | 'swap';

export interface Fix {
  kind: FixKind;
  title: string;
  text: string;
  /** Podpowiedź aplikacji (jedna z trzech) i krótkie uzasadnienie. */
  recommended?: boolean;
  /** `reps`: nowy układ. */
  sets?: number;
  reps?: number;
  load?: number;
  /** `swap`: na co zamienić. */
  swapTo?: string;
}

/** Ile tygodni trwa zmiana (potem powrót do poprzedniego układu). */
export const FIX_WEEKS = 4;

/** Układ ćwiczenia w planie: liczba serii roboczych i powtórzenia pierwszej z nich. */
export function schemeOf(plan: Plan | null | undefined, name: string): { sets: number; reps: number } | null {
  const key = liftKey(name);
  for (const w of plan?.weeks ?? [])
    for (const k of w.workouts)
      for (const e of k.exercises) {
        if (liftKey(e.name) !== key) continue;
        const work = e.groups.filter((g) => g.type !== 'Rozgrzewka' && g.type !== 'Schłodzenie' && g.type !== 'Przerwa');
        const sets = work.reduce((a, g) => a + Math.max(1, repsN(g.sets) ?? 1), 0);
        const reps = repsN(work[0]?.reps);
        if (sets && reps) return { sets, reps };
      }
  return null;
}

export function plateauFixes(p: Plateau, scheme: { sets: number; reps: number } | null, alts: string[] = []): Fix[] {
  const from = scheme ?? { sets: p.run[p.run.length - 1].sets.length || 3, reps: p.reps };
  // niskie powtórzenia: więcej powtórzeń lżej; wysokie: mniej powtórzeń ciężej
  const low = from.reps <= 6;
  const sets = low ? 3 : 5;
  const reps = low ? 8 : 5;
  const load = roundLoad(p.load * (low ? 0.89 : 1.075), p.name);
  const highEffort = p.rpe != null && p.rpe >= 8.5;
  const fixes: Fix[] = [
    {
      kind: 'reps',
      title: 'Zmień zakres powtórzeń',
      text: `Z ${from.sets} × ${from.reps} na ${sets} × ${reps} przy ${kgPl(load)} kg przez ${FIX_WEEKS} tygodnie.`,
      sets,
      reps,
      load,
    },
    { kind: 'lighter', title: 'Lżejszy tydzień', text: 'Ciężar minus 15% w całym najbliższym tygodniu, potem powrót.' },
    { kind: 'swap', title: 'Zamień ćwiczenie', text: alts[0] ? `${alts[0]}, ${FIX_WEEKS} tygodnie, potem powrót.` : `Inne ćwiczenie na tę samą partię przez ${FIX_WEEKS} tygodnie, potem powrót.`, swapTo: alts[0] },
  ];
  const pick: FixKind = highEffort || p.rpe == null ? 'reps' : 'swap';
  return fixes.map((f) =>
    f.kind === pick ? { ...f, recommended: true, text: `${f.text} ${pick === 'reps' ? (highEffort ? 'Podpowiedź, bo wysiłek jest wysoki.' : 'Podpowiedź: nowy bodziec przy tym samym ruchu.') : 'Podpowiedź, bo wysiłek jest umiarkowany, a ciężar i tak nie rośnie.'}` } : f,
  );
}

const WORK = (g: SetGroup) => g.type !== 'Rozgrzewka' && g.type !== 'Schłodzenie' && g.type !== 'Przerwa';

function fixExercise(e: PlanExercise, fix: Fix): PlanExercise {
  if (fix.kind === 'swap' && fix.swapTo) return { ...e, name: fix.swapTo, groups: e.groups.map((g) => (WORK(g) ? { ...g, load: '' } : g)) };
  if (fix.kind === 'reps' && fix.sets && fix.reps) {
    const first = e.groups.find(WORK);
    const work: SetGroup = { type: 'Robocze', sets: String(fix.sets), reps: String(fix.reps), load: fix.load != null ? String(fix.load).replace('.', ',') : '', rpe: first?.rpe ?? '', ...(first?.rest ? { rest: first.rest } : {}) };
    return { ...e, groups: [...e.groups.filter((g) => !WORK(g)), work] };
  }
  return e;
}

/**
 * Plan ze zmianą od tygodnia `fromWeek` przez `FIX_WEEKS` tygodni (albo do końca planu): nowy zakres powtórzeń,
 * zamiana ćwiczenia albo lżejszy tydzień (−15% ciężaru, tylko tydzień `fromWeek`). `changed` — ile jednostek zmieniono.
 */
export function applyFix(plan: Plan, fromWeek: number, exName: string, fix: Fix, at = new Date().toISOString()): { plan: Plan; changed: number } {
  if (fromWeek < 0 || fromWeek >= plan.weeks.length) return { plan, changed: 0 };
  if (fix.kind === 'lighter') {
    if (plan.weeks[fromWeek].lighter) return { plan, changed: 0 };
    return { plan: lighterWeekPlan(plan, fromWeek, 'load', at), changed: plan.weeks[fromWeek].workouts.length };
  }
  if (fix.kind === 'swap' && !fix.swapTo?.trim()) return { plan, changed: 0 };
  const key = liftKey(exName);
  let changed = 0;
  const weeks = plan.weeks.map((w, wi) => {
    if (wi < fromWeek || wi >= fromWeek + FIX_WEEKS) return w;
    return {
      ...w,
      workouts: w.workouts.map((k) => {
        if (!k.exercises.some((e) => liftKey(e.name) === key)) return k;
        changed++;
        return { ...k, exercises: k.exercises.map((e) => (liftKey(e.name) === key ? fixExercise(e, fix) : e)) };
      }),
    };
  });
  return changed ? { plan: { ...plan, weeks, updatedAt: at }, changed } : { plan, changed: 0 };
}

/* ---------- decyzja trenera ---------- */

export interface PlateauDecision {
  /** Klucz ćwiczenia (`liftKey`). */
  id: string;
  exName: string;
  /** Kiedy (ISO). */
  at: string;
  kind: FixKind | 'later';
  /** Co stało: ciężar, powtórzenia i od ilu tygodni (do zdania u podopiecznego). */
  load: number;
  reps: number;
  weeks: number;
  /** Co się zmienia, zwykłym językiem („3 serie po 8 powtórzeń z 60 kg”) i dopisek („przez 4 tygodnie, potem…”). */
  title?: string;
  sub?: string;
  /** Kto zmienił (imię trenera). */
  by?: string;
}

/** Opis zmiany dla podopiecznego. */
export function decisionText(p: Plateau, fix: Fix): { title: string; sub: string } {
  if (fix.kind === 'reps') return { title: `${fix.sets} ${fix.sets === 1 ? 'seria' : fix.sets! < 5 ? 'serie' : 'serii'} po ${fix.reps} powtórzeń z ${kgPl(fix.load ?? 0)} kg`, sub: `przez ${FIX_WEEKS} tygodnie, potem wracasz do ${kgPl(p.load)} kg` };
  if (fix.kind === 'lighter') return { title: 'Lżejszy tydzień: ciężary o 15% niżej', sub: `przez jeden tydzień, potem wracasz do ${kgPl(p.load)} kg` };
  return { title: `Zamiast tego: ${fix.swapTo}`, sub: `przez ${FIX_WEEKS} tygodnie, potem wracasz do ćwiczenia ${p.name}` };
}

export function decisionOf(p: Plateau, fix: Fix | 'later', by?: string, at = new Date().toISOString()): PlateauDecision {
  const base = { id: liftKey(p.name), exName: p.name, at, load: p.load, reps: p.reps, weeks: p.weeks, ...(by ? { by } : {}) };
  return fix === 'later' ? { ...base, kind: 'later' } : { ...base, kind: fix.kind, ...decisionText(p, fix) };
}

/** Lista decyzji z nową na początku (jedna na ćwiczenie, najwyżej 20). */
export function withDecision(list: PlateauDecision[] | undefined, d: PlateauDecision): PlateauDecision[] {
  return [d, ...(list ?? []).filter((x) => x.id !== d.id)].slice(0, 20);
}

/** Zastoje, które trener ma jeszcze przed sobą: bez decyzji z ostatnich 28 dni („Nie teraz” odkłada na 14 dni). */
export function openPlateaus(list: Plateau[], decisions: PlateauDecision[] | undefined, today: ISODate): Plateau[] {
  return list.filter((p) => {
    const d = (decisions ?? []).find((x) => x.id === liftKey(p.name));
    if (!d) return true;
    return daysBetween(localDay(d.at), today) > (d.kind === 'later' ? 14 : 28);
  });
}

/** Informacje dla podopiecznego: tylko decyzje ze zmianą planu, przez 5 tygodni od zmiany. */
export function shownDecisions(decisions: PlateauDecision[] | undefined, today: ISODate): PlateauDecision[] {
  return (decisions ?? []).filter((d) => d.kind !== 'later' && d.title && daysBetween(localDay(d.at), today) <= 35 && localDay(d.at) <= today);
}
