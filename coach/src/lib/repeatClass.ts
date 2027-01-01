import type { Group, GroupClass, ISODate } from '../domain';
import { normCircuit } from './classTimer';
import { addDays } from './dates';
import type { LiveEx, LiveState } from './groupLive';
import { parseRest, repsN, secOf } from './parse';

/*
 * „Powtórz te zajęcia” (161): zakończone zajęcia z ich rundami, przerwą i stacjami dostają nową datę, od razu z jedną
 * zmianą (runda więcej albo krótsza przerwa). Lista osób i obecność nie są kopiowane. Nowy termin to zwykły rekord
 * GroupClass z polem `format`, od którego startuje prowadzenie na żywo (lib/groupLive.ts: initLive).
 * Czyste funkcje (testy: repeatClass.test.ts).
 */

export interface ClassFormat {
  /** `circuit`: obwód ze stoperem; `list`: ćwiczenie po ćwiczeniu, serie = rundy. */
  mode: 'circuit' | 'list';
  rounds: number;
  /** Przerwa w sekundach (obwód: zmiana stacji; lista: między seriami). */
  rest: number;
  /** Obwód: praca na stacji (s). */
  work?: number;
  stations: LiveEx[];
}

export type Variant = 'same' | 'round' | 'rest';
export const VARIANTS: [Variant, string][] = [
  ['same', 'Tak samo'],
  ['round', '+1 runda'],
  ['rest', 'Krótsza przerwa'],
];

const MAX_ROUNDS = 20;
const DEFAULT_REST = 90;
const SET_SEC = 40;

const listFormat = (ex: LiveEx[]): ClassFormat | undefined => {
  if (!ex.length) return undefined;
  const rests = ex.map((e) => parseRest(e.rest)).filter((r) => r > 0);
  return { mode: 'list', rounds: Math.max(...ex.map((e) => e.sets)), rest: rests.length ? Math.max(...rests) : DEFAULT_REST, stations: ex.map((e) => ({ ...e })) };
};

/** Układ z zajęć prowadzonych na żywo: obwód, gdy szedł stoper ze stacjami, inaczej lista ćwiczeń z seriami. */
export function formatFromLive(s: Pick<LiveState, 'ex' | 'stations' | 'timer' | 'logged' | 'base' | 'run'>): ClassFormat | undefined {
  if (s.timer.mode === 'circuit' && (s.logged > 0 || (s.base ?? 0) > 0)) {
    const c = normCircuit(s.timer.circuit);
    const st = s.stations.map((id) => s.ex.find((e) => e.id === id)).filter((e): e is LiveEx => !!e);
    if (st.length) return { mode: 'circuit', rounds: c.rounds, rest: c.rest, work: c.work, stations: st.map((e) => ({ ...e, sets: c.rounds })) };
  }
  return listFormat(s.ex);
}

/** Układ zajęć do powtórzenia: z podsumowania, z wcześniejszego powtórzenia albo z planu grupy. */
export function formatOf(cls: GroupClass, group?: Group): ClassFormat | undefined {
  if (cls.summary?.format) return cls.summary.format;
  if (cls.format) return cls.format;
  const w = group?.plan?.workouts.find((x) => x.id === cls.workoutId);
  return w && listFormat(w.exercises.map((e) => ({ id: e.id, name: e.name, sets: Math.min(MAX_ROUNDS, Math.max(1, Math.round(repsN(e.sets) ?? 1))), reps: e.reps, ...(e.timed ? { timed: true } : {}), ...(e.noLoad ? { noLoad: true } : {}), ...(e.rest ? { rest: e.rest } : {}) })));
}

/** O ile krótsza przerwa: o jedną czwartą, do pełnych 5 s, nie mniej niż 10 s. */
export const shorterRest = (sec: number) => (sec <= 10 ? sec : Math.max(10, Math.round((sec * 0.75) / 5) * 5));

const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
/** „2 min”, „1:30 min”, „20 s”. */
export const restText = (sec: number) => (sec < 60 ? `${sec} s` : sec % 60 ? `${clock(sec)} min` : `${sec / 60} min`);

export function withVariant(f: ClassFormat, v: Variant): ClassFormat {
  if (v === 'round' && f.rounds < MAX_ROUNDS) return { ...f, rounds: f.rounds + 1, stations: f.stations.map((e) => ({ ...e, sets: Math.min(MAX_ROUNDS, e.sets + 1) })) };
  if (v === 'rest') return { ...f, rest: shorterRest(f.rest), stations: f.mode === 'list' ? f.stations.map((e) => ({ ...e, rest: clock(shorterRest(parseRest(e.rest) || DEFAULT_REST)) })) : f.stations };
  return f;
}

/** Szacowany czas samej pracy z przerwami (s). */
export function formatSec(f: ClassFormat): number {
  if (f.mode === 'circuit') {
    const n = f.rounds * f.stations.length;
    return n * (f.work ?? SET_SEC) + Math.max(0, n - 1) * f.rest;
  }
  return f.stations.reduce((a, e) => a + e.sets * ((e.timed ? secOf(e.reps) : null) ?? SET_SEC) + Math.max(0, e.sets - 1) * (parseRest(e.rest) || DEFAULT_REST), 0);
}

/** Czas zajęć po zmianie: poprzedni czas trwania plus różnica z rund albo przerw. */
export const minutesAfter = (base: number, from: ClassFormat, to: ClassFormat) => Math.max(5, base + Math.round((formatSec(to) - formatSec(from)) / 60));

/** Ten sam dzień tygodnia i godzina: najbliższy wolny termin od jutra. */
export function suggestDate(cls: Pick<GroupClass, 'date'>, today: ISODate): ISODate {
  let d = addDays(cls.date, 7);
  while (d <= today) d = addDays(d, 7);
  return d;
}

/** Nowe zajęcia z zakończonych: pusta lista osób, bez obecności i podsumowania, własny układ i format. */
export function repeatedClass(cls: GroupClass, group: Group | undefined, o: { id: string; date: ISODate; time: string; duration: number; open: boolean; format?: ClassFormat }): GroupClass {
  const blocks = cls.blocks ?? group?.blocks;
  const level = cls.level ?? group?.level;
  const loc = cls.locationId ?? group?.locationId;
  const cap = cls.capacity ?? group?.capacity;
  return {
    id: o.id,
    name: cls.name,
    date: o.date,
    time: o.time,
    duration: o.duration,
    ...(loc ? { locationId: loc } : {}),
    ...(level ? { level } : {}),
    ...(cap ? { capacity: cap } : {}),
    ...(o.open ? { open: true } : {}),
    ...(cls.note ? { note: cls.note } : {}),
    ...(blocks?.length ? { blocks: blocks.map((b) => ({ ...b })) } : {}),
    ...(o.format ? { format: o.format } : {}),
    repeatOf: { classId: cls.id, date: cls.date },
    signups: [],
  };
}

/** Ile osób było na zajęciach (podsumowanie albo lista obecności). */
export const attendedCount = (cls: Pick<GroupClass, 'summary' | 'attendance'>): number => {
  const people = (cls.summary as { people?: { present?: boolean }[] } | undefined)?.people;
  return people ? people.filter((p) => p.present).length : Object.values(cls.attendance ?? {}).filter(Boolean).length;
};
