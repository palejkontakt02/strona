/**
 * „Przerwa z datą powrotu” (203): pauza podopiecznego od–do. Plan przesuwa się o pełne tygodnie, stałe terminy się zwalniają,
 * wizyty w przerwie są odwoływane, a tydzień przed powrotem osoba wraca na Pulpit. Rozliczeń tu nie ma: jedyny wyjątek to
 * informacyjna data ważności pakietu, przesuwana na wyraźne życzenie trenera przy powrocie. Testy: pause.test.ts.
 */
import type { Appointment, Client, ISODate, Payment, Plan, TrainingSession } from '../domain';
import { put, del, type Change, type Db } from '../data/db';
import { addDays, daysBetween } from './dates';
import { planDates, shiftPlanFrom, doneWorkoutIds } from './planShift';
import { standingDue, standingSeries, type StandingSlot } from './standing';
import { cancelByTrainer } from './trainerProfile';

export type PauseReason = 'praca' | 'zdrowie' | 'wyjazd' | 'inne';
export const PAUSE_REASONS: [PauseReason, string][] = [
  ['praca', 'Praca'],
  ['zdrowie', 'Zdrowie'],
  ['wyjazd', 'Wyjazd'],
  ['inne', 'Inne'],
];

/** Pauza na karcie podopiecznego (czyta ją też on sam, dlatego bez powodu: powód jest w prywatnych notatkach trenera). */
export interface ClientPause {
  from: ISODate;
  /** Dzień powrotu (pierwszy dzień po przerwie). */
  to: ISODate;
  at: string;
  /** Pokaż lekki ruch na czas przerwy (spacer, rozciąganie). */
  easy?: boolean;
  /** Zwolnione stałe terminy (id), do przywrócenia przy powrocie. */
  slots?: string[];
  /** O ile dni przesunięto plany na początku pauzy (id planu i dni). */
  plans?: Record<string, number>;
}

/** Ile dni przed powrotem przypominamy o telefonie. */
export const CALL_BEFORE = 7;

export const hasPause = (c: Pick<Client, 'status' | 'pause'> | undefined): c is Client & { pause: ClientPause } => c?.status === 'pauza' && !!c.pause?.to;

const WD = ['w niedzielę', 'w poniedziałek', 'we wtorek', 'w środę', 'w czwartek', 'w piątek', 'w sobotę'];
export const onWeekday = (d: ISODate) => WD[new Date(`${d}T12:00:00`).getDay()];
const MONTHS = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];
export const dayMonth = (d: ISODate) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;
export const monthName = (d: ISODate) => MONTHS[Number(d.slice(5, 7)) - 1];

/** Dzień telefonu: tydzień przed powrotem, ale nie wcześniej niż początek przerwy. */
export const callDay = (p: Pick<ClientPause, 'from' | 'to'>): ISODate => {
  const d = addDays(p.to, -CALL_BEFORE);
  return d < p.from ? p.from : d;
};

export function pauseProblem(from: string, to: string, today: ISODate): string | null {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  if (!re.test(from) || !re.test(to)) return 'Wybierz początek przerwy i dzień powrotu.';
  if (from > today) return 'Przerwę zaczynasz od dziś albo od dnia, który już był.';
  if (daysBetween(from, today) > 60) return 'Początek najwyżej 60 dni wstecz.';
  if (to <= from) return 'Dzień powrotu musi być po początku przerwy.';
  if (to <= today) return 'Dzień powrotu musi być po dzisiejszym dniu.';
  if (daysBetween(from, to) > 366) return 'Najwyżej rok przerwy naraz.';
  return null;
}

/** Plany, których dotyczy przerwa: aktywne i czekające na start, bez szablonów i treningów dodatkowych. */
const pausable = (plans: Plan[], clientId: string) => plans.filter((p) => p.clientId === clientId && !p.template && !p.extra && (p.active || p.autoStart));

/** O ile dni (pełne tygodnie) przesunąć plan, żeby pierwszy niezrobiony trening wypadł nie wcześniej niż w dniu powrotu. */
export function pauseShift(plan: Plan, from: ISODate, to: ISODate, sessions: TrainingSession[]): number {
  const done = doneWorkoutIds(plan, sessions);
  const left = planDates(plan)
    .filter((x) => x.date >= from && !done.has(plan.weeks[x.wi].workouts[x.ki].id))
    .map((x) => x.date)
    .sort();
  if (!left.length || left[0] >= to) return 0;
  return Math.ceil(daysBetween(left[0], to) / 7) * 7;
}

const inPause = (a: Appointment, clientId: string, from: ISODate, to: ISODate) => a.clientId === clientId && a.status === 'planned' && !a.sessionId && a.date >= from && a.date < to;

export interface PausePreview {
  /** Wizyty do odwołania (jednorazowe, w czasie przerwy). */
  cancel: Appointment[];
  /** Wizyty stałych terminów, które znikną z kalendarza. */
  drop: Appointment[];
  slots: StandingSlot[];
}

export function pausePreview(db: Pick<Db, 'appointments'>, client: Client, from: ISODate, to: ISODate, today: ISODate): PausePreview {
  const start = from > today ? from : today;
  const slots = (client.standing ?? []).filter((s) => !s.paused);
  const series = new Set(slots.map((s) => standingSeries(s.id)));
  const drop = db.appointments.filter((a) => a.clientId === client.id && a.status === 'planned' && !a.sessionId && a.date >= start && !!a.seriesId && series.has(a.seriesId));
  const ids = new Set(drop.map((a) => a.id));
  return { slots, drop, cancel: db.appointments.filter((a) => inPause(a, client.id, start, to) && !ids.has(a.id)) };
}

/** Zmiany rozpoczynające pauzę: status, plany, stałe terminy, wizyty. Powód zapisuje osobno wywołujący (prywatne notatki). */
export function startPause(db: Db, client: Client, o: { from: ISODate; to: ISODate; easy: boolean }, today: ISODate, now = new Date()): Change[] {
  const pv = pausePreview(db, client, o.from, o.to, today);
  const moved: Record<string, number> = {};
  const planChanges: Change[] = [];
  for (const p of pausable(db.plans, client.id)) {
    const mine = db.sessions.filter((s) => s.clientId === client.id);
    const days = pauseShift(p, o.from, o.to, mine);
    if (!days) continue;
    moved[p.id] = days;
    planChanges.push(put('plans', { ...shiftPlanFrom(p, o.from, days, mine), updatedAt: now.toISOString() }));
  }
  const freed = new Set(pv.slots.map((s) => s.id));
  const next: Client = {
    ...client,
    status: 'pauza',
    pause: { from: o.from, to: o.to, at: now.toISOString(), ...(o.easy ? { easy: true } : {}), ...(freed.size ? { slots: [...freed] } : {}), ...(Object.keys(moved).length ? { plans: moved } : {}) },
    ...(client.standing ? { standing: client.standing.map((s) => (freed.has(s.id) ? { ...s, paused: true } : s)) } : {}),
  };
  return [put('clients', next), ...planChanges, ...pv.cancel.map((a) => put('appointments', cancelByTrainer(a))), ...pv.drop.map((a) => del('appointments', a.id))];
}

/** Nowa data powrotu w trwającej pauzie: plany przesuwają się o różnicę, wizyty w dłuższej przerwie są odwoływane. */
export function movePause(db: Db, client: Client & { pause: ClientPause }, to: ISODate, today: ISODate, now = new Date()): Change[] {
  const { changes, plans } = replan(db, client, to, now);
  const cancel = pausePreview(db, client, client.pause.from, to, today).cancel;
  return [put('clients', { ...client, pause: { ...client.pause, to, ...(Object.keys(plans).length ? { plans } : {}) } }), ...changes, ...cancel.map((a) => put('appointments', cancelByTrainer(a)))];
}

/** Przesunięcie planów do nowego dnia powrotu (także wcześniejszego). */
function replan(db: Db, client: Client & { pause: ClientPause }, to: ISODate, now: Date): { changes: Change[]; plans: Record<string, number> } {
  const p0 = client.pause;
  const changes: Change[] = [];
  const plans: Record<string, number> = {};
  const mine = db.sessions.filter((s) => s.clientId === client.id);
  for (const p of pausable(db.plans, client.id)) {
    const was = p0.plans?.[p.id] ?? 0;
    // stan sprzed pauzy odtwarzamy w pamięci: cofnięcie o `was`, potem przesunięcie do nowego dnia
    const base = was ? shiftPlanFrom(p, p0.from, -was, mine) : p;
    const days = pauseShift(base, p0.from, to, mine);
    if (days) plans[p.id] = days;
    if (days === was) continue;
    changes.push(put('plans', { ...(days ? shiftPlanFrom(base, p0.from, days, mine) : base), updatedAt: now.toISOString() }));
  }
  return { changes, plans };
}

/** Ostatni kupiony pakiet z datą ważności (informacyjną). */
export function datedPackage(client: Pick<Client, 'payments'>): Payment | null {
  const p = client.payments.filter((x) => x.type === 'pakiet' && (x.sessions ?? 0) > 0).sort((a, b) => (b.date || '').localeCompare(a.date || ''))[0];
  return p?.validTo ? p : null;
}

/** Zajęty stały termin: ktoś inny ma w tym czasie ten sam dzień i godzinę (nachodzące na siebie minuty). */
export function slotTaken(slot: StandingSlot, clients: Client[], clientId: string): Client | null {
  const min = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const a = min(slot.time);
  const b = a + (slot.duration || 60);
  return clients.find((c) => c.id !== clientId && c.status === 'aktywny' && (c.standing ?? []).some((s) => !s.paused && s.day === slot.day && min(s.time) < b && min(s.time) + (s.duration || 60) > a)) ?? null;
}

/** Powrót z pauzy w dniu `back`: plan, wybrane stałe terminy z nowymi wizytami i (na życzenie) data ważności pakietu. */
export function endPause(db: Db, client: Client & { pause: ClientPause }, o: { back: ISODate; slots: string[]; extendValid: boolean }, newId: () => string, now = new Date()): Change[] {
  const { changes } = replan(db, client, o.back, now);
  const keep = new Set(o.slots);
  const dated = o.extendValid ? datedPackage(client) : null;
  const gone = Math.max(0, daysBetween(client.pause.from, o.back));
  const { pause: _p, ...rest } = client;
  void _p;
  const base: Client = {
    ...rest,
    status: 'aktywny',
    ...(client.standing ? { standing: client.standing.map((s) => (keep.has(s.id) ? { ...s, paused: undefined, doneTo: addDays(o.back, -1) } : s)) } : {}),
    ...(dated && gone ? { payments: client.payments.map((p) => (p.id === dated.id ? { ...p, validTo: addDays(p.validTo!, gone) } : p)) } : {}),
  };
  const due = standingDue(base, o.back, newId);
  return [put('clients', due?.client ?? base), ...changes, ...(due?.appts ?? []).map((a) => put('appointments', a))];
}


export interface PauseDue {
  client: Client & { pause: ClientPause };
  kind: 'call' | 'today' | 'late';
}

/** Pulpit: kto wraca w ciągu tygodnia, dziś, albo miał już wrócić. */
export function pausesDue(clients: Client[], today: ISODate): PauseDue[] {
  return clients
    .filter(hasPause)
    .filter((c) => today >= callDay(c.pause))
    .map((client) => ({ client, kind: client.pause.to === today ? ('today' as const) : client.pause.to < today ? ('late' as const) : ('call' as const) }))
    .sort((a, b) => a.client.pause.to.localeCompare(b.client.pause.to));
}
