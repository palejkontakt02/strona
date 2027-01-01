/**
 * Porównanie dwóch tygodni planu (albo dwóch wersji tego samego planu): ćwiczenie po ćwiczeniu, co się zmienia
 * w seriach, powtórzeniach i ciężarze. Jednostki dopasowane po nazwie (potem po kolejności), ćwiczenia po nazwie.
 */
import type { PlanExercise, PlanWeek, PlanWorkout, SetGroup } from '../domain';
import { plural } from '../format';
import { DAY_SHORT, isCardioEx, loadShort, sameExercise, setsShort, topKg } from './planBulk';
import { repsN } from './parse';
import { mergeGroups } from './plan';
import { loadPerOf } from './run';

const WORK = (g: SetGroup) => g.type !== 'Rozgrzewka' && g.type !== 'Schłodzenie' && g.type !== 'Przerwa';
const fmt = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',');
const sgn = (v: number) => `${v > 0 ? '+' : '−'}${fmt(Math.abs(v))}`;

export type CompareKind = 'same' | 'up' | 'down' | 'mixed' | 'added' | 'removed';

export interface CompareRow {
  name: string;
  a: string;
  b: string;
  change: string;
  kind: CompareKind;
  /** Zmiana, na którą warto spojrzeć (ubyła seria, zniknęło ćwiczenie) — poza lżejszym tygodniem. */
  warn?: string;
}

export interface CompareGroup {
  unit: string;
  day?: number;
  rows: CompareRow[];
}

export interface WeekCompare {
  groups: CompareGroup[];
  diffs: number;
  total: number;
  warnings: string[];
  /** Zmiana łącznej objętości (serie × powtórzenia × kg; bez kg: serie × powtórzenia) w procentach; null — nie da się policzyć. */
  volumePct: number | null;
}

const setCount = (e: PlanExercise) => e.groups.filter(WORK).reduce((a, g) => a + (parseInt(g.sets || '1', 10) || 1), 0);
const mainReps = (e: PlanExercise) => (isCardioEx(e) ? null : repsN(e.groups.find(WORK)?.reps) ?? null);
const mainRpe = (e: PlanExercise) => {
  const v = parseFloat(String(e.groups.find(WORK)?.rpe ?? '').replace(',', '.'));
  return Number.isFinite(v) ? v : null;
};
/** Serie robocze do porównania: te same serie razem, przecinek i kropka to to samo. */
const workKey = (e: PlanExercise) => JSON.stringify(mergeGroups(e.groups.filter(WORK).map((g) => ({ ...g }))).map((g) => [g.type, g.sets, g.reps, g.load, g.rpe, g.pace ?? ''].map((x) => String(x ?? '').trim().replace(',', '.'))));
const cell = (e: PlanExercise) => {
  const s = setsShort(e);
  const l = loadShort(e);
  return `${s || '—'}${l !== '—' ? ` · ${l}` : ''}`;
};

/** Objętość ćwiczenia: Σ serie × powtórzenia × kg (bez kg liczone jak 1). */
export function exerciseVolume(e: PlanExercise): number {
  if (isCardioEx(e)) return 0;
  return e.groups.filter(WORK).reduce((a, g) => {
    const kg = /^\s*\d+(?:[.,]\d+)?\s*(kg)?\s*$/i.test(g.load) ? parseFloat(g.load.replace(',', '.')) : 0;
    return a + (parseInt(g.sets || '1', 10) || 1) * (repsN(g.reps) ?? 0) * (kg || 1);
  }, 0);
}
export const weekVolume = (w: PlanWeek) => w.workouts.reduce((a, k) => a + k.exercises.reduce((b, e) => b + exerciseVolume(e), 0), 0);

function compareExercise(a: PlanExercise, b: PlanExercise, lighter: boolean): CompareRow {
  const parts: string[] = [];
  let up = 0;
  let down = 0;
  let warn: string | undefined;
  const ka = topKg(a);
  const kb = topKg(b);
  if (ka != null && kb != null && ka !== kb) {
    parts.push(`${sgn(kb - ka)} kg${loadPerOf(b) === 'one' ? ' na rękę' : ''}`);
    kb > ka ? up++ : down++;
  } else if ((ka == null) !== (kb == null) || (ka == null && loadShort(a) !== loadShort(b))) {
    parts.push(`ciężar: ${loadShort(a)} → ${loadShort(b)}`);
    up++;
    down++;
  }
  const ra = mainReps(a);
  const rb = mainReps(b);
  if (ra != null && rb != null && ra !== rb) {
    parts.push(`${sgn(rb - ra)} powt.`);
    rb > ra ? up++ : down++;
  }
  const sa = setCount(a);
  const sb = setCount(b);
  if (sa !== sb) {
    const d = sb - sa;
    parts.push(`${sgn(d)} ${plural(Math.abs(d), 'seria', 'serie', 'serii')}`);
    d > 0 ? up++ : down++;
    if (d < 0 && !lighter) warn = `W ćwiczeniu „${b.name}” ${plural(-d, 'ubyła seria', `ubyły ${-d} serie`, `ubyło ${-d} serii`)}.`;
  }
  const pa = mainRpe(a);
  const pb = mainRpe(b);
  if (pa != null && pb != null && pa !== pb) {
    parts.push(`RPE ${fmt(pa)} → ${fmt(pb)}`);
    pb > pa ? up++ : down++;
  }
  // kolejne serie (np. back-off) mogą się różnić, choć pierwsza jest taka sama
  if (!parts.length && (cell(a) !== cell(b) || workKey(a) !== workKey(b))) {
    parts.push(isCardioEx(b) ? 'inne odcinki' : 'inny zapis serii');
    up++;
    down++;
  }
  return { name: b.name, a: cell(a), b: cell(b), change: parts.length ? parts.join(', ') : 'bez zmian', kind: !parts.length ? 'same' : up && down ? 'mixed' : up ? 'up' : 'down', warn };
}

function compareWorkout(a: PlanWorkout | undefined, b: PlanWorkout | undefined, lighter: boolean): CompareRow[] {
  const rows: CompareRow[] = [];
  const left = [...(a?.exercises ?? [])].filter((e) => e.name.trim());
  for (const eb of (b?.exercises ?? []).filter((e) => e.name.trim())) {
    const i = left.findIndex((x) => sameExercise(x.name, eb.name));
    if (i < 0) rows.push({ name: eb.name, a: '—', b: cell(eb), change: 'nowe ćwiczenie', kind: 'added' });
    else rows.push(compareExercise(left.splice(i, 1)[0], eb, lighter));
  }
  for (const ea of left) rows.push({ name: ea.name, a: cell(ea), b: '—', change: 'usunięte', kind: 'removed', warn: lighter ? undefined : `Zniknęło ćwiczenie „${ea.name}”.` });
  return rows;
}

/** Porównanie tygodnia `a` z tygodniem `b` (zmiana liczona od a do b). */
export function compareWeeks(a: PlanWeek, b: PlanWeek): WeekCompare {
  const lighter = !!b.lighter || /deload|lżej/i.test(b.name);
  const left = [...a.workouts];
  const pairs: [PlanWorkout | undefined, PlanWorkout | undefined][] = [];
  b.workouts.forEach((kb, i) => {
    let j = left.findIndex((x) => x.name === kb.name);
    if (j < 0 && a.workouts.length === b.workouts.length) j = left.indexOf(a.workouts[i]);
    pairs.push([j >= 0 ? left.splice(j, 1)[0] : undefined, kb]);
  });
  for (const ka of left) pairs.push([ka, undefined]);
  const groups = pairs
    .map(([ka, kb]) => ({ unit: (kb ?? ka)!.name, day: (kb ?? ka)!.day, rows: compareWorkout(ka, kb, lighter) }))
    .filter((g) => g.rows.length);
  const all = groups.flatMap((g) => g.rows);
  const va = weekVolume(a);
  const vb = weekVolume(b);
  return {
    groups,
    diffs: all.filter((r) => r.kind !== 'same').length,
    total: all.length,
    warnings: all.flatMap((r) => (r.warn ? [r.warn] : [])),
    volumePct: va > 0 ? Math.round(((vb - va) / va) * 100) : null,
  };
}

/** Nagłówek jednostki: „A – Siła dół · pon”. */
export const unitTitle = (g: CompareGroup) => `${g.unit}${g.day ? ` · ${DAY_SHORT[g.day - 1]}` : ''}`;
