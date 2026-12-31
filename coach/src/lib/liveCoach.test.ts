import { describe, expect, it } from 'vitest';
import type { LibraryExercise, Plan, TrainingSession } from '../domain';
import { cleanPinned, composeSetNote, equipmentByName, insertIndex, lastSummary, nextUpInfo, parseSetNote, pinnedApplies, pinnedOver, recentExercises, searchLibrary, swapInPlan, swapOptions } from './liveCoach';
import { adHocExercise, appendExercise, emptyRun } from './run';
import { insertExercise, quickExercise } from './liveCoach';

const lib = (name: string, cat: string, muscles: string[] = [], alts?: string[]): LibraryExercise => ({ id: name, name, cat: cat as never, muscles, alts });
const ses = (date: string, ex: TrainingSession['exercises']): TrainingSession => ({ id: date, clientId: 'c', date, charge: 'brak', exercises: ex }) as TrainingSession;

describe('szybka notatka do serii', () => {
  it('składa i rozkłada etykiety z dopiskiem', () => {
    const n = composeSetNote(['technika', 'ból', 'technika'], ' plecy zaokrąglone przy 4. powt. ');
    expect(n).toBe('technika, ból: plecy zaokrąglone przy 4. powt.');
    expect(parseSetNote(n)).toEqual({ tags: ['technika', 'ból'], text: 'plecy zaokrąglone przy 4. powt.' });
    expect(parseSetNote('tempo')).toEqual({ tags: ['tempo'], text: '' });
    expect(parseSetNote('kolana do środka')).toEqual({ tags: [], text: 'kolana do środka' });
    expect(parseSetNote('uwaga: kolana')).toEqual({ tags: [], text: 'uwaga: kolana' });
    expect(parseSetNote(composeSetNote(['za lekko', 'chwyt'], ''))).toEqual({ tags: ['za lekko', 'chwyt'], text: '' });
    expect(composeSetNote([], '')).toBe('');
  });
});

describe('przypięta notatka', () => {
  const p = { title: 'Przepuklina L5', ex: 'martwy ciąg, przysiad', limitKg: 60 };
  it('dotyczy ćwiczeń po fragmencie nazwy i pilnuje limitu', () => {
    expect(pinnedApplies(p, 'Martwy ciąg z podwyższenia')).toBe(true);
    expect(pinnedApplies(p, 'Wyciskanie leżąc')).toBe(false);
    expect(pinnedApplies({ title: 'x' }, 'Przysiad')).toBe(false);
    expect(pinnedOver(p, 'Przysiad ze sztangą', '62,5')).toBe(true);
    expect(pinnedOver(p, 'Przysiad ze sztangą', '60')).toBe(false);
    expect(pinnedOver(p, 'Wyciskanie leżąc', '100')).toBe(false);
  });
  it('porządkuje wpis; pusty = odpięcie', () => {
    expect(cleanPinned({ title: ' ', text: '' }, 't')).toBeUndefined();
    expect(cleanPinned({ title: 'Uwaga', text: 'opis', ex: 'przysiad', limitKg: '60' }, 't')).toEqual({ title: 'Uwaga', text: 'opis', ex: 'przysiad', limitKg: 60, at: 't' });
    expect(cleanPinned({ title: 'Uwaga', limitKg: '60' }, 't')).toEqual({ title: 'Uwaga', at: 't' });
  });
});

describe('zamiana ćwiczenia', () => {
  const library = [lib('Wyciskanie na suwnicy', 'Nogi', ['Czworogłowe', 'Pośladki'], ['Hack przysiad']), lib('Hack przysiad', 'Nogi', ['Czworogłowe']), lib('Przysiad goblet', 'Nogi', ['Czworogłowe', 'Pośladki']), lib('Uginanie nóg', 'Nogi', ['Dwugłowe uda']), lib('Wyciskanie leżąc', 'Klatka', ['Klatka'])];
  it('najpierw zamienniki z biblioteki, potem te same partie, z ostatnim wynikiem osoby', () => {
    const o = swapOptions(library, 'Wyciskanie na suwnicy', [ses('2026-12-01', [{ name: 'Przysiad goblet', setsLog: [{ load: 28, reps: 10 }] }])]);
    expect(o.map((x) => [x.name, x.kind])).toEqual([['Hack przysiad', 'zamiennik'], ['Przysiad goblet', 'podobne']]);
    expect(o[1].last).toBe('28×10');
    expect(swapOptions(library, 'Nieznane', [])).toEqual([]);
  });
  it('szukanie w bazie i zmiana w planie na stałe', () => {
    expect(searchLibrary(library, 'przy')).toEqual(['Przysiad goblet', 'Hack przysiad']);
    expect(searchLibrary(library, 'p')).toEqual([]);
    const plan = { id: 'p', weeks: [{ id: 'w', name: 'T1', workouts: [{ id: 'k', name: 'A', exercises: [{ id: 'e1', name: 'Wyciskanie na suwnicy', groups: [] }] }] }] } as unknown as Plan;
    expect(swapInPlan(plan, 'k', { name: 'wyciskanie na suwnicy' }, 'Hack przysiad')?.weeks[0].workouts[0].exercises[0].name).toBe('Hack przysiad');
    expect(swapInPlan(plan, 'k', { planExId: 'e1', name: 'inna nazwa' }, 'Goblet')?.weeks[0].workouts[0].exercises[0].name).toBe('Goblet');
    expect(swapInPlan(plan, 'k', { name: 'Brak' }, 'X')).toBeNull();
    expect(plan.weeks[0].workouts[0].exercises[0].name).toBe('Wyciskanie na suwnicy');
  });
});

describe('następne ćwiczenie i szybkie dodanie', () => {
  it('pasek „zaraz”: serie, sprzęt z nazwy i ciężar', () => {
    expect(nextUpInfo([adHocExercise('Wyciskanie leżąc', 3, '10', '60')])).toEqual({ title: 'Wyciskanie leżąc · 3 × 10', sub: 'ławka pozioma, 60 kg' });
    expect(equipmentByName('Przysiad ze sztangą')).toEqual(['sztanga']);
    expect(nextUpInfo([adHocExercise('Plank', 2, '45', '', '1:00', true)]).title).toBe('Plank · 2 × 45 s');
  });
  it('ostatnio używane spoza treningu, od najnowszego', () => {
    const h = [
      ses('2026-12-10', [{ name: 'Plank', timed: true, setsLog: [{ reps: 45, unit: 's' }, { reps: 45, unit: 's' }, { reps: 45, unit: 's' }] }, { name: 'Przysiad', setsLog: [{ load: 100, reps: 5 }] }]),
      ses('2026-12-17', [{ name: 'Uginanie z hantlami', setsLog: [{ load: 12, reps: 12 }, { load: 12, reps: 10 }] }, { name: 'Bieg', cardio: true, setsLog: [{ reps: 20, unit: 'min' }] }]),
    ];
    const r = recentExercises(h, ['przysiad']);
    expect(r.map((x) => [x.name, x.last])).toEqual([['Uginanie z hantlami', '12 kg × 12, 10'], ['Plank', '3 × 45 s']]);
    expect(r[1].timed).toBe(true);
    expect(lastSummary([{ load: 24, reps: 10 }, { load: 24, reps: 10 }])).toBe('2 × 10 × 24 kg');
  });
  it('miejsce wstawienia: po bieżącym bloku albo na końcu', () => {
    expect(insertIndex([[0], [1, 2], [3]], 1, 'after', 4)).toBe(3);
    expect(insertIndex([[0], [1, 2], [3]], 1, 'end', 4)).toBe(4);
  });
  it('wstawia po bieżącym ćwiczeniu, bieżące zostaje; serie jak ostatnio', () => {
    const run = { ...['A', 'B', 'C'].reduce((r, n) => appendExercise(r, adHocExercise(n, 2, '5', '50')), emptyRun('T', '2026-12-31', 0)), idx: 1 };
    const q = quickExercise('Uginanie', { name: 'Uginanie', date: '', last: '', timed: false, sets: [{ load: 12, reps: 12 }, { load: 12.5, reps: 10 }] });
    expect(q.sets.map((s) => [s.load, s.reps])).toEqual([['12', '12'], ['12,5', '10']]);
    const next = insertExercise(run, q, 2);
    expect(next.ex.map((e) => `${e.label} ${e.name}`)).toEqual(['A A', 'B B', 'C Uginanie', 'D C']);
    expect(next.idx).toBe(1);
    expect(insertExercise(emptyRun('T', '2026-12-31', 0), q, 0).idx).toBe(0);
    expect(quickExercise('Plank').sets).toHaveLength(3);
    expect(quickExercise('Plank').timed).toBe(true);
  });
});
