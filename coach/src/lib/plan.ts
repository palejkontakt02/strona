import { isStopped } from './sessionMarks';
import { addDays, daysBetween, todayISO, weekStart } from './dates';
import type { Plan, PlanWeek, PlanWorkout, SetGroup, TrainingSession } from '../domain';
import { repsN } from './parse';

const groupKey = (g: SetGroup) => [g.type, g.reps, g.load, g.rpe, g.rest || '', g.pace || ''].join('|');
const isRange = (s: string | undefined) => /[-–]/.test(String(s || ''));

/** Łączy kolejne identyczne wiersze (type, reps, load, rpe, rest) w jeden blok z liczbą serii. Zakresy („3–4”) nie są łączone. */
export function mergeGroups(groups: SetGroup[]): SetGroup[] {
  const out: SetGroup[] = [];
  for (const g of groups) {
    const last = out[out.length - 1];
    if (last && groupKey(last) === groupKey(g) && !isRange(g.sets) && !isRange(last.sets)) {
      last.sets = String((repsN(last.sets) || 1) + (repsN(g.sets) || 1));
    } else {
      out.push({ ...g, sets: String(g.sets || 1) });
    }
  }
  return out;
}

/** Każda seria osobno: wiersz „3 serie × 5” zamienia się w trzy wiersze po jednej serii. */
export function expandSets(groups: SetGroup[]): SetGroup[] {
  return groups.flatMap((g) => Array.from({ length: Math.min(20, Math.max(1, repsN(g.sets) ?? 1)) }, () => ({ ...g, sets: '1' })));
}

/** „3 serie + 1 rozgrz.” */
export function setCountLabel(groups: SetGroup[]): string {
  const w = groups.filter((g) => g.type === 'Rozgrzewka').length;
  const r = groups.length - w;
  const pl = (n: number) => (n === 1 ? 'seria' : n >= 2 && n <= 4 ? 'serie' : 'serii');
  return `${r} ${pl(r)}${w ? ` + ${w} rozgrz.` : ''}`;
}

export interface PlanStep {
  week: PlanWeek;
  workout: PlanWorkout;
  index: number;
}

/** Jednostki planu w kolejności tydzień → jednostka. */
export function planSequence(plan: Plan): PlanStep[] {
  const out: PlanStep[] = [];
  for (const week of plan.weeks) for (const workout of week.workouts) out.push({ week, workout, index: out.length });
  return out;
}

/** Przygotowany blok (`autoStart`), którego dzień startu już nadszedł i który zaczyna się później niż aktywny plan. */
export function dueBlock(plans: Plan[], today: string = todayISO()): Plan | null {
  const act = plans.find((p) => p.active && !p.extra && !p.parallel);
  return (
    plans
      .filter((p) => !p.active && p.autoStart && !p.extra && !p.parallel && !p.template && p.startDate && p.startDate <= today && (!act || (act.startDate ?? '') < p.startDate))
      .sort((a, b) => b.startDate!.localeCompare(a.startDate!))[0] ?? null
  );
}

/**
 * Plan zawodnika: przygotowany blok, gdy nadszedł jego start (włącza się sam), inaczej aktywny.
 * Bez aktywnego planu — brak planu (nie pokazujemy po cichu nieaktywnego bloku); wyjątek: stare plany bez znacznika `active`.
 */
export function currentPlan(plans: Plan[], today: string = todayISO()): Plan | null {
  const main = plans.filter((p) => !p.parallel);
  return dueBlock(main, today) || main.find((p) => p.active) || main.find((p) => p.active === undefined && !p.extra && !p.template) || null;
}

/** Trening przerwany (ból, „Źle się czuję”) nie zalicza jednostki planu (trener decyduje, co dalej). */
const counts = (s: TrainingSession) => !isStopped(s);
/** Trening należy do bieżącego przejścia planu (po „Ustaw daty od nowa” liczą się tylko nowsze). */
export const inPlanPass = (plan: Pick<Plan, 'passFrom' | 'passFromAt'>, s: { date?: string; createdAt?: string }) =>
  !plan.passFrom || (s.date ?? '') > plan.passFrom || (s.date === plan.passFrom && (!plan.passFromAt || !s.createdAt || s.createdAt >= plan.passFromAt));

/**
 * Przejście planu z historii (chronologicznie): które jednostki są zrobione w bieżącym przejściu i która następna.
 * - jednostka już zrobiona w tym przejściu (powtórka, drugi zapis tego dnia) — plan bez zmian;
 * - skok wstecz o ponad pół planu (z końca na początek) — nowe przejście;
 * - komplet jednostek — kolejny zapis zaczyna nowe przejście.
 * Następna: pierwsza niezrobiona po ostatniej wykonanej; gdy za nią wszystko zrobione — najwcześniejsza pominięta;
 * komplet — pierwsza (nowe przejście), `completed`. Treningi przerwane z bólu się nie liczą.
 */
export function passState(plan: Plan, sessions: TrainingSession[]): { done: Set<string>; skipped: Set<string>; next: number; completed: boolean; closed: boolean; last: number; passStart: string } {
  const steps = planSequence(plan);
  const seq = steps.map((x) => x.workout.id);
  const pos = new Map(seq.map((id, i) => [id, i]));
  const list = sessions
    .filter((s) => s.planId === plan.id && s.workoutId && pos.has(s.workoutId) && counts(s) && inPlanPass(plan, s))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt ?? '').localeCompare(b.createdAt ?? '') || pos.get(a.workoutId!)! - pos.get(b.workoutId!)!);
  // odpuszczone („Nie dam rady”) zajmują miejsce w kolejce jak wykonane, ale tylko w przejściu, w którym je odpuszczono
  const skipFull = steps.map((x) => x.workout.skipped?.at ?? '');
  // dzień odpuszczenia w lokalnej strefie (daty treningów też są lokalne)
  const skipAt = skipFull.map((at) => (at ? todayISO(new Date(at)) : ''));
  let passStart = plan.passFrom ?? '';
  // chwila otwarcia przejścia (gdy znana): odpuszczenie z tego samego dnia, ale sprzed niej, należy do poprzedniego przejścia
  let passStartAt = plan.passFromAt ?? '';
  let done = new Set<number>();
  const skips = () => new Set(skipAt.flatMap((at, i) => (at && (at > passStart || (at === passStart && (!passStartAt || skipFull[i] >= passStartAt))) && !done.has(i) ? [i] : [])));
  // odpuszczenie zrobione już po komplecie (po ostatnim treningu przejścia) otwiera nowe przejście: dzień najwcześniejszego takiego
  const freshSkip = (prev: TrainingSession | undefined): string | null => {
    if (!prev) return null;
    const days = skipAt.filter((d, i) => d && done.has(i) && (d > prev.date || (d === prev.date && !!prev.createdAt && skipFull[i] > prev.createdAt)));
    return days.length ? days.sort()[0] : null;
  };
  let last = -1;
  let prev: TrainingSession | undefined;
  for (const s of list) {
    const i = pos.get(s.workoutId!)!;
    // odpuszczona w tym przejściu, a jednak zrobiona — zalicza się w tym samym przejściu (nie otwiera nowego)
    if (!done.has(i) && skips().has(i)) {
      done.add(i);
      last = i;
      prev = s;
      continue;
    }
    // nowe przejście: komplet zrobiony (albo odpuszczony) albo duży skok wstecz (z końca planu na początek)
    if (done.size + skips().size >= seq.length) {
      const fs = freshSkip(prev);
      done = new Set();
      passStart = fs && fs <= s.date ? fs : s.date;
      passStartAt = passStart === s.date && !(fs && fs <= s.date) ? (s.createdAt ?? '') : '';
    }
    // powtórka jednostki już zrobionej w tym przejściu (ten sam dzień, poprzedni tydzień, wczesna jednostka pod koniec planu) — plan bez zmian
    else if (done.has(i)) continue;
    else if (last >= 0 && last - i > seq.length / 2) {
      done = new Set();
      passStart = s.date;
      passStartAt = s.createdAt ?? '';
    }
    done.add(i);
    last = i;
    prev = s;
  }
  if (done.size > 0 && done.size + skips().size >= seq.length) {
    const fs = freshSkip(prev);
    if (fs) {
      done = new Set();
      passStart = fs;
      passStartAt = '';
      last = -1;
    }
  }
  const sk = skips();
  const taken = (i: number) => done.has(i) || sk.has(i);
  // przejście zamknięte (zrobione + odpuszczone = komplet): kolejka wraca na początek; „ukończony” tylko gdy wszystko zrobione
  const closed = seq.length > 0 && done.size > 0 && done.size + sk.size >= seq.length;
  const completed = closed && done.size >= seq.length;
  // kolejka idzie za ostatnią WYKONANĄ; odpuszczone są po drodze pomijane (odpuszczenie z wyprzedzeniem nie przeskakuje wcześniejszych)
  let next = 0;
  if (!closed && (done.size || sk.size)) {
    const after = seq.findIndex((_, i) => i > last && !taken(i));
    next = after >= 0 ? after : seq.findIndex((_, i) => !taken(i));
  }
  return { done: new Set([...done].map((i) => seq[i])), skipped: new Set([...sk].map((i) => seq[i])), next: Math.max(0, next), completed, closed, last, passStart };
}

/** Następny trening z planu (patrz `passState`). Bez historii — pierwszy. */
export function nextWorkout(plan: Plan | null, sessions: TrainingSession[]): (PlanStep & { total: number }) | null {
  if (!plan) return null;
  const seq = planSequence(plan);
  if (seq.length === 0) return null;
  const nx = seq[passState(plan, sessions).next] ?? seq[0];
  return { ...nx, total: seq.length };
}

/** Plan przerobiony do końca w bieżącym przejściu (wszystkie jednostki zrobione; nowe przejście jeszcze nie ruszyło). */
export function planCompleted(plan: Plan | null, sessions: TrainingSession[]): boolean {
  if (!plan || planSequence(plan).length < 2) return false;
  return passState(plan, sessions).completed;
}

/** Jednostki zrobione w bieżącym przejściu planu (bez poprzednich przejść). */
export function doneInPass(plan: Plan | null, sessions: TrainingSession[]): Set<string> {
  if (!plan) return new Set<string>();
  const st = passState(plan, sessions);
  // odpuszczone nie są „do zrobienia” — dla kolejki i terminów zachowują się jak zamknięte (osobno: skippedInPass)
  return new Set([...st.done, ...st.skipped]);
}

/** Jednostki faktycznie wykonane w bieżącym przejściu (do ptaszków; odpuszczone się nie liczą). */
export function madeInPass(plan: Plan | null, sessions: TrainingSession[]): Set<string> {
  return plan ? passState(plan, sessions).done : new Set<string>();
}

/** Jednostki odpuszczone w bieżącym przejściu („Nie dam rady”) — nie wykonane i nie zaległe. */
export function skippedInPass(plan: Plan | null, sessions: TrainingSession[]): Set<string> {
  return plan ? passState(plan, sessions).skipped : new Set<string>();
}

/** Powody odpuszczenia treningu (podopieczny wybiera jeden). */
export const SKIP_REASONS = ['Praca', 'Zdrowie', 'Brak czasu', 'Wyjazd', 'Inne'] as const;

const mapWorkout = (plan: Plan, workoutId: string, f: (k: PlanWorkout) => PlanWorkout): Plan => ({
  ...plan,
  updatedAt: new Date().toISOString(),
  weeks: plan.weeks.map((w) => ({ ...w, workouts: w.workouts.map((k) => (k.id === workoutId ? f(k) : k)) })),
});

/** Plan z jednostką odpuszczoną (zapis jak funkcja skip_plan_workout w bazie, sekcja 40). */
export function skipWorkoutInPlan(plan: Plan, workoutId: string, reason: string | undefined, by: 'client' | 'trainer'): Plan {
  return mapWorkout(plan, workoutId, (k) => {
    const { unskipped: _u, ...rest } = k;
    return { ...rest, skipped: { at: new Date().toISOString(), by, ...(reason?.trim() ? { reason: reason.trim().slice(0, 80) } : {}) } };
  });
}

/** Plan z jednostką przywróconą do zrobienia. */
export function unskipWorkoutInPlan(plan: Plan, workoutId: string): Plan {
  return mapWorkout(plan, workoutId, (k) => {
    if (!k.skipped) return k;
    const { skipped, ...rest } = k;
    return { ...rest, unskipped: skipped.at };
  });
}

/** Trener widział odpuszczenia (znikają z „Wymaga uwagi”). */
export function markSkipsSeen(plan: Plan): Plan {
  return { ...plan, weeks: plan.weeks.map((w) => ({ ...w, workouts: w.workouts.map((k) => (k.skipped && !k.skipped.seen ? { ...k, skipped: { ...k.skipped, seen: true } } : k)) })) };
}

/** Dzień odpuszczenia w lokalnej strefie (Warszawa), nie w UTC. */
export const skipDay = (k: PlanWorkout): string => (k.skipped ? todayISO(new Date(k.skipped.at)) : '');

/** Odpuszczenie nadal aktualne: podopieczny nie zrobił tego treningu po odpuszczeniu. */
export function skipStands(plan: Plan, k: PlanWorkout, sessions: TrainingSession[]): boolean {
  if (!k.skipped) return false;
  const d = skipDay(k);
  return !sessions.some((s) => s.planId === plan.id && s.workoutId === k.id && s.date >= d && !isStopped(s));
}

/** Odpuszczone jednostki planu z datą odpuszczenia od `since` (do licznika i „Wymaga uwagi”). */
export function recentSkips(plan: Plan, since: string, sessions: TrainingSession[] = []): { week: PlanWeek; workout: PlanWorkout }[] {
  return plan.weeks.flatMap((week) => week.workouts.filter((k) => skipStands(plan, k, sessions) && todayISO(new Date(k.skipped!.at)) >= since).map((workout) => ({ week, workout })));
}

/**
 * „Powtórz tydzień”: treningi zrobione z jednostek tego tygodnia (w bieżącym przejściu) zostają w historii jako
 * treningi poza planem, odpuszczenia w tym tygodniu znikają — cały tydzień jest od nowa do zrobienia. Plan się nie przesuwa.
 */
export function repeatWeek(plan: Plan, weekIndex: number, sessions: TrainingSession[]): { plan: Plan; sessions: TrainingSession[] } {
  const ids = new Set((plan.weeks[weekIndex]?.workouts ?? []).map((k) => k.id));
  // tylko treningi bieżącego przejścia planu (poprzednie, ukończone przejścia zostają w planie)
  const from = passState(plan, sessions).passStart;
  const freed = sessions.filter((s) => s.planId === plan.id && !!s.workoutId && ids.has(s.workoutId) && inPlanPass(plan, s) && s.date >= from).map((s) => ({ ...s, planId: '', workoutId: '' }));
  const next: Plan = {
    ...plan,
    updatedAt: new Date().toISOString(),
    weeks: plan.weeks.map((w, i) =>
      i !== weekIndex
        ? w
        : {
            ...w,
            workouts: w.workouts.map((k) => {
              const redo = { ...k, redoFrom: todayISO() };
              if (!redo.skipped) return redo;
              const { skipped, ...rest } = redo;
              return { ...rest, unskipped: skipped.at };
            }),
          },
    ),
  };
  return { plan: next, sessions: freed };
}

/**
 * Stan planu w czasie: koniec = ostatnia data jednostki (wpisana albo z dnia tygodnia), a gdy
 * jednostki nie mają dat — niedziela ostatniego tygodnia od startu. `ended` — dziś po końcu planu
 * (UI pokazuje baner „plan zakończony”). `cycle` — które przejście planu wg kalendarza (1 = pierwsze).
 */
export function planStatus(plan: Plan | null, today: string): { ended: boolean; endDate?: string; cycle: number } {
  if (!plan || plan.extra) return { ended: false, cycle: 1 };
  let end: string | undefined;
  plan.weeks.forEach((w, wi) => w.workouts.forEach((k) => {
    const d = workoutDate(plan, wi, k);
    if (d && (!end || d > end)) end = d;
  }));
  if (plan.startDate && plan.weeks.length) {
    const lastSun = addDays(weekStart(plan.startDate), plan.weeks.length * 7 - 1);
    if (!end) end = lastSun;
  }
  if (!end) return { ended: false, cycle: 1 };
  const ended = today > end;
  let cycle = 1;
  if (plan.startDate && plan.weeks.length) {
    const days = daysBetween(weekStart(plan.startDate), today);
    if (days > 0) cycle = Math.floor(days / (plan.weeks.length * 7)) + 1;
  }
  return { ended, endDate: end, cycle };
}

/**
 * Realna najbliższa data jednostki `nx` (z nextWorkout): data z planu, jeśli jeszcze nie minęła;
 * w kolejnym przejściu planu (albo gdy data minęła) — najbliższy dzień tygodnia tej jednostki ≥ dziś.
 * Bez dnia i daty — undefined.
 */
export function nextDate(plan: Plan | null, nx: Pick<PlanStep, 'week' | 'workout'> | null | undefined, today: string): string | undefined {
  if (!plan || !nx) return undefined;
  const wi = plan.weeks.findIndex((w) => w.id === nx.week.id);
  const d = workoutDate(plan, Math.max(0, wi), nx.workout);
  if (!d) return undefined;
  if (d >= today) return d;
  const dow = nx.workout.day || (daysBetween(weekStart(d), d) + 1);
  const cand = addDays(weekStart(today), dow - 1);
  return cand >= today ? cand : addDays(cand, 7);
}

/** Podsumowanie ćwiczenia z serii (zgodność z widokami listy): liczba serii roboczych i parametry pierwszej. */
export function exerciseSummary(groups: SetGroup[]): { sets: string; reps: string; rpe: string; load: string } {
  const work = groups.filter((g) => g.type !== 'Rozgrzewka');
  const top = work[0];
  return {
    sets: String(work.reduce((a, g) => a + (repsN(g.sets) || 1), 0)),
    reps: top?.reps || '',
    rpe: top?.rpe || '',
    load: top && top.load && !/%/.test(top.load) && !Number.isNaN(parseFloat(top.load)) ? top.load : '',
  };
}

/**
 * Oznaczenia ćwiczeń: pojedyncze „A”, „B”…; połączone w blok (superseria / obwód) „C1”, „C2”, „C3”.
 * Ćwiczenie z `linked` dołącza do bloku poprzedniego.
 */
export function exerciseLabels(exercises: { linked?: boolean }[]): string[] {
  const blocks = exerciseBlocks(exercises);
  const out: string[] = new Array(exercises.length);
  blocks.forEach((idxs, b) => {
    const letter = blockLetter(b);
    idxs.forEach((i, k) => (out[i] = idxs.length > 1 ? `${letter}${k + 1}` : letter));
  });
  return out;
}

/** Bloki jako listy indeksów kolejnych ćwiczeń. */
export function exerciseBlocks(exercises: { linked?: boolean }[]): number[][] {
  const blocks: number[][] = [];
  exercises.forEach((e, i) => {
    if (e.linked && blocks.length) blocks[blocks.length - 1].push(i);
    else blocks.push([i]);
  });
  return blocks;
}

function blockLetter(n: number): string {
  let s = '';
  n += 1;
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/**
 * Przesunięcie ćwiczenia o jedno miejsce z zachowaniem bloków (superserii / obwodów):
 * w obrębie bloku zmienia się tylko kolejność; poza blok ćwiczenie wychodzi jako samodzielne,
 * a wstawione w środek bloku — dołącza do niego.
 */
export function moveInBlocks<T extends { linked?: boolean }>(list: T[], k: number, dir: -1 | 1): T[] {
  const j = k + dir;
  if (j < 0 || j >= list.length) return list;
  const blocks = exerciseBlocks(list);
  const blockOf = (i: number) => blocks.findIndex((b) => b.includes(i));
  if (blockOf(k) === blockOf(j)) {
    const out = [...list];
    const lk = out[k].linked;
    const lj = out[j].linked;
    // w bloku przerwa należy do pozycji (przejście A1→A2, po rundzie na ostatnim) — zostaje na miejscu
    const pos = <X extends T>(x: X, from: T): X => ('rest' in (from as object) || 'rest' in (x as object) ? { ...x, rest: (from as { rest?: unknown }).rest } : x);
    [out[k], out[j]] = [pos({ ...out[j], linked: lk }, out[k]), pos({ ...out[k], linked: lj }, out[j])];
    return out;
  }
  // poza blokiem: ćwiczenie przeskakuje CAŁY sąsiedni blok i zostaje samodzielne — nie wpada przypadkiem
  // do superserii (do bloku łączy się przyciskiem „połącz”), a ruch w drugą stronę cofa poprzedni
  const item = list[k];
  const target = blocks[blockOf(j)];
  const rest = removeFromBlocks(list, k);
  const at = dir > 0 ? target[target.length - 1] : target[0];
  const out = [...rest.slice(0, at), { ...item, linked: undefined }, ...rest.slice(at)];
  return out.map((e, i) => (i === 0 && e.linked ? { ...e, linked: undefined } : e));
}

/** Usunięcie ćwiczenia; jeśli zaczynało blok, następne przejmuje rolę początku bloku. */
export function removeFromBlocks<T extends { linked?: boolean }>(list: T[], k: number): T[] {
  const out = list.filter((_, i) => i !== k);
  if (!list[k]?.linked && out[k]?.linked) out[k] = { ...out[k], linked: undefined };
  return out;
}

export const WEEKDAYS = ['pon.', 'wt.', 'śr.', 'czw.', 'pt.', 'sob.', 'niedz.'] as const;

/**
 * Data jednostki z planu: wpisana data albo dzień tygodnia (1–7) w tygodniu `weekIndex` od startu planu
 * (tydzień 1 = tydzień, w którym jest data startu). Bez daty i dnia — undefined.
 */
export function workoutDate(plan: Pick<Plan, 'startDate' | 'extra'>, weekIndex: number, k: { date?: string; day?: number }): string | undefined {
  if (k.date) return k.date;
  if (!k.day || !plan.startDate || plan.extra) return undefined;
  return addDays(weekStart(plan.startDate), weekIndex * 7 + (k.day - 1));
}

/** Plan z jednostką przeniesioną na `date` (zapis jak funkcja move_plan_workout w bazie, sekcja 32). */
export function moveWorkoutInPlan(plan: Plan, workoutId: string, date: string, from: string | undefined, by: 'client' | 'trainer'): Plan {
  return {
    ...plan,
    updatedAt: new Date().toISOString(),
    weeks: plan.weeks.map((w) => ({
      ...w,
      workouts: w.workouts.map((k) => (k.id === workoutId ? { ...k, date, moved: { at: new Date().toISOString(), ...(from ? { from } : {}), by } } : k)),
    })),
  };
}

/** Jednostki planu bez dnia ani daty (z ćwiczeniami) — do zatwierdzenia planu. */
export function undatedWorkouts(plan: Plan): string[] {
  if (plan.extra) return [];
  return plan.weeks.flatMap((w) => w.workouts.filter((k) => k.exercises.some((e) => e.name.trim()) && !k.day && !k.date).map((k) => `${w.name} · ${k.name}`));
}

/**
 * Sygnały dla trenera („Wymaga uwagi”): świeże odpuszczenia, których jeszcze nie widział (7 dni),
 * i licznik, gdy w 4 tygodniach uzbierały się co najmniej 2.
 */
export function skipAlerts(plans: Plan[], today: string, sessions: TrainingSession[] = []): { level: 'yellow'; text: string }[] {
  const active = plans.filter((p) => p.active && !p.template);
  const d = (iso: string) => { const l = todayISO(new Date(iso)); return `${Number(l.slice(8, 10))}.${l.slice(5, 7)}`; };
  const week = active.flatMap((p) => recentSkips(p, addDays(today, -7), sessions)).filter((x) => x.workout.skipped!.by === 'client' && !x.workout.skipped!.seen);
  const month = active.flatMap((p) => recentSkips(p, addDays(today, -28), sessions));
  const out: { level: 'yellow'; text: string }[] = week.map((x) => ({
    level: 'yellow',
    text: `Odpuszczony trening: ${x.workout.name}${x.workout.skipped!.reason ? ` (${x.workout.skipped!.reason.toLowerCase()})` : ''}, ${d(x.workout.skipped!.at)}`,
  }));
  if (month.length >= 2) out.push({ level: 'yellow', text: `Odpuszczone treningi: ${month.length} w 4 tygodniach` });
  return out;
}

/**
 * Cel tygodnia `monday` w kolejnym przejściu aktywnego planu (plan się powtarza, dopóki trener nie da nowego bloku):
 * tyle treningów, ile ma tydzień planu, który ten tydzień powtarza. W pierwszym przejściu (daty z kalendarza) — 0.
 */
export function cycleGoal(p: Plan, monday: string): number {
  if (!p.active || p.extra || p.template || !p.startDate || !p.weeks.length) return 0;
  const i = Math.floor(daysBetween(weekStart(p.startDate), monday) / 7);
  if (i < p.weeks.length) return 0;
  // pierwsze przejście kończy się na ostatnim terminie z kalendarza (jednostki z własną datą mogą wychodzić poza tydzień)
  const last = p.weeks.reduce((a, w, wi) => w.workouts.reduce((b, k) => {
    const d = workoutDate(p, wi, k);
    return d && d > b ? d : b;
  }, a), '');
  if (last && monday <= weekStart(last)) return 0;
  return p.weeks[i % p.weeks.length].workouts.filter((k) => k.exercises.some((e) => e.name.trim())).length;
}
