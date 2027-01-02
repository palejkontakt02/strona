import { plural } from '../format';
import type { Run } from './run';

/** 235: co zostało, gdy ktoś kończy trening przed czasem. `null` = wszystko zrobione, pytać nie trzeba. */
export function finishLeft(run: Pick<Run, 'ex'>): { done: number; total: number; text: string } | null {
  const work = run.ex.map((e) => ({ name: e.name, sets: e.sets.filter((s) => !s.warmup) }));
  const total = work.reduce((a, e) => a + e.sets.length, 0);
  const open = work.map((e) => ({ name: e.name, n: e.sets.filter((s) => !s.done).length })).filter((e) => e.n > 0);
  const left = open.reduce((a, e) => a + e.n, 0);
  if (!left) return null;
  const names = open.length > 2 ? `${open[0].name} i jeszcze ${open.length - 1} ${plural(open.length - 1, 'ćwiczenie', 'ćwiczenia', 'ćwiczeń')}` : open.map((e) => e.name).join(' i ');
  return { done: total - left, total, text: `${plural(left, 'została', 'zostały', 'zostało')} ${left} ${plural(left, 'seria', 'serie', 'serii')}: ${names}` };
}

/** Ile trzeba trzymać przycisk i w jakim czasie liczy się drugie dotknięcie (ms). */
export const HOLD_MS = 1000;
export const TAP_MAX_MS = 350;
export const SECOND_TAP_MIN_MS = 350;
export const SECOND_TAP_MAX_MS = 4000;

/** Drugie dotknięcie kończy trening tylko świadomie: nie od razu po pierwszym (podwójny stuk) i nie po dłuższej chwili. */
export const secondTap = (armedAt: number, now: number) => armedAt > 0 && now - armedAt >= SECOND_TAP_MIN_MS && now - armedAt <= SECOND_TAP_MAX_MS;
