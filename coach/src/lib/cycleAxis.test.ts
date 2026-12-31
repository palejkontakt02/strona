import { describe, expect, it } from 'vitest';
import { cycleAxis, weekRoles } from './cycleAxis';
import { fxPlan } from './r10fixtures';

describe('oś cyklu treningowego', () => {
  it('role tygodni z obciążenia: wejście, więcej, najciężej; lżejszy tydzień od trenera', () => {
    const p = fxPlan();
    expect(weekRoles(p).map((r) => r.role)).toEqual(['wejście', 'więcej', 'więcej', 'najciężej']);
    p.weeks[3].lighter = { mode: 'both', at: '2027-01-01' };
    p.weeks[3].workouts.forEach((k) => k.exercises.forEach((e) => e.groups.forEach((g) => (g.sets = '2'))));
    expect(weekRoles(p).map((r) => r.role)).toEqual(['wejście', 'więcej', 'najciężej', 'lżej']);
    expect(weekRoles(p)[2].load).toBe(1);
  });
  it('bieżący tydzień, opis trenera i zapowiedź następnego', () => {
    const p = fxPlan();
    p.weeks[2].goal = 'Szczyt cyklu w przysiadzie.';
    const a = cycleAxis(p, '2027-01-20')!;
    expect(a.index).toBe(2);
    expect(a.from).toBe('2027-01-18');
    expect(a.to).toBe('2027-01-24');
    expect(a.why).toBe('Szczyt cyklu w przysiadzie.');
    expect(a.whyByTrainer).toBe(true);
    expect(a.next?.role).toBe('najciężej');
    expect(a.weeks.filter((w) => w.current)).toHaveLength(1);
  });
  it('bez daty startu, poza terminem albo plan jednotygodniowy: brak osi', () => {
    expect(cycleAxis({ ...fxPlan(), startDate: undefined }, '2027-01-20')).toBeNull();
    expect(cycleAxis(fxPlan(), '2027-03-20')).toBeNull();
    expect(cycleAxis(fxPlan(1), '2027-01-05')).toBeNull();
    const last = cycleAxis(fxPlan(), '2027-01-26')!;
    expect(last.next).toBeUndefined();
    expect(last.whyByTrainer).toBe(false);
  });
});
