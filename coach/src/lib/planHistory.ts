/**
 * Historia zmian planu: każda większa zmiana (zamiana ćwiczenia, ciężary o procent, progresja, przesunięcie, zapis
 * z edytora) zostawia wersję planu, do której można wrócić. Wersje trzyma tylko trener: wiersz techniczny w tabeli
 * trainer_notes (id „__planhist__:<id planu>”), więc podopieczny ich nie pobiera i plan nie rośnie.
 */
import type { Plan, TrainerNotes } from '../domain';
import { put, del, type Change, type Db } from '../data/db';
import { uid } from '../format';
import { compareWeeks } from './planCompare';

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
  const { gsheet: _g, ...rest } = structuredClone(p);
  return rest as Plan;
};
/** Treść planu bez pól, które zmieniają się przy każdym zapisie. */
const body = (p: Plan) => JSON.stringify({ ...strip(p), updatedAt: undefined, active: undefined, autoStart: undefined });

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
  list.unshift({ id: uid(), at: now, label, plan: strip({ ...after, updatedAt: now }) });
  return [put('trainer_notes', { id: rowId(after.id), clientId: HISTORY_CLIENT, planHistory: list.slice(0, MAX_VERSIONS) })];
}

/** Usunięcie historii planu (razem z planem usuwanym na stałe). */
export function dropHistory(db: Pick<Db, 'trainer_notes'>, planId: string): Change[] {
  return db.trainer_notes.some((n) => n.id === rowId(planId)) ? [del('trainer_notes', rowId(planId))] : [];
}

/** Plan po przywróceniu wersji: treść z wersji, a stan „aktywny”, arkusz i bieżące przejście zostają z obecnego. */
export function restoredPlan(current: Plan, v: PlanVersion): Plan {
  return { ...structuredClone(v.plan), id: current.id, clientId: current.clientId, active: current.active, autoStart: current.autoStart, gsheet: current.gsheet, passFrom: current.passFrom, passFromAt: current.passFromAt };
}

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
