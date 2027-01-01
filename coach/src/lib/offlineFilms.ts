import type { LibraryExercise, PlanWorkout, TrainingSession } from '../domain';
import { addDays } from './dates';
import { parseVideoLink } from './welcomeVideo';

/**
 * Trening gotowy bez internetu (funkcja 211): co wolno i co trzeba zapisać na telefonie.
 * Zapisujemy wyłącznie własne pliki trenera (wgrane do aplikacji albo bezpośredni link https do pliku).
 * YouTube i Vimeo nigdy: takie ćwiczenie ma bez sieci same wskazówki. Pliki: data/offlineFilms.ts.
 */

/** Jeden trening naraz i najwyżej tyle miejsca w telefonie. */
export const PACK_MAX_BYTES = 300 * 1024 * 1024;
/** Zapomniany trening sprząta się sam. */
export const PACK_MAX_DAYS = 14;

/** Film wgrany przez trenera do aplikacji (koszyk albo ta przeglądarka). Inne foldery koszyka to nagrania podopiecznych. */
export const isUploadedFilm = (v?: string) => /^(sb:biblioteka\/[\w.-]+|idb:[\w-]+)$/.test((v ?? '').trim());

/** Adres pliku trenera, który wolno zapisać; undefined = brak filmu albo YouTube / Vimeo / strona. */
export function ownFilm(v?: string): string | undefined {
  const s = (v ?? '').trim();
  if (isUploadedFilm(s)) return s;
  const p = parseVideoLink(s);
  return p?.kind === 'file' ? p.src : undefined;
}

export type RowKind = 'film' | 'online' | 'text';
export interface PackRow {
  name: string;
  kind: RowKind;
  /** Klucz pliku (kind = film). */
  ref?: string;
}

/** Ćwiczenia treningu z tym, co będzie dostępne bez sieci. */
export function packRows(w: Pick<PlanWorkout, 'exercises'>, library: readonly LibraryExercise[]): PackRow[] {
  const byName = new Map(library.map((e) => [e.name.trim().toLowerCase(), e]));
  const rows: PackRow[] = [];
  for (const e of w.exercises) {
    const name = e.name.trim();
    if (!name || rows.some((r) => r.name === name)) continue;
    const v = byName.get(name.toLowerCase())?.video;
    const ref = ownFilm(v);
    rows.push(ref ? { name, kind: 'film', ref } : { name, kind: v?.trim() ? 'online' : 'text' });
  }
  return rows;
}

export const packRefs = (rows: readonly PackRow[]) => [...new Set(rows.flatMap((r) => (r.ref ? [r.ref] : [])))];

export interface Pack {
  clientId: string;
  planId?: string;
  workoutId: string;
  name: string;
  /** Kiedy pobrano (ISO). */
  at: string;
  refs: string[];
}

/** Paczka niepotrzebna: trening zrobiony po pobraniu, za stara albo innej osoby. */
export function packDone(p: Pack, clientId: string, sessions: readonly TrainingSession[], today: string, day: (iso: string) => string): boolean {
  const from = day(p.at);
  return p.clientId !== clientId || from < addDays(today, -PACK_MAX_DAYS) || sessions.some((s) => s.clientId === p.clientId && s.workoutId === p.workoutId && (!p.planId || !s.planId || s.planId === p.planId) && s.date >= from);
}

/** Czy zmieści się jeszcze `bytes`: limit paczki i wolne miejsce przeglądarki (z zapasem). */
export function fits(bytes: number, used: number, est?: { quota?: number; usage?: number } | null): boolean {
  if (used + bytes > PACK_MAX_BYTES) return false;
  return est?.quota ? (est.usage ?? 0) + bytes < est.quota * 0.9 : true;
}

/** „24 MB”, „0,4 MB”, „12 KB”. */
export function fmtBytes(n: number): string {
  if (n < 100 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  const mb = n / 1024 / 1024;
  return `${mb < 10 ? mb.toFixed(1).replace('.', ',').replace(',0', '') : Math.round(mb)} MB`;
}
