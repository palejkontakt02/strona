import type { TrainingSession } from '../domain';

/*
 * Wspólne znaczniki zapisanego treningu: przerwany (ból albo „Źle się czuję”), zapis zbiorczy, skrócony, wersja minimum.
 * Czyste funkcje (testy: sessionMarks.test.ts).
 */

/** Trening przerwany przed końcem: nie zalicza jednostki planu, a o dalszym ciągu decyduje trener. */
export const isStopped = (s: Pick<TrainingSession, 'stoppedForPain' | 'stopped'>): boolean => !!s.stoppedForPain || !!s.stopped;

/** Treningi, z których liczą się rekordy i szacowane maksimum (bez przerwanych przyciskiem „Źle się czuję”). */
export const forRecords = <T extends Pick<TrainingSession, 'stopped'>>(sessions: readonly T[]): T[] => sessions.filter((s) => !s.stopped);

const pl = (n: number, one: string, few: string, many: string) => (n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many);

/** Krótkie dopiski do listy treningów: „zapisane zbiorczo”, „skrócony do 20 min”, „wersja minimum”, „próba maksa”. */
export function sessionMarks(s: Pick<TrainingSession, 'bulk' | 'cut' | 'short' | 'maxTry'>): { text: string; title: string }[] {
  const out: { text: string; title: string }[] = [];
  if (s.maxTry) out.push({ text: 'próba maksa', title: `Próba maksa: ${s.maxTry.exercise}` });
  if (s.short) out.push({ text: 'wersja minimum', title: `Krótka wersja treningu: ${s.short.done} z ${s.short.of} ${pl(s.short.of, 'ćwiczenia', 'ćwiczeń', 'ćwiczeń')}` });
  if (s.cut) out.push({ text: `skrócony do ${s.cut.min} min`, title: s.cut.dropped.length ? `Mało czasu. Odpadło: ${s.cut.dropped.join(', ')}` : 'Mało czasu: ćwiczenia połączone na zmianę' });
  if (s.bulk) out.push({ text: 'zapisane zbiorczo', title: `${s.bulk} ${pl(s.bulk, 'seria zapisana', 'serie zapisane', 'serii zapisanych')} od razu, zgodnie z planem` });
  return out;
}
