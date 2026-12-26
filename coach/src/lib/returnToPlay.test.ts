import { describe, expect, it } from 'vitest';
import type { TrainingSession } from '../domain';
import {
  advanceStage,
  autoCheck,
  autoText,
  backStage,
  defaultStages,
  loadExerciseFor,
  newReturnPlan,
  sessionPain,
  stageLabel,
  stageView,
  syncAutoText,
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

  it('tekst kryterium zgadza się z progami: domyślne etapy', () => {
    for (const st of defaultStages('kolano', id)) for (const c of st.criteria) if (c.auto) expect(c.text).toBe(autoText(c.auto));
    expect(autoText({ kind: 'pain', max: 2, days: 7 })).toBe('Ból ≤ 2/10 przez 7 dni');
    expect(autoText({ kind: 'pain', max: 0, days: 1 })).toBe('Ból ≤ 0/10 przez 1 dzień');
    expect(autoText({ kind: 'painFree', count: 3, max: 2 })).toBe('3 treningi z rzędu z bólem ≤ 2/10');
    expect(autoText({ kind: 'painFree', count: 5, max: 1 })).toBe('5 treningów z rzędu z bólem ≤ 1/10');
    expect(autoText({ kind: 'load', exercise: 'Przysiad ze sztangą', pct: 50, pain: 2 })).toBe('Przysiad 50% maksa bez bólu');
    expect(autoText({ kind: 'load', exercise: 'Martwy ciąg', pct: 70, pain: 3 })).toBe('Martwy ciąg 70% maksa z bólem ≤ 3/10');
  });

  it('zmiana progu poprawia tekst kryterium (gotowy tekst od nowa, własny — tylko zmieniona liczba)', () => {
    const was = { kind: 'pain', max: 2, days: 7 } as const;
    expect(syncAutoText('Ból ≤ 2/10 przez 7 dni', was, { ...was, max: 4 })).toBe('Ból ≤ 4/10 przez 7 dni');
    expect(syncAutoText('Ból ≤ 2/10 przez 7 dni', was, { ...was, days: 10 })).toBe('Ból ≤ 2/10 przez 10 dni');
    // plan zapisany przed poprawką: tekst już nie pasował do liczby — po kolejnej zmianie znów się zgadza
    expect(syncAutoText('Ból ≤ 2/10 przez 7 dni', { kind: 'pain', max: 5, days: 7 }, { kind: 'pain', max: 5, days: 3 })).toBe('Ból ≤ 5/10 przez 3 dni');
    expect(syncAutoText('', was, was)).toBe('Ból ≤ 2/10 przez 7 dni');
    // własny tekst trenera zostaje, zmienia się tylko liczba
    expect(syncAutoText('Kolano spokojne (najwyżej 2/10) przez 7 dni z rzędu', was, { ...was, max: 3 })).toBe('Kolano spokojne (najwyżej 3/10) przez 7 dni z rzędu');
    expect(syncAutoText('Kolano spokojne (najwyżej 2/10) przez 7 dni z rzędu', was, { ...was, days: 14 })).toBe('Kolano spokojne (najwyżej 2/10) przez 14 dni z rzędu');
    expect(syncAutoText('Bez bólu po schodach', was, { ...was, max: 3 })).toBe('Bez bólu po schodach');
    const pf = { kind: 'painFree', count: 3, max: 2 } as const;
    expect(syncAutoText('3 treningi z rzędu z bólem ≤ 2/10', pf, { ...pf, count: 5 })).toBe('5 treningów z rzędu z bólem ≤ 2/10');
    expect(syncAutoText('Trzeba zrobić 3 treningi spokojnie', pf, { ...pf, count: 1 })).toBe('Trzeba zrobić 1 trening spokojnie');
    const ld = { kind: 'load', exercise: 'Przysiad ze sztangą', pct: 50, pain: 2 } as const;
    expect(syncAutoText('Przysiad 50% maksa bez bólu', ld, { ...ld, pct: 65 })).toBe('Przysiad 65% maksa bez bólu');
    expect(syncAutoText('Przysiad 50% maksa bez bólu', ld, { ...ld, pain: 4 })).toBe('Przysiad 50% maksa z bólem ≤ 4/10');
    expect(syncAutoText('Przysiad 50% maksa bez bólu', ld, { ...ld, exercise: 'Martwy ciąg' })).toBe('Martwy ciąg 50% maksa bez bólu');
    expect(syncAutoText('Przysiad do 50% tego co przed urazem', ld, { ...ld, pct: 60 })).toBe('Przysiad do 60% tego co przed urazem');
  });

  it('zapis etapów naprawia gotowy tekst, który nie pasował do progu', () => {
    let p = newReturnPlan({ injury: 'Kolano', start: '2026-12-01' }, id, 'now');
    const st = structuredClone(p.stages);
    st[0].criteria[0].auto = { kind: 'pain', max: 5, days: 10 }; // stary błąd: liczba zmieniona, tekst „Ból ≤ 3/10 przez 3 dni”
    st[0].criteria[1].text = 'Chodzenie po schodach bez bólu';
    p = withStages(p, st, 'now');
    expect(p.stages[0].criteria[0].text).toBe('Ból ≤ 5/10 przez 10 dni');
    expect(p.stages[0].criteria[1].text).toBe('Chodzenie po schodach bez bólu');
  });
});
