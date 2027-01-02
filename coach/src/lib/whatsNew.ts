/**
 * 222. Skróty „Co u Ciebie” na ekranie Dziś: co stoi pod każdą ikoną i czy jej szczegół się zapala.
 * Zapala się tylko to, co czeka: trening na dziś, nowa wiadomość, umówiony termin, nowy albo niedokończony plan tygodnia,
 * nieobejrzany rekord, cel w toku, nowy raport. Czyste funkcje, testy: whatsNew.test.ts.
 */
import type { LiveName } from '../components/LiveIcon';
import type { ISODate } from '../domain';
import { addDays } from './dates';

export interface NewsInput {
  today: ISODate;
  /** Rozpoczęty trening (nazwa). */
  run?: string | null;
  /** Następny trening: nazwa i dzień (brak dnia = plan bez dat). */
  next?: { name: string; date?: ISODate } | null;
  /** Trening z planu wypada dziś i czeka. */
  waiting: boolean;
  unread: number;
  visit?: { date: ISODate; time: string } | null;
  plan?: { week: number; weeks: number } | null;
  /** Nowy albo zmieniony plan, którego podopieczny jeszcze nie otworzył. */
  planNew: boolean;
  /** Ile treningów z planu zostało w tym tygodniu. */
  weekLeft: number;
  record?: { name: string; kg: number | null } | null;
  /** „rekord” / „raport”: jeszcze nieobejrzane w Postępach. */
  fresh: 'rekord' | 'raport' | null;
  goal?: { text: string; done: boolean } | null;
  /** Ostatni pomiar wagi; `hidden`: podopieczny nie chce widzieć liczby. */
  measure?: { kg: number; date: ISODate; hidden?: boolean } | null;
}

export interface NewsTile {
  key: LiveName;
  title: string;
  sub: string;
  on: boolean;
}

const at = (iso: ISODate) => new Date(`${iso}T12:00:00`);
const kg = (v: number) => `${v.toLocaleString('pl-PL', { maximumFractionDigits: 2 })} kg`;

/** „dziś”, „jutro”, „piątek”, a dalej niż za tydzień „12 lut”. */
export function dayName(d: ISODate, today: ISODate): string {
  if (d === today) return 'dziś';
  if (d === addDays(today, 1)) return 'jutro';
  if (d > today && d < addDays(today, 7)) return at(d).toLocaleDateString('pl-PL', { weekday: 'long' });
  return at(d).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' }).replace('.', '');
}

const newMsgs = (n: number) => `${n} ${n === 1 ? 'nowa' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'nowe' : 'nowych'}`;

export function newsTiles(i: NewsInput): NewsTile[] {
  return [
    {
      key: 'training',
      title: 'Trening',
      sub: i.run ? `w trakcie: ${i.run}` : i.next ? `${i.next.name}${i.next.date ? `, ${dayName(i.next.date < i.today ? i.today : i.next.date, i.today)}` : ''}` : 'własny',
      on: !!i.run || i.waiting,
    },
    { key: 'messages', title: 'Wiadomości', sub: i.unread ? newMsgs(i.unread) : 'nic nowego', on: i.unread > 0 },
    { key: 'calendar', title: 'Kalendarz', sub: i.visit ? `${dayName(i.visit.date, i.today)}, ${i.visit.time}` : 'nic w planie', on: !!i.visit },
    { key: 'plan', title: 'Plan', sub: i.planNew ? 'są zmiany' : i.plan ? (i.plan.weeks > 1 ? `tydzień ${i.plan.week} z ${i.plan.weeks}` : 'na ten tydzień') : 'jeszcze bez planu', on: i.planNew || i.weekLeft > 0 },
    { key: 'records', title: 'Rekordy', sub: i.record ? `${i.record.name}${i.record.kg ? ` ${kg(i.record.kg)}` : ''}` : 'bez zmian', on: i.fresh === 'rekord' },
    { key: 'goal', title: 'Cel', sub: i.goal ? i.goal.text : 'jeszcze bez celu', on: !!i.goal },
    { key: 'progress', title: 'Postępy', sub: i.fresh === 'raport' ? 'nowy raport od trenera' : 'bez zmian', on: i.fresh === 'raport' },
    { key: 'measures', title: 'Pomiary', sub: i.measure ? `${i.measure.hidden ? '' : `${kg(i.measure.kg)}, `}${dayName(i.measure.date, i.today)}` : 'jeszcze nic', on: false },
  ];
}
