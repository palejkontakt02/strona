/**
 * „Sprawdź przed wysłaniem”: serie robocze na tydzień na partię (mapowanie ćwiczeń jak w postępach,
 * progressMuscles.ts) i uwagi do planu: partia bez serii, skok objętości > 25% względem poprzedniego
 * tygodnia / bloku, ciężkie nogi dzień po dniu. Tylko informuje, niczego nie blokuje. Testy w planCheck.test.ts.
 */
import type { Plan, PlanExercise, PlanWeek, PlanWorkout } from '../domain';
import { daysBetween, weekStart } from './dates';
import { MUSCLE_LABEL, MUSCLES, musclesOf, type Muscle } from './progressMuscles';
import { cardioByName } from './run';
import { WEEKDAYS } from './plan';

/** Duże partie: brak serii to zwykle przeoczenie (małe partie pracują w ćwiczeniach złożonych). */
export const MAJOR: Muscle[] = ['klatka', 'plecy', 'barki', 'czworoglowe', 'dwuglowe', 'posladki'];
const LEGS: Muscle[] = ['czworoglowe', 'dwuglowe', 'posladki'];
/** Skok objętości, od którego ostrzegamy. */
export const JUMP = 0.25;
/** Ciężki trening nóg: tyle serii roboczych ćwiczeń na nogi (główna partia). */
export const HEAVY_LEGS = 6;

const LABEL: Record<Muscle, string> = { ...MUSCLE_LABEL, dwuglowe: 'Tył uda (dwugłowe)', czworoglowe: 'Przód uda (czworogłowe)' };
export const checkLabel = (m: Muscle) => LABEL[m];

/** Serie robocze ćwiczenia z planu (bez rozgrzewki, schłodzenia i przerw); bieg / cardio — 0. */
export function exerciseWorkSets(e: PlanExercise): number {
  if (!e.name.trim() || (e.cardio ?? cardioByName(e.name))) return 0;
  return e.groups.filter((g) => g.type !== 'Rozgrzewka' && g.type !== 'Schłodzenie' && g.type !== 'Przerwa').reduce((a, g) => a + Math.max(1, parseInt(g.sets || '1', 10) || 1), 0);
}

const zero = () => Object.fromEntries(MUSCLES.map((m) => [m, 0])) as Record<Muscle, number>;

export interface WeekVolume {
  index: number;
  name: string;
  /** Lżejszy tydzień / deload — nie jest punktem odniesienia dla skoku objętości. */
  lighter: boolean;
  /** Serie na partię: główne × 1, pomocnicze × ½. */
  sets: Record<Muscle, number>;
  /** Tylko serie, w których partia jest główna (do „0 serii”). */
  direct: Record<Muscle, number>;
  /** Wszystkie serie robocze tygodnia (ćwiczenia siłowe). */
  total: number;
}

export const isLighterWeek = (w: Pick<PlanWeek, 'name' | 'lighter' | 'workouts'>) => !!w.lighter || /deload|rozładow|lżejszy/i.test(w.name) || w.workouts.some((k) => /deload/i.test(k.name));

export function weekVolume(w: PlanWeek, index: number): WeekVolume {
  const sets = zero();
  const direct = zero();
  let total = 0;
  for (const k of w.workouts)
    for (const e of k.exercises) {
      const n = exerciseWorkSets(e);
      if (!n) continue;
      total += n;
      const { primary, secondary } = musclesOf(e.name);
      for (const m of primary) (sets[m] += n), (direct[m] += n);
      for (const m of secondary) sets[m] += n / 2;
    }
  return { index, name: w.name, lighter: isLighterWeek(w), sets, direct, total };
}

/** Serie robocze ćwiczeń na nogi w jednostce (każde ćwiczenie liczone raz). */
export function legSets(k: PlanWorkout): number {
  return k.exercises.reduce((a, e) => (musclesOf(e.name).primary.some((m) => LEGS.includes(m)) ? a + exerciseWorkSets(e) : a), 0);
}

export interface PlanIssue {
  kind: 'zero' | 'jump' | 'legs';
  text: string;
}

export interface PlanCheck {
  weeks: WeekVolume[];
  issues: PlanIssue[];
  /** Plan bez ćwiczeń siłowych (np. sam bieg) — nie ma czego liczyć. */
  empty: boolean;
}

const pct = (a: number, b: number) => Math.round(((b - a) / a) * 100);
const fmtS = (v: number) => String(Math.round(v * 10) / 10).replace('.', ',');
const weekList = (names: string[]) => (names.length > 3 ? `${names.slice(0, 3).join(', ')} i ${names.length - 3} więcej` : names.join(', '));

/** Skok objętości z tygodnia `a` do `b`: łącznie i na partię (przy co najmniej 4 seriach wcześniej i +3 serie). */
function jumpIssues(a: WeekVolume, b: WeekVolume, where: string): PlanIssue[] {
  const out: PlanIssue[] = [];
  if (a.total > 0 && b.total > a.total * (1 + JUMP)) out.push({ kind: 'jump', text: `${where}: serii łącznie ${a.total} → ${b.total} (+${pct(a.total, b.total)}%). Bezpieczniej do 25% na raz.` });
  const parts = MUSCLES.filter((m) => a.sets[m] >= 4 && b.sets[m] - a.sets[m] >= 3 && b.sets[m] > a.sets[m] * (1 + JUMP));
  if (parts.length) out.push({ kind: 'jump', text: `${where}: więcej serii na ${parts.map((m) => `${checkLabel(m).toLowerCase()} ${fmtS(a.sets[m])} → ${fmtS(b.sets[m])}`).join(', ')}.` });
  return out;
}

/** Dzień jednostki liczony od poniedziałku tygodnia startu planu (data albo dzień tygodnia); bez obu — null. */
function dayNo(plan: Plan, wi: number, k: PlanWorkout): number | null {
  if (k.date && plan.startDate) return daysBetween(weekStart(plan.startDate), k.date);
  if (k.day) return wi * 7 + (k.day - 1);
  return null;
}

/**
 * Uwagi do planu. `prev` — poprzedni blok tej osoby (porównanie jego ostatniego zwykłego tygodnia z pierwszym tego planu).
 */
export function checkPlan(plan: Plan, prev?: Plan | null): PlanCheck {
  const weeks = plan.weeks.map(weekVolume);
  const issues: PlanIssue[] = [];
  const real = weeks.filter((w) => w.total > 0);
  if (!real.length) return { weeks, issues, empty: true };

  // 1) duża partia bez serii roboczych (licząc tylko ćwiczenia, w których jest główna)
  const normal = real.filter((w) => !w.lighter);
  const base = normal.length ? normal : real;
  for (const m of MAJOR) {
    const miss = base.filter((w) => w.direct[m] === 0);
    if (!miss.length) continue;
    const when = miss.length === base.length ? (base.length === 1 ? 'w tygodniu' : 'w każdym tygodniu') : `(${weekList(miss.map((w) => w.name))})`;
    // pracuje tylko pomocniczo (np. tył uda w przysiadzie) — nadal brak ćwiczenia, w którym jest główna
    const side = miss.some((w) => w.sets[m] > 0);
    issues.push({ kind: 'zero', text: side ? `${checkLabel(m)}: 0 serii z ćwiczeniem na tę partię ${when}, pracuje tylko pomocniczo.` : `${checkLabel(m)}: 0 serii roboczych ${when}.` });
  }

  // 2) skok objętości: tydzień do ostatniego zwykłego tygodnia przed nim (lżejszy tydzień pomijamy jako punkt odniesienia)
  let ref: WeekVolume | null = null;
  if (prev) {
    const pw = prev.weeks.map(weekVolume).filter((w) => w.total > 0 && !w.lighter);
    const first = base[0];
    if (pw.length && first) issues.push(...jumpIssues(pw[pw.length - 1], first, `${first.name} względem poprzedniego bloku`));
  }
  for (const w of weeks) {
    if (!w.total) continue;
    if (ref && !w.lighter) issues.push(...jumpIssues(ref, w, `${w.name} względem ${ref.name.toLowerCase().startsWith('tydzień') ? `tyg. ${ref.name.replace(/^tydzień\s*/i, '')}` : ref.name}`));
    if (!w.lighter) ref = w;
  }

  // 3) ciężkie nogi dzień po dniu (gdy dni są znane)
  const heavy: { no: number; name: string; week: string; day: string }[] = [];
  plan.weeks.forEach((w, wi) =>
    w.workouts.forEach((k) => {
      const no = dayNo(plan, wi, k);
      if (no == null || legSets(k) < HEAVY_LEGS) return;
      heavy.push({ no, name: k.name, week: w.name, day: WEEKDAYS[((no % 7) + 7) % 7] });
    }),
  );
  heavy.sort((a, b) => a.no - b.no);
  const pairs = new Map<string, string[]>();
  for (let i = 1; i < heavy.length; i++) {
    const a = heavy[i - 1];
    const b = heavy[i];
    if (b.no - a.no > 1) continue;
    const key = `${a.name} (${a.day}) i ${b.name} (${b.day})`;
    pairs.set(key, [...(pairs.get(key) ?? []), b.week]);
  }
  for (const [key, ws] of pairs) issues.push({ kind: 'legs', text: `${key}: ciężkie nogi bez dnia przerwy${plan.weeks.length > 1 ? ` (${weekList([...new Set(ws)])})` : ''}.` });

  return { weeks, issues, empty: false };
}

/** Poprzedni blok tej osoby: najpóźniej zaczynający się plan przed tym (bez dodatkowych, równoległych i szablonów). */
export function previousBlock(plan: Plan, plans: Plan[]): Plan | null {
  const start = plan.startDate ?? '';
  return (
    plans
      .filter((p) => p.id !== plan.id && p.clientId === plan.clientId && !p.extra && !p.parallel && !p.template && (p.startDate ?? '') < start)
      .sort((a, b) => (b.startDate ?? '').localeCompare(a.startDate ?? ''))[0] ?? null
  );
}

/** Ustawienie trenera na tym urządzeniu: „Sprawdzaj plan przed zapisem” (domyślnie włączone). */
export const PLAN_CHECK_KEY = 'fitowa-plan-check';
export function planCheckOn(): boolean {
  try {
    return localStorage.getItem(PLAN_CHECK_KEY) !== '0';
  } catch {
    return true;
  }
}
export function setPlanCheckOn(on: boolean) {
  try {
    localStorage.setItem(PLAN_CHECK_KEY, on ? '1' : '0');
  } catch {
    /* bez pamięci przeglądarki — tylko do odświeżenia */
  }
}
