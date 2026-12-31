/**
 * Urlop podopiecznego a plan: trener wybiera, czy tygodnie przesuwają się o czas urlopu („pauza”), czy plan biegnie
 * dalej, i może dać krótki, lekki plan na wyjazd (treningi poza planem, bez wpływu na progresję). Czyste funkcje.
 */
import type { Absence, Appointment, ISODate, Plan, PlanExercise, PlanWorkout, TrainingSession } from '../domain';
import { uid } from '../format';
import { isVoid } from './absence';
import { addDays, daysBetween } from './dates';
import { planDates, planEnd, shiftPlanFrom } from './planShift';

export type VacationMode = 'pause' | 'run';
export type TravelKind = 'none' | 'hotel' | 'walk';

export interface PlanVacation {
  absenceId: string;
  from: ISODate;
  to: ISODate;
  mode: VacationMode;
  /** O ile dni przesunięto plan (pauza). */
  days: number;
  /** Lekki plan na wyjazd, jeśli trener go dodał. */
  travel?: TravelKind;
  /** Pierwszy trening planu po urlopie: dzień i nazwa tygodnia (do karty u podopiecznego). */
  resume?: { date: ISODate; week: string };
  at: string;
}

export const TRAVEL_KINDS: [TravelKind, string, string][] = [
  ['none', 'Bez sprzętu', 'całe ciało z masą własnego ciała'],
  ['hotel', 'Hotelowa siłownia', 'hantle i maszyny, lekko'],
  ['walk', 'Spacery i mobilność', 'marsz i rozciąganie'],
];

/** Od ilu dni nieobecności pytamy o plan (krótsze obsługuje zwykłe „Przesuń plan”). */
export const VACATION_MIN_DAYS = 3;
export const absenceDays = (a: Pick<Absence, 'from' | 'to'>) => daysBetween(a.from, a.to) + 1;

/** Nieobecność (trwająca albo zaplanowana), dla której trener nie podjął jeszcze decyzji o planie. */
export function vacationToDecide(absences: Absence[] | undefined, plan: Plan | null | undefined, today: ISODate): Absence | null {
  if (!plan || !plan.active || plan.extra) return null;
  const decided = new Set((plan.vacations ?? []).map((v) => `${v.absenceId}|${v.from}|${v.to}`));
  return (
    (absences ?? [])
      .filter((a) => !isVoid(a) && a.to >= today && absenceDays(a) >= VACATION_MIN_DAYS && !decided.has(`${a.id}|${a.from}|${a.to}`))
      .sort((a, b) => a.from.localeCompare(b.from))[0] ?? null
  );
}

/** Decyzja trenera dla nieobecności (ta sama nieobecność z tymi samymi datami). */
export const vacationDecision = (plan: Plan | null | undefined, a: Pick<Absence, 'id' | 'from' | 'to'>): PlanVacation | undefined =>
  (plan?.vacations ?? []).filter((v) => v.absenceId === a.id).sort((x, y) => y.at.localeCompare(x.at))[0];

/** O ile dni przesuwa się plan przy pauzie: pełne tygodnie obejmujące urlop. */
export const pauseDays = (a: Pick<Absence, 'from' | 'to'>) => Math.ceil(absenceDays(a) / 7) * 7;

export interface VacationOptions {
  /** Ile niewykonanych jednostek planu wypada na urlop. */
  hit: number;
  /** Tygodnie planu, których treningi wypadają na urlop (nazwy). */
  lostWeeks: string[];
  pause: { plan: Plan; days: number; resume?: { date: ISODate; week: string }; end?: ISODate };
  /** Oś: tygodnie planu po przesunięciu i urlop w swoim miejscu. */
  timeline: { label: string; date: ISODate; vacation?: boolean; current?: boolean }[];
}

const firstDates = (plan: Plan) => {
  const ds = planDates(plan);
  return plan.weeks.map((w, wi) => ({ wi, name: w.name || `Tydzień ${wi + 1}`, date: ds.filter((x) => x.wi === wi).map((x) => x.date).sort()[0] as ISODate | undefined }));
};

/** Pierwszy niewykonany trening planu po dniu `after`: data i nazwa tygodnia (od niego podopieczny zaczyna po powrocie). */
function firstAfter(plan: Plan, after: ISODate, done: Set<string | undefined>): { date: ISODate; week: string } | undefined {
  const x = planDates(plan)
    .filter((d) => d.date > after && !done.has(plan.weeks[d.wi].workouts[d.ki].id))
    .sort((m, n) => m.date.localeCompare(n.date))[0];
  return x ? { date: x.date, week: plan.weeks[x.wi].name || `Tydzień ${x.wi + 1}` } : undefined;
}

export function vacationOptions(plan: Plan, a: Pick<Absence, 'from' | 'to'>, sessions: TrainingSession[], today: ISODate): VacationOptions {
  const done = new Set(sessions.filter((s) => s.planId === plan.id && s.workoutId).map((s) => s.workoutId));
  const inRange = planDates(plan).filter((x) => x.date >= a.from && x.date <= a.to && !done.has(plan.weeks[x.wi].workouts[x.ki].id));
  const lostWeeks = [...new Set(inRange.map((x) => plan.weeks[x.wi].name || `Tydzień ${x.wi + 1}`))];
  const days = pauseDays(a);
  const shifted = shiftPlanFrom(plan, a.from, days, sessions);
  const weeks = firstDates(shifted).filter((w) => w.date);
  const timeline = [...weeks.map((w) => ({ label: `T${w.wi + 1}`, date: w.date!, current: w.date! <= today && today < addDays(w.date!, 7) })), { label: 'urlop', date: a.from, vacation: true }].sort((x, y) => x.date.localeCompare(y.date) || (x.label === 'urlop' ? -1 : 1));
  return { hit: inRange.length, lostWeeks, pause: { plan: shifted, days, resume: firstAfter(shifted, a.to, done), end: planEnd(shifted) }, timeline };
}

/** Plan po decyzji trenera: przy pauzie przesunięty, zawsze z zapisaną decyzją (zastępuje wcześniejszą dla tej nieobecności). */
export function applyVacation(plan: Plan, a: Pick<Absence, 'id' | 'from' | 'to'>, mode: VacationMode, sessions: TrainingSession[], today: ISODate, travel?: TravelKind, at = new Date().toISOString()): Plan {
  const o = vacationOptions(plan, a, sessions, today);
  const base = mode === 'pause' ? o.pause.plan : structuredClone(plan);
  const resume = mode === 'pause' ? o.pause.resume : firstAfter(plan, a.to, new Set(sessions.filter((x) => x.planId === plan.id && x.workoutId).map((x) => x.workoutId)));
  const v: PlanVacation = { absenceId: a.id, from: a.from, to: a.to, mode, days: mode === 'pause' ? o.pause.days : 0, ...(travel ? { travel } : {}), ...(resume ? { resume } : {}), at };
  return { ...base, updatedAt: at, vacations: [...(plan.vacations ?? []).filter((x) => x.absenceId !== a.id), v].slice(-12) };
}

const ex = (name: string, sets: number, reps: string, extra: Partial<PlanExercise> = {}): PlanExercise => ({ id: uid(), name, groups: [{ type: 'Robocze', sets: String(sets), reps, load: '', rpe: '', rest: '60' }], ...extra });

const TRAVEL: Record<TravelKind, { name: string; exercises: () => PlanExercise[] }[]> = {
  none: [
    { name: 'Całe ciało bez sprzętu', exercises: () => [ex('Przysiad z masą ciała', 3, '15'), ex('Pompki z kolan', 3, '10'), ex('Mostek biodrowy', 3, '15'), ex('Wykroki w miejscu', 3, '10', { perSide: true }), ex('Deska', 3, '30 s', { timed: true })] },
    { name: 'Nogi i brzuch bez sprzętu', exercises: () => [ex('Wykroki w tył', 3, '10', { perSide: true }), ex('Mostek biodrowy jednonóż', 3, '10', { perSide: true }), ex('Wspięcia na palce', 3, '15'), ex('Martwy robak', 3, '10', { perSide: true }), ex('Deska bokiem', 2, '20 s', { timed: true, perSide: true })] },
    { name: 'Góra i mobilność bez sprzętu', exercises: () => [ex('Pompki', 3, '8'), ex('Superman', 3, '12'), ex('Pompki odwrotne na krześle', 3, '10'), ex('Deska z dotknięciem barku', 3, '10', { perSide: true }), ex('Rozciąganie bioder i klatki', 2, '60 s', { timed: true })] },
  ],
  hotel: [
    { name: 'Hotelowa siłownia: całe ciało', exercises: () => [ex('Przysiad goblet z hantlą', 3, '12'), ex('Wyciskanie hantli leżąc', 3, '10'), ex('Wiosłowanie hantlą', 3, '10', { perSide: true }), ex('Martwy ciąg rumuński z hantlami', 3, '12'), ex('Deska', 3, '30 s', { timed: true })] },
    { name: 'Hotelowa siłownia: nogi', exercises: () => [ex('Wykroki z hantlami', 3, '10', { perSide: true }), ex('Wypychanie nóg na suwnicy', 3, '12'), ex('Uginanie nóg na maszynie', 3, '12'), ex('Wspięcia na palce z hantlami', 3, '15'), ex('Martwy robak', 3, '10', { perSide: true })] },
    { name: 'Hotelowa siłownia: góra', exercises: () => [ex('Wyciskanie hantli nad głowę', 3, '10'), ex('Ściąganie drążka do klatki', 3, '12'), ex('Rozpiętki z hantlami', 3, '12'), ex('Uginanie ramion z hantlami', 2, '12'), ex('Face pull', 3, '15')] },
  ],
  walk: [
    { name: 'Spacer i mobilność bioder', exercises: () => [ex('Szybki spacer', 1, '20', { cardio: true }), ex('Rozciąganie zginaczy bioder', 2, '45 s', { timed: true, perSide: true }), ex('Koci grzbiet', 2, '10'), ex('Skłony w rozkroku', 2, '10'), ex('Głęboki przysiad z przytrzymaniem', 2, '30 s', { timed: true })] },
    { name: 'Spacer i mobilność kręgosłupa', exercises: () => [ex('Szybki spacer', 1, '20', { cardio: true }), ex('Skręty tułowia w klęku', 2, '8', { perSide: true }), ex('Otwieranie klatki w leżeniu bokiem', 2, '8', { perSide: true }), ex('Pozycja dziecka', 2, '45 s', { timed: true }), ex('Krążenia ramion', 2, '10')] },
    { name: 'Dłuższy spacer', exercises: () => [ex('Szybki spacer', 1, '30', { cardio: true }), ex('Rozciąganie łydek', 2, '30 s', { timed: true, perSide: true }), ex('Rozciąganie tylnej taśmy', 2, '45 s', { timed: true }), ex('Mostek biodrowy', 2, '15'), ex('Oddychanie przeponą', 1, '2 min', { timed: true })] },
  ],
};

/** Trzy lekkie treningi na wyjazd, rozłożone równo w czasie urlopu (od drugiego dnia, nie wcześniej niż dziś). */
export function travelWorkouts(kind: TravelKind, a: Pick<Absence, 'id' | 'from' | 'to'>, today: ISODate): PlanWorkout[] {
  const start = a.from < today ? today : a.from;
  const len = Math.max(1, daysBetween(start, a.to) + 1);
  const step = len / 3;
  return TRAVEL[kind].map((t, i) => ({ id: uid(), name: t.name, date: addDays(start, Math.min(len - 1, Math.floor(step * i + step / 2))), assignedAt: today, travel: a.id, exercises: t.exercises() }));
}

const dLong = (d: ISODate) => new Date(`${d}T12:00:00`).toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' });
const dShort = (d: ISODate) => new Date(`${d}T12:00:00`).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' });

/** Zakres urlopu słownie: „18–24 stycznia”, „28 stycznia – 3 lutego”. */
export function rangeText(a: Pick<Absence, 'from' | 'to'>): string {
  if (a.from === a.to) return dShort(a.from);
  return a.from.slice(0, 7) === a.to.slice(0, 7) ? `${Number(a.from.slice(8, 10))}–${dShort(a.to)}` : `${dShort(a.from)} – ${dShort(a.to)}`;
}

/** Wiadomość do podopiecznego po decyzji trenera. */
export function vacationMessage(v: PlanVacation): string {
  const base =
    v.mode === 'pause'
      ? `Plan jest wstrzymany na czas Twojej nieobecności (${rangeText(v)}). Nic Ci nie przepada${v.resume ? `: po powrocie zaczynasz ${v.resume.week.toLowerCase()} ${whenText(v.resume.date)}` : ''}.`
      : `W czasie Twojej nieobecności (${rangeText(v)}) plan biegnie dalej${v.resume ? `. Po powrocie zaczynasz ${v.resume.week.toLowerCase()} ${whenText(v.resume.date)}` : ''}.`;
  return v.travel ? `${base} Na wyjazd masz trzy lekkie treningi dla chętnych, znajdziesz je na ekranie Dziś.` : base;
}

const whenText = (d: ISODate) => {
  const t = dLong(d);
  const day = t.split(',')[0];
  const prep = day === 'wtorek' ? 'we' : 'w';
  const acc: Record<string, string> = { 'środa': 'środę', 'sobota': 'sobotę', 'niedziela': 'niedzielę' };
  return `${prep} ${acc[day] ?? day}${t.slice(day.length).replace(',', '')}`;
};

/** Karta u podopiecznego w czasie urlopu: decyzja trenera słownie. */
export function vacationCardText(v: PlanVacation | undefined): { title: string; text: string } | null {
  if (!v) return null;
  if (v.mode === 'pause') return { title: `Plan wstrzymany do ${dShort(v.to)}`, text: `Nic Ci nie przepada.${v.resume ? ` Po powrocie zaczynasz ${v.resume.week.toLowerCase()} ${whenText(v.resume.date)}.` : ''}` };
  return { title: 'Plan biegnie dalej', text: v.resume ? `Po powrocie zaczynasz ${v.resume.week.toLowerCase()} ${whenText(v.resume.date)}.` : 'Po powrocie wracasz do planu.' };
}

/** Treningi na wyjazd dla nieobecności (z listy „poza planem”), po dacie; `done` — już zrobione. */
export function travelFor(extra: Plan | undefined, absenceId: string, sessions: TrainingSession[]): { workout: PlanWorkout; done: boolean; no: number; total: number }[] {
  const list = (extra?.weeks ?? []).flatMap((w) => w.workouts).filter((k) => k.travel === absenceId).sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
  return list.map((workout, i) => ({ workout, done: sessions.some((s) => s.planId === extra!.id && s.workoutId === workout.id), no: i + 1, total: list.length }));
}

/** Wizyty odwołane w czasie nieobecności. */
export const cancelledIn = (appts: Appointment[], clientId: string, a: Pick<Absence, 'from' | 'to'>) => appts.filter((x) => x.clientId === clientId && x.status === 'cancel' && x.date >= a.from && x.date <= a.to).length;
