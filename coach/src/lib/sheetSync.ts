import type { Plan, PlanWorkout, TrainingSession } from '../domain';
import { workoutDate } from './plan';
import { exKey, mergePlan } from './planMerge';
import { detectColumns, sheetToPlan } from './sheetImport';
import { normalizeLayout } from './sheetLayouts';
import { technicalNotes } from './planTemplate';
import { fold } from './sheetImport';

/**
 * Arkusz Google ↔ plan: co z arkusza wchodzi do planu samo, a co czeka na zatwierdzenie trenera.
 *
 * Samo (trener edytuje arkusz sam, więc to jego decyzja): dopisane ćwiczenia, jednostki i tygodnie oraz zmiany serii,
 * powtórzeń, ciężaru, RPE, przerwy i uwag w treningach, które są jeszcze przed podopiecznym.
 * Do zatwierdzenia (łatwo o pomyłkę, a szkoda większa): usunięcie ćwiczenia, jednostki albo tygodnia
 * i każda zmiana w treningu, który już się odbył (data minęła albo jest zapisany trening).
 */

/** Wiersze zakładki planu → plan (ten sam import co „Wczytaj zmiany z arkusza”). */
export function planFromRows(rows: string[][], old: Plan, today: string): Plan | null {
  const l = normalizeLayout([{ name: old.name, rows }]);
  const r = l?.rows ?? rows;
  const g = detectColumns(r);
  if (!g.map.includes('exercise')) return null;
  const res = sheetToPlan(r, g.map, g.headerRow, { clientId: old.clientId, name: old.name, startDate: old.startDate ?? today, today });
  return res.stats.exercises ? res.plan : null;
}

/** Ta sama treść treningu (zapis „6 × 30 s” jako jedna grupa albo sześć serii to to samo — jak w podglądzie zmian). */
const same = (a: PlanWorkout, b: PlanWorkout) =>
  a.name === b.name && JSON.stringify(a.exercises.filter((e) => e.name.trim()).map((e) => [e.name.trim().toLowerCase(), exKey(e)])) === JSON.stringify(b.exercises.filter((e) => e.name.trim()).map((e) => [e.name.trim().toLowerCase(), exKey(e)]));

export interface SafeMerge {
  /** Plan po zmianach, które wchodzą same. */
  plan: Plan;
  /** Co weszło samo (opis po polsku). */
  auto: string[];
  /** Co czeka na zatwierdzenie (opis po polsku). */
  pending: string[];
}

/**
 * Arkusz pokazuje ćwiczenie w jednym wierszu dla wszystkich tygodni: uwagi tylko techniczne, przerwę i kolejność
 * z pierwszego tygodnia. Gdy w arkuszu jest dokładnie to, co pokazał — zostaje to, co w planie (notatki tygodniowe,
 * przerwa i kolejność danego tygodnia); inny tekst = trener zmienił to w arkuszu.
 */
export function alignToPlan(old: Plan, imp: Plan): Plan {
  const tech = new Map<string, string>();
  const rest = new Map<string, string>();
  const notes = new Map<string, (string | undefined)[]>();
  for (const w of old.weeks)
    for (const k of w.workouts)
      for (const e of k.exercises) {
        const key = `${fold(k.name)}|${fold(e.name)}`;
        notes.set(key, [...(notes.get(key) ?? []), e.notes]);
        if (!rest.has(key)) rest.set(key, restNorm(e.rest));
      }
  for (const [key, list] of notes) tech.set(key, technicalNotes(list));
  return {
    ...imp,
    weeks: imp.weeks.map((w, wi) => {
      const ow = old.weeks.find((x) => fold(x.name) === fold(w.name)) ?? old.weeks[wi];
      return {
        ...w,
        workouts: w.workouts.map((k) => {
          const ok = ow?.workouts.find((x) => fold(x.name) === fold(k.name));
          const exercises = k.exercises.map((e) => {
            const key = `${fold(k.name)}|${fold(e.name)}`;
            const oe = ok?.exercises.find((x) => fold(x.name) === fold(e.name));
            if (!oe) return e;
            const out = { ...e };
            if (tech.has(key) && (e.notes ?? '').trim() === tech.get(key)) out.notes = oe.notes;
            if (rest.has(key) && restNorm(e.rest) === rest.get(key)) out.rest = oe.rest;
            // superserie (A1/A2) arkusz pokazuje jednym oznaczeniem dla wszystkich tygodni — łączenie zostaje z planu
            out.linked = oe.linked;
            return out;
          });
          // kolejność tygodnia z planu (arkusz ma jedną kolejność dla wszystkich tygodni); nowe ćwiczenia za poprzednikiem
          const pos = (name: string) => ok?.exercises.findIndex((x) => fold(x.name) === fold(name)) ?? -1;
          let lastPos = -1;
          const keyed = exercises.map((e, i) => {
            const p = pos(e.name);
            lastPos = p >= 0 ? p : lastPos;
            return { e, k: p >= 0 ? p : lastPos + 0.5, i };
          });
          keyed.sort((a, b) => a.k - b.k || a.i - b.i);
          return { ...k, exercises: keyed.map((x) => x.e) };
        }),
      };
    }),
  };
}

const restNorm = (r?: string) => {
  const t = (r ?? '').trim();
  return /^\d+$/.test(t) ? `${Math.floor(Number(t) / 60)}:${String(Number(t) % 60).padStart(2, '0')}` : t;
};

export function safeMerge(old: Plan, impRaw: Plan, sessions: TrainingSession[], today: string): SafeMerge {
  const imp = alignToPlan(old, impRaw);
  const full = mergePlan(old, imp).plan;
  const done = new Set(sessions.filter((s) => s.planId === old.id && s.workoutId).map((s) => s.workoutId!));
  const pending: string[] = [];
  const past = (wi: number, k: PlanWorkout) => done.has(k.id) || (workoutDate(old, wi, k) ?? '9999') < today;

  const weeks = full.weeks.map((fw) => {
    const owi = old.weeks.findIndex((w) => w.id === fw.id);
    const ow = owi >= 0 ? old.weeks[owi] : undefined;
    if (!ow) return fw; // nowy tydzień — samo
    const workouts = fw.workouts.map((fk) => {
      const ok = ow.workouts.find((k) => k.id === fk.id);
      if (!ok) return fk; // nowa jednostka — samo
      if (same(ok, fk)) return ok; // bez zmian (inny tylko zapis) — plan zostaje jak był
      if (past(owi, ok)) {
        if (!same(ok, fk)) pending.push(`${fw.name} · ${ok.name}: zmiany w treningu, który już się odbył`);
        return ok;
      }
      // usunięte ćwiczenia zostają, dopóki trener nie zatwierdzi
      const gone = ok.exercises.filter((e) => e.name.trim() && !fk.exercises.some((x) => x.id === e.id));
      const added = fk.exercises.filter((e) => e.name.trim() && !ok.exercises.some((x) => x.id === e.id));
      // zmiana nazwy albo zamiana ćwiczenia = usunięte + dopisane; same dopisane weszłyby obok starego (podwójne) — całość do zatwierdzenia
      if (gone.length && added.length) {
        pending.push(`${fw.name} · ${ok.name}: ${gone.map((e) => e.name).join(', ')} → ${added.map((e) => e.name).join(', ')}`);
        return ok;
      }
      if (gone.length) pending.push(`${fw.name} · ${ok.name}: usunięte ${gone.map((e) => e.name).join(', ')}`);
      return gone.length ? { ...fk, exercises: [...fk.exercises, ...gone] } : fk;
    });
    for (const ok of ow.workouts) {
      if (fw.workouts.some((k) => k.id === ok.id) || !ok.exercises.some((e) => e.name.trim())) continue;
      pending.push(`${ow.name} · ${ok.name}: jednostka usunięta`);
      workouts.push(ok);
    }
    return { ...fw, workouts };
  });
  for (const ow of old.weeks) {
    if (full.weeks.some((w) => w.id === ow.id) || !ow.workouts.some((k) => k.exercises.some((e) => e.name.trim()))) continue;
    pending.push(`${ow.name}: tydzień usunięty`);
    weeks.push(ow);
  }
  const plan: Plan = { ...full, weeks };
  return { plan, auto: mergePlan(old, plan).diff.lines, pending };
}
