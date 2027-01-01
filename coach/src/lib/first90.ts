/**
 * „Pierwsze 90 dni” (202): treningi tydzień po tygodniu od startu współpracy, umówione rozmowy (3 dni, 2, 4, 8 i 12 tygodni)
 * i podpowiedź „Zadzwoń dziś”, gdy osoba zwalnia. Czyste funkcje, nic nie wysyłają. Testy: first90.test.ts.
 */
import type { Client, ISODate, Plan, TrainingSession } from '../domain';
import { plural } from '../format';
import { isAbsent } from './absence';
import { addDays, daysBetween, localDay } from './dates';

export const FIRST_DAYS = 90;

export type TalkKey = 'd3' | 'w2' | 'w4' | 'w8' | 'w12';
/** Odbyta rozmowa (prywatne notatki trenera): planowa (`d3`…) albo dodatkowa, gdy ktoś zwalnia (`slow`). */
export interface Talk {
  key: TalkKey | 'slow';
  at: ISODate;
}

export const TALKS: { key: TalkKey; day: number; label: string; when: string }[] = [
  { key: 'd3', day: 3, label: '3 dni', when: 'po 3 dniach' },
  { key: 'w2', day: 14, label: '2 tyg.', when: 'po 2 tygodniach' },
  { key: 'w4', day: 28, label: '4 tyg.', when: 'po 4 tygodniach' },
  { key: 'w8', day: 56, label: '8 tyg.', when: 'po 8 tygodniach' },
  { key: 'w12', day: 84, label: '12 tyg.', when: 'po 12 tygodniach' },
];

/** Przez ile dni od terminu rozmowa jest jeszcze „na dziś”. */
const TALK_WINDOW = 7;
/** Po rozmowie z powodu zwolnienia tempa podpowiedź milczy przez tyle dni. */
const SLOW_QUIET = 14;

export interface Week90 {
  n: number;
  from: ISODate;
  to: ISODate;
  target: number;
  done: number;
  /** Tydzień już minął (liczy się do oceny tempa). */
  full: boolean;
  /** Zgłoszona nieobecność w tym tygodniu: nie liczy się do oceny tempa. */
  away: boolean;
}

export interface First90 {
  day: number;
  weeks: Week90[];
  /** Ostatni pełny tydzień (do podpisu „1 z 3 w zeszłym tygodniu”). */
  last: Week90 | null;
  slowing: boolean;
  talks: { key: TalkKey; label: string; day: number; date: ISODate; done: boolean; past: boolean }[];
  /** Rozmowa na dziś: planowa albo z powodu zwolnienia tempa. */
  call: { key: Talk['key']; reason: string; questions: string[] } | null;
  next: { key: TalkKey; date: ISODate; when: string } | null;
}

/** Ile treningów w tygodniu jest umówione: z bieżącego planu, potem z profilu, na końcu 2. */
export function weekTarget(client: Pick<Client, 'daysPerWeek'>, plan?: Plan | null): number {
  const sizes = (plan?.weeks ?? []).map((w) => w.workouts.filter((k) => k.exercises.some((e) => e.name.trim())).length).filter((n) => n > 0);
  const n = sizes.length ? Math.max(...sizes) : client.daysPerWeek || 2;
  return Math.min(7, Math.max(1, Math.round(n)));
}

/** Tempo spada: ostatni pełny tydzień to najwyżej połowa umówionych i mniej niż zwykle, albo dwa tygodnie z rzędu poniżej umowy. */
export function isSlowing(weeks: Week90[]): boolean {
  const w = weeks.filter((x) => x.full && !x.away);
  if (w.length < 2) return false;
  const last = w[w.length - 1];
  const before = w.slice(0, -1);
  const avg = before.reduce((a, x) => a + x.done, 0) / before.length;
  if (last.done < last.target && last.done * 2 <= last.target && last.done < avg) return true;
  const prev = before[before.length - 1];
  return w.length >= 3 && last.done < last.target && prev.done < prev.target && before.slice(0, -1).some((x) => x.done >= x.target);
}

const TIMES: Record<number, string> = { 1: 'raz w tygodniu', 2: 'dwa razy w tygodniu', 3: 'trzy razy w tygodniu', 4: 'cztery razy w tygodniu', 5: 'pięć razy w tygodniu', 6: 'sześć razy w tygodniu', 7: 'codziennie' };
export const timesAWeek = (n: number) => TIMES[n] ?? `${n} razy w tygodniu`;

export function questionsFor(key: Talk['key'], target: number): string[] {
  const often = target > 1 ? `Czy ${timesAWeek(target)} to nie za dużo?` : 'Czy chcesz ćwiczyć częściej?';
  switch (key) {
    case 'd3':
      return ['Jak się czujesz po pierwszym treningu?', 'Czy coś w aplikacji albo w planie było niejasne?', 'Czy te dni i godziny Ci pasują?'];
    case 'w2':
      return ['Które ćwiczenie sprawia Ci kłopot?', 'Czy po treningu coś Cię boli dłużej niż dwa dni?', often];
    case 'w4':
      return ['Co już jest łatwiejsze niż na początku?', 'Co najczęściej przeszkadza Ci w treningu?', 'Czy cel z początku jest dalej aktualny?'];
    case 'w8':
      return ['Z czego jesteś zadowolona albo zadowolony?', 'Który trening lubisz najmniej?', often];
    case 'w12':
      return ['Co zmieniło się przez te trzy miesiące?', 'Jaki ma być następny cel?', 'Co mogę robić lepiej?'];
    default:
      return ['Co Ci ostatnio przeszkodziło?', 'Który trening lubisz najmniej?', often];
  }
}

export const firstStart = (c: Pick<Client, 'startDate' | 'createdAt'>): ISODate | null => c.startDate || (c.createdAt ? localDay(c.createdAt) : null);

/** Stan pierwszych 90 dni; null, gdy to już nie ten okres, współpraca jest wstrzymana albo nie znamy daty startu. */
export function first90(client: Client, plan: Plan | null | undefined, sessions: TrainingSession[], talks: Talk[] | undefined, today: ISODate): First90 | null {
  const start = firstStart(client);
  if (client.status !== 'aktywny' || !start || start > today) return null;
  const day = daysBetween(start, today) + 1;
  if (day > FIRST_DAYS) return null;
  const target = weekTarget(client, plan);
  const mine = sessions.filter((s) => s.clientId === client.id && s.date >= start && s.date <= today);
  const weeks: Week90[] = [];
  for (let n = 0; n * 7 < day; n++) {
    const from = addDays(start, n * 7);
    const to = addDays(from, 6);
    let away = false;
    for (let d = from; d <= to; d = addDays(d, 1)) if (isAbsent(client.absences, d)) away = true;
    weeks.push({ n: n + 1, from, to, target, done: mine.filter((s) => s.date >= from && s.date <= to).length, full: to < today, away });
  }
  const full = weeks.filter((w) => w.full);
  const held = talks ?? [];
  const list = TALKS.map((t) => {
    const date = addDays(start, t.day);
    return { key: t.key, label: t.label, day: t.day, date, done: held.some((x) => x.key === t.key && x.at >= start), past: date < today };
  });
  const due = list.find((t) => !t.done && t.date <= today && daysBetween(t.date, today) <= TALK_WINDOW);
  const nextT = list.find((t) => !t.done && t.date > today);
  const next = nextT ? { key: nextT.key, date: nextT.date, when: TALKS.find((t) => t.key === nextT.key)!.when } : null;
  const quiet = held.some((x) => x.at <= today && daysBetween(x.at, today) < SLOW_QUIET);
  const slowing = isSlowing(weeks);
  const last = full[full.length - 1] ?? null;
  const first = client.name.split(' ')[0];
  let call: First90['call'] = null;
  if (slowing && !quiet) call = { key: 'slow', reason: `${first} zwalnia: ${last!.done} z ${last!.target} ${plural(last!.target, 'treningu', 'treningów', 'treningów')} w ostatnim pełnym tygodniu.`, questions: questionsFor('slow', target) };
  else if (due) call = { key: due.key, reason: `To czas na rozmowę ${TALKS.find((t) => t.key === due.key)!.when} od startu.`, questions: questionsFor(due.key, target) };
  return { day, weeks, last, slowing, talks: list, call, next };
}

/** Zapis rozmowy: ta sama rozmowa jednego dnia liczy się raz, lista najwyżej 30. Rozmowa „zwalnia” zalicza też planową na dziś. */
export function withTalk(talks: Talk[] | undefined, keys: Talk['key'][], today: ISODate): Talk[] {
  const rest = (talks ?? []).filter((t) => !(t.at === today && keys.includes(t.key)));
  return [...rest, ...keys.map((key) => ({ key, at: today }))].slice(-30);
}
