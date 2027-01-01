import { describe, expect, it } from 'vitest';
import type { PlanWorkout, TrainingSession } from '../domain';
import { hasShort, shortMinutes, shortNames, shortTrend, shortVersion } from './shortWorkout';

const e = (name: string, star = false, linked = false) => ({ id: name, name, ...(star ? { star } : {}), ...(linked ? { linked } : {}), rest: '2:00', groups: [{ type: 'Robocze' as const, sets: '3', reps: '8', load: '', rpe: '' }] });
const k = (...ex: ReturnType<typeof e>[]): PlanWorkout => ({ id: 'k', name: 'A', exercises: ex });

describe('wersja minimum', () => {
  it('jest tylko, gdy zaznaczono część ćwiczeń', () => {
    expect(hasShort(k(e('a'), e('b')))).toBe(false);
    expect(hasShort(k(e('a', true), e('b', true)))).toBe(false);
    expect(hasShort(k(e('a', true), e('b')))).toBe(true);
    expect(hasShort(k())).toBe(false);
  });
  it('zostawia gwiazdki, a blok tylko wewnątrz bloku', () => {
    const v = shortVersion(k(e('a', true), e('b'), e('c', true, true), e('d', true, true), e('f', true)));
    expect(v.id).toBe('k');
    expect(v.exercises.map((x) => [x.name, !!x.linked])).toEqual([['a', false], ['c', false], ['d', true], ['f', false]]);
  });
  it('czas i nazwy', () => {
    const w = k(e('Wyciskanie sztangi leżąc', true), e('Wiosłowanie hantlem w opadzie', true), e('Deska'));
    expect(shortMinutes(w)).toBeGreaterThanOrEqual(10);
    expect(shortNames(w)).toBe('wyciskanie sztangi leżąc i wiosłowanie hantlem');
  });
});

describe('jak często', () => {
  const s = (i: number, date: string, p: Partial<TrainingSession> = {}): TrainingSession => ({ id: `s${i}`, clientId: 'c', date, charge: 'brak', planId: 'p', workoutId: 'k', exercises: [], ...p });
  it('ostatnie 10 treningów z planu, dwa krótkie pod rząd', () => {
    const list = [...Array.from({ length: 10 }, (_, i) => s(i, `2026-12-${String(i + 1).padStart(2, '0')}`)), s(20, '2026-12-22', { short: { done: 2, of: 6 } }), s(21, '2026-12-24', { short: { done: 3, of: 6 } }), s(22, '2026-12-28', { planId: '' })];
    const t = shortTrend(list, '2026-12-30');
    expect(t.bars).toHaveLength(10);
    expect(t.short).toBe(2);
    expect(t.row).toBe('last');
    expect(t.bars[9].part).toBe(0.5);
    expect(shortTrend([], '2026-12-30')).toEqual({ bars: [], short: 0 });
  });
});
