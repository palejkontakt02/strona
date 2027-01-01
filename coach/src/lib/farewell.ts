/**
 * „Na własną rękę” (204): z czego składa się plik na pożegnanie. Plan na 8 tygodni z bieżącego tygodnia planu, ciężary
 * sprawdzone w ostatnich 4 tygodniach, linki do filmów z biblioteki i jedno zdanie trenera. Same dane, rysuje je
 * lib/farewellPdf.ts. Testy: farewell.test.ts.
 */
import type { ISODate, LibraryExercise, Plan, PlanWeek, PlanWorkout, TrainingSession } from '../domain';
import { normalize, safeUrl } from '../format';
import { addDays, weekStart } from './dates';
import { num } from './parse';
import { nextWorkout } from './plan';
import { dumbbellByName } from './strength';

export const FAREWELL_WEEKS = 8;
/** Z ilu dni bierzemy sprawdzone ciężary. */
export const PROVEN_DAYS = 28;
export const DEFAULT_WORDS = 'Gdy przez trzy tygodnie z rzędu nie dokładasz ciężaru, zadzwoń. Ułożymy coś nowego.';

export interface Proven {
  name: string;
  text: string;
}

const nf = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',');

/** Najcięższa zaliczona seria każdego ćwiczenia z ostatniego treningu, w którym było (ostatnie 4 tygodnie). */
export function provenLoads(sessions: TrainingSession[], today: ISODate): Proven[] {
  const from = addDays(today, -PROVEN_DAYS);
  const seen = new Set<string>();
  const out: Proven[] = [];
  for (const s of [...sessions].filter((x) => x.date >= from && x.date <= today && !x.stoppedForPain).sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))) {
    for (const e of s.exercises) {
      const k = normalize(e.name);
      if (!k || seen.has(k) || e.cardio || e.timed) continue;
      const sets = (e.setsLog ?? []).filter((x) => !x.warmup && x.done !== false && !x.unit && !x.complex && (x.load ?? 0) > 0 && (x.reps ?? 0) > 0);
      const best = [...sets].sort((a, b) => b.load! - a.load! || b.reps! - a.reps!)[0];
      const load = best ? best.load! : e.setsLog?.length ? null : num(e.load);
      const reps = best ? String(best.reps) : String(e.reps ?? '').trim();
      if (!load || load <= 0 || !reps) continue;
      seen.add(k);
      const pair = dumbbellByName(e.name) && e.loadPer !== 'sum' && /hantl/i.test(e.name) && !/hantlem|hantlą|goblet/i.test(e.name);
      out.push({ name: e.name, text: `${pair ? '2 × ' : ''}${nf(load)} kg × ${reps}` });
    }
  }
  return out;
}

const named = (w: PlanWeek): PlanWorkout[] => w.workouts.filter((k) => k.exercises.some((e) => e.name.trim()));

/** Tydzień planu, który ma się powtarzać: bieżący, a gdy to tydzień lżejszy, ostatni zwykły przed nim. */
export function baseWeek(plan: Plan | null, sessions: TrainingSession[]): PlanWorkout[] {
  if (!plan) return [];
  const nx = nextWorkout(plan, sessions);
  const weeks = plan.weeks.filter((w) => named(w).length);
  if (!weeks.length) return [];
  const light = (w: PlanWeek) => /deload|lżejsz|lekki|odciąż/i.test(w.name ?? '');
  const i = nx ? Math.max(0, weeks.indexOf(nx.week)) : weeks.length - 1;
  for (let k = i; k >= 0; k--) if (!light(weeks[k])) return named(weeks[k]);
  return named(weeks.find((w) => !light(w)) ?? weeks[i]);
}

const DAY = ['poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota', 'niedziela'];
const SPREAD: Record<number, number[]> = { 1: [3], 2: [1, 4], 3: [1, 3, 5], 4: [1, 2, 4, 5], 5: [1, 2, 3, 4, 5], 6: [1, 2, 3, 4, 5, 6], 7: [1, 2, 3, 4, 5, 6, 7] };

/** Plan do pliku: wybrane treningi z dniami tygodnia, ten sam układ przez 8 tygodni, bez dat i bez powiązań z aplikacją. */
export function farewellPlan(workouts: PlanWorkout[], perWeek: number, clientId: string): Plan {
  const pick = workouts.slice(0, Math.max(1, perWeek));
  const own = pick.map((k) => k.day).filter((d): d is number => !!d);
  const days = new Set(own).size === pick.length ? own : SPREAD[pick.length] ?? SPREAD[7];
  const week: PlanWeek = {
    id: 'droga',
    name: 'Każdy tydzień',
    workouts: pick.map((k, i) => ({ id: k.id, name: k.name, day: days[i], exercises: structuredClone(k.exercises) })).sort((a, b) => a.day! - b.day!),
  };
  return { id: 'droga', clientId, name: 'plan na własną rękę', active: false, weeks: Array.from({ length: FAREWELL_WEEKS }, () => week) };
}

export const planDayNames = (plan: Plan): string => {
  const d = plan.weeks[0].workouts.map((k) => DAY[(k.day ?? 1) - 1]);
  return d.length < 2 ? (d[0] ?? '') : `${d.slice(0, -1).join(', ')} i ${d[d.length - 1]}`;
};

/** Od najbliższego poniedziałku przez 8 tygodni. */
export function farewellRange(today: ISODate): { from: ISODate; to: ISODate } {
  const from = addDays(weekStart(today), 7);
  return { from, to: addDays(from, FAREWELL_WEEKS * 7 - 1) };
}

/** Ćwiczenia z planu, które mają w bibliotece link do filmu. */
export function farewellVideos(plan: Plan | null, library: LibraryExercise[]): { name: string; url: string }[] {
  const out: { name: string; url: string }[] = [];
  const byName = new Map(library.map((l) => [normalize(l.name), l]));
  const names = new Set((plan?.weeks[0]?.workouts ?? []).flatMap((k) => k.exercises.map((e) => e.name.trim())).filter(Boolean));
  for (const name of names) {
    const url = safeUrl(byName.get(normalize(name))?.video);
    if (url) out.push({ name, url });
  }
  return out;
}

/** Dopełniacz imienia na okładkę: „8 tygodni Zofii”. Nietypowe imię zostaje bez odmiany, po dwukropku. */
export function coverTitle(name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? '';
  const g = genitive(first);
  return g ? `tygodni ${g}` : `tygodni: ${first}`;
}

const ODD: Record<string, string> = { Kacper: 'Kacpra', Stefania: 'Stefanii', Melania: 'Melanii', Eugenia: 'Eugenii', Aleksander: 'Aleksandra', Jacek: 'Jacka', Ksawery: 'Ksawerego', Jerzy: 'Jerzego', Antoni: 'Antoniego', Ignacy: 'Ignacego', Konstanty: 'Konstantego', Oliwier: 'Oliwiera', Wincenty: 'Wincentego' };

export function genitive(first: string): string | null {
  const w = first.trim();
  if (!/^[A-ZĄĆĘŁŃÓŚŹŻ][a-ząćęłńóśźż]+$/.test(w)) return null;
  const odd = ODD[w];
  if (odd) return odd;
  if (/[kg]a$/.test(w)) return `${w.slice(0, -1)}i`;
  if (/(?:sia|zia|cia|ania|enia|onia)$/i.test(w)) return w.slice(0, -1); // Kasia, Ania, Tosia
  if (/[aeiouy]ja$/.test(w)) return `${w.slice(0, -2)}i`; // Maja, Zoja
  if (/(?:ia|la|ja)$/.test(w)) return `${w.slice(0, -1)}i`; // Zofia, Julia, Ola
  if (/a$/.test(w)) return `${w.slice(0, -1)}y`;
  if (/ek$/.test(w)) return `${w.slice(0, -2)}ka`;
  if (/eł$/.test(w)) return `${w.slice(0, -2)}ła`;
  if (/(?:[bcdfghjklłmnprstwzż])$/.test(w)) return `${w}a`;
  return null;
}
