import type { Appointment, Client, ISODate, Location, Plan, TrainingSession } from '../domain';
import { plural } from '../format';
import { packageStatus } from './billing';
import { DEFAULT_APPT_MIN } from './calendar';
import { daysBetween, toMinutes } from './dates';
import { hhmm } from './freeSlots';
import { currentPlan, nextWorkout } from './plan';
import { records } from './strength';

/* Plan dnia trenera: co trzeba wiedzieć przed wejściem na salę przy każdej wizycie (miejsce, plan, ostatni ból). */

export interface VisitBrief {
  /** Miejsce wizyty. */
  where?: string;
  /** „B – Siła góra, 7 ćwiczeń”. */
  plan?: string;
  /** Jedna najważniejsza rzecz: ból z ostatniego treningu, koniec pakietu albo świeży rekord. */
  note?: { label: 'Uwaga' | 'Płatność' | 'Ostatnio'; text: string; tone: 'warn' | 'neutral' };
}

const DOW = ['nd', 'pn', 'wt', 'śr', 'czw', 'pt', 'sob'];
const dayShort = (d: ISODate, today: ISODate) => (d === today ? 'dziś' : daysBetween(d, today) === 1 ? 'wczoraj' : `w ${DOW[new Date(d + 'T12:00:00').getDay()]}`);
const fmtKg = (v: unknown) => String(v ?? '').replace('.', ',');
const nEx = (n: number) => `${n} ${plural(n, 'ćwiczenie', 'ćwiczenia', 'ćwiczeń')}`;

/** Trening przypięty do wizyty („Termin” w planie), inaczej następna jednostka aktywnego planu. */
function plannedWorkout(a: Pick<Appointment, 'planRef' | 'kind'>, plans: Plan[], sessions: TrainingSession[], today: ISODate): string | undefined {
  if (a.kind) return undefined;
  if (a.planRef) {
    const p = plans.find((x) => x.id === a.planRef!.planId);
    const k = p?.weeks.flatMap((w) => w.workouts).find((w) => w.id === a.planRef!.workoutId);
    if (k) return `${k.name}, ${nEx(k.exercises.filter((e) => e.name.trim()).length)}`;
  }
  const nx = nextWorkout(currentPlan(plans, today), sessions);
  return nx ? `${nx.workout.name}, ${nEx(nx.workout.exercises.filter((e) => e.name.trim()).length)}` : undefined;
}

/**
 * Skrót do wizyty. `sessions` i `plans` — tylko tego podopiecznego. Ból liczy się z ostatnich 14 dni
 * (ból na treningu albo następnego ranka), pakiet gdy został najwyżej 1 trening, rekord z ostatnich 7 dni.
 */
export function visitBrief(a: Appointment, client: Client | undefined, sessions: TrainingSession[], plans: Plan[], locations: Location[], today: ISODate): VisitBrief {
  const out: VisitBrief = {};
  const where = locations.find((l) => l.id === (a.locationId ?? client?.locationId))?.name ?? a.location;
  if (where) out.where = where;
  if (!client) return out;
  const plan = plannedWorkout(a, plans, sessions, today);
  if (plan) out.plan = plan;
  const desc = [...sessions].sort((x, y) => y.date.localeCompare(x.date) || (y.createdAt ?? '').localeCompare(x.createdAt ?? ''));
  const hurt = desc.find((s) => daysBetween(s.date, today) <= 14 && Math.max(s.pain ?? 0, s.painNext?.level ?? 0) >= 1);
  // nowszy trening bez bólu zamyka temat: liczy się tylko ból z ostatniego treningu
  if (hurt && hurt === desc[0]) {
    const top = [...(hurt.painMap ?? [])].sort((x, y) => y.level - x.level)[0];
    const level = Math.max(hurt.pain ?? 0, hurt.painNext?.level ?? 0, top?.level ?? 0);
    const area = top ? `${top.area}${top.side ? (top.side === 'L' ? ' (lewa)' : ' (prawa)') : ''}` : 'ból';
    out.note = { label: 'Uwaga', text: `${area} ${level}/10 ${dayShort(hurt.date, today)}`, tone: 'warn' };
    return out;
  }
  const pk = client.billing === 'pakiet' || !client.billing ? packageStatus(client, sessions) : null;
  if (pk && pk.left <= 1 && !a.kind) {
    out.note = { label: 'Płatność', text: pk.left === 1 ? 'pakiet kończy się na tej wizycie' : pk.left === 0 ? 'pakiet wykorzystany' : `${-pk.left} ponad pakiet`, tone: 'warn' };
    return out;
  }
  const rec = records(sessions).find((r) => daysBetween(r.date, today) <= 7);
  if (rec) out.note = { label: 'Ostatnio', text: `rekord: ${rec.name}, ${fmtKg(rec.load)} kg × ${fmtKg(rec.reps)}`, tone: 'neutral' };
  return out;
}

/** „Pierwszy o 7:00 · koniec ok. 19:00” (bez odwołanych); null, gdy brak wizyt. */
export function daySpan(appts: Pick<Appointment, 'time' | 'duration' | 'status'>[]): { first: string; end: string; count: number } | null {
  const live = appts.filter((a) => a.status !== 'cancel' && a.time);
  if (!live.length) return null;
  const first = Math.min(...live.map((a) => toMinutes(a.time)));
  const end = Math.max(...live.map((a) => toMinutes(a.time) + (a.duration || DEFAULT_APPT_MIN)));
  const short = (m: number) => hhmm(m).replace(/^0/, '');
  return { first: short(first), end: short(end), count: live.length };
}

/** „za 25 min”, „za 2 h”, „trwa”; pusty tekst po wizycie albo dalej niż 3 h. */
export function startsIn(a: Pick<Appointment, 'time' | 'duration'>, nowMin: number): string {
  const s = toMinutes(a.time);
  if (nowMin >= s && nowMin < s + (a.duration || DEFAULT_APPT_MIN)) return 'trwa';
  const d = s - nowMin;
  if (d <= 0 || d > 180) return '';
  return d < 60 ? `za ${d} min` : `za ${Math.floor(d / 60)} h${d % 60 >= 5 ? ` ${Math.round((d % 60) / 5) * 5} min` : ''}`;
}
