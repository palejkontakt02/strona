import type { LibraryExercise, PinnedNote, Plan, SetLog, TrainingSession } from '../domain';
import { fmtLast, lastExerciseLog } from './lastResult';
import { num } from './parse';
import { exerciseLabels } from './plan';
import { adHocExercise, timedByName, type Run, type RunExercise } from './run';

/**
 * Prowadzenie treningu przez trenera: szybka notatka do serii, przypięta notatka, zamiana ćwiczenia w locie,
 * podgląd następnego ćwiczenia i szybkie dodanie ćwiczenia spoza planu. Same czyste funkcje (testy: liveCoach.test.ts).
 */

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const nf = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 2 });

/* ---------- szybka notatka do serii ---------- */

export const SET_TAGS = ['technika', 'ból', 'za lekko', 'za ciężko', 'tempo', 'zakres ruchu'] as const;

/** Etykiety i dopisek w jednym tekście: „technika, ból: plecy zaokrąglone przy 4. powt.”. */
export function composeSetNote(tags: string[], text: string): string {
  const t = [...new Set(tags.map((x) => x.trim().replace(/[:,]/g, ' ').replace(/\s+/g, ' ')).filter(Boolean))];
  const body = text.trim().slice(0, 300);
  return [t.join(', '), body].filter(Boolean).join(': ');
}

/** Rozkłada zapisany tekst z powrotem na etykiety i dopisek (do edycji). */
export function parseSetNote(note: string | undefined): { tags: string[]; text: string } {
  const raw = (note ?? '').trim();
  if (!raw) return { tags: [], text: '' };
  const cut = raw.indexOf(': ');
  const head = cut >= 0 ? raw.slice(0, cut) : raw;
  const parts = head.split(', ').map((x) => x.trim()).filter(Boolean);
  const known = (x: string) => (SET_TAGS as readonly string[]).includes(x);
  // sam tekst bez etykiet: brak dwukropka i żadnej znanej etykiety
  const tagLike = parts.length > 0 && parts.length <= 8 && parts.every((x) => x.length <= 24) && parts.some(known);
  if (cut < 0) return tagLike ? { tags: parts, text: '' } : { tags: [], text: raw };
  return tagLike ? { tags: parts, text: raw.slice(cut + 2).trim() } : { tags: [], text: raw };
}

/* ---------- przypięta notatka ---------- */

/** Czy przypięta notatka dotyczy tego ćwiczenia (fragmenty nazw po przecinku; wielkość liter bez znaczenia). */
export function pinnedApplies(p: PinnedNote | undefined, exName: string): boolean {
  if (!p?.ex?.trim()) return false;
  const name = norm(exName);
  return p.ex
    .split(/[,;\n]/)
    .map(norm)
    .filter((x) => x.length >= 2)
    .some((x) => name.includes(x));
}

/** Ciężar serii ponad limit z przypiętej notatki. */
export function pinnedOver(p: PinnedNote | undefined, exName: string, load: string | number | undefined): boolean {
  if (!p?.limitKg || !pinnedApplies(p, exName)) return false;
  const kg = typeof load === 'number' ? load : num(load ?? '');
  return kg != null && kg > p.limitKg;
}

/** Porządkuje wpis z formularza; pusty tytuł i treść = odpięcie (undefined). */
export function cleanPinned(p: { title: string; text?: string; ex?: string; limitKg?: string | number }, at: string): PinnedNote | undefined {
  const title = p.title.trim().slice(0, 80);
  const text = (p.text ?? '').trim().slice(0, 600);
  if (!title && !text) return undefined;
  const lim = typeof p.limitKg === 'number' ? p.limitKg : num(String(p.limitKg ?? ''));
  const ex = (p.ex ?? '').trim().slice(0, 200);
  return {
    title: title || text.slice(0, 80),
    ...(text && title ? { text } : {}),
    ...(ex ? { ex } : {}),
    ...(lim != null && lim > 0 && lim <= 1000 && ex ? { limitKg: lim } : {}),
    at,
  };
}

/* ---------- zamiana ćwiczenia w locie ---------- */

export interface SwapOption {
  name: string;
  /** „zamiennik” — wpisany w bibliotece przy ćwiczeniu; „podobne” — te same partie albo kategoria. */
  kind: 'zamiennik' | 'podobne';
  /** Ostatni wynik tej osoby w tym ćwiczeniu, np. „28×10”; brak historii = pusty. */
  last: string;
}

/** Podpowiedzi zamiennika: najpierw zamienniki z biblioteki, potem ćwiczenia na te same partie / z tej samej kategorii. */
export function swapOptions(library: LibraryExercise[], exName: string, history: TrainingSession[], opts: { before?: string; exclude?: string[]; limit?: number } = {}): SwapOption[] {
  const lib = library.find((l) => norm(l.name) === norm(exName));
  const skip = new Set([norm(exName), ...(opts.exclude ?? []).map(norm)]);
  const out: SwapOption[] = [];
  const add = (name: string, kind: SwapOption['kind']) => {
    if (skip.has(norm(name))) return;
    skip.add(norm(name));
    out.push({ name, kind, last: fmtLast(lastExerciseLog(history, name, { before: opts.before })[0]) ?? '' });
  };
  for (const a of lib?.alts ?? []) add(a, 'zamiennik');
  if (lib) {
    const mine = new Set(lib.muscles ?? []);
    const scored = library
      .filter((l) => l.id !== lib.id)
      .map((l) => ({ l, shared: (l.muscles ?? []).filter((m) => mine.has(m)).length, cat: l.cat === lib.cat }))
      .filter((x) => (mine.size ? x.shared > 0 : x.cat))
      .sort((a, b) => b.shared - a.shared || Number(b.cat) - Number(a.cat) || a.l.name.localeCompare(b.l.name, 'pl'));
    for (const x of scored) add(x.l.name, 'podobne');
  }
  return out.slice(0, opts.limit ?? 6);
}

/** Wyniki szukania w bazie (do zamiany i szybkiego dodania): początek nazwy przed środkiem. */
export function searchLibrary(library: LibraryExercise[], q: string, exclude: string[] = [], limit = 8): string[] {
  const key = norm(q);
  if (key.length < 2) return [];
  const skip = new Set(exclude.map(norm));
  return library
    .filter((l) => !skip.has(norm(l.name)) && (norm(l.name).includes(key) || (l.aka ?? []).some((a) => norm(a).includes(key))))
    .sort((a, b) => Number(norm(b.name).startsWith(key)) - Number(norm(a.name).startsWith(key)) || a.name.localeCompare(b.name, 'pl'))
    .slice(0, limit)
    .map((l) => l.name);
}

/** „Zmień w planie na stałe”: nowa nazwa ćwiczenia w tej jednostce planu (po id ćwiczenia, inaczej po nazwie). Null = nie znaleziono. */
export function swapInPlan(plan: Plan, workoutId: string, from: { planExId?: string; name: string }, to: string): Plan | null {
  let hit = false;
  const weeks = plan.weeks.map((w) => ({
    ...w,
    workouts: w.workouts.map((k) => {
      if (k.id !== workoutId) return k;
      const byId = from.planExId ? k.exercises.findIndex((e) => e.id === from.planExId) : -1;
      const at = byId >= 0 ? byId : k.exercises.findIndex((e) => norm(e.name) === norm(from.name));
      if (at < 0) return k;
      hit = true;
      return { ...k, exercises: k.exercises.map((e, i) => (i === at ? { ...e, name: to.trim() } : e)) };
    }),
  }));
  return hit ? { ...plan, weeks } : null;
}

/* ---------- podgląd następnego ćwiczenia ---------- */

const EQUIP: [RegExp, string][] = [
  [/ławce skośnej|ławka skośna|skos/i, 'ławka skośna'],
  [/leżąc|ławce|ławka/i, 'ławka pozioma'],
  [/sztang|martwy ciąg|przysiad ze|rwanie|zarzut|podrzut|good morning/i, 'sztanga'],
  [/hantl/i, 'hantle'],
  [/kettl|swing|goblet/i, 'kettlebell'],
  [/wyciąg|linka|face pull|pallof|ściąganie/i, 'wyciąg'],
  [/suwnic|maszyn|hack|prostowanie nóg|uginanie nóg/i, 'maszyna'],
  [/podciąg|zwis|drąż/i, 'drążek'],
  [/gum|taśm|band/i, 'guma'],
  [/trx/i, 'TRX'],
  [/skrzyni|box/i, 'skrzynia'],
  [/piłk/i, 'piłka'],
  [/dip|poręcz/i, 'poręcze'],
];

/** Sprzęt do przygotowania, zgadywany z nazwy ćwiczenia (baza nie ma osobnego pola). */
export function equipmentByName(name: string): string[] {
  const out: string[] = [];
  for (const [re, label] of EQUIP) if (re.test(name) && !out.includes(label)) out.push(label);
  return out.slice(0, 3);
}

/** Pasek „zaraz”: nazwa i serie następnego bloku, pod spodem sprzęt i ciężar pierwszej serii roboczej. */
export function nextUpInfo(block: Pick<RunExercise, 'name' | 'sets' | 'cardio' | 'timed'>[]): { title: string; sub: string } {
  const one = (e: (typeof block)[number]) => {
    const work = e.sets.filter((s) => !s.warmup);
    const first = work[0];
    const reps = first?.reps.trim();
    const unit = e.cardio ? ' min' : first?.unit === 's' || e.timed ? ' s' : '';
    return { n: work.length, text: reps ? `${work.length} × ${reps}${unit}` : `${work.length} ${work.length === 1 ? 'seria' : work.length < 5 ? 'serie' : 'serii'}`, load: (first?.load || first?.sug || '').trim() };
  };
  const title = block.map((e) => `${e.name} · ${one(e).text}`).join(' + ');
  const equip = [...new Set(block.flatMap((e) => equipmentByName(e.name)))];
  const loads = block.map((e) => one(e).load).filter((l) => /^\d/.test(l)).map((l) => `${l.replace('.', ',').replace(/\s*kg$/i, '')} kg`);
  return { title, sub: [...equip, ...loads].join(', ') };
}

/* ---------- szybkie dodanie spoza planu ---------- */

export interface RecentEx {
  name: string;
  date: string;
  /** „ostatnio 3 × 45 s”, „ostatnio 12×12”. */
  last: string;
  sets: SetLog[];
  timed: boolean;
}

/** Krótki opis ostatniego wykonania: równe serie jako „3 × 45 s”, różne jako pierwsza seria. */
export function lastSummary(sets: SetLog[]): string {
  const work = sets.filter((s) => !s.warmup);
  if (!work.length) return '';
  const all = work.map((s) => fmtLast(s) ?? '');
  const same = all.every((t) => t === all[0]);
  const f = work[0];
  if (same && work.length > 1) {
    if (f.load != null && f.load > 0) return `${work.length} × ${f.reps != null ? `${nf.format(f.reps)}${f.unit === 's' ? ' s' : ''}` : ''} × ${nf.format(f.load)} kg`.replace('×  ×', '×');
    return `${work.length} × ${f.reps != null ? nf.format(f.reps) : ''}${f.unit === 's' ? ' s' : f.unit === 'min' ? ' min' : ''}`;
  }
  if (f.load != null && f.load > 0 && f.reps != null) return `${nf.format(f.load)} kg × ${work.map((s) => (s.reps != null ? nf.format(s.reps) : '?')).join(', ')}`;
  return all.filter(Boolean).join(', ');
}

/** Ostatnio używane ćwiczenia tej osoby, których nie ma w bieżącym treningu (od najnowszego, bez cardio). */
export function recentExercises(sessions: TrainingSession[], exclude: string[], opts: { before?: string; limit?: number } = {}): RecentEx[] {
  const skip = new Set(exclude.map(norm));
  const out: RecentEx[] = [];
  const hist = sessions.filter((s) => !opts.before || s.date <= opts.before).sort((a, b) => b.date.localeCompare(a.date));
  for (const s of hist) {
    for (const e of s.exercises) {
      const key = norm(e.name);
      if (!key || e.cardio || skip.has(key)) continue;
      // także zapisy trenera bez serii pojedynczo („3 × 8 × 60 kg”)
      const sets = lastExerciseLog(hist, e.name);
      if (!sets.length) continue;
      skip.add(key);
      out.push({ name: e.name, date: s.date, last: lastSummary(sets), sets, timed: !!e.timed || sets.every((x) => x.unit === 's') });
      if (out.length >= (opts.limit ?? 6)) return out;
    }
  }
  return out;
}

/** Miejsce nowego ćwiczenia: zaraz za blokiem, w którym trener jest teraz (indeks w `ex`), albo na końcu. */
export function insertIndex(blocks: number[][], idx: number, where: 'end' | 'after', total: number): number {
  if (where === 'end') return total;
  const b = blocks.find((x) => x.includes(idx));
  return b ? b[b.length - 1] + 1 : total;
}

/** Wstawia samodzielne ćwiczenie na granicy bloków (`at` z {@link insertIndex}) i przelicza oznaczenia A, B, C… Bieżące ćwiczenie zostaje bieżące. */
export function insertExercise(run: Run, e: RunExercise, at: number): Run {
  const pos = Math.max(0, Math.min(at, run.ex.length));
  const list = [...run.ex.slice(0, pos), { ...e, linked: undefined }, ...run.ex.slice(pos)];
  const labels = exerciseLabels(list);
  return { ...run, ex: list.map((x, i) => ({ ...x, label: labels[i] })), idx: run.ex.length === 0 ? 0 : run.idx >= pos ? run.idx + 1 : run.idx };
}

/** Ćwiczenie do szybkiego dodania: serie jak ostatnio u tej osoby (powtórzenia i ciężar każdej serii), bez historii 3 serie do wpisania. */
export function quickExercise(name: string, recent?: RecentEx): RunExercise {
  if (!recent || !recent.sets.length) {
    const timed = timedByName(name);
    return adHocExercise(name, 3, timed ? '30' : '8', '', '2:00', timed);
  }
  const kg = (v?: number) => (v != null && v > 0 ? String(v).replace('.', ',') : '');
  const base = adHocExercise(name, recent.sets.length, String(recent.sets[0].reps ?? (recent.timed ? 30 : 8)), '', '2:00', recent.timed);
  return {
    ...base,
    sets: base.sets.map((s, i) => {
      const l = recent.sets[i];
      const reps = l?.reps != null ? (l.repsR != null ? `${l.reps}/${l.repsR}` : String(l.reps)) : s.reps;
      return { ...s, reps, load: kg(l?.load), spec: '', edited: false };
    }),
  };
}
