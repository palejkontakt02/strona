import { describe, expect, it } from 'vitest';
import type { GroupPlan } from '../domain';
import { addExercise, clearException, exLine, exceptionText, fmtLoad, memberCell, planForMember, planWeek, removeExercise, setException, setLoad, setLoadForAll, stepLoad, workoutForMember } from './groupPlan';

const plan = (): GroupPlan => ({
  name: 'Siła ogólna',
  weeks: 8,
  startDate: '2026-11-23',
  workouts: [
    {
      id: 'a',
      name: 'A – Siła dół',
      exercises: [
        { id: 'sq', name: 'Przysiad ze sztangą', sets: '4', reps: '5', rest: '2:30', loads: { k: '100', p: '80' } },
        { id: 'dl', name: 'Martwy ciąg', sets: '3', reps: '5', rest: '3:00', loads: { k: '130', p: '110' } },
        { id: 'pl', name: 'Deska', sets: '3', reps: '40', timed: true, noLoad: true },
      ],
    },
  ],
  exceptions: [],
});
const now = new Date('2026-12-31T10:00:00Z');

describe('plan grupy', () => {
  it('liczy tydzień bloku', () => {
    expect(planWeek(plan(), '2026-12-31')).toEqual({ week: 6, of: 8 });
    expect(planWeek(plan(), '2027-06-01')).toEqual({ week: 8, of: 8 });
    expect(planWeek(plan(), '2026-01-01')).toEqual({ week: 1, of: 8 });
    expect(planWeek({ weeks: 8 }, '2026-12-31')).toBeNull();
  });

  it('opisuje wiersz i ciężar', () => {
    expect(exLine(plan().workouts[0].exercises[0])).toBe('4 × 5 · przerwa 2:30');
    expect(exLine(plan().workouts[0].exercises[2])).toBe('3 × 40 s');
    expect(fmtLoad('72.5')).toBe('72,5 kg');
    expect(fmtLoad('')).toBe('?');
    expect(fmtLoad('masa ciała')).toBe('masa ciała');
  });

  it('zmienia ciężar tylko u jednej osoby', () => {
    const p = setLoad(plan(), 'sq', 'p', '82,5');
    expect(p.workouts[0].exercises[0].loads).toEqual({ k: '100', p: '82.5' });
    expect(setLoad(p, 'sq', 'p', ' ').workouts[0].exercises[0].loads).toEqual({ k: '100' });
    expect(setLoadForAll(plan(), 'dl', ['k', 'p', 'o'], '60').workouts[0].exercises[1].loads).toEqual({ k: '60', p: '60', o: '60' });
  });

  it('krok ciężaru', () => {
    expect(stepLoad('30', 2.5)).toBe('32.5');
    expect(stepLoad('27,5', -2.5)).toBe('25');
    expect(stepLoad('1', -2.5)).toBe('0');
    expect(stepLoad('', 2.5)).toBe('2.5');
    expect(stepLoad('guma', 2.5)).toBe('guma');
  });

  it('wyjątek dotyczy jednej osoby: zamiennik albo pominięcie', () => {
    let p = setException(plan(), { clientId: 'p', exId: 'dl', swapName: 'Hip thrust', swapLoad: '90', note: 'odcinek lędźwiowy' }, now, 'x1');
    expect(memberCell(p, p.workouts[0].exercises[1], 'p')).toMatchObject({ text: 'Hip thrust 90 kg', load: '90' });
    expect(memberCell(p, p.workouts[0].exercises[1], 'k')).toMatchObject({ text: '130 kg', load: '130' });
    expect(exceptionText(p, p.exceptions![0])).toBe('bez: martwy ciąg (odcinek lędźwiowy), zamiast tego hip thrust.');
    // nowy wyjątek w tym samym wierszu zastępuje poprzedni
    p = setException(p, { clientId: 'p', exId: 'dl' }, now, 'x2');
    expect(p.exceptions).toHaveLength(1);
    expect(memberCell(p, p.workouts[0].exercises[1], 'p')).toMatchObject({ text: 'pomija', skip: true });
    expect(clearException(p, 'x2').exceptions).toEqual([]);
  });

  it('oddaje jednostkę jako zwykły trening osoby: jej ciężary, zamiennik, bez pominiętych', () => {
    const p = setException(setException(plan(), { clientId: 'p', exId: 'dl', swapName: 'Hip thrust', swapLoad: '90' }, now, 'x1'), { clientId: 'p', exId: 'pl' }, now, 'x2');
    const w = workoutForMember(p, 'a', 'p')!;
    expect(w.name).toBe('A – Siła dół');
    expect(w.exercises.map((e) => [e.id, e.name, e.groups[0].sets, e.groups[0].reps, e.groups[0].load])).toEqual([
      ['sq', 'Przysiad ze sztangą', '4', '5', '80'],
      ['dl~p', 'Hip thrust', '3', '5', '90'],
    ]);
    const k = workoutForMember(p, 'a', 'k')!;
    expect(k.exercises.map((e) => e.name)).toEqual(['Przysiad ze sztangą', 'Martwy ciąg', 'Deska']);
    expect(k.exercises[2]).toMatchObject({ timed: true, groups: [{ load: '' }] });
    expect(workoutForMember(p, 'brak', 'k')).toBeNull();
  });

  it('dodaje i usuwa ćwiczenie razem z wyjątkami', () => {
    let p = addExercise(plan(), 'a', { name: 'Wykroki', sets: '3', reps: '8' }, 'lu');
    expect(p.workouts[0].exercises).toHaveLength(4);
    p = setException(p, { clientId: 'k', exId: 'lu' }, now, 'x');
    p = removeExercise(p, 'lu');
    expect(p.workouts[0].exercises).toHaveLength(3);
    expect(p.exceptions).toEqual([]);
  });

  it('osoba widzi tylko swoje ciężary i wyjątki', () => {
    const p = planForMember(setException(plan(), { clientId: 'p', exId: 'dl', note: 'plecy' }, now, 'x1'), 'k');
    expect(p.workouts[0].exercises[0].loads).toEqual({ k: '100' });
    expect(p.workouts[0].exercises[2].loads).toBeUndefined();
    expect(p.exceptions).toEqual([]);
    expect(JSON.stringify(p)).not.toContain('plecy');
  });
});
