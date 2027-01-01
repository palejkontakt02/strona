import type { Appointment, Client, ISODate, Plan } from '../domain';
import { put, type Change, type Db } from '../data/db';
import { followPlan, groupOf } from '../data/ops';
import { addDays, daysBetween } from './dates';
import { isStanding, retimeSlot } from './standing';

/** Wizytę można przesunąć: zaplanowana i bez zapisanego treningu. */
export const canMove = (a: Appointment) => a.status === 'planned' && !a.sessionId;

/**
 * Kolejne zaplanowane wizyty z tej serii (także partnerów z pary: seria `${seriesId}:${clientId}`)
 * po dacie `original` — z godziną / czasem / miejscem z `draft` i przesunięte o tyle dni, o ile przesunięto tę wizytę.
 */
export function seriesEdit(db: Db, original: Appointment, draft: Appointment): Change[] {
  if (!original.seriesId) return [];
  // wizyta stałego terminu przełożona wcześniej pojedynczo: liczy się jej pierwotny dzień, kolejne trafiają na ten sam nowy dzień tygodnia
  const delta = daysBetween(original.stDate ?? original.date, draft.date);
  const sid = original.seriesId.split(':')[0];
  const later = db.appointments.filter(
    (a) =>
      a.id !== original.id &&
      (a.seriesId === original.seriesId || a.seriesId === sid || (!!a.seriesId && a.seriesId.startsWith(`${sid}:`) && !!original.groupId && a.groupId === original.groupId)) &&
      a.date > original.date &&
      a.status === 'planned' &&
      !a.sessionId,
  );
  return later.map((a) => put('appointments', { ...a, ...(a.stDate ? { stDate: addDays(a.stDate, delta) } : {}), date: addDays(a.date, delta), time: draft.time, duration: draft.duration, locationId: draft.locationId, location: draft.location }));
}

/** Jednostki planu przypięte do przesuwanych wizyt idą razem z nimi (kilka jednostek jednego planu: jeden zapis planu). */
export function followPlans(db: Db, moves: { appt: Appointment; date: ISODate }[]): Change[] {
  let cur = db;
  const out = new Map<string, Change>();
  for (const m of moves)
    for (const ch of followPlan(cur, m.appt, m.date)) {
      if (ch.op !== 'put' || ch.col !== 'plans') continue;
      const plan = ch.item as Plan;
      out.set(plan.id, ch);
      cur = { ...cur, plans: cur.plans.map((p) => (p.id === plan.id ? plan : p)) };
    }
  return [...out.values()];
}

/** Przesunięcia dat z listy zmian: do `followPlans`. */
export const movesOf = (db: Db, changes: Change[]) =>
  changes.flatMap((ch) => {
    if (ch.op !== 'put' || ch.col !== 'appointments') return [];
    const to = ch.item as Appointment;
    const appt = db.appointments.find((a) => a.id === to.id);
    return appt && appt.date !== to.date ? [{ appt, date: to.date }] : [];
  });

/**
 * Przesunięcie wizyty na inny dzień / godzinę. Para / grupa (groupId) przesuwa się razem;
 * `withSeries` — także kolejne wizyty z serii o tyle samo dni (i na tę samą godzinę); stały termin w karcie
 * podopiecznego przechodzi razem z nimi.
 */
export function moveVisit(db: Db, appt: Appointment, date: ISODate, time: string, withSeries = false): Change[] {
  const group = groupOf(db.appointments, appt).filter(canMove);
  const from = group.length ? group : [appt];
  const moved = from.map((a) => ({ ...a, ...(withSeries && a.stDate ? { stDate: date } : {}), date, time }));
  const changes: Change[] = moved.map((a) => put('appointments', a));
  if (withSeries) {
    const seen = new Set(moved.map((a) => a.id));
    for (const a of from) {
      for (const ch of seriesEdit(db, a, { ...a, date, time })) {
        const id = (ch as { item: Appointment }).item.id;
        if (!seen.has(id)) {
          seen.add(id);
          changes.push(ch);
        }
      }
    }
    for (const a of from) {
      const c: Client | undefined = isStanding(a) ? db.clients.find((x) => x.id === a.clientId) : undefined;
      const next = c && retimeSlot(c, a, { date, time, duration: a.duration, locationId: a.locationId });
      if (next) changes.push(put('clients', next));
    }
  }
  // wizyta umówiona na jednostkę planu — jednostka przechodzi na ten sam dzień
  changes.push(...followPlans(db, movesOf(db, changes)));
  return changes;
}

/** Ile wizyt zostało w pakiecie po odjęciu już zaplanowanych (do „Powtarzaj… do końca pakietu”). */
export function visitsLeftInPackage(db: Db, clientId: string, left: number, today: ISODate): number {
  const planned = db.appointments.filter((a) => a.clientId === clientId && a.status === 'planned' && !a.kind && !a.sessionId && a.date >= today).length;
  return Math.max(0, left - planned);
}
