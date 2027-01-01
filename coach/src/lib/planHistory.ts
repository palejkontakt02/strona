/**
 * Historia zmian planu: każda większa zmiana (zamiana ćwiczenia, ciężary o procent, progresja, przesunięcie, zapis
 * z edytora) zostawia wersję planu, do której można wrócić. Wersje trzyma tylko trener: wiersz techniczny w tabeli
 * trainer_notes (id „__planhist__:<id planu>”), więc podopieczny ich nie pobiera i plan nie rośnie.
 */
import type { Plan, TrainerNotes } from '../domain';
import { put, del, type Change, type Db } from '../data/db';
import { uid } from '../format';
import { compareWeeks } from './planCompare';
import { keepClientChanges } from './planMerge';

export interface PlanVersion {
  id: string;
  /** Kiedy zapisano tę wersję (ISO). */
  at: string;
  /** Co się zmieniło, zwykłym językiem: „Ciężary w tygodniu 6 zmniejszone o 10%”. */
  label: string;
  /** Plan po tej zmianie. */
  plan: Plan;
}

export const HISTORY_CLIENT = '__planhist__';
export const MAX_VERSIONS = 10;
const rowId = (planId: string) => `${HISTORY_CLIENT}:${planId}`;

/** Wiersze techniczne (historia planów, Kosz) nie są notatkami żadnego podopiecznego. */
export const isTechRow = (n: Pick<TrainerNotes, 'clientId'>) => n.clientId.startsWith('__');

const strip = (p: Plan): Plan => {
  const { gsheet: _g, notice: _n, ...rest } = structuredClone(p);
  return rest as Plan;
};
/** Treść planu bez pól, które zmieniają się przy każdym zapisie. */
const body = (p: Plan) => canon({ ...strip(p), updatedAt: undefined, active: undefined, autoStart: undefined });
/** Zapis niezależny od kolejności pól (baza oddaje je w innej kolejności niż przeglądarka) i od pustych pól. */
function canon(v: unknown): string {
  return JSON.stringify(v, (k, x) => (x === null || k === 'kgAt' ? undefined : x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
}
/** To, co układa trener: nazwa, start i tygodnie, bez odpuszczeń i przeniesień (te dochodzą w trakcie, także od podopiecznego). */
const content = (p: Plan, movedIds: Set<string>) =>
  canon({
    name: p.name.replace(/\s+/g, ' ').trim(),
    notes: p.notes || undefined,
    startDate: p.startDate,
    weeks: p.weeks.map((w) => ({
      ...w,
      name: w.name.replace(/\s+/g, ' ').trim(),
      workouts: w.workouts.map(({ skipped: _s, unskipped: _u, redoFrom: _r, moved: _m, ...k }) => ({
        ...k,
        ...(movedIds.has(k.id) ? { date: undefined, day: undefined } : {}),
        name: k.name.replace(/\s+/g, ' ').trim(),
        exercises: k.exercises.map((e) => ({ ...e, name: e.name.replace(/\s+/g, ' ').trim() })),
      })),
    })),
  });
/** Czy wersja odpowiada obecnemu planowi (plan mógł się zmienić poza historią: cofnięcie, arkusz, zmiana nazwy w bibliotece). */
export const isCurrentVersion = (plan: Plan, v: Pick<PlanVersion, 'plan'>) => {
  const movedIds = new Set([plan, v.plan].flatMap((p) => p.weeks.flatMap((w) => w.workouts.filter((k) => k.moved).map((k) => k.id))));
  return content(plan, movedIds) === content(v.plan, movedIds);
};

/** Wersje planu od najnowszej (pierwsza = obecna). */
export function versionsOf(db: Pick<Db, 'trainer_notes'>, planId: string): PlanVersion[] {
  const row = db.trainer_notes.find((n) => n.id === rowId(planId));
  return [...(row?.planHistory ?? [])].filter((v) => v && v.plan && Array.isArray(v.plan.weeks)).sort((a, b) => b.at.localeCompare(a.at));
}

/**
 * Zmiana zapisująca wersję `after` z opisem `label`. Pierwszy zapis dokłada też stan sprzed zmiany („Wcześniejsza
 * wersja”), żeby było do czego wrócić. Zmiana bez różnic w treści nie tworzy wersji. Najwyżej `MAX_VERSIONS` wersji.
 */
export function recordVersion(db: Pick<Db, 'trainer_notes'>, before: Plan | null | undefined, after: Plan, label: string, now = new Date().toISOString()): Change[] {
  if (after.extra || after.template) return [];
  const cur = versionsOf(db, after.id);
  if (before && body(before) === body(after)) return [];
  if (cur[0] && body(cur[0].plan) === body(after)) return [];
  const list = [...cur];
  if (!list.length && before) {
    const earlier = before.updatedAt && before.updatedAt < now ? before.updatedAt : new Date(new Date(now).getTime() - 1000).toISOString();
    list.push({ id: uid(), at: earlier, label: 'Wcześniejsza wersja planu', plan: strip(before) });
  }
  // plan zmienił się po ostatnim wpisie inną drogą: stan sprzed tej zmiany też trafia do historii (inaczej by przepadł)
  else if (before && list[0] && !isCurrentVersion(before, list[0]))
    list.unshift({ id: uid(), at: new Date(Math.max(new Date(list[0].at).getTime() + 1, new Date(now).getTime() - 1000)).toISOString(), label: 'Stan planu przed kolejną zmianą', plan: strip(before) });
  list.unshift({ id: uid(), at: now, label, plan: strip({ ...after, updatedAt: now }) });
  return [put('trainer_notes', { id: rowId(after.id), clientId: HISTORY_CLIENT, planHistory: list.slice(0, MAX_VERSIONS) })];
}

/** Usunięcie historii planu (razem z planem usuwanym na stałe). */
export function dropHistory(db: Pick<Db, 'trainer_notes'>, planId: string): Change[] {
  return db.trainer_notes.some((n) => n.id === rowId(planId)) ? [del('trainer_notes', rowId(planId))] : [];
}

/**
 * Plan po przywróceniu wersji: treść z wersji, a stan „aktywny”, arkusz i bieżące przejście zostają z obecnego.
 * Odpuszczenia i powtórki tygodnia też są z obecnego planu: to zdarzenia, nie treść (inaczej odpuszczony trening wracałby jako zaległy).
 */
export function restoredPlan(current: Plan, v: PlanVersion): Plan {
  const now = new Map(current.weeks.flatMap((w) => w.workouts).map((k) => [k.id, k] as const));
  const weeks = structuredClone(v.plan.weeks).map((w) => ({
    ...w,
    workouts: w.workouts.map((k) => {
      const c = now.get(k.id);
      return c ? { ...k, skipped: c.skipped, unskipped: c.unskipped, redoFrom: c.redoFrom } : k;
    }),
  }));
  return { ...structuredClone(v.plan), weeks, id: current.id, clientId: current.clientId, active: current.active, autoStart: current.autoStart, gsheet: current.gsheet, notice: current.notice, passFrom: current.passFrom, passFromAt: current.passFromAt };
}

/** Plan po „Cofnij”: stan sprzed zmiany, ale z tym, co podopieczny zrobił w międzyczasie (odpuszczenie, inny termin). */
export const undonePlan = (before: Plan, after: Plan, current: Plan | undefined): Plan => keepClientChanges(after, current, before).plan;

export interface VersionDiffRow {
  /** „Tydz. 6 · A – Siła dół”. */
  where: string;
  name: string;
  from: string;
  to: string;
  note: string;
}

/** Co się zmieni po przywróceniu wersji `v` (od obecnego planu do wersji), najwyżej `limit` wierszy + ile więcej. */
export function versionDiff(current: Plan, v: PlanVersion, limit = 12): { rows: VersionDiffRow[]; more: number; notes: string[] } {
  const rows: VersionDiffRow[] = [];
  const notes: string[] = [];
  const a = current.weeks;
  const b = v.plan.weeks;
  if (a.length !== b.length) notes.push(`Liczba tygodni: ${a.length} → ${b.length}.`);
  if ((current.startDate ?? '') !== (v.plan.startDate ?? '') && v.plan.startDate) notes.push(`Start planu wraca na ${v.plan.startDate.slice(8, 10)}.${v.plan.startDate.slice(5, 7)}.`);
  if (current.name !== v.plan.name) notes.push(`Nazwa wraca na „${v.plan.name}”.`);
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const cmp = compareWeeks(a[i], b[i]);
    for (const g of cmp.groups)
      for (const r of g.rows) if (r.kind !== 'same') rows.push({ where: `Tydz. ${i + 1} · ${g.unit}`, name: r.name, from: r.a, to: r.b, note: r.change });
    const dates = a[i].workouts.some((k, j) => (k.date ?? '') !== (b[i].workouts.find((x) => x.id === k.id)?.date ?? b[i].workouts[j]?.date ?? '') || (k.day ?? 0) !== (b[i].workouts.find((x) => x.id === k.id)?.day ?? b[i].workouts[j]?.day ?? 0));
    if (dates) notes.push(`Tydz. ${i + 1}: wracają wcześniejsze dni treningów.`);
  }
  return { rows: rows.slice(0, limit), more: Math.max(0, rows.length - limit), notes: notes.slice(0, 6) };
}
