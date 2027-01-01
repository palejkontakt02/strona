/**
 * „Prosty ekran” (215): trzy duże przyciski zamiast zakładek. Włącza go trener (na karcie, `client.simpleScreen`) albo
 * podopieczny (wybór na tym telefonie). Liczy się wybór późniejszy. Testy: simpleScreen.test.ts.
 */
import type { Appointment, Client, ISODate } from '../domain';
import { addDays } from './dates';

export interface SimpleChoice {
  on: boolean;
  at: string;
}

const KEY = (id: string) => `fitowa-prosty:${id}`;

export function readOwnSimple(id: string): SimpleChoice | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY(id)) ?? 'null') as SimpleChoice | null;
    return v && typeof v.on === 'boolean' && typeof v.at === 'string' ? v : null;
  } catch {
    return null;
  }
}

export function writeOwnSimple(id: string, v: SimpleChoice): void {
  try {
    localStorage.setItem(KEY(id), JSON.stringify(v));
  } catch {
    // bez pamięci przeglądarki: wybór tylko do zamknięcia aplikacji
  }
}

export const simpleOn = (client: Pick<Client, 'simpleScreen'>, own: SimpleChoice | null): boolean => {
  const t = client.simpleScreen;
  if (!t) return !!own?.on;
  return own && own.at > t.at ? own.on : t.on;
};

const WD = ['niedziela', 'poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota'];
const wd = (d: ISODate) => WD[new Date(`${d}T12:00:00`).getDay()];

/** „Jutro, wtorek, o 10:00” + miejsce w drugim wierszu. */
export function visitLine(a: Pick<Appointment, 'date' | 'time'>, today: ISODate): string {
  const time = a.time.replace(/^0/, '');
  if (a.date === today) return `Dziś o ${time}`;
  if (a.date === addDays(today, 1)) return `Jutro, ${wd(a.date)}, o ${time}`;
  const day = new Date(`${a.date}T12:00:00`).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' });
  const w = wd(a.date);
  return `${w.charAt(0).toUpperCase()}${w.slice(1)}, ${day}, o ${time}`;
}

/** Nazwa treningu do zdania: „A – Całe ciało” → „całe ciało”. */
export function plainWorkout(name: string): string {
  const t = name.replace(/^\s*(?:trening\s+)?[A-Z0-9]{1,2}\s*[–—:,.-]\s*/i, '').trim() || name.trim();
  return /^[A-ZĄĆĘŁŃÓŚŹŻ][a-ząćęłńóśźż]/.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t;
}
