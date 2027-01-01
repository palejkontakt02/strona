import type { Appointment, Client, ISODate, Plan, TrainingSession } from '../domain';
import { plural } from '../format';
import { weekCount } from './adherence';
import { packageStatus } from './billing';
import { plansToRenew } from './dashboard';
import { addDays, weekStart, localDay } from './dates';
import { dowShort, freeSlots, type WorkHours } from './freeSlots';
import { records } from './strength';

/* Niedzielny przegląd tygodnia trenera: liczby, co się udało, do kogo się odezwać i co czeka w przyszłym tygodniu. */

export interface ReviewWin {
  clientId?: string;
  name: string;
  text: string;
}
export interface ReviewReach {
  clientId: string;
  name: string;
  why: string;
  action: 'Napisz' | 'Przypomnij';
}
export interface WeekReview {
  from: ISODate;
  to: ISODate;
  visits: number;
  visitsDelta: number;
  planDone: number;
  planTotal: number;
  paid: number;
  paidDelta: number;
  wins: ReviewWin[];
  reach: ReviewReach[];
  next: { from: ISODate; to: ISODate; visits: number; freeSlots: number; renew: number; back: string[] };
}

interface Input {
  clients: Client[];
  sessions: TrainingSession[];
  appointments: Appointment[];
  plans: Plan[];
}

const first = (name: string) => name.trim().split(/\s+/)[0] || name;
const kg = (v: unknown) => String(v ?? '').replace('.', ',');
const inRange = (d: string | undefined, from: ISODate, to: ISODate) => !!d && d.slice(0, 10) >= from && d.slice(0, 10) <= to;

/** Przegląd tygodnia, w którym leży `today` (pon–nd). `busy` — dodatkowe zajęte terminy (przerwy, czas prywatny). */
export function weekReview(db: Input, today: ISODate, opts: { wh?: WorkHours | null; off?: { from: ISODate; to: ISODate } | null; busy?: Pick<Appointment, 'date' | 'time' | 'duration' | 'status'>[] } = {}): WeekReview {
  const from = weekStart(today);
  const to = addDays(from, 6);
  const pFrom = addDays(from, -7);
  const pTo = addDays(from, -1);
  const active = db.clients.filter((c) => c.status === 'aktywny');
  const live = db.appointments.filter((a) => a.status !== 'cancel');
  const visits = live.filter((a) => a.date >= from && a.date <= to).length;
  const prevVisits = live.filter((a) => a.date >= pFrom && a.date <= pTo).length;
  const paidIn = (a: ISODate, b: ISODate) => db.clients.reduce((sum, c) => sum + c.payments.filter((p) => p.status === 'paid' && inRange(p.paidDate || p.date, a, b)).reduce((x, p) => x + p.amount, 0), 0);
  const paid = paidIn(from, to);

  let planDone = 0;
  let planTotal = 0;
  const wins: ReviewWin[] = [];
  const reach: ReviewReach[] = [];
  for (const c of active) {
    const ss = db.sessions.filter((s) => s.clientId === c.id);
    const plans = db.plans.filter((p) => p.clientId === c.id);
    const wc = weekCount(plans, ss, from);
    planDone += wc.done;
    planTotal += wc.planned;
    const rec = records(ss)
      .filter((r) => r.date >= from && r.date <= to)
      .sort((a, b) => b.gain - a.gain)[0];
    if (rec) wins.push({ clientId: c.id, name: first(c.name), text: `rekord: ${rec.name}, ${kg(rec.load)} kg × ${kg(rec.reps)}` });
    else if (wc.planned > 0 && wc.done >= wc.planned) {
      // pełny plan: ile tygodni z rzędu bez opuszczonego treningu (najwyżej 12 wstecz)
      let streak = 1;
      for (let w = addDays(from, -7), n = 0; n < 11; w = addDays(w, -7), n++) {
        const x = weekCount(plans, ss, w);
        if (x.planned > 0 && x.done >= x.planned) streak++;
        else break;
      }
      if (streak >= 3) wins.push({ clientId: c.id, name: first(c.name), text: `${streak} ${plural(streak, 'tydzień', 'tygodnie', 'tygodni')} bez opuszczonego treningu` });
    }
    if (inRange(c.createdAt ?? c.startDate, from, to)) wins.push({ clientId: c.id, name: c.name, text: c.source === 'polecenie' ? 'nowa osoba z polecenia' : 'nowa osoba' });

    const pk = c.billing === 'pakiet' || !c.billing ? packageStatus(c, ss) : null;
    const waiting = (c.inbox ?? []).filter((n) => !n.read && !n.hidden).sort((a, b) => (a.at || '').localeCompare(b.at || ''))[0];
    if (wc.planned >= 2 && wc.done * 2 <= wc.planned) reach.push({ clientId: c.id, name: c.name, why: `${wc.done} z ${wc.planned} treningów w tym tygodniu`, action: 'Napisz' });
    else if (pk && pk.left <= 1) reach.push({ clientId: c.id, name: c.name, why: pk.left === 1 ? 'pakiet: zostało 1 wejście' : 'pakiet wykorzystany', action: 'Przypomnij' });
    else if (waiting && localDay(waiting.at) <= addDays(today, -2)) reach.push({ clientId: c.id, name: c.name, why: `czeka na odpowiedź od ${dowShort(localDay(waiting.at))}`, action: 'Napisz' });
  }

  const nFrom = addDays(from, 7);
  const nTo = addDays(from, 13);
  const busy = [...db.appointments, ...(opts.busy ?? [])];
  let free = 0;
  for (let d = nFrom; d <= nTo; d = addDays(d, 1)) free += freeSlots(busy, d, opts.wh, { off: opts.off }).length;
  const back = active.flatMap((c) =>
    (c.absences ?? [])
      .filter((a) => a.to >= a.from && addDays(a.to, 1) >= nFrom && addDays(a.to, 1) <= nTo)
      .map((a) => `${first(c.name)}, ${dowShort(addDays(a.to, 1))}`),
  );
  return {
    from,
    to,
    visits,
    visitsDelta: visits - prevVisits,
    planDone,
    planTotal,
    paid,
    paidDelta: paid - paidIn(pFrom, pTo),
    wins: wins.slice(0, 6),
    reach: reach.slice(0, 5),
    next: { from: nFrom, to: nTo, visits: live.filter((a) => a.date >= nFrom && a.date <= nTo).length, freeSlots: free, renew: plansToRenew(db.clients, db.plans, nFrom, 7, db.sessions).length, back },
  };
}

/** Przegląd pokazuje się sam w niedzielę (uwaga właściciela: niedziela, nie piątek). */
export const isReviewDay = (today: ISODate) => new Date(today + 'T12:00:00').getDay() === 0;

/** „4–8 stycznia 2027”, „28 grudnia – 3 stycznia 2027”. */
export function rangeLabel(from: ISODate, to: ISODate): string {
  const a = new Date(from + 'T12:00:00');
  const b = new Date(to + 'T12:00:00');
  const month = (d: Date) => d.toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' }).replace(/^\d+\s/, '');
  return a.getMonth() === b.getMonth() ? `${a.getDate()}–${b.getDate()} ${month(b)} ${b.getFullYear()}` : `${a.getDate()} ${month(a)} – ${b.getDate()} ${month(b)} ${b.getFullYear()}`;
}

export const signed = (n: number, unit = '') => (n === 0 ? '' : `${n > 0 ? '+' : '−'}${Math.abs(Math.round(n)).toLocaleString('pl-PL')}${unit}`);
