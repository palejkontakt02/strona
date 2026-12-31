import { describe, expect, it } from 'vitest';
import type { PainSpot, Plan, TrainingSession } from '../domain';
import { addDays } from './dates';
import { lighterEstimate, overload, overloadKey } from './overload';
import { painSeries, painSites } from './painSite';
import { applyFix, decisionOf, detectPlateau, openPlateaus, plateauFixes, plateaus, schemeOf, shownDecisions, withDecision } from './plateau';
import { liftDays } from './progressBase';
import { lift, planOf } from './progressFixtures';

const today = '2026-12-30';

describe('dziennik bólu: jedno miejsce w czasie', () => {
  const knee = (level: number): PainSpot[] => [{ area: 'kolano', side: 'P', level }];
  const s = (date: string, extra: Partial<TrainingSession>) => lift(date, 'Przysiad', 80, [5], extra);
  const list = [
    s('2026-11-09', { pain: 6, painMap: knee(6) }),
    s('2026-11-16', { pain: 5, painMap: knee(4), painNext: { level: 5, at: '' } }),
    s('2026-11-23', { pain: 3, painMap: [...knee(3), { area: 'bark', side: 'L', level: 2 }], painNext: { level: 6, at: '' } }),
    s('2026-11-30', { pain: 2, painMap: knee(2), stoppedForPain: { level: 2 } }),
    s('2026-12-07', { pain: 0 }),
    s('2026-12-14', {}),
    s('2026-12-21', { pain: 0 }),
  ];
  it('miejsca od najczęstszego', () => {
    const sites = painSites(list, '2026-11-01', today);
    expect(sites.map((x) => [x.key, x.count])).toEqual([['kolano|P', 4], ['bark|L', 1]]);
    expect(sites[0].label.toLowerCase()).toContain('kolano');
  });
  it('punkty, treningi, trend i liczby pod wykresem', () => {
    const r = painSeries(list, 'kolano|P', '2026-11-01', today);
    // ból rano liczy się tylko, gdy to jedyne zgłoszone miejsce; dwa ocenione treningi bez tego miejsca = ustąpił (punkt 0)
    expect(r.pts.map((p) => p.y)).toEqual([6, 5, 3, 2, 0]);
    expect(r.pts[4].x).toBe('2026-12-21');
    expect(painSeries(list.slice(0, 5), 'kolano|P', '2026-11-01', today).pts.map((p) => p.y)).toEqual([6, 5, 3, 2]);
    expect(r.trainings).toHaveLength(7);
    expect(r.stopped).toBe(1);
    expect([r.first, r.last]).toEqual([6, 0]);
    expect(r.trend).toEqual({ dir: 'down', weeks: 4, text: 'spada 4. tydzień' });
    expect(painSeries(list, 'bark|L', '2026-11-01', today).trend?.dir).toBe('down');
    expect(painSeries([], 'kolano|P', '2026-11-01', today)).toMatchObject({ pts: [], trend: null, first: null });
  });
});

describe('ostrzeżenie o przeciążeniu', () => {
  // 4 tygodnie po 2 treningi (3 × 5 × 100 = 1500 kg każdy), potem tydzień z 4 treningami
  const base = Array.from({ length: 4 }, (_x, w) => [0, 3].map((d) => lift(addDays('2026-11-23', w * 7 + d), 'Przysiad', 100, [5, 5, 5], { id: `b${w}${d}` }))).flat();
  const spike = [0, 1, 3, 4].map((d) => lift(addDays('2026-12-21', d), 'Przysiad', 100, [5, 5, 5], { id: `x${d}`, pain: d === 4 ? 2 : 0 }));
  it('skok ponad średnią z 4 tygodni: liczby, powód i propozycja', () => {
    const o = overload([...base, ...spike], '2026-12-27')!;
    expect(o).toMatchObject({ week: '2026-12-21', value: 6000, avg: 3000, unit: 'kg', lighterFrom: '2026-12-28', sets: 12 });
    expect(o.pct).toBeCloseTo(1, 5);
    expect(o.bars.map((b) => b.y)).toEqual([3000, 3000, 3000, 3000, 6000]);
    expect(o.reason).toBe('4 treningi zamiast zwykłych 2, ból 2/10.');
    expect(lighterEstimate(o.avg, 'sets')).toBe(1800);
    expect(overloadKey(o.week)).toBe('overload:2026-12-21');
  });
  it('do środy widać jeszcze skok z zakończonego tygodnia; potem już nie', () => {
    expect(overload([...base, ...spike], '2026-12-29')).toMatchObject({ week: '2026-12-21', lighterFrom: '2026-12-28' });
    expect(overload([...base, ...spike], '2026-12-31')).toBeNull();
  });
  it('bez skoku, poniżej progu albo za mało historii: brak karty', () => {
    expect(overload(base, '2026-12-20')).toBeNull();
    expect(overload([...base, ...spike], '2026-12-27', 1.2)).toBeNull();
    expect(overload([...base.slice(4), ...spike], '2026-12-27')).toBeNull();
  });
  it('bez ciężarów liczy obciążenie z oceny trudności i czasu', () => {
    const run = (date: string, min: number): TrainingSession => ({ id: `r${date}`, clientId: 'c', date, charge: 'brak', duration: min, srpe: 5, exercises: [{ name: 'Bieg', cardio: true }] }) as TrainingSession;
    const list = [...[0, 7, 14, 21].map((d) => run(addDays('2026-11-23', d), 60)), run('2026-12-21', 60), run('2026-12-23', 60)];
    expect(overload(list, '2026-12-27')).toMatchObject({ unit: 'pkt', value: 600, avg: 300 });
  });
});

describe('zastój w ćwiczeniu', () => {
  const bench = [lift('2026-11-04', 'Wyciskanie leżąc', 65, [5, 5, 5]), ...['2026-11-25', '2026-12-09', '2026-12-16', '2026-12-23'].map((d, i) => lift(d, 'Wyciskanie leżąc', 67.5, i === 3 ? [5, 5, 4] : [5, 5, 5], {}, 9))];
  const squat = ['2026-11-23', '2026-12-07', '2026-12-21'].map((d, i) => lift(d, 'Przysiad', 95 + i * 2.5, [5]));
  it('ten sam ciężar i powtórzenia od około 4 tygodni', () => {
    const p = detectPlateau(liftDays(bench, 'Wyciskanie leżąc'), 'Wyciskanie leżąc', today)!;
    expect(p).toMatchObject({ weeks: 4, since: '2026-11-25', load: 67.5, reps: 5, rpe: 9, lastText: '67,5 kg × 5, 5, 4' });
    expect(p.run).toHaveLength(4);
    expect(p.chart).toHaveLength(5);
    expect(plateaus([...bench, ...squat], today).map((x) => x.name)).toEqual(['Wyciskanie leżąc']);
  });
  it('to nie zastój: rośnie, za krótko, więcej powtórzeń albo dawno bez treningu', () => {
    expect(detectPlateau(liftDays(squat, 'Przysiad'), 'Przysiad', today)).toBeNull();
    expect(detectPlateau(liftDays(bench.slice(0, 4), 'Wyciskanie leżąc'), 'Wyciskanie leżąc', today)).toBeNull();
    const more = [...bench.slice(0, 4), lift('2026-12-23', 'Wyciskanie leżąc', 67.5, [7])];
    expect(detectPlateau(liftDays(more, 'Wyciskanie leżąc'), 'Wyciskanie leżąc', today)).toBeNull();
    expect(detectPlateau(liftDays(bench, 'Wyciskanie leżąc'), 'Wyciskanie leżąc', '2027-02-01')).toBeNull();
  });
  it('trzy wyjścia z podpowiedzią i zmiana w planie', () => {
    const plan: Plan = planOf('2026-12-28', 6, [1, 3], 'Wyciskanie leżąc');
    const p = plateaus(bench, today)[0];
    expect(schemeOf(plan, 'wyciskanie leżąc')).toEqual({ sets: 4, reps: 5 });
    const fixes = plateauFixes(p, schemeOf(plan, p.name), ['Wyciskanie hantli na skosie']);
    expect(fixes.map((f) => f.kind)).toEqual(['reps', 'lighter', 'swap']);
    expect(fixes[0]).toMatchObject({ recommended: true, sets: 3, reps: 8, load: 60 });
    expect(fixes[0].text).toBe('Z 4 × 5 na 3 × 8 przy 60 kg przez 4 tygodnie. Podpowiedź, bo wysiłek jest wysoki.');
    expect(fixes[2].text).toBe('Wyciskanie hantli na skosie, 4 tygodnie, potem powrót.');

    const a = applyFix(plan, 1, p.name, fixes[0]);
    expect(a.changed).toBe(8); // 4 tygodnie po 2 jednostki
    expect(a.plan.weeks[0]).toBe(plan.weeks[0]);
    expect(a.plan.weeks[5]).toBe(plan.weeks[5]);
    expect(a.plan.weeks[1].workouts[0].exercises[0].groups).toEqual([{ type: 'Rozgrzewka', sets: '1', reps: '5', load: '40', rpe: '' }, { type: 'Robocze', sets: '3', reps: '8', load: '60', rpe: '8' }]);
    const sw = applyFix(plan, 0, p.name, fixes[2]);
    expect(sw.plan.weeks[0].workouts[0].exercises[0]).toMatchObject({ name: 'Wyciskanie hantli na skosie' });
    expect(sw.plan.weeks[0].workouts[0].exercises[0].groups[1].load).toBe('');
    expect(sw.plan.weeks[4].workouts[0].exercises[0].name).toBe('Wyciskanie leżąc');
    const li = applyFix(plan, 0, p.name, fixes[1]);
    expect(li.plan.weeks[0].lighter?.mode).toBe('load');
    expect(li.plan.weeks[1].lighter).toBeUndefined();
    // zamiana bez wybranego ćwiczenia i tydzień spoza planu niczego nie zmieniają
    expect(applyFix(plan, 0, p.name, { ...fixes[2], swapTo: '' }).changed).toBe(0);
    expect(applyFix(plan, 9, p.name, fixes[0]).changed).toBe(0);
  });
  it('decyzja trenera: podopieczny widzi ją dopiero z rozwiązaniem', () => {
    const p = plateaus(bench, today)[0];
    const fix = plateauFixes(p, { sets: 4, reps: 5 })[0];
    const d = decisionOf(p, fix, 'Sebastian', `${today}T09:00:00Z`);
    expect(d).toMatchObject({ id: 'wyciskanie lezac', kind: 'reps', title: '3 serie po 8 powtórzeń z 60 kg', sub: 'przez 4 tygodnie, potem wracasz do 67,5 kg', weeks: 4, by: 'Sebastian' });
    const later = decisionOf(p, 'later', undefined, `${today}T09:00:00Z`);
    expect(shownDecisions([later], today)).toEqual([]);
    expect(shownDecisions([d], today)).toHaveLength(1);
    expect(shownDecisions([d], '2027-02-10')).toEqual([]);
    expect(openPlateaus([p], undefined, today)).toHaveLength(1);
    expect(openPlateaus([p], [later], today)).toEqual([]);
    expect(openPlateaus([p], [later], '2027-01-14')).toHaveLength(1);
    expect(openPlateaus([p], [d], '2027-01-14')).toEqual([]);
    expect(withDecision([later], d)).toEqual([d]);
  });
});
