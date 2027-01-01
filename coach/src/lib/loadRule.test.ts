import { describe, expect, it } from 'vitest';
import type { Plan, SetGroup, TrainingSession } from '../domain';
import type { Db } from '../data/db';
import { savePlan } from '../data/ops';
import { dropOwnRule, judgeRule, ownRules, RULE_PRESETS, ruleSentence, ruleStatus, saveOwnRule, type LoadRule, type RuleDay } from './loadRule';
import { applySuggestions, suggestLoads } from './loadSuggest';
import { progressRows } from './planProgress';
import { buildRun } from './run';

const preset = (k: string) => RULE_PRESETS.find((p) => p.rule.kind === k)!.rule;
const g = (reps: string, load: string, rpe = '', sets = '3'): SetGroup => ({ type: 'Robocze', sets, reps, load, rpe });
const plan = (rule?: LoadRule, load = '80', extra: object = {}): Plan => ({
  id: 'p', clientId: 'c', name: 'P', active: true, startDate: '2027-01-04',
  weeks: [1, 2, 3].map((n) => ({ id: `w${n}`, name: `Tydzień ${n}`, workouts: [{ id: `k${n}`, name: 'A', day: 1, exercises: [{ id: `e${n}`, name: 'Przysiad ze sztangą', rest: '3:00', groups: [g('8-10', load)], ...(rule ? { rule } : {}), ...extra }] }] })),
});
const ses = (date: string, k: string, load: number, reps: number[], rpe?: number, more: Partial<TrainingSession> = {}): TrainingSession =>
  ({ id: date, clientId: 'c', date, createdAt: `${date}T18:00:00Z`, planId: 'p', workoutId: k, workoutName: 'A', exercises: [{ name: 'Przysiad ze sztangą', setsLog: reps.map((r) => ({ load, reps: r, done: true, ...(rpe ? { rpe } : {}) })) }], ...more }) as unknown as TrainingSession;
const T = '2027-01-12';
const run = (p: Plan, s: TrainingSession[], wi = 1) => buildRun(p, 'x', p.weeks[wi].workouts[0], s, {}, T).ex[0];

describe('zasada dokładania', () => {
  it('co trening dokłada po dolnej granicy, po pełnych seriach dopiero po górnej', () => {
    const s = [ses('2027-01-05', 'k1', 80, [8, 8, 8])];
    expect(suggestLoads(plan(preset('every')), s, T)!.items[0]).toMatchObject({ kind: 'add', next: 82.5 });
    expect(suggestLoads(plan(preset('full')), s, T)!.items[0]).toMatchObject({ kind: 'hold', next: 80 });
    expect(suggestLoads(plan(preset('full')), [ses('2027-01-05', 'k1', 80, [10, 10, 10])], T)!.items[0].kind).toBe('add');
  });
  it('niepełna liczba serii nie spełnia zasady', () => {
    expect(suggestLoads(plan(preset('full')), [ses('2027-01-05', 'k1', 80, [10, 10])], T)!.items[0]).toMatchObject({ kind: 'hold', why: expect.stringContaining('2 z 3 serii') });
  });
  it('według wysiłku: bez RPE trzyma, przy RPE do 7 dokłada', () => {
    expect(suggestLoads(plan(preset('rpe')), [ses('2027-01-05', 'k1', 80, [8, 8, 8])], T)!.items[0]).toMatchObject({ kind: 'hold', why: expect.stringContaining('nie wpisano RPE') });
    expect(suggestLoads(plan(preset('rpe')), [ses('2027-01-05', 'k1', 80, [8, 8, 8], 7)], T)!.items[0].kind).toBe('add');
    expect(suggestLoads(plan(preset('rpe')), [ses('2027-01-05', 'k1', 80, [8, 8, 8], 8)], T)!.items[0].kind).toBe('hold');
  });
  it('ręcznie: brak propozycji u trenera i ciężar z planu u podopiecznego', () => {
    const p = plan(preset('manual'));
    const s = [ses('2027-01-05', 'k1', 80, [10, 10, 10])];
    expect(suggestLoads(p, s, T)!.items).toEqual([]);
    expect(progressRows(p, s, T)).toBeNull();
    expect(run(p, s).sets.map((x) => x.load)).toEqual(['80', '80', '80']);
  });
  it('bez zasady wszystko jak dotąd', () => {
    const s = [ses('2027-01-05', 'k1', 80, [10, 10, 10])];
    const e = run(plan(), s);
    expect(e.rule).toBeUndefined();
    expect(e.sets[0].load).toBe('80');
  });
  it('własna zasada: krok 1 kg dokładnie, dwa treningi z rzędu, cofnięcie', () => {
    const r: LoadRule = { kind: 'custom', id: 'x', name: 'Barki', need: 'top', times: 2, step: 1, back: { after: 2, pct: 10 } };
    const ok = [ses('2027-01-05', 'k1', 80, [10, 10, 10])];
    expect(suggestLoads(plan(r), ok, T)!.items[0]).toMatchObject({ kind: 'hold', why: expect.stringContaining('Jeszcze 1') });
    const two = [...ok, ses('2027-01-08', 'k1', 80, [10, 10, 10])];
    const it0 = suggestLoads(plan(r), two, T)!.items[0];
    expect(it0).toMatchObject({ kind: 'add', next: 81 });
    expect(applySuggestions(plan(r), 1, [it0]).weeks[1].workouts[0].exercises[0].groups[0].load).toBe('81');
    expect(run(plan(r), two).sets[0].load).toBe('81');
    const bad = [ses('2027-01-05', 'k1', 80, [7, 7, 7]), ses('2027-01-08', 'k1', 80, [7, 6, 6])];
    expect(suggestLoads(plan(r), bad, T)!.items[0]).toMatchObject({ kind: 'cut', next: 72.5 });
  });
  it('ból i lżejszy tydzień wstrzymują dokładanie także z zasadą', () => {
    expect(suggestLoads(plan(preset('every')), [ses('2027-01-05', 'k1', 80, [10, 10, 10], undefined, { pain: 6 })], T)!.items[0]).toMatchObject({ kind: 'hold', reason: 'pain' });
    const p = plan(preset('every'), '60');
    p.weeks[1].lighter = true as never;
    expect(run(p, [ses('2027-01-05', 'k1', 80, [10, 10, 10])]).sets[0].load).toBe('60');
  });
});

describe('zasada w odtwarzaczu', () => {
  it('ten sam ciężar co u trenera, wszystkie serie, podpowiedź i schodki', () => {
    const s = [ses('2026-12-20', 'k1', 77.5, [10, 10, 10]), ses('2027-01-05', 'k1', 80, [10, 10, 10])];
    const e = run(plan(preset('full')), s);
    expect(e.sets.map((x) => x.load)).toEqual(['82.5', '82.5', '82.5']);
    expect(e.sets[0].sug).toBe('zasada trenera: +2,5 kg');
    expect(e.rule!.steps.map((x) => x.load)).toEqual([77.5, 80]);
  });
  it('niesie ciężar dalej niż plan (plan ma 80 w każdym tygodniu)', () => {
    const s = [ses('2027-01-05', 'k1', 80, [10, 10, 10]), ses('2027-01-11', 'k2', 82.5, [9, 9, 9])];
    expect(run(plan(preset('full')), s, 2).sets[0].load).toBe('82.5');
  });
  it('nowszy wpis trenera i pierwszy trening z planu wygrywają z zasadą', () => {
    const s = [ses('2027-01-05', 'k1', 80, [10, 10, 10])];
    expect(run(plan(preset('full'), '70', { kgAt: '2027-01-06T08:00:00Z' }), s).sets[0].load).toBe('70');
    expect(run(plan(preset('full'), '70', { kgAt: '2027-01-01T08:00:00Z' }), s).sets[0].load).toBe('82.5');
    expect(run(plan(preset('full'), '60'), [ses('2027-01-05', 'z', 80, [10, 10, 10], undefined, { planId: 'inny' })]).sets[0].load).toBe('60');
  });
  it('% z maksa zostaje i brak historii zostawia plan', () => {
    expect(run(plan(preset('full'), '75%'), [ses('2027-01-05', 'k1', 80, [10, 10, 10])]).sets[0].load).not.toBe('82.5');
    expect(run(plan(preset('full')), []).sets[0].load).toBe('80');
  });
  it('zapis planu znaczy tylko zmienione kg przy ćwiczeniach z zasadą', () => {
    const before = plan(preset('full'));
    const db = { plans: [before], trainer_notes: [] } as unknown as Db;
    const after = structuredClone(before);
    after.weeks[1].workouts[0].exercises[0].groups[0].load = '85';
    const saved = (savePlan(db, after)[0] as { item: Plan }).item;
    expect(saved.weeks.map((w) => !!w.workouts[0].exercises[0].kgAt)).toEqual([false, true, false]);
  });
});

describe('teksty', () => {
  const d = (o: Partial<RuleDay> = {}): RuleDay => ({ load: 8, sets: 3, planSets: 3, hasGoal: true, missed: false, top: true, maxRpe: null, ...o });
  it('zdanie pod wyborem', () => {
    expect(ruleSentence(preset('full'), 1, { sets: 3, lo: 12, hi: 15 })).toBe('Dołóż 1 kg, gdy zrobisz 3 razy po 15.');
    expect(ruleSentence(preset('every'), 2.5, null)).toBe('Dołóż 2,5 kg po każdym treningu z zaplanowanymi powtórzeniami.');
  });
  it('ile brakuje podopiecznemu', () => {
    const s = [15, 15, 13].map((reps) => ({ reps, rpe: null, lo: 15, hi: 15, done: true }));
    expect(ruleStatus(preset('full'), s, 9)).toMatchObject({ head: 'Brakuje 2 powtórzeń', text: 'w trzeciej serii. Gdy je zrobisz, następnym razem weźmiesz 9 kg.', ok: false });
    expect(ruleStatus(preset('full'), s.map((x) => ({ ...x, reps: 15 })), 9)).toMatchObject({ ok: true, text: 'Następnym razem weźmiesz 9 kg.' });
    expect(ruleStatus(preset('full'), s.map((x) => ({ ...x, done: false })), 9)!.head).toBe('Zostały 3 serie');
    expect(ruleStatus(preset('manual'), s, 9)).toBeNull();
  });
  it('seria udanych treningów liczy tylko ten sam ciężar', () => {
    const r: LoadRule = { kind: 'custom', need: 'top', times: 2 };
    expect(judgeRule(r, [d(), d({ load: 7 })]).kind).toBe('hold');
    expect(judgeRule(r, [d(), d()]).kind).toBe('add');
  });
  it('własne zasady: zapis, poprawka, usunięcie', () => {
    let db = { trainer_notes: [] } as unknown as Db;
    const put = (c: ReturnType<typeof saveOwnRule>) => (db = { ...db, trainer_notes: [(c[0] as unknown as { item: never }).item] });
    put(saveOwnRule(db, { kind: 'custom', id: 'a', name: 'X', need: 'top' }));
    put(saveOwnRule(db, { kind: 'custom', id: 'a', name: 'Y', need: 'top' }));
    expect(ownRules(db).map((r) => r.name)).toEqual(['Y']);
    put(dropOwnRule(db, 'a'));
    expect(ownRules(db)).toEqual([]);
  });
});
