import type { Appointment, Client, ISODate, TrainingSession, YearMonth } from '../domain';
import { packageStatus, shiftMonth } from './billing';
import { addDays } from './dates';
import { dow } from './freeSlots';

/*
 * Prognoza przychodu na kolejny miesiąc: szacunek z tego, co już wiadomo. Abonamenty (pewne), pakiety, które skończą się
 * w przyszłym miesiącu (do potwierdzenia: zakładamy odnowienie) i wizyty osób płacących za pojedyncze sesje.
 * Tylko odczyt istniejących danych, niczego nie zapisuje i nie zmienia rozliczeń.
 */

export interface ForecastPart {
  people: number;
  /** Liczba wizyt (tylko sesje pojedyncze). */
  visits?: number;
  sum: number;
}
export interface Forecast {
  month: YearMonth;
  total: number;
  sure: number;
  maybe: number;
  subs: ForecastPart;
  packages: ForecastPart;
  singles: ForecastPart;
  /** Dwa poprzednie miesiące: wpłaty faktyczne (bieżący miesiąc: dotychczasowe). */
  history: { month: YearMonth; sum: number; partial?: boolean }[];
}

interface Input {
  clients: Client[];
  sessions: TrainingSession[];
  appointments: Appointment[];
}

const lastDay = (ym: YearMonth): ISODate => {
  const [y, m] = ym.split('-').map(Number);
  return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
};

/** Ile razy stałe terminy podopiecznego wypadają w dniach `from`–`to`. */
function standingCount(c: Client, from: ISODate, to: ISODate): number {
  const slots = (c.standing ?? []).filter((s) => !s.paused);
  if (!slots.length) return 0;
  let n = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) n += slots.filter((s) => s.day === dow(d)).length;
  return n;
}

export function revenueForecast(db: Input, today: ISODate): Forecast {
  const cur = today.slice(0, 7);
  const month = shiftMonth(cur, 1);
  const mFrom = `${month}-01`;
  const mTo = lastDay(month);
  const subs: ForecastPart = { people: 0, sum: 0 };
  const packages: ForecastPart = { people: 0, sum: 0 };
  const singles: ForecastPart = { people: 0, visits: 0, sum: 0 };
  for (const c of db.clients.filter((x) => x.status === 'aktywny')) {
    const planned = db.appointments.filter((a) => a.clientId === c.id && a.status === 'planned' && !a.kind);
    // wizyty w danym zakresie: umówione albo (gdy jest ich mniej) wynikające ze stałych terminów lub dni w tygodniu z profilu
    const visitsIn = (from: ISODate, to: ISODate) => {
      const booked = planned.filter((a) => a.date >= from && a.date <= to).length;
      const weeks = Math.max(0, (new Date(to).getTime() - new Date(from).getTime()) / 86_400_000 + 1) / 7;
      return Math.max(booked, standingCount(c, from, to), c.standing?.length ? 0 : Math.round((c.daysPerWeek ?? 0) * weeks * (booked ? 0 : 1)));
    };
    if (c.billing === 'abonament' && (c.subRate ?? 0) > 0) {
      subs.people++;
      subs.sum += c.subRate!;
    } else if (c.billing === 'pojedyncza' && (c.singleRate ?? 0) > 0) {
      const n = visitsIn(mFrom, mTo);
      if (n > 0) {
        singles.people++;
        singles.visits! += n;
        singles.sum += n * c.singleRate!;
      }
    } else if ((c.billing === 'pakiet' || !c.billing) && (c.pkgPrice ?? 0) > 0) {
      const st = packageStatus(c, db.sessions.filter((s) => s.clientId === c.id));
      if (!st || st.left <= 0) continue;
      const leftAtStart = st.left - visitsIn(today, lastDay(cur));
      // pakiet dotrwa do przyszłego miesiąca i skończy się w jego trakcie
      if (leftAtStart > 0 && leftAtStart <= visitsIn(mFrom, mTo)) {
        packages.people++;
        packages.sum += c.pkgPrice!;
      }
    }
  }
  const paidIn = (ym: YearMonth) => db.clients.reduce((a, c) => a + c.payments.filter((p) => p.status === 'paid' && (p.paidDate || p.date || '').startsWith(ym)).reduce((x, p) => x + p.amount, 0), 0);
  const sure = subs.sum;
  const maybe = packages.sum + singles.sum;
  return { month, total: sure + maybe, sure, maybe, subs, packages, singles, history: [{ month: shiftMonth(cur, -1), sum: paidIn(shiftMonth(cur, -1)) }, { month: cur, sum: paidIn(cur), partial: true }] };
}
