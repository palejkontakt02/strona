/**
 * Cel z datą, paskiem i prognozą (ustawia trener na karcie osoby → Monitoring, podopieczny widzi w Postępach → Moje cele).
 * Cel ma liczbę, więc z dotychczasowego tempa liczymy, czy zdąży. Zapis: `client.goals[]` (zwykły zapis trenera).
 * Czyste funkcje, testy w goals.test.ts.
 */
import type { ISODate, Measurement, TrainingSession } from '../domain';
import { addDays, daysBetween, weekStart } from './dates';
import { weekly } from './load';
import { weightTrend } from './progress';
import { fieldChange, kgPl, levelAt, liftDays, signedPl, type Pt } from './progressBase';
import { runTotals } from './running';

export const GOAL_KINDS = [
  ['weight', 'masa ciała'],
  ['lift', 'ciężar w ćwiczeniu'],
  ['girth', 'obwód'],
  ['runKm', 'bieg'],
  ['attendance', 'frekwencja'],
] as const;
export type GoalKind = (typeof GOAL_KINDS)[number][0];

export const GIRTHS = [
  ['waist', 'Talia'],
  ['hips', 'Biodra'],
  ['chest', 'Klatka'],
  ['arm', 'Ramię'],
  ['thigh', 'Udo'],
] as const;
export type GirthField = (typeof GIRTHS)[number][0];
export const girthLabel = (f: GirthField): string => GIRTHS.find((g) => g[0] === f)![1];

export interface DatedGoal {
  id: string;
  kind: GoalKind;
  /** `lift`: nazwa ćwiczenia. */
  exName?: string;
  /** `girth`: który obwód. */
  field?: GirthField;
  /** Wartość w dniu ustawienia celu i ten dzień. */
  start: number;
  startDate: ISODate;
  target: number;
  /** Termin. */
  due: ISODate;
  /** Trener wyłączył prognozę u podopiecznego (wrażliwe cele): zostaje sam pasek. */
  hideForecast?: boolean;
  /** Kiedy ustawiony (ISO). */
  at: string;
}

export const goalUnit = (g: Pick<DatedGoal, 'kind'>): string => ({ weight: 'kg', lift: 'kg', girth: 'cm', runKm: 'km', attendance: '' })[g.kind];

export interface GoalData {
  sessions: TrainingSession[];
  measurements: Measurement[];
}

/** Wartości w czasie dla celu (od najstarszej): masa jako średnia 7 dni, ciężar jako najcięższa seria dnia, tygodnie biegu i treningów. */
export function goalSeries(g: DatedGoal, d: GoalData, today: ISODate): Pt[] {
  switch (g.kind) {
    case 'weight':
      return weightTrend(d.measurements).avg;
    case 'girth': {
      const f = g.field ?? 'waist';
      return d.measurements.filter((m) => m[f] != null && /^\d{4}-\d{2}-\d{2}$/.test(m.date)).map((m) => ({ x: m.date, y: m[f]! })).sort((a, b) => a.x.localeCompare(b.x));
    }
    case 'lift':
      return liftDays(d.sessions, g.exName ?? '').map((x) => ({ x: x.date, y: x.load }));
    case 'runKm':
    case 'attendance': {
      // pełne tygodnie od ustawienia celu (bieżący jeszcze trwa)
      const n = Math.max(4, Math.min(52, Math.ceil(daysBetween(g.startDate, today) / 7) + 4));
      const fn = g.kind === 'runKm' ? (s: TrainingSession) => runTotals(s, true)?.km ?? 0 : () => 1;
      return weekly(d.sessions, fn, n + 1, today).slice(0, -1);
    }
  }
}

/** Wartość „dziś”: ostatni pomiar; ciężar = najcięższa seria z 4 tygodni; bieg i frekwencja = średnia z 4 pełnych tygodni. */
export function goalCurrent(g: DatedGoal, d: GoalData, today: ISODate): number | null {
  const s = goalSeries(g, d, today).filter((p) => p.x <= today);
  if (g.kind === 'lift') {
    const l = levelAt(liftDays(d.sessions, g.exName ?? ''), today);
    return l ? l.load : s.length ? Math.max(...s.map((p) => p.y)) : null;
  }
  if (g.kind === 'runKm' || g.kind === 'attendance') {
    const last = s.slice(-4);
    return last.length ? Math.round((last.reduce((a, p) => a + p.y, 0) / last.length) * 10) / 10 : null;
  }
  return s.length ? s[s.length - 1].y : null;
}

export type GoalState = 'done' | 'onTrack' | 'late' | 'stalled' | 'nodata';

export interface GoalProgress {
  goal: DatedGoal;
  current: number | null;
  /** 0–1: ile drogi od startu do celu. */
  frac: number;
  /** Zmiana od startu (w jednostce celu, ze znakiem). */
  moved: number;
  /** Cała droga (cel − start). */
  total: number;
  state: GoalState;
  /** Tempo na tydzień (ze znakiem), null gdy za mało danych. */
  pace: number | null;
  /** Tempo potrzebne, żeby zdążyć (ze znakiem). */
  needPace: number | null;
  forecast: ISODate | null;
  /** Tygodnie zapasu (+) albo spóźnienia (−) względem terminu. */
  slackWeeks: number | null;
}

/** Tempo na tydzień: z ostatnich 8 tygodni, a gdy tam brak dwóch punktów, od ustawienia celu. */
function paceOf(g: DatedGoal, series: Pt[], current: number, today: ISODate): number | null {
  if (g.kind === 'runKm' || g.kind === 'attendance' || g.kind === 'lift') {
    const w = daysBetween(g.startDate, today) / 7;
    return w >= 2 ? (current - g.start) / w : null;
  }
  const recent = fieldChange(series, addDays(today, -56) < g.startDate ? g.startDate : addDays(today, -56), today);
  if (recent && daysBetween(recent.startDate, recent.endDate) >= 14) return (recent.delta / daysBetween(recent.startDate, recent.endDate)) * 7;
  const w = daysBetween(g.startDate, today) / 7;
  return w >= 2 ? (current - g.start) / w : null;
}

export function goalProgress(g: DatedGoal, d: GoalData, today: ISODate): GoalProgress {
  const total = g.target - g.start;
  const current = goalCurrent(g, d, today);
  const base: GoalProgress = { goal: g, current, frac: 0, moved: 0, total, state: 'nodata', pace: null, needPace: null, forecast: null, slackWeeks: null };
  if (current == null || total === 0) return base;
  const moved = Math.round((current - g.start) * 100) / 100;
  const frac = Math.max(0, Math.min(1, moved / total));
  const left = g.target - current;
  if (frac >= 1 || left === 0 || Math.sign(left) !== Math.sign(total)) return { ...base, moved, frac: 1, state: 'done' };
  const weeksToDue = daysBetween(today, g.due) / 7;
  const needPace = weeksToDue > 0 ? left / weeksToDue : null;
  const pace = paceOf(g, goalSeries(g, d, today), current, today);
  if (pace == null) return { ...base, moved, frac, needPace };
  // tempo w złą stronę albo bliskie zera: prognozy nie ma
  if (Math.sign(pace) !== Math.sign(total) || Math.abs(pace) < Math.abs(total) / 520) return { ...base, moved, frac, pace, needPace, state: 'stalled' };
  const weeks = left / pace;
  const forecast = addDays(today, Math.round(weeks * 7));
  const slackWeeks = Math.round(daysBetween(forecast, g.due) / 7);
  return { ...base, moved, frac, pace, needPace, forecast, slackWeeks, state: forecast <= g.due ? 'onTrack' : 'late' };
}

const dLong = (iso: ISODate, withYear = false) => new Date(`${iso}T12:00:00`).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', ...(withYear ? { year: 'numeric' } : {}) });
const fmt = (v: number) => kgPl(Math.round(v * 10) / 10);
const weeksWord = (n: number) => `${n} ${n === 1 ? 'tydzień' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'tygodnie' : 'tygodni'}`;

/** „Minus 5 kg do 1 czerwca”, „Przysiad 110 kg do 31 stycznia”, „Talia 85 cm do 1 maja”. */
export function goalTitle(g: DatedGoal): string {
  const due = `do ${dLong(g.due)}`;
  switch (g.kind) {
    case 'weight':
      return `${g.target < g.start ? 'Minus' : 'Plus'} ${fmt(Math.abs(g.target - g.start))} kg ${due}`;
    case 'lift':
      return `${g.exName ?? 'Ćwiczenie'} ${fmt(g.target)} kg ${due}`;
    case 'girth':
      return `${girthLabel(g.field ?? 'waist')} ${fmt(g.target)} cm ${due}`;
    case 'runKm':
      return `${fmt(g.target)} km biegu w tygodniu ${due}`;
    case 'attendance':
      return `${fmt(g.target)} treningi w tygodniu ${due}`;
  }
}

export const goalKindLabel = (g: DatedGoal): string =>
  g.kind === 'lift' ? 'siła' : g.kind === 'girth' ? girthLabel(g.field ?? 'waist').toLowerCase() : g.kind === 'runKm' ? 'bieg' : g.kind === 'attendance' ? 'regularność' : 'masa ciała';

export const GOAL_STATE_LABEL: Record<GoalState, string> = { done: 'osiągnięty', onTrack: 'zdążysz', late: 'może zabraknąć', stalled: 'na razie stoi', nodata: 'zbieram dane' };

/** Wartość z jednostką: „81,6 kg”, „3” (frekwencja bez jednostki). */
export function goalValue(g: DatedGoal, v: number | null): string {
  if (v == null) return 'brak';
  const u = goalUnit(g);
  return u ? `${fmt(v)} ${u}` : fmt(v);
}

/** Zdanie pod paskiem (podopieczny). `*…*` = pogrubienie. */
export function goalForecastText(p: GoalProgress, today: ISODate): string {
  const g = p.goal;
  const u = goalUnit(g);
  const per = (v: number) => `${fmt(Math.abs(v))}${u ? ` ${u}` : ''} na tydzień`;
  switch (p.state) {
    case 'done':
      return '*Cel osiągnięty.* Ustalcie z trenerem następny.';
    case 'nodata':
      return p.current == null ? 'Prognoza pojawi się po pierwszych wpisach.' : 'Prognoza pojawi się po dwóch tygodniach wpisów.';
    case 'stalled':
      return g.due < today ? 'Termin minął, a do celu jeszcze kawałek. Porozmawiaj z trenerem o nowej dacie.' : 'Na razie bez ruchu w stronę celu. To jeszcze nic złego, trener to widzi.';
    case 'onTrack': {
      const verb = g.kind === 'weight' ? (g.target < g.start ? 'Chudniesz' : 'Przybierasz') : 'Idziesz';
      const slack = p.slackWeeks! >= 1 ? `, to ${weeksWord(p.slackWeeks!)} zapasu` : '';
      return `*Prognoza: ok. ${dLong(p.forecast!)}.* ${verb} średnio ${per(p.pace!)}${slack}.`;
    }
    case 'late': {
      const lateW = Math.max(1, -p.slackWeeks!);
      return `*Prognoza: ok. ${dLong(p.forecast!)},* ${weeksWord(lateW)} po terminie. Porozmawiaj z trenerem o przesunięciu daty.`;
    }
  }
}

/** Ocena przy ustawianiu celu (trener): „Realne. Potrzeba 0,1 kg na tydzień, Kacper traci teraz 0,2 kg.” */
export function goalFeasibility(p: GoalProgress, firstName: string): { ok: boolean | null; text: string } {
  const g = p.goal;
  const u = goalUnit(g);
  const v = (x: number) => `${fmt(Math.abs(x))}${u ? ` ${u}` : ''}`;
  if (p.current == null) return { ok: null, text: 'Brak danych, od których można liczyć. Dodaj pierwszy pomiar albo trening.' };
  if (p.state === 'done') return { ok: true, text: 'Ten cel jest już osiągnięty. Ustaw dalszy.' };
  if (p.needPace == null) return { ok: false, text: 'Termin musi być w przyszłości.' };
  const need = `Potrzeba ${v(p.needPace)} na tydzień`;
  if (p.pace == null) return { ok: null, text: `${need}. Obecne tempo poznamy po dwóch tygodniach wpisów.` };
  const dirOk = Math.sign(p.pace) === Math.sign(p.total) && Math.abs(p.pace) > 0;
  const now = g.kind === 'weight' ? (p.pace < 0 ? `traci teraz ${v(p.pace)}` : `przybiera teraz ${v(p.pace)}`) : `idzie teraz ${signedPl(Math.round(p.pace * 10) / 10)}${u ? ` ${u}` : ''}`;
  if (!dirOk) return { ok: false, text: `${need}, a ${firstName} ${now} na tydzień. Na dziś to się nie spina.` };
  const ok = Math.abs(p.pace) >= Math.abs(p.needPace) * 0.9;
  return { ok, text: `${ok ? 'Realne.' : 'Ambitne.'} ${need}, ${firstName} ${now}.` };
}

/* ---------- kierunek zmian ciała (do ocen „idzie w stronę celu”) ---------- */

export type BodyDir = 'down' | 'up' | null;

/** Kierunek masy: z celu z datą (masa), a bez niego ze słów w celu z profilu („redukcja”, „masa”). */
export function bodyDirection(goals: DatedGoal[] | undefined, goalText?: string): BodyDir {
  const g = [...(goals ?? [])].filter((x) => x.kind === 'weight').sort((a, b) => b.at.localeCompare(a.at))[0];
  if (g && g.target !== g.start) return g.target < g.start ? 'down' : 'up';
  const t = (goalText ?? '').toLocaleLowerCase('pl');
  if (/reduk|schud|odchudz|zrzuc|zrzuć|spal|minus|mniej kg|wysmukl/.test(t)) return 'down';
  if (/mas[aęy]\b|na masę|przyty|przybra|zbudow|hipertrof|mięśni/.test(t)) return 'up';
  return null;
}

/** Cel dla pomiaru (masa albo obwód): najnowszy, do linii celu na wykresie i „do celu 2,4 kg”. */
export function targetFor(goals: DatedGoal[] | undefined, field: 'weight' | GirthField): number | null {
  const g = [...(goals ?? [])].filter((x) => (field === 'weight' ? x.kind === 'weight' : x.kind === 'girth' && (x.field ?? 'waist') === field)).sort((a, b) => b.at.localeCompare(a.at))[0];
  return g ? g.target : null;
}

/** Poniedziałek tygodnia celu (do testów i opisów). */
export const goalWeek = (g: DatedGoal) => weekStart(g.startDate);
