import { describe, expect, it } from 'vitest';
import type { TrainingSession } from '../domain';
import {
  advanceStage,
  autoCheck,
  backStage,
  defaultStages,
  loadExerciseFor,
  newReturnPlan,
  sessionPain,
  stageLabel,
  stageView,
  toggleCriterion,
  withStages,
} from './returnToPlay';

let n = 0;
const id = () => `id${++n}`;
const T = '2026-12-24';
const s = (date: string, p: Partial<TrainingSession> = {}): TrainingSession => ({ id: `s-${date}-${Math.random()}`, clientId: 'c', date, charge: 'brak', exercises: [], ...p });
const sq = (kg: number) => [{ name: 'Przysiad ze sztangą', setsLog: [{ load: 40, reps: 5, warmup: true, done: true }, { load: kg, reps: 5, done: true }] }];

describe('plan powrotu: szablon', () => {
  it('4 etapy z kryteriami, pierwszy etap od daty startu', () => {
    const p = newReturnPlan({ injury: ' Skręcenie kostki ', area: 'kostka', side: 'P', start: '2026-12-01' }, id, 'now');
    expect(p.stages.map((x) => x.name)).toEqual(['Ochrona', 'Ruch bez bólu', 'Obciążanie', 'Powrót do pełnego treningu']);
    expect(p).toMatchObject({ injury: 'Skręcenie kostki', area: 'kostka', side: 'P', stage: 0, start: '2026-12-01' });
    expect(p.stages[0].from).toBe('2026-12-01');
    expect(p.stages[1].criteria.map((c) => c.text)).toContain('Pełny zakres ruchu');
    expect(p.stages[1].criteria[0].auto).toEqual({ kind: 'pain', max: 2, days: 7 });
    expect(p.stages[2].criteria[0]).toMatchObject({ text: 'Przysiad 50% maksa bez bólu', auto: { kind: 'load', exercise: 'Przysiad ze sztangą', pct: 50 } });
    expect(stageLabel(p)).toBe('Etap 1 z 4');
    // strona bez miejsca znika, pusty opis → „Kontuzja”
    expect(newReturnPlan({ injury: '', side: 'L', start: T }, id)).not.toHaveProperty('side');
    expect(newReturnPlan({ injury: '', start: T }, id).injury).toBe('Kontuzja');
  });

  it('ćwiczenie do kryterium siły zależy od miejsca', () => {
    expect(loadExerciseFor('bark')).toBe('Wyciskanie sztangi leżąc');
    expect(loadExerciseFor('odcinek lędźwiowy')).toBe('Martwy ciąg');
    expect(loadExerciseFor('kolano')).toBe('Przysiad ze sztangą');
    expect(defaultStages('bark', id)[2].criteria[0].text).toBe('Wyciskanie 50% maksa bez bólu');
  });
});

describe('plan powrotu: podgląd z danych', () => {
  const plan = { area: 'kolano', side: 'P' as const, start: '2026-12-01' };

  it('ból z miejsca kontuzji (mapa), a bez mapy — ogólny', () => {
    expect(sessionPain(s(T, { pain: 4 }), 'kolano')).toBe(4);
    expect(sessionPain(s(T, { pain: 4, painMap: [{ area: 'bark', level: 4 }] }), 'kolano')).toBe(0);
    expect(sessionPain(s(T, { pain: 5, painMap: [{ area: 'kolano', side: 'P', level: 3 }, { area: 'kolano', side: 'L', level: 6 }] }), 'kolano', 'P')).toBe(3);
    expect(sessionPain(s(T, { pain: 1, painNext: { level: 3, at: '' } }))).toBe(3);
    expect(sessionPain(s(T))).toBeNull();
  });

  it('ból ≤ 2/10 przez 7 dni: średnia, maksimum, brak danych', () => {
    const auto = { kind: 'pain' as const, max: 2, days: 7 };
    const ctx = (sessions: TrainingSession[]) => ({ sessions, tests: [], today: T });
    expect(autoCheck(auto, plan, undefined, ctx([])).state).toBe('nodata');
    // trening sprzed 8 dni się nie liczy
    const ok = autoCheck(auto, plan, undefined, ctx([s('2026-12-16', { pain: 7 }), s('2026-12-19', { pain: 1 }), s('2026-12-22', { pain: 2 })]));
    expect(ok).toEqual({ state: 'ok', text: 'Średnio 1,5/10, najwyżej 2/10 (kolano P) · 2 treningi z 7 dni' });
    expect(autoCheck(auto, plan, undefined, ctx([s('2026-12-20', { pain: 3 })])).state).toBe('no');
  });

  it('N treningów z rzędu bez bólu na etapie', () => {
    const auto = { kind: 'painFree' as const, count: 3, max: 2 };
    const list = [s('2026-11-20', { pain: 0 }), s('2026-12-10', { pain: 5 }), s('2026-12-12', { pain: 1 }), s('2026-12-15', { pain: 2 })];
    const r = autoCheck(auto, plan, '2026-12-05', { sessions: list, tests: [], today: T });
    expect(r).toEqual({ state: 'no', text: '2 z 3 ostatnich treningów z bólem ≤ 2/10 (kolano P)' });
    expect(autoCheck(auto, plan, '2026-12-05', { sessions: [...list, s('2026-12-20', { pain: 0 })], tests: [], today: T }).state).toBe('ok');
    expect(autoCheck(auto, plan, '2026-12-23', { sessions: list, tests: [], today: T }).state).toBe('nodata');
  });

  it('ciężar: % maksa sprzed kontuzji (test 1RM), bez bólu', () => {
    const auto = { kind: 'load' as const, exercise: 'Przysiad ze sztangą', pct: 50, pain: 2 };
    const tests = [{ id: 't', name: '1RM przysiad', date: '2026-10-01', value: 120 }];
    const ctx = (sessions: TrainingSession[]) => ({ sessions, tests, today: T });
    expect(autoCheck(auto, plan, '2026-12-10', ctx([])).state).toBe('no');
    // 60 kg z bólem 4 — nie zalicza; 55 kg bez bólu — za mało
    const r = autoCheck(auto, plan, '2026-12-10', ctx([s('2026-12-12', { pain: 4, exercises: sq(60) }), s('2026-12-15', { pain: 1, exercises: sq(55) })]));
    expect(r.state).toBe('no');
    expect(r.text).toBe('Najwięcej 55 kg (46%), ból 1/10 · cel 60 kg (50% z 120 kg)');
    const ok = autoCheck(auto, plan, '2026-12-10', ctx([s('2026-12-20', { pain: 0, exercises: [{ name: 'Back Squat', setsLog: [{ load: 62.5, reps: 5, done: true }] }] })]));
    expect(ok).toMatchObject({ state: 'ok' });
  });

  it('ciężar: maks z treningów sprzed kontuzji; bez historii — brak danych', () => {
    const auto = { kind: 'load' as const, exercise: 'Przysiad ze sztangą', pct: 80, pain: 2 };
    expect(autoCheck(auto, plan, undefined, { sessions: [], tests: [], today: T }).state).toBe('nodata');
    const before = s('2026-11-20', { exercises: [{ name: 'Przysiad ze sztangą', setsLog: [{ load: 100, reps: 1, done: true }] }] });
    const r = autoCheck(auto, plan, '2026-12-10', { sessions: [before, s('2026-12-21', { exercises: sq(85) })], tests: [], today: T });
    expect(r.state).toBe('ok');
  });
});

describe('plan powrotu: etapy', () => {
  it('odhaczenie, gotowość etapu, przejście dalej, cofnięcie, zakończenie', () => {
    let p = newReturnPlan({ injury: 'Kolano', start: '2026-12-01' }, id, 'now');
    const ctx = { sessions: [s('2026-12-23', { pain: 1 }), s('2026-12-22', { pain: 0 })], tests: [], today: T };
    let v = stageView(p, 0, ctx);
    expect([v.met, v.total, v.ready, v.days]).toEqual([1, 3, false, 24]);
    for (const c of p.stages[0].criteria.filter((c) => !c.auto)) p = toggleCriterion(p, 0, c.id, 'now');
    v = stageView(p, 0, ctx);
    expect(v.ready).toBe(true);
    p = advanceStage(p, '2026-12-24', 'now');
    expect(p.stage).toBe(1);
    expect(p.stages[0].to).toBe('2026-12-24');
    expect(p.stages[1].from).toBe('2026-12-24');
    expect(stageLabel(p)).toBe('Etap 2 z 4');
    p = backStage(p, 'now');
    expect(p.stage).toBe(0);
    expect(p.stages[0].to).toBeUndefined();
    expect(p.stages[1].from).toBeUndefined();
    expect(backStage(p)).toBe(p);
    p = { ...p, stage: 3 };
    p = advanceStage(p, '2027-02-01', 'now');
    expect(p.doneAt).toBe('2027-02-01');
    expect(stageLabel(p)).toBe('Wszystkie etapy (4)');
    expect(advanceStage(p, '2027-03-01')).toBe(p);
    p = backStage(p, 'now');
    expect(p.doneAt).toBeUndefined();
    expect(p.stage).toBe(3);
  });

  it('edycja etapów: bez pustych, bieżący etap w zakresie', () => {
    let p = newReturnPlan({ injury: 'Bark', start: '2026-12-01' }, id, 'now');
    p = { ...p, stage: 3 };
    const st = structuredClone(p.stages).slice(0, 2);
    st[1].criteria.push({ id: 'x', text: '   ' });
    st.push({ id: 'pusty', name: ' ', criteria: [] });
    p = withStages(p, st, 'now');
    expect(p.stages.length).toBe(2);
    expect(p.stage).toBe(1);
    expect(p.stages[1].criteria.some((c) => c.id === 'x')).toBe(false);
    expect(p.stages[1].from).toBeTruthy();
    expect(withStages(p, [])).toBe(p);
  });
});
