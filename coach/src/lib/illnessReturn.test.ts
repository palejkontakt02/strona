import { describe, expect, it } from 'vitest';
import type { Absence } from '../domain';
import { applyIllness, illnessReturn, runStep, stepAfter, stepDates } from './illnessReturn';
import type { Run } from './run';

const ab = { id: 'a', from: '2026-05-01', to: '2026-05-07', reason: 'choroba' } as Absence;
const c = (prefs: object[] = [], list = [ab]) => ({ absences: list, prefs }) as never;
describe('200 powrót po chorobie', () => {
  it('startuje dzień po chorobie, a nie po urlopie ani w trakcie', () => {
    expect(illnessReturn(c(), [], '2026-05-08')).toMatchObject({ step: 1, days: 7, ask: false });
    expect(illnessReturn(c(), [], '2026-05-07')).toBeNull();
    expect(illnessReturn(c([], [{ ...ab, reason: 'urlop' } as Absence]), [], '2026-05-08')).toBeNull();
    expect(illnessReturn(c(), [], '2026-07-08')).toBeNull();
  });
  it('po treningu następny krok z pytaniami; jedno „tak” cofa o krok', () => {
    expect(illnessReturn(c(), [{ date: '2026-05-08' }], '2026-05-10')).toMatchObject({ step: 2, ask: true });
    expect(stepAfter(2, [false, true, false])).toBe(1);
    expect(stepAfter(3, [true, true, true])).toBe(2);
    expect(stepAfter(1, [true])).toBe(1);
    expect(stepAfter(2, [false, false, false])).toBe(2);
  });
  it('bez odpowiedzi trening zostaje na niższym kroku', () => {
    expect(runStep(c(), [{ date: '2026-05-08' }], '2026-05-10')).toBe(1);
    expect(runStep(c([{ id: 'illness', absence: 'a', step: 2, at: '2026-05-10' }]), [{ date: '2026-05-08' }], '2026-05-10')).toBe(2);
    expect(runStep(c([{ id: 'illness', absence: 'a', step: 1, at: '2026-05-08', done: true }]), [], '2026-05-10')).toBeNull();
  });
  it('dni kroków z planu albo co drugi dzień', () => {
    expect(stepDates('2026-05-08', 1, ['2026-05-11'])).toEqual(['2026-05-08', '2026-05-11', '2026-05-13']);
  });
  it('lekki: połowa serii; średni: seria mniej i lżej; zrobionych nie rusza', () => {
    const set = (done = false) => ({ load: '100', reps: '5', done, warmup: false });
    const run = { ex: [{ name: 'Przysiad', sets: [set(), set(), set(), set()] }] } as unknown as Run;
    expect(applyIllness(run, 1).ex[0].sets).toHaveLength(2);
    const m = applyIllness(run, 2).ex[0].sets;
    expect(m).toHaveLength(3);
    expect(Number(m[0].load)).toBe(85);
    expect(applyIllness(run, 3)).toBe(run);
    expect(applyIllness({ ex: [{ name: 'P', sets: [set(true), set(true), set(true)] }] } as unknown as Run, 1).ex[0].sets).toHaveLength(3);
  });
});
