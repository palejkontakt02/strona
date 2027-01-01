import type { Absence, Appointment, Client, ISODate } from '../domain';
import { addDays, daysBetween } from './dates';
import { dow } from './freeSlots';
import { holidayOn } from './holidays';

/*
 * Stały termin bez daty końca: ustawiany raz w karcie podopiecznego (dzień tygodnia, godzina, czas, miejsce).
 * Wizyty dopisują się same na kilka tygodni naprzód (4, 6 albo 8) i co tydzień dochodzi kolejna.
 * Wyjątki nie psują reszty: święto albo zgłoszona nieobecność są pomijane, a przełożona pojedyncza wizyta
 * zostaje tam, gdzie ją przeniesiono (wizyty stałego terminu to zwykła seria: „Tylko ta” / „Ta i następne”).
 */

export interface StandingSkip {
  date: ISODate;
  why: 'święto' | 'nieobecność';
}

export interface StandingSlot {
  id: string;
  /** 1 = pon … 7 = niedz. */
  day: number;
  time: string;
  /** Minuty (brak = 60). */
  duration?: number;
  locationId?: string;
  /** Wstrzymany: nowe wizyty się nie dopisują. */
  paused?: boolean;
  /** Do tego dnia (włącznie) wizyty są już dopisane; wcześniejsze dni nie wracają po usunięciu albo odwołaniu. */
  doneTo?: ISODate;
  /** Dni pominięte przy dopisywaniu (święto, nieobecność). Najwyżej 30 ostatnich. */
  skips?: StandingSkip[];
}

export const STANDING_WEEKS = [4, 6, 8] as const;
export const DEFAULT_STANDING_WEEKS = 6;

export const standingSeries = (slotId: string) => `st-${slotId}`;
export const isStanding = (a: Pick<Appointment, 'seriesId'>) => !!a.seriesId?.startsWith('st-');
export const slotOfAppt = (c: Pick<Client, 'standing'> | undefined, a: Pick<Appointment, 'seriesId'>) => (c?.standing ?? []).find((s) => standingSeries(s.id) === a.seriesId);

const DAY_NAMES = ['Poniedziałek', 'Wtorek', 'Środa', 'Czwartek', 'Piątek', 'Sobota', 'Niedziela'];
export const slotTitle = (s: Pick<StandingSlot, 'day' | 'time'>) => `${DAY_NAMES[s.day - 1] ?? ''} ${s.time.replace(/^0/, '')}`;

const onAbsence = (abs: Absence[] | undefined, d: ISODate) => (abs ?? []).some((a) => a.to >= a.from && d >= a.from && d <= a.to);

export interface StandingDue {
  /** Wizyty do dopisania. */
  appts: Appointment[];
  /** Podopieczny z przesuniętym znacznikiem `doneTo` i nowymi pominięciami. */
  client: Client;
}

/**
 * Co trzeba dopisać dla jednego podopiecznego: wizyty stałych terminów od dziś do `tygodni` naprzód, których jeszcze
 * nie dopisano. Zwraca null, gdy nie ma nic do zrobienia. `newId` — generator id wizyt; `now` — „18:05”: dzisiejszy
 * termin, którego godzina już minęła, nie jest dopisywany.
 */
export function standingDue(client: Client, today: ISODate, newId: () => string, now = ''): StandingDue | null {
  if (client.status !== 'aktywny' || !client.standing?.length) return null;
  const weeks = (STANDING_WEEKS as readonly number[]).includes(client.standingWeeks ?? 0) ? client.standingWeeks! : DEFAULT_STANDING_WEEKS;
  const until = addDays(today, weeks * 7);
  const appts: Appointment[] = [];
  let changed = false;
  const standing = client.standing.map((s) => {
    if (s.paused || !(s.day >= 1 && s.day <= 7) || !s.time) return s;
    const start = s.doneTo && s.doneTo >= today ? addDays(s.doneTo, 1) : today;
    if (start > until) return s;
    const skips = [...(s.skips ?? [])];
    for (let d = start; d <= until; d = addDays(d, 1)) {
      if (dow(d) !== s.day || (now && d === today && s.time < now)) continue;
      const why = holidayOn(d) ? 'święto' : onAbsence(client.absences, d) ? 'nieobecność' : null;
      if (why) {
        if (!skips.some((x) => x.date === d)) skips.push({ date: d, why });
        continue;
      }
      appts.push({ id: newId(), clientId: client.id, date: d, time: s.time, duration: s.duration || 60, locationId: s.locationId ?? client.locationId, status: 'planned', seriesId: standingSeries(s.id), stDate: d });
    }
    changed = true;
    return { ...s, doneTo: until, skips: skips.filter((x) => x.date >= addDays(today, -7)).slice(-30) };
  });
  return changed ? { appts, client: { ...client, standing } } : null;
}

export interface StandingException {
  date: ISODate;
  text: string;
}

/** Wyjątki stałego terminu od dziś: pominięte dni (święto, nieobecność) i wizyty przełożone na inny dzień albo godzinę. */
export function standingExceptions(slot: StandingSlot, appts: Appointment[], today: ISODate, fmt: (d: ISODate) => string): StandingException[] {
  const out: StandingException[] = (slot.skips ?? []).filter((x) => x.date >= today).map((x) => ({ date: x.date, text: `pominięty, ${x.why}` }));
  for (const a of appts) {
    if (a.seriesId !== standingSeries(slot.id) || !a.stDate || a.stDate < today) continue;
    if (a.status === 'cancel') out.push({ date: a.stDate, text: 'odwołany' });
    else if (a.date !== a.stDate || a.time !== slot.time) out.push({ date: a.stDate, text: `na ${fmt(a.date)} ${a.time.replace(/^0/, '')}` });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * „Ta i następne”: stały termin przechodzi na nowy dzień tygodnia wizyty `a`, godzinę, czas i miejsce.
 * `doneTo` idzie razem z ostatnią dopisaną wizytą: bez tego po przesunięciu na późniejszy dzień tygodnia dopisałaby się
 * druga wizyta w tym samym tygodniu, a na wcześniejszy jeden tydzień zostałby pusty.
 */
export function retimeSlot(client: Client, a: Pick<Appointment, 'seriesId' | 'date' | 'stDate'>, to: Pick<Appointment, 'date' | 'time' | 'duration' | 'locationId'>): Client | null {
  const slot = slotOfAppt(client, a);
  if (!slot) return null;
  const delta = daysBetween(a.stDate ?? a.date, to.date);
  const last = slot.doneTo && delta ? addDays(slot.doneTo, -((dow(slot.doneTo) - slot.day + 7) % 7)) : null;
  return { ...client, standing: client.standing!.map((s) => (s.id === slot.id ? { ...s, day: dow(to.date), ...(last ? { doneTo: addDays(last, delta) } : {}), time: to.time, duration: to.duration || s.duration, locationId: to.locationId ?? s.locationId } : s)) };
}

/** Zaplanowane przyszłe wizyty stałego terminu bez zapisanego treningu (do usunięcia przy „Zakończ”). */
export const futureOfSlot = (slotId: string, appts: Appointment[], today: ISODate) =>
  appts.filter((a) => a.seriesId === standingSeries(slotId) && a.date >= today && a.status === 'planned' && !a.sessionId);
