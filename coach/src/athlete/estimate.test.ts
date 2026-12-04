import { describe, expect, it } from 'vitest';
import type { PlanExercise } from '../domain';
import { workoutMinutes } from './estimate';

const ex = (name: string, sets: string, reps: string, rest = '2:00'): PlanExercise => ({ id: name, name, rest, groups: [{ type: 'Robocze', sets, reps, load: '', rpe: '', rest }] }) as PlanExercise;

describe('szacowany czas jednostki', () => {
  it('z ostatniego zapisu tej jednostki, zaokrąglony do 5 min', () => {
    const k = { id: 'w1', exercises: [ex('Przysiad', '3', '5')] };
    expect(workoutMinutes(k, [{ workoutId: 'w1', duration: 52, date: '2026-11-01' }, { workoutId: 'w1', duration: 70, date: '2026-10-01' }])).toBe(50);
  });
  it('bez historii: serie, przerwy i zmiana ćwiczenia', () => {
    // 3 × (40 s) + 2 × 120 s + 60 s = 420 s = 7 min → 5; dwa ćwiczenia = 14 min → 15
    const k = { id: 'w2', exercises: [ex('Przysiad', '3', '5'), ex('Wiosłowanie', '3', '8')] };
    expect(workoutMinutes(k, [])).toBe(15);
  });
  it('serie na czas liczą czas z planu', () => {
    const k = { id: 'w3', exercises: [ex('Deska', '2', '60 s', '60')] };
    // 2 × 60 + 60 + 60 = 240 s → 5 min
    expect(workoutMinutes(k, [])).toBe(5);
  });
  it('pusta jednostka: brak szacunku', () => {
    expect(workoutMinutes({ id: 'w4', exercises: [] }, [])).toBeNull();
  });
});

describe('szacowany czas z historii', () => {
  it('mediana 3 ostatnich pełnych treningów, bez przerwanych i krótkich wpisów', () => {
    const k = { id: 'w', exercises: [{ id: 'e', name: 'Przysiad', groups: [{ id: 'g', sets: '3', reps: '8', load: '' }] }] } as never;
    const s = [
      { workoutId: 'w', date: '2026-11-01', duration: 70 },
      { workoutId: 'w', date: '2026-11-08', duration: 65 },
      { workoutId: 'w', date: '2026-11-15', duration: 74 },
      { workoutId: 'w', date: '2026-11-22', duration: 10 },
      { workoutId: 'w', date: '2026-11-25', duration: 30, stoppedForPain: { level: 6 } },
    ];
    expect(workoutMinutes(k, s)).toBe(70);
  });
});

describe('szacowany czas: ta sama jednostka w kolejnych tygodniach', () => {
  it('historia z poprzedniego tygodnia (inne id jednostki, ta sama nazwa) liczy się', () => {
    const plan = { id: 'p', weeks: [
      { id: 'a', name: 'T1', workouts: [{ id: 'k1', name: 'Trening A', exercises: [] }] },
      { id: 'b', name: 'T2', workouts: [{ id: 'k2', name: 'Trening A', exercises: [{ id: 'e', name: 'Przysiad', groups: [{ type: 'Robocze', sets: '1', reps: '5', load: '', rpe: '' }] }] }] },
    ] } as unknown as Parameters<typeof workoutMinutes>[3];
    const k = plan!.weeks[1].workouts[0];
    expect(workoutMinutes(k, [{ workoutId: 'k1', planId: 'p', duration: 62, date: '2026-11-02' }], undefined, plan)).toBe(60);
  });
});
