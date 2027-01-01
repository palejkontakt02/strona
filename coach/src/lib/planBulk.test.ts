import { describe, expect, it } from 'vitest';
import { ALL_SCOPE, exerciseNames, lastWorkKg, planDays, scaleLoads, scopeText, setsShort, swapExercise, unitNames } from './planBulk';
import { fx, fxPlan, fxSession } from './r10fixtures';

describe('zakres', () => {
  it('jednostki, dni i ćwiczenia planu', () => {
    const p = fxPlan();
    expect(unitNames(p)).toEqual(['A – Siła dół', 'B – Siła góra']);
    expect(planDays(p)).toEqual([1, 3]);
    expect(exerciseNames(p)).toContain('Podciąganie');
  });
  it('opis zakresu', () => {
    const p = fxPlan();
    expect(scopeText(p, ALL_SCOPE)).toBe('wszystkie tygodnie');
    expect(scopeText(p, { weeks: [1, 2, 3], days: null, units: ['A – Siła dół'] })).toBe('tygodnie 2–4, jednostka A – Siła dół');
    expect(scopeText(p, { weeks: [0, 2], days: [1], units: null })).toBe('tygodnie 1, 3, dni: pon');
  });
});

describe('zamiana ćwiczenia w całym planie', () => {
  it('wszystkie tygodnie: 4 miejsca, serie zostają, ciężar pusty', () => {
    const r = swapExercise(fxPlan(), 'wyciskanie na suwnicy', 'Hack przysiad', ALL_SCOPE, 'empty');
    expect(r.places).toHaveLength(4);
    expect(r.weeks).toBe(4);
    const e = r.plan.weeks[0].workouts[0].exercises[0];
    expect(e.name).toBe('Hack przysiad');
    expect(setsShort(e)).toBe('4 × 10');
    expect(e.groups[0].load).toBe('');
    expect(r.places[0]).toMatchObject({ before: '130 kg', after: '—' });
  });
  it('od tygodnia 3 i tylko jednostka A; oryginał bez zmian', () => {
    const p = fxPlan();
    const r = swapExercise(p, 'Wyciskanie na suwnicy', 'Hack przysiad', { weeks: [2, 3], days: null, units: ['A – Siła dół'] }, 'keep');
    expect(r.places.map((x) => x.wi)).toEqual([2, 3]);
    expect(r.plan.weeks[1].workouts[0].exercises[0].name).toBe('Wyciskanie na suwnicy');
    expect(r.plan.weeks[2].workouts[0].exercises[0].groups[0].load).toBe('140');
    expect(p.weeks[2].workouts[0].exercises[0].name).toBe('Wyciskanie na suwnicy');
  });
  it('zakres po dniu tygodnia: środa nie ma suwnicy', () => {
    expect(swapExercise(fxPlan(), 'Wyciskanie na suwnicy', 'Hack przysiad', { weeks: null, days: [3], units: null }, 'keep').places).toHaveLength(0);
  });
  it('przeliczenie z historii zachowuje progresję między tygodniami', () => {
    const s = fxSession('s1', '2026-12-20', 'x', [{ name: 'Hack przysiad', setsLog: [{ load: 65, reps: 10, done: true }, { load: 70, reps: 10, done: true }] }]);
    expect(lastWorkKg([s], 'hack przysiad')).toBe(70);
    const r = swapExercise(fxPlan(), 'Wyciskanie na suwnicy', 'Hack przysiad', ALL_SCOPE, 'history', [s]);
    expect(r.noHistory).toBe(false);
    expect(r.places.map((x) => x.after)).toEqual(['70 kg', '72,5 kg', '75 kg', '77,5 kg']);
  });
  it('brak historii nowego ćwiczenia: ciężar pusty i znacznik', () => {
    const r = swapExercise(fxPlan(), 'Wyciskanie na suwnicy', 'Hack przysiad', ALL_SCOPE, 'history', []);
    expect(r.noHistory).toBe(true);
    expect(r.places[0].after).toBe('—');
  });
});

describe('zmiana ciężarów o procent', () => {
  it('−10% w jednym tygodniu, zaokrąglenie do realnych ciężarów; reszta planu bez zmian', () => {
    const r = scaleLoads(fxPlan(), { weeks: [1], days: null, units: null }, -10);
    const row = (n: string) => r.rows.find((x) => x.name === n)!;
    expect(row('Wyciskanie na suwnicy')).toMatchObject({ before: '135 kg', after: '122,5 kg', changed: true });
    expect(row('Wiosłowanie hantlą')).toMatchObject({ before: '24 kg', after: '22 kg' });
    expect(row('Podciąganie').changed).toBe(false);
    expect(r.changed).toBe(3);
    expect(r.plan.weeks[0].workouts[0].exercises[0].groups[0].load).toBe('130');
  });
  it('tylko wybrane ćwiczenie i dzień; rozgrzewka i procenty zostają', () => {
    const p = fxPlan(1);
    p.weeks[0].workouts[1].exercises[0].groups.unshift({ type: 'Rozgrzewka', sets: '1', reps: '8', load: '40', rpe: '' });
    p.weeks[0].workouts[1].exercises.push(fx('Face pull', [['3', '15', '75%']]));
    const r = scaleLoads(p, { weeks: null, days: [3], units: null, exercises: ['wyciskanie leżąc'] }, 5);
    expect(r.rows).toHaveLength(1);
    const g = r.plan.weeks[0].workouts[1].exercises[0].groups;
    expect(g.map((x) => x.load)).toEqual(['40', '85']);
    expect(r.plan.weeks[0].workouts[1].exercises[2].groups[0].load).toBe('75%');
  });
  it('0% niczego nie zmienia', () => {
    expect(scaleLoads(fxPlan(), ALL_SCOPE, 0).changed).toBe(0);
  });
});

describe('bieg w narzędziach planu', () => {
  it('zmiana ciężarów nie rusza dystansu biegu, także bez zaznaczonego „cardio”', () => {
    const p = fxPlan(1);
    p.weeks[0].workouts[0].exercises[0] = fx('Bieg', [['1', '40', '5']]);
    const r = scaleLoads(p, ALL_SCOPE, -10);
    expect(r.plan.weeks[0].workouts[0].exercises[0].groups[0].load).toBe('5');
    expect(r.rows.some((x) => x.name === 'Bieg')).toBe(false);
  });
  it('opis zakresu: odmiana liczby ćwiczeń', () => {
    expect(scopeText(fxPlan(), { ...ALL_SCOPE, exercises: ['a', 'b', 'c', 'd', 'e'] })).toContain('5 ćwiczeń');
  });
});
