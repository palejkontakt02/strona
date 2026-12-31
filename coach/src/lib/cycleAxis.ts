/**
 * Oś cyklu treningowego u podopiecznego: który tydzień planu trwa, jak ciężki jest na tle pozostałych
 * i po co on jest. Obciążenie liczone z planu (serie × powtórzenia × kg), opis tygodnia ustawia trener.
 */
import type { ISODate, Plan } from '../domain';
import { addDays, weekStart } from './dates';
import { weekIndexAt } from './lighterWeek';
import { weekVolume } from './planCompare';

export type WeekRole = 'wejście' | 'więcej' | 'najciężej' | 'lżej' | 'tak samo';

export interface AxisWeek {
  name: string;
  /** 0–1 względem najcięższego tygodnia. */
  load: number;
  role: WeekRole;
  goal?: string;
  current: boolean;
}

export interface CycleAxisData {
  /** Indeks bieżącego tygodnia (dziś). */
  index: number;
  weeks: AxisWeek[];
  /** Poniedziałek i niedziela bieżącego tygodnia. */
  from: ISODate;
  to: ISODate;
  /** „ciężki tydzień”, „lżejszy tydzień”… */
  headline: string;
  why: string;
  /** Opis od trenera (true) czy domyślny z obciążenia. */
  whyByTrainer: boolean;
  next?: { role: WeekRole; text: string };
}

const HEAD: Record<WeekRole, string> = { 'wejście': 'tydzień na wejście', 'więcej': 'tydzień z większym obciążeniem', 'najciężej': 'najcięższy tydzień', 'lżej': 'lżejszy tydzień', 'tak samo': 'tydzień jak poprzedni' };
const WHY: Record<WeekRole, string> = {
  'wejście': 'Początek cyklu: spokojne wejście w ćwiczenia i ciężary. Ma być czysto technicznie, z zapasem sił.',
  'więcej': 'Dokładamy obciążenia względem poprzedniego tygodnia. Ma być wyraźnie ciężej, ale technika zostaje czysta.',
  'najciężej': 'To szczyt cyklu: największe obciążenie w całym planie. Ma być trudno, ale technika zostaje czysta.',
  'lżej': 'Lżejszy tydzień: mniej serii albo mniejszy ciężar, żeby ciało odpoczęło. To część planu, nie krok wstecz.',
  'tak samo': 'Obciążenie podobne jak tydzień wcześniej. Utrwalamy to, co już działa.',
};
const NEXT: Record<WeekRole, string> = {
  'wejście': 'Nowy początek: spokojniejsze wejście w kolejny etap.',
  'więcej': 'Więcej niż teraz: dokładamy obciążenia.',
  'najciężej': 'Najcięższy tydzień planu.',
  'lżej': 'Lżejszy tydzień, żeby ciało odpoczęło przed kolejnym etapem.',
  'tak samo': 'Podobne obciążenie jak w tym tygodniu.',
};

/** Rola każdego tygodnia z objętości planu; tydzień oznaczony przez trenera jako lżejszy (albo „deload”) to zawsze „lżej”. */
export function weekRoles(plan: Pick<Plan, 'weeks'>): { load: number; role: WeekRole }[] {
  const vol = plan.weeks.map(weekVolume);
  const max = Math.max(0, ...vol);
  const peak = vol.indexOf(max);
  return plan.weeks.map((w, i) => {
    const load = max > 0 ? vol[i] / max : 0;
    const prev = i > 0 ? vol[i - 1] : null;
    let role: WeekRole;
    if (w.lighter || /deload|rozładow|lżej/i.test(w.name)) role = 'lżej';
    else if (max > 0 && i === peak && plan.weeks.length > 1 && vol.filter((v) => v === max).length === 1) role = 'najciężej';
    else if (i === 0 || prev == null) role = 'wejście';
    else if (prev > 0 && vol[i] < prev * 0.93) role = 'lżej';
    else if (prev > 0 && vol[i] > prev * 1.02) role = 'więcej';
    else role = 'tak samo';
    return { load, role };
  });
}

/** Dane osi cyklu na dzień `today`; plan bez daty startu, jednotygodniowy albo poza terminem — null. */
export function cycleAxis(plan: Plan | null | undefined, today: ISODate): CycleAxisData | null {
  if (!plan || plan.extra || plan.weeks.length < 2 || !plan.startDate) return null;
  const index = weekIndexAt(plan, today);
  if (index == null) return null;
  const roles = weekRoles(plan);
  const weeks = plan.weeks.map((w, i) => ({ name: w.name || `Tydzień ${i + 1}`, load: roles[i].load, role: roles[i].role, goal: w.goal?.trim() || undefined, current: i === index }));
  const cur = weeks[index];
  const nx = weeks[index + 1];
  const from = addDays(weekStart(plan.startDate), index * 7);
  return {
    index,
    weeks,
    from,
    to: addDays(from, 6),
    headline: HEAD[cur.role],
    why: cur.goal ?? WHY[cur.role],
    whyByTrainer: !!cur.goal,
    next: nx ? { role: nx.role, text: nx.goal ?? NEXT[nx.role] } : undefined,
  };
}
