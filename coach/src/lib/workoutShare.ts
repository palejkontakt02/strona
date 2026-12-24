import type { SessionExercise, TrainingSession } from '../domain';
import { workoutStats } from './lastResult';
import { tonnage } from './load';
import { num, repsN } from './parse';
import { fmtClock, paceText, runTotals } from './running';

/*
 * Grafika po treningu (jak w Stravie): wybór liczb, rekordów, 3 głównych ćwiczeń i słupków wykresu
 * oraz formatowanie. Bez Reacta i canvas (testy: workoutShare.test.ts); rysowanie: athlete/workoutCard.ts.
 */

export type ShareFormat = 'story' | 'post';
export type ShareStyle = 'dark' | 'clear';
/** Relacja 1080 × 1920, post 1080 × 1350. */
export const SHARE_SIZE: Record<ShareFormat, { w: number; h: number }> = { story: { w: 1080, h: 1920 }, post: { w: 1080, h: 1350 } };
export const SHARE_FORMAT_LABEL: Record<ShareFormat, string> = { story: 'Relacja', post: 'Post' };
export const SHARE_STYLE_LABEL: Record<ShareStyle, string> = { dark: 'Ciemny', clear: 'Przezroczysty' };

export interface ShareStat {
  label: string;
  value: string;
  unit?: string;
}

export interface ShareChart {
  /** Wysokości słupków (dowolna skala, > 0). */
  values: number[];
  /** Podpis pod wykresem, np. „Tonaż kolejnych ćwiczeń”. */
  caption: string;
}

export interface WorkoutShare {
  title: string;
  /** „wtorek, 24 grudnia”. */
  dateText: string;
  kind: 'strength' | 'cardio';
  /** 2–3 duże liczby (siła: czas, tonaż, serie; bieg: dystans, czas, tempo). */
  stats: ShareStat[];
  /** „Przysiad 127,5 kg”. */
  records: string[];
  /** Najwyżej 3 ćwiczenia z najlepszą serią („5 × 100 kg”). */
  top: { name: string; best: string }[];
  chart: ShareChart | null;
  trainer?: string;
  /** Nazwa pliku PNG (bez formatu i stylu). */
  fileBase: string;
}

const NF1 = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 1 });
const NF2 = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 2 });
const NF0 = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 0 });

/** Kilogramy na grafice: „127,5”. */
export const fmtLoad = (kg: number) => NF2.format(Math.round(kg * 100) / 100);

/** Tonaż: od 1000 kg w tonach z 1 miejscem („12,4 t”), niżej w kg. */
export function fmtTonnage(kg: number): { value: string; unit: string } {
  return kg >= 1000 ? { value: NF1.format(Math.round(kg / 100) / 10), unit: 't' } : { value: NF0.format(Math.round(kg)), unit: 'kg' };
}

/** Czas trwania: „48 min”, „1 h 05 min” (jako liczba + jednostka do grafiki). */
export function fmtDuration(min: number): { value: string; unit: string } {
  const m = Math.round(min);
  if (m < 60) return { value: String(m), unit: 'min' };
  return { value: `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`, unit: 'h' };
}

export const dayText = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' });

const isCardioSet = (e: SessionExercise) => !!e.cardio;
const workSets = (e: SessionExercise) => (e.setsLog ?? []).filter((x) => !x.warmup && x.done !== false && !(e.cardio && (x.label === 'Schłodzenie' || x.label === 'Przerwa' || x.label === 'Rozgrzewka')));

/** Najlepsza seria ćwiczenia jako tekst: „5 × 100 kg”, „3 × 12”, „60 s”. Null — brak serii. */
export function bestSetText(e: SessionExercise): string | null {
  const sets = workSets(e);
  if (sets.length) {
    const timed = sets.filter((x) => x.unit);
    const loaded = sets.filter((x) => (x.load ?? 0) > 0 && (x.reps ?? 0) > 0 && !x.unit);
    if (loaded.length) {
      const b = loaded.reduce((m, x) => (x.load! > m.load! || (x.load === m.load && x.reps! > m.reps!) ? x : m));
      return `${b.complex ?? b.reps} × ${fmtLoad(b.load!)} kg`;
    }
    if (timed.length) {
      const b = timed.reduce((m, x) => ((x.reps ?? 0) > (m.reps ?? 0) ? x : m));
      return b.reps ? `${NF1.format(b.reps)} ${b.unit === 'min' ? 'min' : 's'}` : null;
    }
    const b = sets.reduce((m, x) => ((x.reps ?? 0) > (m.reps ?? 0) ? x : m));
    return b.reps ? `${sets.length} × ${b.reps}` : null;
  }
  // zapis podsumowaniem (trener): serie × powtórzenia i ciężar z formularza
  const st = repsN(e.sets);
  const r = String(e.reps ?? '').trim();
  const l = num(e.load);
  if (!r && !l) return null;
  return [st && r ? `${st} × ${r}` : r, l ? `${fmtLoad(l)} kg` : ''].filter(Boolean).join(' · ') || null;
}

/** Tonaż ćwiczenia (kg) — ta sama reguła co tonaż treningu. */
const exTonnage = (s: TrainingSession, e: SessionExercise) => tonnage({ ...s, exercises: [e] });

/**
 * Słupki wykresu: siła — tonaż kolejnych ćwiczeń (≥ 4 ćwiczenia z ciężarem), a przy mniejszej liczbie — ciężary kolejnych serii;
 * bieg / cardio — dystans (albo czas) kolejnych odcinków. Najwyżej `max` słupków; mniej niż 2 — brak wykresu.
 */
export function shareChart(s: TrainingSession, max = 14): ShareChart | null {
  const cardio = s.exercises.filter(isCardioSet).flatMap(workSets);
  if (cardio.length) {
    const byDist = cardio.map((x) => x.dist ?? 0);
    const useDist = byDist.filter((v) => v > 0).length >= 2;
    const vals = (useDist ? byDist : cardio.map((x) => x.reps ?? 0)).filter((v) => v > 0).slice(0, max);
    return vals.length >= 2 ? { values: vals, caption: useDist ? 'Dystans kolejnych odcinków' : 'Czas kolejnych odcinków' } : null;
  }
  const per = s.exercises.filter((e) => !e.cardio).map((e) => exTonnage(s, e)).filter((v) => v > 0);
  if (per.length >= 4) return { values: per.slice(0, max), caption: 'Tonaż kolejnych ćwiczeń' };
  // mało ćwiczeń z ciężarem: słupek na każdą serię roboczą (wygląda jak przebieg treningu)
  // zapis podsumowaniem („4 × 5, 130 kg”): tyle słupków, ile serii, każdy z ciężarem z formularza
  const setLoads = (e: SessionExercise): number[] =>
    e.setsLog?.length ? workSets(e).filter((x) => !x.unit).map((x) => x.load ?? 0) : Array.from({ length: Math.min(10, repsN(e.sets) ?? 0) }, () => num(e.load) ?? 0);
  const loaded = s.exercises.filter((e) => !e.cardio && setLoads(e).some((v) => v > 0));
  const loads = loaded.flatMap(setLoads).filter((v) => v > 0).slice(0, max);
  if (loads.length >= 2) return { values: loads, caption: loaded.length === 1 ? `Ciężar kolejnych serii: ${loaded[0].name}` : 'Ciężar kolejnych serii' };
  return per.length >= 2 ? { values: per, caption: 'Tonaż kolejnych ćwiczeń' } : null;
}

/** Najwyżej 3 ćwiczenia z największym tonażem (przy braku tonażu: kolejność z treningu) i ich najlepsza seria. */
export function topExercises(s: TrainingSession, n = 3): { name: string; best: string }[] {
  return s.exercises
    .map((e, i) => ({ e, i, t: e.cardio ? 0 : exTonnage(s, e), best: e.cardio ? null : bestSetText(e) }))
    .filter((x) => x.best)
    .sort((a, b) => b.t - a.t || a.i - b.i)
    .slice(0, n)
    .map((x) => ({ name: x.e.name, best: x.best! }));
}

/** Rekord na grafikę: „Przysiad 127,5 kg” (bez ciężaru — sama nazwa). */
export const recordLine = (r: { name: string; load?: number | null }) => (r.load && r.load > 0 ? `${r.name} ${fmtLoad(r.load)} kg` : r.name);

/** Wszystko, co trafia na grafikę po treningu. */
export function workoutShare(s: TrainingSession, opts: { records?: { name: string; load?: number | null }[]; trainer?: string } = {}): WorkoutShare {
  const stats = workoutStats(s);
  const run = runTotals(s);
  const cardio = !!run && run.km > 0 && !stats.tonnage;
  const out: ShareStat[] = [];
  const dur = s.duration ?? (cardio && run ? Math.round(run.min) : undefined);
  if (cardio && run) {
    out.push({ label: 'Dystans', value: NF2.format(Math.round(run.km * 100) / 100), unit: 'km' });
    if (run.min > 0) out.push({ label: 'Czas', value: fmtClock(run.min) });
    const pace = paceText(run.min, run.km);
    if (pace) out.push({ label: 'Tempo', value: pace.replace('/km', ''), unit: '/km' });
  } else {
    if (dur) out.push({ label: 'Czas', ...fmtDuration(dur) });
    if (stats.tonnage > 0) out.push({ label: 'Tonaż', ...fmtTonnage(stats.tonnage) });
    out.push({ label: 'Serie', value: String(stats.sets) });
  }
  const seen = new Set<string>();
  const records = (opts.records ?? [])
    .filter((r) => (seen.has(r.name) ? false : (seen.add(r.name), true)))
    .map(recordLine)
    .slice(0, 3);
  return {
    title: (s.workoutName || 'Trening').trim(),
    dateText: dayText(s.date),
    kind: cardio ? 'cardio' : 'strength',
    stats: out.slice(0, 3),
    records,
    top: cardio ? [] : topExercises(s),
    chart: shareChart(s),
    trainer: opts.trainer?.trim() || undefined,
    fileBase: `trening-${s.date}`,
  };
}

/** Rekordy z tego treningu z listy rekordów (lib/strength.ts → records): ta sama data i ćwiczenie z treningu. */
export function sessionRecordsFrom(all: { date: string; name: string; load: unknown }[], s: TrainingSession): { name: string; load: number | null }[] {
  const names = new Set(s.exercises.map((e) => e.name));
  return all.filter((r) => r.date === s.date && names.has(r.name)).map((r) => ({ name: r.name, load: num(r.load) }));
}
