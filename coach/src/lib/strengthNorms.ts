/**
 * „Twoja siła” na tle norm: szacowany 1RM / masa ciała → poziom (Początkujący / Średni / Zaawansowany /
 * Bardzo zaawansowany), osobno dla kobiet i mężczyzn, z korektą wieku. Testy: strengthNorms.test.ts.
 *
 * ŹRÓDŁO I ZAŁOŻENIA (orientacyjnie, nie norma medyczna ani sportowa):
 * - Progi siły względnej (wielokrotność masy ciała) uśrednione z powszechnie używanych tabel standardów siłowych
 *   dla osób trenujących rekreacyjnie: tabele Kilgore'a, Rippetoe i Pendlaya („Practical Programming”, standardy
 *   ExRx), oraz zestawienia z serwisów zbierających wyniki użytkowników (Strength Level, Symmetric Strength).
 *   Te źródła różnią się o ok. 10–20%, dlatego progi są zaokrąglone do 0,05 × masy ciała, a poziom w UI ma dopisek
 *   „orientacyjnie”. Progi to POCZĄTEK poziomu (np. przysiad M ≥ 1,25 × mc = Średni).
 * - Podciąganie: liczba poprawnych powtórzeń z masą ciała (najlepsza seria), progi z tych samych tabel.
 *   Seria z obciążeniem liczy się jak powtórzenia z masą ciała (ostrożnie, zaniża wynik).
 * - Korekta wieku: wynik osoby po 40. r.ż. i poniżej 20. r.ż. mnożymy przez współczynnik na wzór współczynników
 *   wieku stosowanych w trójboju siłowym (McCulloch dla masters, Foster dla juniorów), uproszczonych do przedziałów.
 *   Dzięki temu 55-latek z 1,2 × mc w przysiadzie wypada jak ok. 1,45 × mc u 30-latka.
 * - Szacowany 1RM: wiarygodne serie (reliableE1 z lib/strength.ts: do 10 powtórzeń z zapasem) z ostatnich 6 miesięcy
 *   albo wynik testu 1RM, jeśli jest nowszy i wyższy. Masa ciała: ostatni pomiar (trenera albo własny).
 * - Bez płci w profilu płeć rozpoznajemy z imienia (lib/gender.ts); bez daty urodzenia: bez korekty wieku.
 */
import type { ISODate, TrainingSession } from '../domain';
import { addDays } from './dates';
import { exerciseE1, testedMax } from './strength';
import { repsN } from './parse';

export type Lift = 'squat' | 'deadlift' | 'bench' | 'pullup';
export type Sex = 'f' | 'm';
export type StrengthLevel = 0 | 1 | 2 | 3;

export const LEVEL_LABEL: Record<StrengthLevel, string> = {
  0: 'Początkujący',
  1: 'Średni',
  2: 'Zaawansowany',
  3: 'Bardzo zaawansowany',
};

export const LIFT_LABEL: Record<Lift, string> = {
  squat: 'Przysiad',
  deadlift: 'Martwy ciąg',
  bench: 'Wyciskanie leżąc',
  pullup: 'Podciąganie',
};

/** Początek poziomów Średni / Zaawansowany / Bardzo zaawansowany (× masa ciała; podciąganie: powtórzenia). */
export const THRESHOLDS: Record<Sex, Record<Lift, [number, number, number]>> = {
  m: {
    squat: [1.25, 1.75, 2.25],
    deadlift: [1.5, 2.0, 2.5],
    bench: [0.9, 1.25, 1.6],
    pullup: [5, 12, 20],
  },
  f: {
    squat: [0.9, 1.25, 1.6],
    deadlift: [1.1, 1.5, 1.95],
    bench: [0.5, 0.75, 1.0],
    pullup: [1, 5, 12],
  },
};

/** Współczynnik wieku (mnożnik wyniku): 1,0 dla 20–39 lat. */
export function ageFactor(age: number | null | undefined): number {
  if (age == null || !Number.isFinite(age)) return 1;
  if (age < 16) return 1.15;
  if (age < 18) return 1.08;
  if (age < 20) return 1.03;
  if (age < 40) return 1;
  if (age < 45) return 1.03;
  if (age < 50) return 1.08;
  if (age < 55) return 1.14;
  if (age < 60) return 1.21;
  if (age < 65) return 1.3;
  if (age < 70) return 1.41;
  return 1.55;
}

/** Wiek w pełnych latach w dniu `today`. */
export function ageOn(dob: ISODate | undefined, today: ISODate): number | null {
  if (!dob || !/^\d{4}-\d{2}-\d{2}$/.test(dob)) return null;
  const [y, m, d] = dob.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  const a = ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
  return a >= 5 && a <= 110 ? a : null;
}

/** Które ćwiczenie liczy się do danego boju (wersje podstawowe ze sztangą). */
export function liftOf(name: string): Lift | null {
  const n = name.toLowerCase();
  if (/hantl|hantel|kettl|maszyn|smith|suwnic|gum[aą]|asyst|negatyw|australijsk|wiosł/.test(n)) return null;
  if (/podci[aą]g|pull[- ]?up|chin[- ]?up/.test(n)) return 'pullup';
  if (/bułgar|goblet|przedni|front|wykrok|split|jednon|pistol|hack|box|pauz|skrzyni/.test(n)) return null;
  if (/martwy ci[aą]g|deadlift/.test(n)) return /rumuń|rdl|prostych|jednon|trap|sztywn/.test(n) ? null : 'deadlift';
  if (/przysiad|back squat|^squat/.test(n)) return 'squat';
  if (/wyciskanie|bench/.test(n)) return /skos|incline|wąsk|nad głow|żołnierz|stoj|siedz|ohp|podłog/.test(n) ? null : /leż|bench/.test(n) ? 'bench' : null;
  return null;
}

export interface LiftScore {
  lift: Lift;
  /** Szacowany 1RM (kg) albo powtórzenia (podciąganie). */
  value: number;
  /** Wynik do porównania: × masa ciała (albo powtórzenia), po korekcie wieku. */
  score: number;
  level: StrengthLevel;
  /** Pozycja na pasku 0–1 (cała skala: 0 … próg najwyższego poziomu × 1,25). */
  bar: number;
  /** Do następnego poziomu: brakujące kg (albo powtórzenia), bez korekty wieku; null = najwyższy poziom. */
  toNext: number | null;
  /** Nazwa ćwiczenia, z którego wynik. */
  from: string;
}

export function levelFor(score: number, t: [number, number, number]): StrengthLevel {
  return score >= t[2] ? 3 : score >= t[1] ? 2 : score >= t[0] ? 1 : 0;
}

/** Wynik jednego boju. `value` — 1RM w kg (podciąganie: powtórzenia), `bw` — masa ciała. */
export function scoreLift(lift: Lift, value: number, bw: number | null, sex: Sex, age: number | null, from = ''): LiftScore | null {
  if (!(value > 0)) return null;
  const t = THRESHOLDS[sex][lift];
  const f = ageFactor(age);
  const reps = lift === 'pullup';
  if (!reps && !(bw && bw >= 30 && bw <= 300)) return null;
  const raw = reps ? value : value / bw!;
  const score = Math.round(raw * f * 100) / 100;
  const level = levelFor(score, t);
  const top = t[2] * 1.25;
  const bar = Math.max(0, Math.min(1, score / top));
  // brakująca wartość do progu następnego poziomu, w jednostkach ćwiczenia (kg albo powtórzenia)
  const toNext = level === 3 ? null : reps ? Math.max(1, Math.ceil(t[level] / f - raw)) : Math.max(0.5, Math.ceil(((t[level] / f) * bw! - value) * 2) / 2);
  return { lift, value: Math.round(value * 10) / 10, score, level, bar, toNext, from };
}

/** Pozycje progów na pasku (0–1) — do kresek między poziomami. */
export function thresholdMarks(sex: Sex, lift: Lift): number[] {
  const t = THRESHOLDS[sex][lift];
  return t.map((x) => x / (t[2] * 1.25));
}

/** Najlepszy wynik boju z ostatnich `months` miesięcy (e1RM z serii; podciąganie: max powtórzeń) i z testów 1RM. */
export function bestLift(sessions: TrainingSession[], tests: { name: string; date: string; value?: number | string }[], lift: Lift, today: ISODate, months = 6): { value: number; from: string } | null {
  const since = addDays(today, -Math.round(months * 30.5));
  let best: { value: number; from: string } | null = null;
  for (const s of sessions) {
    if (s.date < since || s.date > today) continue;
    for (const e of s.exercises) {
      if (liftOf(e.name) !== lift) continue;
      let v: number | null;
      if (lift === 'pullup') {
        const sets = (e.setsLog ?? []).filter((x) => !x.warmup && x.done !== false && !x.unit);
        const all = sets.length ? sets.map((x) => repsN(x.reps)) : [repsN(e.reps)];
        v = Math.max(0, ...all.map((x) => x || 0)) || null;
      } else v = exerciseE1(e);
      if (v != null && (!best || v > best.value)) best = { value: v, from: e.name };
    }
  }
  if (lift !== 'pullup') {
    const t = testedMax(tests.filter((x) => x.date >= since), LIFT_LABEL[lift]);
    if (t && (!best || t.value > best.value)) best = { value: t.value, from: `test 1RM` };
  }
  return best;
}

/** Ostatnia masa ciała z pomiarów (trenera i własnych). */
export function latestWeight(ms: { date: ISODate; weight?: number }[]): number | null {
  const w = ms.filter((m) => typeof m.weight === 'number' && m.weight >= 30 && m.weight <= 300).sort((a, b) => a.date.localeCompare(b.date)).at(-1);
  return w?.weight ?? null;
}

export interface StrengthProfile {
  sex: Sex;
  age: number | null;
  bw: number | null;
  lifts: LiftScore[];
  /** Boje, w których jest wynik, ale bez masy ciała nie da się go porównać (karta prosi o pomiar). */
  needBw: Lift[];
}

/** Karta „Twoja siła”: wszystkie boje z wynikiem (kolejność: przysiad, martwy ciąg, wyciskanie, podciąganie). */
export function strengthProfile(input: {
  sessions: TrainingSession[];
  tests: { name: string; date: string; value?: number | string }[];
  measurements: { date: ISODate; weight?: number }[];
  sex: Sex;
  dob?: ISODate;
  today: ISODate;
}): StrengthProfile {
  const age = ageOn(input.dob, input.today);
  const bw = latestWeight(input.measurements);
  const lifts: LiftScore[] = [];
  const needBw: Lift[] = [];
  for (const lift of ['squat', 'deadlift', 'bench', 'pullup'] as Lift[]) {
    const b = bestLift(input.sessions, input.tests, lift, input.today);
    const s = b && scoreLift(lift, b.value, bw, input.sex, age, b.from);
    if (s) lifts.push(s);
    else if (b && b.value > 0 && lift !== 'pullup' && !bw) needBw.push(lift);
  }
  return { sex: input.sex, age, bw, lifts, needBw };
}
