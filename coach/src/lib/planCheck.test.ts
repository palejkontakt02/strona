import { describe, expect, it } from 'vitest';
import type { Plan, PlanExercise, PlanWeek, PlanWorkout } from '../domain';
import { checkPlan, exerciseWorkSets, previousBlock, weekVolume } from './planCheck';

const ex = (name: string, sets: number, extra: Partial<PlanExercise> = {}): PlanExercise => ({ id: name, name, groups: [{ type: 'Rozgrzewka', sets: '1', reps: '8', load: '40', rpe: '' }, { type: 'Robocze', sets: String(sets), reps: '8', load: '80', rpe: '8' }], ...extra });
const k = (name: string, day: number | undefined, exercises: PlanExercise[]): PlanWorkout => ({ id: `${name}${day}`, name, day, exercises });
const full = (n = 3) => [
  k('Trening A', 1, [ex('Przysiad ze sztangą', n), ex('Wyciskanie leżąc', n), ex('Wiosłowanie sztangą', n), ex('Rumuński martwy ciąg', n), ex('Wyciskanie żołnierskie', n)]),
  k('Trening B', 4, [ex('Martwy ciąg', n), ex('Podciąganie', n), ex('Hip thrust', n), ex('Leg curl', n)]),
];
const plan = (weeks: PlanWeek[], extra: Partial<Plan> = {}): Plan => ({ id: 'p', clientId: 'c', name: 'Plan', startDate: '2026-11-02', active: true, weeks, ...extra });
const wk = (name: string, workouts: PlanWorkout[], extra: Partial<PlanWeek> = {}): PlanWeek => ({ id: name, name, workouts, ...extra });

describe('serie robocze', () => {
  it('bez rozgrzewki, bieg = 0', () => {
    expect(exerciseWorkSets(ex('Przysiad', 4))).toBe(4);
    expect(exerciseWorkSets(ex('Bieg ciągły', 4, { cardio: true }))).toBe(0);
  });
  it('na partię: główne × 1, pomocnicze × ½', () => {
    const v = weekVolume(wk('T1', [k('A', 1, [ex('Przysiad ze sztangą', 4)])]), 0);
    expect(v.sets.czworoglowe).toBe(4);
    expect(v.sets.dwuglowe).toBe(2);
    expect(v.direct.dwuglowe).toBe(0);
    expect(v.total).toBe(4);
  });
});

describe('uwagi do planu', () => {
  it('dobry plan — bez uwag', () => {
    const r = checkPlan(plan([wk('Tydzień 1', full()), wk('Tydzień 2', full())]));
    expect(r.issues).toEqual([]);
    expect(r.empty).toBe(false);
  });
  it('brak tyłu uda', () => {
    const r = checkPlan(plan([wk('Tydzień 1', [k('A', 1, [ex('Przysiad ze sztangą', 3), ex('Wyciskanie leżąc', 3), ex('Wiosłowanie', 3), ex('Wyciskanie żołnierskie', 3), ex('Hip thrust', 3)])])]));
    expect(r.issues.map((i) => i.text)).toEqual(['Tył uda (dwugłowe): 0 serii z ćwiczeniem na tę partię w tygodniu, pracuje tylko pomocniczo.']);
    const noLegs = checkPlan(plan([wk('Tydzień 1', [k('A', 1, [ex('Wyciskanie leżąc', 3), ex('Wiosłowanie', 3), ex('Wyciskanie żołnierskie', 3)])])]));
    expect(noLegs.issues.map((i) => i.text)).toContain('Tył uda (dwugłowe): 0 serii roboczych w tygodniu.');
  });
  it('skok objętości > 25% między tygodniami, ale nie po lżejszym tygodniu', () => {
    const r = checkPlan(plan([wk('Tydzień 1', full(3)), wk('Tydzień 2', full(4))]));
    expect(r.issues[0]).toMatchObject({ kind: 'jump' });
    expect(r.issues[0].text).toContain('27 → 36 (+33%)');
    const ok = checkPlan(plan([wk('Tydzień 1', full(3)), wk('Tydzień 2', full(2), { lighter: { mode: 'sets', at: 'x' } }), wk('Tydzień 3', full(3))]));
    expect(ok.issues).toEqual([]);
  });
  it('skok względem poprzedniego bloku', () => {
    const prev = plan([wk('Tydzień 1', full(2))], { id: 'old', startDate: '2026-10-01' });
    const r = checkPlan(plan([wk('Tydzień 1', full(3))]), prev);
    expect(r.issues.some((i) => i.kind === 'jump' && i.text.includes('poprzedniego bloku'))).toBe(true);
  });
  it('ciężkie nogi dzień po dniu', () => {
    const legs = (n: string, d: number) => k(n, d, [ex('Przysiad ze sztangą', 4), ex('Rumuński martwy ciąg', 3), ex('Wyciskanie leżąc', 3), ex('Wiosłowanie', 3), ex('Wyciskanie żołnierskie', 3)]);
    const r = checkPlan(plan([wk('Tydzień 1', [legs('Trening A', 1), legs('Trening B', 2)]), wk('Tydzień 2', [legs('Trening A', 1), legs('Trening B', 2)])]));
    expect(r.issues.filter((i) => i.kind === 'legs').map((i) => i.text)).toEqual(['Trening A (pon.) i Trening B (wt.): ciężkie nogi bez dnia przerwy (Tydzień 1, Tydzień 2).']);
    const fine = checkPlan(plan([wk('Tydzień 1', [legs('Trening A', 1), legs('Trening B', 3)])]));
    expect(fine.issues.filter((i) => i.kind === 'legs')).toEqual([]);
  });
  it('sam bieg — nic do liczenia', () => {
    expect(checkPlan(plan([wk('T', [k('Bieg', 1, [ex('Bieg', 1, { cardio: true })])])])).empty).toBe(true);
  });
  it('poprzedni blok: ostatni wcześniejszy plan tej osoby', () => {
    const a = plan([], { id: 'a', startDate: '2026-09-01' });
    const b = plan([], { id: 'b', startDate: '2026-10-01' });
    const x = plan([], { id: 'x', startDate: '2026-10-15', extra: true });
    expect(previousBlock(plan([]), [a, b, x])?.id).toBe('b');
  });
});
