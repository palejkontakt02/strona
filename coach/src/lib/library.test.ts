import { describe, expect, it } from 'vitest';
import { EXERCISE_CATEGORIES, MUSCLE_GROUPS, type LibraryExercise, type Plan, type TrainingSession } from '../domain';
import { atlasFill, atlasToAdd, exerciseKey, fromAtlas, renameCounts, renameIn } from './library';
import { ATLAS } from '../data/atlas';

describe('biblioteka: atlas i zmiana nazwy', () => {
  it('słownik PL ↔ EN', () => {
    expect(exerciseKey('Przysiad ze sztangą')).toBe(exerciseKey('Back Squat'));
    expect(exerciseKey('przysiad bulgarski')).toBe(exerciseKey('Bulgarian Split Squat'));
    expect(exerciseKey('Hip thrust')).toBe(exerciseKey('Barbell Hip Thrust'));
    expect(exerciseKey('Farmers Carry')).toBe(exerciseKey('Farmer’s Carry'));
    expect(exerciseKey('Coś innego')).toBe('cos innego');
  });
  it('atlas pomija duplikaty (także po polsku)', () => {
    const add = atlasToAdd(['Przysiad ze sztangą', 'Przysiad bułgarski', 'hip thrust', 'Deadlift']).map((a) => a.name);
    expect(add).not.toContain('Back Squat');
    expect(add).not.toContain('Bulgarian Split Squat');
    expect(add).not.toContain('Barbell Hip Thrust');
    expect(add).not.toContain('Deadlift');
    expect(add).toContain('Front Squat');
    expect(add.length).toBe(ATLAS.length - 4);
    expect(atlasToAdd(ATLAS.map((a) => a.name))).toEqual([]);
  });
  it('atlas: poprawne dane, bez duplikatów', () => {
    const keys = ATLAS.map((a) => exerciseKey(a.name));
    expect(new Set(keys).size).toBe(keys.length);
    for (const a of ATLAS) {
      expect(EXERCISE_CATEGORIES).toContain(a.cat);
      for (const m of a.muscles) expect(MUSCLE_GROUPS).toContain(m);
    }
    const by = (n: string) => ATLAS.find((a) => a.name === n)!;
    expect(by('Back Squat').muscles).toEqual(['Czworogłowe', 'Pośladki']);
    expect(by('Bulgarian Split Squat').perSide).toBe(true);
    expect(by('Plank')).toMatchObject({ timed: true });
    expect(by('Plank').perSide).toBeUndefined();
    expect(by('Side Plank')).toMatchObject({ perSide: true, timed: true });
  });
  it('fromAtlas kopiuje partie i typ', () => {
    const a = ATLAS.find((x) => x.name === 'Side Plank')!;
    expect(fromAtlas(a, 'x')).toEqual({ id: 'x', name: 'Side Plank', cat: 'Core', muscles: ['Brzuch'], perSide: true, timed: true });
    expect(fromAtlas(ATLAS.find((x) => x.name === 'Zone 2 Cardio')!, 'y')).toEqual({ id: 'y', name: 'Zone 2 Cardio', cat: 'Kondycja' });
  });
  it('atlasFill uzupełnia tylko puste pola (także po polsku)', () => {
    const lib: LibraryExercise[] = [
      { id: '1', name: 'Przysiad bułgarski', cat: 'Dół ciała' },
      { id: '2', name: 'Back Squat', cat: 'Dół ciała', muscles: ['Pośladki'] },
      { id: '3', name: 'Plank', cat: 'Core', timed: false },
      { id: '4', name: 'Moje ćwiczenie', cat: 'Core' },
      { id: '5', name: 'Bench Press', cat: 'Góra – pchanie', muscles: ['Klatka'] },
    ];
    const out = atlasFill(lib);
    expect(out.map((e) => e.id)).toEqual(['1', '3']);
    expect(out[0]).toMatchObject({ name: 'Przysiad bułgarski', muscles: ['Czworogłowe', 'Pośladki'], perSide: true });
    expect(out[1]).toMatchObject({ muscles: ['Brzuch'], timed: false });
    expect(lib[0].muscles).toBeUndefined();
    expect(atlasFill(out.concat(lib.slice(1, 2), lib.slice(3)))).toEqual([]);
  });
  it('zmiana nazwy w planach i historii', () => {
    const plan = { id: 'p', clientId: 'c', name: 'P', weeks: [{ id: 'w', name: 'T1', workouts: [{ id: 'k', name: 'A', exercises: [{ id: 'e', name: 'przysiad', groups: [] }, { id: 'f', name: 'Wiosło', groups: [] }] }] }] } as unknown as Plan;
    const other = { ...plan, id: 'p2', weeks: [] } as Plan;
    const s = { id: 's', clientId: 'c', date: '2026-11-01', charge: 'brak', exercises: [{ name: 'Przysiad', sets: '3' }] } as unknown as TrainingSession;
    expect(renameCounts([plan, other], [s], 'Przysiad')).toEqual({ plans: 1, sessions: 1 });
    const r = renameIn([plan, other], [s], 'Przysiad', 'Przysiad ze sztangą');
    expect(r.plans).toHaveLength(1);
    expect(r.plans[0].weeks[0].workouts[0].exercises.map((e) => e.name)).toEqual(['Przysiad ze sztangą', 'Wiosło']);
    expect(r.sessions[0].exercises[0]).toMatchObject({ name: 'Przysiad ze sztangą', sets: '3' });
  });
});
