/** Serie robocze ćwiczenia w edytorze planu: liczba i zmiana liczby bez ruszania rozgrzewki. */
import type { PlanExercise, SetGroup } from '../domain';

export const isWork = (g: SetGroup) => g.type !== 'Rozgrzewka' && g.type !== 'Schłodzenie' && g.type !== 'Przerwa';
const count = (g: SetGroup) => Math.max(1, parseInt(g.sets || '1', 10) || 1);
export const workCount = (e: Pick<PlanExercise, 'groups'>) => e.groups.filter(isWork).reduce((a, g) => a + count(g), 0);

/** Serie po ustawieniu liczby `n` (1–20): ubywa od końca, przybywa jako powtórzenie ostatniej serii roboczej. */
export function withWorkCount(groups: SetGroup[], n: number): SetGroup[] {
  const want = Math.max(1, Math.min(20, Math.round(n)));
  const out = groups.map((g) => ({ ...g }));
  let have = workCount({ groups: out });
  while (have > want) {
    const i = out.map(isWork).lastIndexOf(true);
    if (count(out[i]) > 1) out[i].sets = String(count(out[i]) - 1);
    else out.splice(i, 1);
    have--;
  }
  while (have < want) {
    const i = out.map(isWork).lastIndexOf(true);
    if (i < 0) out.push({ type: 'Robocze', sets: '1', reps: '', load: '', rpe: '' });
    else if (count(out[i]) > 1) out[i].sets = String(count(out[i]) + 1);
    else out.splice(i + 1, 0, { ...out[i] });
    have++;
  }
  return out;
}

/** Wspólna wartość pola w seriach roboczych; null, gdy serie się różnią. */
export function commonOf(e: Pick<PlanExercise, 'groups'>, key: 'reps' | 'load'): string | null {
  const v = new Set(e.groups.filter(isWork).map((g) => g[key].trim()));
  return v.size > 1 ? null : ([...v][0] ?? '');
}
export const withCommon = (groups: SetGroup[], key: 'reps' | 'load' | 'rpe', value: string): SetGroup[] => groups.map((g) => (isWork(g) ? { ...g, [key]: value } : g));
