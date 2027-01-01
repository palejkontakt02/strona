/**
 * 200. Powrót po chorobie w trzech krokach: lekki (połowa serii), średni (o serię mniej, lżej), zwykły (według planu).
 * Startuje po nieobecności „choroba”. Przed drugim i trzecim treningiem trzy pytania; jedno „tak” cofa o krok.
 * Treść pytań i próg są z zatwierdzonej makiety, aplikacja nic nie rozpoznaje i nie doradza ponad to.
 * Odpowiedzi nie są zapisywane, zostaje tylko krok. Czyste funkcje, testy w illnessReturn.test.ts.
 */
import type { Absence, Client, ISODate, TrainingSession } from '../domain';
import { activeAbsence, validAbsences } from './absence';
import { prefOf, type IllnessPref } from './athletePrefs';
import { reducedLoad } from './comeback';
import { addDays, daysBetween } from './dates';
import { num } from './parse';
import { loadPerOf, type Run } from './run';

export type IllnessStep = 1 | 2 | 3;
export const STEPS: { step: IllnessStep; name: string; text: string }[] = [
  { step: 1, name: 'Lekki', text: 'połowa serii' },
  { step: 2, name: 'Średni', text: 'o serię mniej, lżej' },
  { step: 3, name: 'Zwykły', text: 'według planu' },
];
export const QUESTIONS = ['Gorączka', 'Mokry kaszel', 'Łatwa zadyszka'] as const;
export const WARNING = 'Ból w klatce, kołatanie serca albo omdlenie: nie ćwicz i idź do lekarza. Gdy to trwa, dzwoń 112.';
/** Po tylu dniach od końca choroby bez dokończenia kroków wraca zwykły plan. */
export const EXPIRES = 30;
/** „Lżej” w średnim kroku: ta sama obniżka co przy powrocie po przerwie (lib/comeback.ts). */
export const MEDIUM_PCT = 15;

export interface IllnessReturn {
  absence: Absence;
  /** Ile dni trwała przerwa. */
  days: number;
  step: IllnessStep;
  /** Przed tym treningiem trzeba odpowiedzieć na pytania. */
  ask: boolean;
  /** Trening z dziś już zapisany: następny krok dopiero kolejnego dnia. */
  trainedToday: boolean;
}

/** Ostatnia zakończona choroba, po której nie minęło EXPIRES dni (i nie trwa inna nieobecność). */
export function lastIllness(list: Absence[] | undefined, today: ISODate): Absence | null {
  if (activeAbsence(list, today)) return null;
  return (
    validAbsences(list)
      .filter((a) => a.reason === 'choroba' && a.to < today && daysBetween(a.to, today) <= EXPIRES)
      .sort((a, b) => b.to.localeCompare(a.to))[0] ?? null
  );
}

/** Stan powrotu na dziś; null, gdy nie ma po czym wracać albo trzy kroki są za nami. */
export function illnessReturn(client: Pick<Client, 'absences' | 'prefs'>, sessions: Pick<TrainingSession, 'date'>[], today: ISODate): IllnessReturn | null {
  const absence = lastIllness(client.absences, today);
  if (!absence) return null;
  const saved = prefOf(client, 'illness');
  const st = saved?.absence === absence.id ? saved : null;
  if (st?.done) return null;
  const from = st ? st.at : addDays(absence.to, 1);
  const step = st?.step ?? 1;
  const dates = [...new Set(sessions.map((s) => s.date).filter((d) => d >= from && d <= today))].sort();
  const trainedToday = dates.includes(today);
  const days = daysBetween(absence.from, absence.to) + 1;
  // jeden trening po ustaleniu kroku = krok zaliczony
  if (!dates.length) return { absence, days, step, ask: step > 1 && st?.at !== today, trainedToday };
  if (step === 3) return null;
  return { absence, days, step: (step + 1) as IllnessStep, ask: true, trainedToday };
}

/** Krok po odpowiedziach: każde „tak” (jedno wystarczy) cofa o jeden. */
export const stepAfter = (step: IllnessStep, answers: boolean[]): IllnessStep => (answers.some(Boolean) ? (Math.max(1, step - 1) as IllnessStep) : step);
export const illnessPref = (r: IllnessReturn, step: IllnessStep, today: ISODate): IllnessPref => ({ id: 'illness', absence: r.absence.id, step, at: today });

/** Dzień następnych kroków: dziś i co drugi dzień, chyba że plan ma własne daty. */
export function stepDates(today: ISODate, step: IllnessStep, planned: ISODate[]): (ISODate | null)[] {
  const next = [...new Set(planned.filter((d) => d > today))].sort();
  return STEPS.map((s) => {
    if (s.step < step) return null;
    const n = s.step - step;
    if (!n) return today;
    return next[n - 1] ?? addDays(next[next.length - 1] ?? today, 2 * (n - next.length));
  });
}

/**
 * Trening dopasowany do kroku. Lekki: połowa serii roboczych w każdym ćwiczeniu (co najmniej jedna). Średni: o jedną
 * serię mniej (co najmniej jedna zostaje) i ciężary o 15% niższe. Zwykły: bez zmian. Zaliczonych serii nie rusza.
 */
export function applyIllness(run: Run, step: IllnessStep): Run {
  if (step === 3) return run;
  const next = structuredClone(run);
  for (const e of next.ex) {
    const work = e.sets.map((s, i) => ({ s, i })).filter((x) => !x.s.warmup);
    const keep = Math.max(1, step === 1 ? Math.ceil(work.length / 2) : work.length - 1);
    const drop = new Set(work.slice(keep).filter((x) => !x.s.done).map((x) => x.i));
    e.sets = e.sets.filter((_, i) => !drop.has(i));
    if (step !== 2 || e.cardio) continue;
    const db = loadPerOf(e) != null;
    for (const s of e.sets) {
      const kg = num(s.load);
      if (s.done || s.edited || kg == null || kg <= 0) continue;
      s.load = String(reducedLoad(kg, MEDIUM_PCT, db));
    }
  }
  return next;
}
/** „Zwykły trening”: przywraca serie i ciężary z planu, a to, co już zrobione albo wpisane ręcznie, zostaje. */
export function restoreIllness(run: Run, orig: Run['ex']): Run {
  return { ...run, ex: run.ex.map((e, k) => (orig[k]?.name === e.name ? { ...e, sets: orig[k].sets.map((o, i) => (e.sets[i]?.done || e.sets[i]?.edited ? e.sets[i] : o)) } : e)) };
}
/** Krok dla treningu zaczynanego teraz; bez odpowiedzi na pytania zostaje krok niżej. Null: zwykły trening. */
export function runStep(client: Pick<Client, 'absences' | 'prefs'>, sessions: Pick<TrainingSession, 'date'>[], today: ISODate): 1 | 2 | null {
  const r = illnessReturn(client, sessions, today);
  if (!r || r.trainedToday) return null;
  const step = r.ask ? Math.max(1, r.step - 1) : r.step;
  return step === 3 ? null : (step as 1 | 2);
}
export const illnessText = (step: IllnessStep) => (step === 1 ? 'Powrót po chorobie, lekki trening: połowa serii' : 'Powrót po chorobie, średni trening: o serię mniej i lżej');
