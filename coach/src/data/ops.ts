import type { RunStart } from '../athlete/start';
import type { Appointment, Client, ISODate, Measurement, Payment, Plan, PlanExercise, PlanWorkout, SetGroup, SetType, TrainingSession } from '../domain';
import { SET_TYPES } from '../domain';
import { fmtDay, fnum, plural, uid } from '../format';
import { packageMessage, packageStatus, singleSessionPayment } from '../lib/billing';
import { weeklyDates } from '../lib/calendar';
import { addDays } from '../lib/dates';
import { parseDur, parseKm } from '../lib/running';
import { cardioByName, isTimed, loadPerOf } from '../lib/run';
import { fmtSec, secOf } from '../lib/parse';
import { expandSets, moveWorkoutInPlan } from '../lib/plan';
import { roundReal, scaleLoad } from '../lib/strength';
import { mainKg } from '../lib/loadSuggest';
import { del, put, type Change, type Db } from './db';

/* ---------- selektory ---------- */

/** Wszystkie pomiary: trenera i wpisane przez podopiecznego (bez ukrytych). */
export function allMeasurements(c: Client): Measurement[] {
  return [...c.measurements, ...(c.selfMeasurements ?? []).filter((m) => !m.hidden)];
}

/** Trening zrobiony samodzielnie (stare zapisy: bez rozliczenia i bez wizyty). */
export function isSolo(db: Db, s: TrainingSession): boolean {
  return s.solo ?? (s.charge === 'brak' && !db.appointments.some((a) => a.sessionId === s.id));
}

/** Treningi klienta od najnowszego. */
export function sessionsOf(db: Db, clientId: string): TrainingSession[] {
  // w tym samym dniu nowszy zapis (dalej w tablicy) wyżej
  return db.sessions
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => s.clientId === clientId)
    .sort((a, b) => b.s.date.localeCompare(a.s.date) || (b.s.createdAt ?? '').localeCompare(a.s.createdAt ?? '') || b.i - a.i)
    .map(({ s }) => s);
}

export function lastSessionDate(db: Db, clientId: string): string | null {
  return sessionsOf(db, clientId)[0]?.date ?? null;
}

/** Plany treningowe klienta (bez listy dodatkowych treningów). */
export function plansOf(db: Db, clientId: string): Plan[] {
  return db.plans.filter((p) => p.clientId === clientId && !p.extra && !p.parallel);
}

/** Plany równoległe klienta (np. bieganie): działają obok głównego planu, każdy z własną kolejką jednostek. */
export function parallelPlansOf(db: Pick<Db, 'plans'>, clientId: string, activeOnly = true): Plan[] {
  return db.plans.filter((p) => p.clientId === clientId && p.parallel && !p.extra && !p.template && (!activeOnly || p.active));
}

/** Dodatkowe treningi klienta — jednostki poza planem, które trener może dopisywać w każdej chwili. */
export function extraPlanOf(db: Db, clientId: string): Plan | undefined {
  return db.plans.find((p) => p.clientId === clientId && p.extra);
}

export function newExtraPlan(clientId: string): Plan {
  return { id: uid(), clientId, name: 'Dodatkowe treningi', active: false, extra: true, weeks: [{ id: uid(), name: 'Dodatkowe', workouts: [] }] };
}

export interface ExtraState {
  /** done — zadany na dzień i wykonany · overdue — termin minął · due — termin przed nami · open — bez daty (do zrobienia w dowolnym momencie). */
  state: 'done' | 'overdue' | 'due' | 'open';
  /** Data wykonania (done / open: ostatnio) albo termin (due / overdue). */
  date?: ISODate;
}

/** Stan treningu poza planem. Zadany na dzień liczy się jako wykonany, gdy jest zapis od dnia przed terminem. */
export function extraState(k: PlanWorkout, extraId: string | undefined, sessions: TrainingSession[], today: ISODate): ExtraState {
  const done = sessions.filter((s) => (s.planId === extraId && s.workoutId === k.id) || (s.extraOf?.planId === extraId && s.extraOf?.workoutId === k.id)).sort((a, b) => b.date.localeCompare(a.date));
  if (!k.date) return { state: 'open', date: done[0]?.date };
  const since = k.assignedAt && k.assignedAt <= k.date ? k.assignedAt : addDays(k.date, -1);
  const hit = done.find((s) => s.date >= since);
  if (hit) return { state: 'done', date: hit.date };
  return { state: k.date < today ? 'overdue' : 'due', date: k.date };
}

/** Dodaje trening do listy „poza planem” (tworzy listę, jeśli jej nie ma). */
export function addExtraWorkout(db: Db, clientId: string, wo: PlanWorkout): Change[] {
  const extra = extraPlanOf(db, clientId) ?? newExtraPlan(clientId);
  const weeks = extra.weeks.length ? extra.weeks : [{ id: uid(), name: 'Dodatkowe', workouts: [] }];
  return savePlan(db, { ...extra, weeks: weeks.map((w, i) => (i === weeks.length - 1 ? { ...w, workouts: [...w.workouts, wo] } : w)) });
}

export function clientById(db: Db, id: string | null | undefined): Client | undefined {
  return db.clients.find((c) => c.id === id);
}

export interface PaymentRow extends Payment {
  client: Client;
}

export function allPayments(db: Db): PaymentRow[] {
  return db.clients
    .flatMap((client) => client.payments.map((p) => ({ ...p, client })))
    .sort((a, b) => (b.paidDate || b.date).localeCompare(a.paidDate || a.date));
}

export function paymentLabel(p: Payment): string {
  // własna nazwa wpisana przez trenera ma pierwszeństwo
  if (p.desc?.trim() && p.type !== 'pojedyncza') return p.desc.trim();
  if (p.type === 'inna') return 'Inna płatność';
  if (p.type === 'pakiet') return p.sessions ? `Pakiet ${p.sessions} ${plural(p.sessions, 'sesja', 'sesje', 'sesji')}` : 'Pakiet';
  if (p.type === 'abonament') {
    const m = p.month ? new Date(p.month + '-15T12:00:00').toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' }) : '';
    return `Abonament ${m}`.trim();
  }
  return p.desc || 'Sesja pojedyncza';
}

/* ---------- treningi ---------- */

export interface SessionSave {
  session: TrainingSession;
  isNew: boolean;
  /** Wizyta, z której zapisywany jest trening. */
  appointmentId?: string;
  /** Szukaj zaplanowanej wizyty z tego dnia, gdy nie podano `appointmentId` (domyślnie tak). */
  matchAppointment?: boolean;
  /** Kwota za sesję pojedynczą. */
  amount?: number;
  paidNow?: boolean;
}

/**
 * Zapis treningu z efektami ubocznymi (spec p. 4):
 * - wizyta → `done` + `sessionId` (wskazana lub planowana tego dnia),
 * - sesja pojedyncza z kwotą → nowa płatność,
 * - pakiet → komunikat o saldzie.
 */
export function saveSession(db: Db, s: SessionSave): { changes: Change[]; message: string } {
  let message = 'Trening zapisany.';
  let session = withClubRate(db, s.session);
  if (session.exercises.some((e) => e.name !== cleanExName(e.name))) session = { ...session, exercises: session.exercises.map((e) => ({ ...e, name: cleanExName(e.name) })) };
  if (!s.isNew) {
    // poprawka zapisanego treningu: „sesja pojedyncza” bez płatności — dopisujemy ją teraz (np. zapomniana przy zapisie)
    const client = clientById(db, session.clientId);
    if (client && session.charge === 'pojedyncza' && s.amount && !sessionPayment(db, session)) {
      const pay = singleSessionPayment(uid(), session.date, s.amount, !!s.paidNow, `Sesja ${fmtDay(session.date)}`);
      session = { ...session, paymentId: pay.id };
      return { changes: [put('sessions', session), put('clients', { ...client, payments: [...client.payments, pay] })], message: s.paidNow ? 'Zapisano. Płatność opłacona.' : 'Zapisano. Płatność czeka w „Do zapłaty”.' };
    }
    return { changes: [put('sessions', session)], message };
  }
  session = { ...session, createdAt: session.createdAt ?? new Date().toISOString() };
  const changes: Change[] = [];

  const appt =
    db.appointments.find((a) => a.id === s.appointmentId) ??
    // trening samodzielny nie „zjada” zaplanowanej wizyty z trenerem tego dnia
    (s.matchAppointment === false || session.solo ? undefined : db.appointments.find((a) => a.clientId === session.clientId && a.date === session.date && a.status === 'planned' && !a.kind));
  // wizyta ma już inny zapisany trening (np. wpisany ręcznie w trakcie treningu na żywo) — powiązanie zostaje przy pierwszym
  const linkedElsewhere = !!appt?.sessionId && appt.sessionId !== session.id && db.sessions.some((x) => x.id === appt.sessionId);
  if (appt && !linkedElsewhere) changes.push(put('appointments', { ...appt, status: 'done', sessionId: session.id }));

  let client = clientById(db, session.clientId);
  // wizyta była „Nieobecność” z pobraniem z pakietu, a trening się jednak odbył — pobranie znika (inaczej schodzą 2 wejścia)
  const dropCharge = !!appt && !linkedElsewhere && !!client?.noShowCharges?.includes(appt.id);
  if (client && dropCharge) client = { ...client, noShowCharges: client.noShowCharges!.filter((x) => x !== appt!.id) };
  if (client && session.charge === 'pojedyncza' && s.amount) {
    const pay = singleSessionPayment(uid(), session.date, s.amount, !!s.paidNow, `Sesja ${fmtDay(session.date)}`);
    session = { ...session, paymentId: pay.id };
    client = { ...client, payments: [...client.payments, pay] };
    changes.push(put('clients', client));
    message = s.paidNow ? 'Trening zapisany i opłacony.' : 'Trening zapisany, płatność czeka w „Do zapłaty”.';
  }
  else if (client && dropCharge) changes.push(put('clients', client));
  if (client && session.charge === 'pakiet') {
    const pk = packageStatus(client, sessionsOf(db, client.id));
    if (pk) message = packageMessage(pk.left);
  }
  return { changes: [put('sessions', session), ...changes], message };
}

/** Trening „przez klub” zapamiętuje stawkę klubu z chwili zapisu (albo zmiany miejsca). */
function withClubRate(db: Db, session: TrainingSession): TrainingSession {
  if (session.charge !== 'klub') {
    if (session.clubRate == null) return session;
    const { clubRate: _drop, ...rest } = session;
    return rest;
  }
  const prev = db.sessions.find((x) => x.id === session.id);
  if (session.clubRate != null && prev?.locationId === session.locationId && prev?.charge === 'klub') return session;
  const loc = db.locations.find((l) => l.id === session.locationId && l.kind === 'klub');
  return { ...session, clubRate: loc?.clubRate };
}

/** Ten sam trening z planu zapisany już tego dnia (ostrzeżenie przed drugim zapisem). */
export function savedSameDay(db: Db, clientId: string, planId: string | undefined, workoutId: string | undefined, date: ISODate): TrainingSession | undefined {
  if (!planId || !workoutId) return undefined;
  return db.sessions.find((s) => s.clientId === clientId && s.planId === planId && s.workoutId === workoutId && s.date === date);
}
const dupText = (s: TrainingSession) => `„${s.workoutName || 'Ten trening'}” jest już zapisany dziś${s.createdAt ? ` (o ${new Date(s.createdAt).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })})` : ''}. Zapisać go drugi raz? Drugi zapis nie przesunie planu. Żeby coś poprawić, otwórz zapisany trening w historii.`;
export { dupText };

/** Problem z rozliczeniem „przez klub”: miejsce musi być klubem. */
export function chargeProblem(db: Db, charge: string, locationId?: string): string | null {
  if (charge !== 'klub') return null;
  if (!db.locations.some((l) => l.id === locationId && l.kind === 'klub')) return 'Rozliczenie „przez klub” wymaga miejsca, które jest klubem. Wybierz klub albo zmień rozliczenie.';
  return null;
}

/** Płatność utworzona przy zapisie treningu (sesja pojedyncza), jeśli nadal istnieje. */
export function sessionPayment(db: Db, s: TrainingSession) {
  if (!s.paymentId) return undefined;
  const client = clientById(db, s.clientId);
  const payment = client?.payments.find((p) => p.id === s.paymentId);
  return client && payment ? { client, payment } : undefined;
}

/** Usunięcie treningu; powiązana wizyta wraca do `planned`, opcjonalnie znika też jego płatność. */
export function deleteSession(db: Db, id: string, removePayment = false): Change[] {
  const changes: Change[] = [del('sessions', id)];
  const s = db.sessions.find((x) => x.id === id);
  const sp = s && removePayment ? sessionPayment(db, s) : undefined;
  if (sp) changes.push(put('clients', { ...sp.client, payments: sp.client.payments.filter((p) => p.id !== sp.payment.id) }));
  for (const a of db.appointments.filter((x) => x.sessionId === id)) {
    const { sessionId: _drop, ...rest } = a;
    changes.push(put('appointments', { ...rest, status: 'planned' }));
  }
  return changes;
}

const clock = (min: number) => {
  const t = Math.round(min * 60);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

const REL_PCTS = [5, 10, 15, 20, 25, 30];

/** Back-off / drop z zapisu: ciężar względem poprzedniej serii głównej jako „-10%”, gdy tak wychodzi po zaokrągleniu. */
function relSpec(load: number | undefined, ref: number | undefined, name: string, per?: 'one' | 'sum'): string | null {
  if (!load || !ref || load >= ref) return null;
  for (const p of REL_PCTS) if (Math.abs(roundReal(ref * (1 - p / 100), name, per) - load) < 0.01) return `-${p}%`;
  return null;
}

/**
 * Zapis treningu jako jednostka do zrobienia (te same ćwiczenia i serie): typ serii (top / back-off / AMRAP…) zostaje,
 * back-off zapisany względnie („-10%”), gdy tak wychodzi z ciężarów; RPE z przecinkiem. Gdy podano plany, a trening
 * pochodzi z jednostki planu — zapis względny i docelowe RPE z planu (ciężary bezwzględne z wykonania).
 */
export function sessionToWorkout(s: TrainingSession, plans?: Plan[]): PlanWorkout {
  const src = s.planId && s.workoutId ? plans?.find((p) => p.id === s.planId)?.weeks.flatMap((w) => w.workouts).find((k) => k.id === s.workoutId) : undefined;
  return {
    id: uid(),
    name: s.workoutName?.trim() || `Trening z ${fmtDay(s.date)}`,
    exercises: s.exercises
      .filter((e) => e.name.trim())
      .map((e, i, all) => {
        const per = loadPerOf({ name: e.name, loadPer: e.loadPer, cardio: e.cardio });
        const planGroups = src ? expandSets(src.exercises.find((x) => x.name === e.name)?.groups ?? []) : [];
        let ref: number | undefined;
        // superseria / obwód z zapisu (etykiety „C1”, „C2”, „C3”): ćwiczenie zostaje połączone z poprzednim
        const blk = (l?: string) => l?.trim().match(/^([A-Z]+)(\d+)$/);
        const cur = blk(e.label);
        const prev = blk(all[i - 1]?.label);
        return {
          id: uid(),
          name: e.name,
          ...(cur && prev && cur[1] === prev[1] && Number(cur[2]) === Number(prev[2]) + 1 ? { linked: true } : {}),
          rest: e.rest,
          notes: e.notes,
          perSide: e.perSide,
          loadPer: e.loadPer,
          cardio: e.cardio,
          groups: e.setsLog?.length
            ? e.setsLog.map((x, i) => {
                const lbl = (SET_TYPES as readonly string[]).includes(x.label ?? '') ? (x.label as SetType) : undefined;
                const type: SetType = x.warmup || lbl === 'Rozgrzewka' ? 'Rozgrzewka' : e.cardio ? (x.label === 'Schłodzenie' || x.label === 'Przerwa' ? x.label : 'Robocze') : lbl ?? 'Robocze';
                const pg = planGroups[i] && planGroups[i].type === type ? planGroups[i] : undefined;
                let load = e.cardio ? (x.dist != null ? String(x.dist).replace('.', ',') : '') : x.load != null ? String(x.load) : '';
                if (!e.cardio && type !== 'Rozgrzewka') {
                  if (type === 'Back-off' || type === 'Drop set') {
                    const rel = pg && /^[+-]\s*\d/.test(pg.load.trim()) ? pg.load.trim() : relSpec(x.load, ref, e.name, per);
                    if (rel) load = rel;
                    if (type === 'Drop set' && x.load) ref = x.load;
                  } else if (x.load) ref = x.load;
                }
                // RPE: docelowe z planu (back-off / każda seria), inaczej wynik z zapisu — dla biegu nie (wynik to nie cel)
                const rpe = e.cardio ? '' : pg?.rpe?.trim() ? pg.rpe.trim() : x.rpe != null ? fnum(x.rpe, 1) : '';
                return {
                  type,
                  sets: '1',
                  // seria na czas zostaje na czas („60 s”), lewa/prawa jako „30/20”; cardio: czas jak w zegarku (3:05)
                  reps: e.cardio
                    ? x.reps != null ? (Number.isInteger(x.reps) ? String(x.reps) : clock(x.reps)) : ''
                    : x.complex ?? (x.reps != null ? `${x.reps}${x.repsR != null ? `/${x.repsR}` : ''}${x.unit ? ` ${x.unit}` : ''}` : ''),
                  // cardio: „ciężar” w planie = dystans (km)
                  load,
                  rpe,
                };
              })
            : [{ type: 'Robocze' as const, sets: e.sets || '1', reps: e.reps ?? '', load: e.load ?? '', rpe: e.rpe ?? '' }],
        };
      }),
  };
}

/**
 * „Oznacz jako niewykonany”: usuwa zapis. Trening spoza planu wraca jako jednostka
 * do „Dodatkowych treningów”, żeby nie zniknął z listy (trening z planu wraca sam).
 */
export function undoSession(db: Db, id: string, removePayment = false): Change[] {
  const changes = deleteSession(db, id, removePayment);
  const s = db.sessions.find((x) => x.id === id);
  if (!s || (s.planId && db.plans.some((p) => p.id === s.planId)) || !s.exercises.some((e) => e.name.trim())) return changes;
  const wo = sessionToWorkout(s);
  // powtórka jednostki z planu — wraca sama przez plan, nie dublujemy jej w dodatkowych
  if (s.workoutName && plansOf(db, s.clientId).some((p) => p.weeks.some((w) => w.workouts.some((k) => k.name === s.workoutName)))) return changes;
  const extra = extraPlanOf(db, s.clientId) ?? newExtraPlan(s.clientId);
  const sig = (k: { exercises: { name: string }[] }) => k.exercises.map((e) => e.name.trim().toLowerCase()).join('|');
  const same = extra.weeks.flatMap((w) => w.workouts).filter((k) => k.name === wo.name);
  if (same.some((k) => sig(k) === sig(wo))) return changes; // ten sam trening już jest na liście
  if (same.length) wo.name = `${wo.name} (${fmtDay(s.date)})`;
  const weeks = extra.weeks.length ? extra.weeks : [{ id: uid(), name: 'Dodatkowe', workouts: [] }];
  changes.push(put('plans', { ...extra, weeks: weeks.map((w, i) => (i === weeks.length - 1 ? { ...w, workouts: [...w.workouts, wo] } : w)) }));
  return changes;
}

/* ---------- kalendarz ---------- */

/** Zapis wizyty; dla nowej z powtarzaniem tworzy serię co tydzień. */
export function saveAppointment(appt: Appointment, repeatWeeks: number): Change[] {
  if (repeatWeeks <= 1) return [put('appointments', appt)];
  const seriesId = uid();
  return weeklyDates(appt.date, repeatWeeks).map((date, i) =>
    put('appointments', { ...appt, id: i === 0 ? appt.id : uid(), date, seriesId, ...(i ? { planRef: undefined, repeatOf: undefined } : {}) }),
  );
}

/** Wizyty z tego samego terminu w parze / grupie (z tą wizytą włącznie). */
export function groupOf(appts: Appointment[], a: Appointment): Appointment[] {
  if (!a.groupId) return [a];
  const g = appts.filter((x) => x.groupId === a.groupId && x.date === a.date);
  return g.some((x) => x.id === a.id) ? g : [a, ...g];
}

/**
 * Zapis wizyty w parze / grupie: ta wizyta + partnerzy w tym samym terminie (godzina, czas, miejsce, powtarzanie).
 * Każdy ma własną wizytę (status, rozliczenie, trening). Usunięty partner: wizyta zaplanowana bez treningu znika,
 * inaczej zostaje jako zwykła (bez pary).
 */
export function saveGroupAppointments(db: Db, draft: Appointment, partnerIds: string[], repeatWeeks: number, original?: Appointment): Change[] {
  const ids = [...new Set(partnerIds.filter((id) => id && id !== draft.clientId))];
  const before = original ? groupOf(db.appointments, original).filter((x) => x.id !== draft.id) : [];
  if (!ids.length) {
    // bez partnerów — zwykła wizyta; dotychczasowi partnerzy odłączeni
    return [...saveAppointment({ ...draft, groupId: undefined }, repeatWeeks), ...before.flatMap((x) => dropPartner(x))];
  }
  const groupId = draft.groupId ?? original?.groupId ?? uid();
  const main = { ...draft, groupId };
  const changes: Change[] = [];
  if (repeatWeeks > 1) {
    // seria: dla każdego tygodnia osobne wizyty partnerów z tym samym groupId (grupa = groupId + data)
    const seriesId = uid();
    const dates = weeklyDates(main.date, repeatWeeks);
    for (const [i, date] of dates.entries()) {
      changes.push(put('appointments', { ...main, id: i === 0 ? main.id : uid(), date, seriesId, ...(i ? { planRef: undefined, repeatOf: undefined } : {}) }));
      for (const cid of ids) changes.push(put('appointments', { ...main, id: uid(), clientId: cid, date, seriesId: `${seriesId}:${cid}`, sessionId: undefined, status: 'planned', note: undefined, planRef: undefined, repeatOf: undefined }));
    }
    return changes;
  }
  changes.push(put('appointments', main));
  for (const cid of ids) {
    const prev = before.find((x) => x.clientId === cid);
    const same = { date: main.date, time: main.time, duration: main.duration, locationId: main.locationId, location: main.location, groupId };
    // partner, który odwołał albo ma już zapisany trening, zostaje w swoim terminie (jak przy szybkim przesunięciu)
    if (prev && (prev.status !== 'planned' || prev.sessionId)) {
      changes.push(put('appointments', prev.date === main.date && prev.time === main.time ? { ...prev, groupId } : { ...prev, groupId: undefined }));
      continue;
    }
    changes.push(put('appointments', prev ? { ...prev, ...same } : { ...main, ...same, id: uid(), clientId: cid, status: 'planned', sessionId: undefined, seriesId: undefined, note: undefined, planRef: undefined, repeatOf: undefined }));
  }
  for (const x of before.filter((x) => !ids.includes(x.clientId))) changes.push(...dropPartner(x));
  return changes;
}

function dropPartner(a: Appointment): Change[] {
  return a.status === 'planned' && !a.sessionId ? [del('appointments', a.id)] : [put('appointments', { ...a, groupId: undefined })];
}

/** Zmiana godziny / czasu / miejsca w tej i kolejnych zaplanowanych wizytach serii. */
export function updateSeries(db: Db, appt: Appointment): Change[] {
  if (!appt.seriesId) return [put('appointments', appt)];
  // także partnerzy z tej samej pary / grupy (ich seria: `${seriesId}:${clientId}`)
  const later = db.appointments.filter(
    (a) => (a.seriesId === appt.seriesId || (!!appt.groupId && a.groupId === appt.groupId && a.seriesId?.startsWith(`${appt.seriesId}:`))) && a.id !== appt.id && a.date > appt.date && a.status === 'planned',
  );
  return [
    put('appointments', appt),
    ...later.map((a) => put('appointments', { ...a, time: appt.time, duration: appt.duration, locationId: appt.locationId, location: appt.location })),
  ];
}

/** „Cofnij” po zapisie zmian: poprzednie wersje zmienionych wizyt i planów (przesunięcie wizyty przesuwa też jednostkę planu). */
export function undoChanges(db: Db, changes: Change[]): Change[] {
  const out: Change[] = [];
  for (const c of changes) {
    if (c.op !== 'put') continue;
    const id = (c.item as { id: string }).id;
    if (c.col === 'appointments') {
      const prev = db.appointments.find((x) => x.id === id);
      out.push(prev ? put(c.col, prev) : del(c.col, id));
    } else if (c.col === 'plans') {
      const prev = db.plans.find((x) => x.id === id);
      out.push(prev ? put(c.col, prev) : del(c.col, id));
    } else if (c.col === 'clients') {
      // przesunięcie serii przenosi też stały termin w karcie podopiecznego
      const prev = db.clients.find((x) => x.id === id);
      if (prev) out.push(put(c.col, prev));
    }
  }
  return out;
}

/** Usunięcie wizyty albo całej przyszłej części serii. */
export function deleteAppointment(db: Db, appt: Appointment, wholeSeries: boolean, withPartners = false): Change[] {
  // partnerzy z pary: ich zaplanowane wizyty bez treningu (w tym terminie albo w całej serii)
  const partners = withPartners && appt.groupId
    ? db.appointments.filter((a) => a.groupId === appt.groupId && a.id !== appt.id && a.status === 'planned' && !a.sessionId && (wholeSeries ? a.date >= appt.date : a.date === appt.date))
    : [];
  // „tę i kolejne”: wskazana wizyta zawsze, z dalszych tylko zaplanowane
  const own = !wholeSeries || !appt.seriesId ? [appt] : db.appointments.filter((a) => a.seriesId === appt.seriesId && a.date >= appt.date && (a.id === appt.id || a.status === 'planned'));
  const gone = [...own, ...partners.filter((p) => !own.some((o) => o.id === p.id))];
  // usunięta wizyta nie zostawia pobrania z pakietu (nieobecność / późne odwołanie) — wejście wraca
  const ids = new Set(gone.map((a) => a.id));
  // „tę i kolejne” ze stałego terminu kończy też sam termin: inaczej za kilka tygodni wizyty dopisałyby się znowu
  const ended = new Set(wholeSeries ? gone.filter((a) => a.seriesId?.startsWith('st-')).map((a) => a.seriesId!.slice(3)) : []);
  const clients = db.clients
    .filter((c) => c.noShowCharges?.some((x) => ids.has(x)) || c.standing?.some((s) => ended.has(s.id)))
    .map((c) => put('clients', { ...c, ...(c.noShowCharges ? { noShowCharges: c.noShowCharges.filter((x) => !ids.has(x)) } : {}), ...(c.standing ? { standing: c.standing.filter((s) => !ended.has(s.id)) } : {}) }));
  return [...gone.map((a) => del('appointments', a.id)), ...clients];
}

/* ---------- plany ---------- */

/** Zapis planu; aktywny może być tylko jeden główny plan klienta (plany równoległe działają obok). */
/** Nazwa ćwiczenia bez spacji na brzegach i podwójnych spacji („Przysiad ” ≠ „Przysiad” rozbijało historię na dwa ćwiczenia). */
export const cleanExName = (n: string) => n.replace(/\s+/g, ' ').trim();
const cleanPlanNames = (plan: Plan): Plan =>
  plan.weeks.some((w) => w.workouts.some((k) => k.exercises.some((e) => e.name !== cleanExName(e.name))))
    ? { ...plan, weeks: plan.weeks.map((w) => ({ ...w, workouts: w.workouts.map((k) => ({ ...k, exercises: k.exercises.map((e) => (e.name === cleanExName(e.name) ? e : { ...e, name: cleanExName(e.name) })) })) })) }
    : plan;

/**
 * Ćwiczenia z zasadą dokładania: gdy trener zmienił kg, zapamiętujemy kiedy (jego nowszy wpis wygrywa z zasadą).
 * Kopia tygodnia z tymi samymi kg nie jest zmianą.
 */
function stampKg(before: Plan | undefined, plan: Plan): Plan {
  if (!before || !plan.weeks.some((w) => w.workouts.some((k) => k.exercises.some((e) => e.rule)))) return plan;
  const old = before.weeks.flatMap((w) => w.workouts.flatMap((k) => k.exercises));
  const byId = new Map(old.map((e) => [e.id, e] as const));
  const at = new Date().toISOString();
  return {
    ...plan,
    weeks: plan.weeks.map((w) => ({
      ...w,
      workouts: w.workouts.map((k) => ({
        ...k,
        exercises: k.exercises.map((e) => {
          const kg = e.rule ? mainKg(e.groups) : null;
          if (kg == null) return e;
          const prev = byId.get(e.id);
          const same = prev ? mainKg(prev.groups) === kg : old.some((o) => o.name === e.name && mainKg(o.groups) === kg);
          return same ? e : { ...e, kgAt: at };
        }),
      })),
    })),
  };
}

export function savePlan(db: Db, plan: Plan): Change[] {
  plan = stampKg(db.plans.find((p) => p.id === plan.id), cleanPlanNames(plan));
  // włączony ręcznie albo w dniu startu — dalej zwykły aktywny plan
  const changes: Change[] = [put('plans', { ...plan, ...(plan.active ? { autoStart: undefined } : {}), updatedAt: new Date().toISOString() })];
  if (plan.active && !plan.extra && !plan.parallel) {
    for (const o of db.plans.filter((p) => p.clientId === plan.clientId && p.id !== plan.id && p.active && !p.extra && !p.parallel)) {
      changes.push(put('plans', { ...o, active: false }));
    }
  }
  return changes;
}

/** Głęboka kopia planu z nowymi id (duplikat planu). */
export function clonePlan(plan: Plan, name: string): Plan {
  return {
    ...plan,
    id: uid(),
    name,
    passFrom: undefined,
    notice: undefined,
    gsheet: undefined,
    active: false,
    updatedAt: new Date().toISOString(),
    weeks: plan.weeks.map((w) => cloneWeek(w, w.name)),
  };
}

export function cloneWeek(w: Plan['weeks'][number], name: string, mode: Progression = 'none'): Plan['weeks'][number] {
  return {
    id: uid(),
    name,
    // zwykła kopia lżejszego tygodnia dalej jest lżejsza (inaczej „Lżejszy tydzień” zmniejszyłby ją drugi raz)
    ...(w.lighter && mode === 'none' ? { lighter: w.lighter } : {}),
    workouts: w.workouts.map(({ skipped: _s, unskipped: _u, redoFrom: _r, moved: _m, ...k }) => ({
      ...k,
      id: uid(),
      exercises: k.exercises.map((e) => {
        // bieg / cardio: progresja objętości odcinków (czas, dystans, powtórzenia), nie kilogramów
        if (e.cardio ?? cardioByName(e.name)) return { ...e, id: uid(), groups: e.groups.map((g) => progressCardio(g, mode)) };
        let groups = e.groups.map((g) => progressGroup(g, mode, e));
        // deload przy seriach rozpisanych pojedynczo: jedna seria robocza mniej
        const work = groups.filter((g) => g.type !== 'Rozgrzewka');
        if (mode === 'deload' && work.length > 1 && work.every((g) => !g.sets || g.sets === '1')) {
          // odpada ostatnia zwykła seria (robocza / back-off), nie AMRAP ani seria główna
          const plain = work.filter((g) => g.type === 'Robocze' || g.type === 'Back-off');
          const drop = plain.length ? plain[plain.length - 1] : work[work.length - 1];
          const last = groups.lastIndexOf(drop);
          groups = groups.filter((_, i) => i !== last);
        }
        return { ...e, id: uid(), groups };
      }),
    })),
  };
}

/** Nazwa kolejnego tygodnia: „Tydzień 1” → „Tydzień N+1” (N = najwyższy numer w planie); inaczej „(kopia)”. */
export function nextWeekName(weeks: { name: string }[], name: string): string {
  const m = name.match(/^(\D*?)(\d+)(\D*)$/);
  if (!m) return `${name} (kopia)`;
  const nums = weeks.map((w) => w.name.match(/^(\D*?)(\d+)/)).filter((x): x is RegExpMatchArray => !!x && x[1] === m[1]).map((x) => parseInt(x[2], 10));
  return `${m[1]}${Math.max(parseInt(m[2], 10), ...nums) + 1}`;
}

export type Progression = 'none' | 'load2' | 'load5' | 'rep' | 'rpe' | 'deload';
export const PROGRESSIONS: [Progression, string][] = [
  ['none', 'bez zmian'],
  ['load2', '+2,5% ciężaru (na czas: +5 s; bieg: ~+5% czasu / dystansu)'],
  ['load5', '+5% ciężaru (na czas: +10 s; bieg: ~+10%)'],
  ['rep', '+1 powtórzenie (na czas: +5 s; bieg: +1 odcinek)'],
  ['rpe', '+0,5 RPE'],
  ['deload', 'deload (−1 seria, −10% ciężaru, RPE −2; na czas: −20%; bieg: −20% lub −1 odcinek, RPE −1)'],
];

const fmtN = (v: number) => String(Math.round(v * 10) / 10).replace('.', ',');

/** Czas odcinka biegu po zmianie: od 5 min — pełne minuty, krótsze odcinki co 15 s. */
function roundRunMin(min: number): number {
  return min >= 5 ? Math.max(1, Math.round(min)) : Math.max(0.25, Math.round(min * 4) / 4);
}

/**
 * Odcinek biegu po progresji: +5% / +10% czasu lub dystansu części głównej (zasada ok. 10% tygodniowo) — dystans
 * zaokrąglony do 100 m, czas do pełnych minut (krótkie odcinki co 15 s); +1 powtórzenie = +1 odcinek interwału
 * (bieg ciągły: +10%); +0,5 RPE; deload: interwał −1 odcinek, bieg ciągły −20% czasu / dystansu, RPE −1.
 * Rozgrzewka, schłodzenie i trucht zostają bez zmian.
 */
export function progressCardio(g: SetGroup, mode: Progression): SetGroup {
  if (mode === 'none' || g.type !== 'Robocze') return { ...g };
  const out = { ...g };
  const n = parseInt(g.sets || '1', 10) || 1;
  const scale = (f: number) => {
    const d = parseDur(g.reps);
    if (d != null) {
      let m = roundRunMin(d * f);
      // bieg ciągły: przy wzroście co najmniej minuta więcej (zaokrąglenie nie zjada progresji)
      if (f > 1 && m <= d && n === 1) m = Math.floor(d) + 1;
      out.reps = fmtMin(m);
    }
    const km = parseKm(g.load);
    // w metrach zostaje w metrach, w km — w km; zawsze co 100 m
    const meters = /\d\s*m$/i.test(g.load.trim()) || (km != null && !/km/i.test(g.load) && parseFloat(g.load.replace(',', '.')) >= 100);
    if (km != null) {
      let m100 = Math.max(1, Math.round((km * f * 1000) / 100));
      if (f > 1 && m100 * 100 <= km * 1000 && n === 1) m100 = Math.floor((km * 1000) / 100) + 1;
      out.load = meters || m100 < 10 ? `${m100 * 100} m` : fmtN(m100 / 10);
    }
  };
  const rpe = g.rpe ? parseFloat(g.rpe.replace(',', '.')) : null;
  if (mode === 'load2') scale(1.05);
  else if (mode === 'load5') scale(1.1);
  else if (mode === 'rep') {
    if (n > 1) out.sets = String(n + 1);
    else scale(1.1);
  } else if (mode === 'rpe') {
    if (rpe != null) out.rpe = fmtN(Math.min(10, rpe + 0.5));
  } else if (mode === 'deload') {
    if (n > 1) out.sets = String(n - 1);
    else scale(0.8);
    if (rpe != null) out.rpe = fmtN(Math.max(2, rpe - 1));
  }
  return out;
}

/** Minuty do zapisu w planie: pełne „44”, z sekundami „3:15”. */
function fmtMin(min: number): string {
  const s = Math.round(min * 60 / 5) * 5;
  return s % 60 === 0 ? String(s / 60) : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Czas serii po zmianie: „45 s” → „50 s”, „1:30” → „1:35”, „20 s/str.” → „25 s/str.”; zapis bez jednostki zostaje bez jednostki. */
function shiftTime(reps: string, fn: (sec: number) => number): string | null {
  const m = reps.trim().match(/^(.*?)(\s*\/\s*str\.?|\s+na\s+stronę)?$/i);
  const core = (m?.[1] ?? reps).trim();
  const suffix = m?.[2] ?? '';
  const sec = secOf(core);
  if (sec == null || sec <= 0) return null;
  const v = Math.max(5, Math.round(fn(sec) / 5) * 5);
  const plain = /^\d+$/.test(core);
  return `${plain ? String(v) : fmtSec(v)}${suffix}`;
}

/**
 * Seria planu po progresji (kg, % 1RM, powtórzenia, RPE); zapis względny („-10%”) zostaje. Ciężar w realnych krokach
 * (sztanga 2,5 kg, hantle 1–2 kg, małe ciężary < 20 kg co 0,5–1 kg), przy wzroście co najmniej jeden krok.
 * Ćwiczenie na czas (`ex`): „+1 powtórzenie” / +2,5% → +5 s, +5% → +10 s, deload −20% czasu (i −1 seria).
 */
/** Zmiana ciężaru o procent; skok o więcej niż 30% (np. hantelka 1 kg → 2 kg przy +5%) — ciężar bez zmian. */
function safeScale(kg: number, f: number, name: string, per?: 'one' | 'sum'): number {
  const v = scaleLoad(kg, f, name, per);
  return kg > 0 && Math.abs(v - kg) / kg > 0.3 ? kg : v;
}

export function progressGroup(g: SetGroup, mode: Progression, ex?: Pick<PlanExercise, 'name' | 'groups' | 'timed' | 'cardio' | 'loadPer'>): SetGroup {
  if (mode === 'none' || g.type === 'Rozgrzewka') return { ...g };
  const out = { ...g };
  const name = ex?.name ?? '';
  const per = ex ? loadPerOf(ex) : undefined;
  const kg = /^\s*\d+(?:[.,]\d+)?\s*(kg)?\s*$/i.test(g.load) ? parseFloat(g.load.replace(',', '.')) : null;
  const pct = g.load.match(/^\s*(\d+(?:[.,]\d+)?)\s*%\s*$/);
  const pctV = pct ? parseFloat(pct[1].replace(',', '.')) : null;
  const rpe = g.rpe ? parseFloat(g.rpe.replace(',', '.')) : null;
  const timed = ex ? isTimed(ex) && shiftTime(g.reps, (x) => x) != null : false;
  if (timed && mode !== 'rpe') {
    if (mode === 'load2' || mode === 'rep') out.reps = shiftTime(g.reps, (x) => x + 5)!;
    else if (mode === 'load5') out.reps = shiftTime(g.reps, (x) => x + 10)!;
    else if (mode === 'deload') {
      out.reps = shiftTime(g.reps, (x) => x * 0.8)!;
      const n = parseInt(g.sets || '1', 10);
      if (Number.isFinite(n) && n > 1) out.sets = String(n - 1);
      if (rpe != null) out.rpe = fmtN(Math.max(5, rpe - 2));
    }
    return out;
  }
  if (mode === 'load2' || mode === 'load5') {
    const f = mode === 'load2' ? 0.025 : 0.05;
    const rg = g.load.match(/^\s*(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)\s*(kg)?\s*$/i);
    if (kg != null) out.load = fmtN(safeScale(kg, f, name, per));
    else if (rg) out.load = `${fmtN(safeScale(parseFloat(rg[1].replace(',', '.')), f, name, per))}–${fmtN(safeScale(parseFloat(rg[2].replace(',', '.')), f, name, per))}`;
    else if (pctV != null) out.load = `${fmtN(pctV + f * 100)}%`;
  } else if (mode === 'rep') {
    const m = g.reps.trim().match(/^(\d+)(\s*\/\s*str\.?)?$/i);
    // zakres („8–12”, „12-15/str.”) przesuwa się cały: 9–13
    const r = g.reps.trim().match(/^(\d+)\s*[–-]\s*(\d+)(\s*\/\s*str\.?)?$/i);
    if (m) out.reps = `${parseInt(m[1], 10) + 1}${m[2] ?? ''}`;
    else if (r) out.reps = `${parseInt(r[1], 10) + 1}–${parseInt(r[2], 10) + 1}${r[3] ?? ''}`;
  } else if (mode === 'rpe') {
    if (rpe != null) out.rpe = fmtN(Math.min(10, rpe + 0.5));
  } else if (mode === 'deload') {
    const n = parseInt(g.sets || '1', 10);
    if (Number.isFinite(n) && n > 1) out.sets = String(n - 1);
    if (kg != null) out.load = fmtN(safeScale(kg, -0.1, name, per));
    else if (pctV != null) out.load = `${fmtN(Math.round(pctV * 0.9 * 2) / 2)}%`; // −10% ciężaru, nie −10 punktów
    if (rpe != null) out.rpe = fmtN(Math.max(5, rpe - 2));
  }
  return out;
}

/* ---------- płatności ---------- */

export function setPaymentStatus(client: Client, paymentId: string, paid: boolean, today: string, method?: Payment['method']): Change {
  return put('clients', {
    ...client,
    payments: client.payments.map((p) =>
      p.id === paymentId ? { ...p, status: paid ? 'paid' : 'due', paidDate: paid ? today : undefined, ...(paid && method ? { method } : {}) } : p,
    ),
  });
}

/**
 * Termin jednostki planu: dzień (jednostka przeniesiona na ten dzień) i opcjonalnie godzina — wizyta w kalendarzu
 * powiązana z jednostką. Ponowna zmiana terminu przesuwa tę samą wizytę (nie tworzy drugiej); wizyta już
 * zaplanowana tego dnia u podopiecznego zostaje podpięta zamiast dublowania.
 */
export function scheduleWorkout(db: Db, plan: Plan, workoutId: string, date: string, time: string, from?: string): Change[] {
  const changes: Change[] = [...savePlan(db, moveWorkoutInPlan(plan, workoutId, date, from, 'trainer'))];
  const client = db.clients.find((c) => c.id === plan.clientId);
  const open = (a: Appointment) => a.clientId === plan.clientId && a.status === 'planned' && !a.sessionId;
  const linked = db.appointments.find((a) => open(a) && a.planRef?.planId === plan.id && a.planRef.workoutId === workoutId);
  const t = time.trim() ? time.trim().padStart(5, '0') : '';
  if (linked) {
    if (linked.date !== date || (t && linked.time !== t)) changes.push(put('appointments', { ...linked, date, time: t || linked.time }));
    return changes;
  }
  if (!t) return changes;
  const sameDay = db.appointments.find((a) => open(a) && a.date === date && !a.planRef && !a.kind);
  if (sameDay) changes.push(put('appointments', { ...sameDay, time: t, planRef: { planId: plan.id, workoutId } }));
  else changes.push(put('appointments', { id: uid(), clientId: plan.clientId, date, time: t, duration: 60, status: 'planned', locationId: client?.locationId, planRef: { planId: plan.id, workoutId } }));
  return changes;
}

/** Wizyta powiązana z jednostką planu (zaplanowana, jeszcze bez treningu). */
export function workoutAppointment(db: Pick<Db, 'appointments'>, planId: string, workoutId: string): Appointment | undefined {
  return db.appointments.find((a) => a.status === 'planned' && !a.sessionId && a.planRef?.planId === planId && a.planRef.workoutId === workoutId);
}

/** Wizyta umówiona na jednostkę planu przeniesiona na inny dzień — jednostka idzie razem z nią. */
export function followPlan(db: Db, before: Appointment, date: string): Change[] {
  if (!before.planRef || before.date === date || before.status !== 'planned' || before.sessionId) return [];
  const plan = db.plans.find((p) => p.id === before.planRef!.planId);
  if (!plan || !plan.weeks.some((w) => w.workouts.some((k) => k.id === before.planRef!.workoutId))) return [];
  return savePlan(db, moveWorkoutInPlan(plan, before.planRef.workoutId, date, before.date, 'trainer'));
}

/** Co uruchomić na wizycie: przypisana jednostka (plan / zadany) albo powtórka zapisanego treningu. */
export function apptStart(a: Pick<Appointment, 'planRef' | 'repeatOf'>): RunStart | undefined {
  if (a.planRef) return { planId: a.planRef.planId, workoutId: a.planRef.workoutId };
  if (a.repeatOf) return { repeatSessionId: a.repeatOf };
  return undefined;
}
