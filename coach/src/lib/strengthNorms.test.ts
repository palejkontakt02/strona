import { describe, expect, it } from 'vitest';
import type { TrainingSession } from '../domain';
import { ageFactor, ageOn, bestLift, levelFor, liftOf, scoreLift, strengthProfile, THRESHOLDS, thresholdMarks } from './strengthNorms';

const sess = (date: string, name: string, load: number, reps: number, rpe = 10): TrainingSession =>
  ({ id: `${date}-${name}`, clientId: 'c', date, exercises: [{ name, sets: 1, reps: String(reps), load: String(load), rpe: String(rpe), setsLog: [{ reps: String(reps), load: String(load), rpe: String(rpe) }] }] }) as unknown as TrainingSession;

describe('rozpoznanie boju', () => {
  it('wersje podstawowe ze sztangą', () => {
    expect(liftOf('Przysiad ze sztangą')).toBe('squat');
    expect(liftOf('Back squat')).toBe('squat');
    expect(liftOf('Martwy ciąg')).toBe('deadlift');
    expect(liftOf('Martwy ciąg sumo')).toBe('deadlift');
    expect(liftOf('Wyciskanie sztangi leżąc')).toBe('bench');
    expect(liftOf('Podciąganie nachwytem')).toBe('pullup');
    expect(liftOf('Chin-up')).toBe('pullup');
  });
  it('odmiany i inne ćwiczenia się nie liczą', () => {
    for (const n of ['Przysiad bułgarski', 'Goblet squat', 'Przysiad przedni', 'Martwy ciąg rumuński', 'Wyciskanie hantli leżąc', 'Wyciskanie na skosie', 'Wyciskanie żołnierskie', 'Podciąganie z gumą', 'Wiosłowanie sztangą', 'Przysiad na maszynie Smitha']) expect(liftOf(n), n).toBeNull();
  });
});

describe('poziomy', () => {
  it('progi są rosnące dla każdej płci i boju', () => {
    for (const sex of ['m', 'f'] as const)
      for (const t of Object.values(THRESHOLDS[sex])) {
        expect(t[0]).toBeLessThan(t[1]);
        expect(t[1]).toBeLessThan(t[2]);
      }
    // kobiety: niższe progi niż mężczyźni
    expect(THRESHOLDS.f.squat[1]).toBeLessThan(THRESHOLDS.m.squat[1]);
  });
  it('levelFor', () => {
    const t: [number, number, number] = [1, 2, 3];
    expect(levelFor(0.5, t)).toBe(0);
    expect(levelFor(1, t)).toBe(1);
    expect(levelFor(2.4, t)).toBe(2);
    expect(levelFor(3, t)).toBe(3);
  });
  it('przysiad 100 kg przy 80 kg masy: mężczyzna Średni, kobieta Zaawansowany', () => {
    const m = scoreLift('squat', 100, 80, 'm', 30)!;
    expect(m.score).toBe(1.25);
    expect(m.level).toBe(1);
    expect(m.toNext).toBe(40); // 1,75 × 80 = 140 kg
    const f = scoreLift('squat', 100, 80, 'f', 30)!;
    expect(f.level).toBe(2);
  });
  it('korekta wieku podnosi wynik starszej osoby', () => {
    expect(ageFactor(30)).toBe(1);
    expect(ageFactor(55)).toBeGreaterThan(ageFactor(45));
    expect(ageFactor(null)).toBe(1);
    const young = scoreLift('deadlift', 130, 80, 'm', 30)!;
    const older = scoreLift('deadlift', 130, 80, 'm', 60)!;
    expect(young.level).toBe(1);
    expect(older.level).toBe(2);
    expect(older.toNext! < young.toNext!).toBe(true);
  });
  it('podciąganie w powtórzeniach, bez masy ciała', () => {
    const s = scoreLift('pullup', 8, null, 'm', 30)!;
    expect(s.level).toBe(1);
    expect(s.toNext).toBe(4);
    expect(scoreLift('squat', 100, null, 'm', 30)).toBeNull();
  });
  it('najwyższy poziom i pasek', () => {
    const s = scoreLift('bench', 200, 80, 'm', 30)!;
    expect(s.level).toBe(3);
    expect(s.toNext).toBeNull();
    expect(s.bar).toBe(1);
    const marks = thresholdMarks('m', 'bench');
    expect(marks[2]).toBeCloseTo(0.8);
  });
});

describe('wynik z treningów', () => {
  it('wiek z daty urodzenia', () => {
    expect(ageOn('1990-06-15', '2026-06-14')).toBe(35);
    expect(ageOn('1990-06-15', '2026-06-15')).toBe(36);
    expect(ageOn(undefined, '2026-06-15')).toBeNull();
  });
  it('najlepszy e1RM z 6 miesięcy, test 1RM gdy wyższy', () => {
    const s = [sess('2026-11-01', 'Przysiad ze sztangą', 100, 5, 8), sess('2025-01-01', 'Przysiad ze sztangą', 150, 1), sess('2026-11-05', 'Przysiad bułgarski', 60, 8)];
    const b = bestLift(s, [], 'squat', '2026-12-20')!;
    expect(Math.round(b.value)).toBe(123);
    expect(bestLift(s, [{ name: '1RM przysiad', date: '2026-12-01', value: 130 }], 'squat', '2026-12-20')).toEqual({ value: 130, from: 'test 1RM' });
  });
  it('brak masy ciała: boje ze sztangą czekają na pomiar, podciąganie liczy się od razu', () => {
    const base = { tests: [], sex: 'm' as const, today: '2026-12-20' };
    const p = strengthProfile({ ...base, sessions: [sess('2026-12-01', 'Przysiad ze sztangą', 100, 5, 9), sess('2026-12-02', 'Podciąganie', 0, 6)], measurements: [] });
    expect(p.bw).toBeNull();
    expect(p.lifts.map((l) => l.lift)).toEqual(['pullup']);
    expect(p.needBw).toEqual(['squat']);
    const q = strengthProfile({ ...base, sessions: [sess('2026-12-01', 'Przysiad ze sztangą', 100, 5, 9)], measurements: [{ date: '2026-12-01', weight: 80 }] });
    expect(q.needBw).toEqual([]);
    expect(strengthProfile({ ...base, sessions: [], measurements: [] })).toMatchObject({ lifts: [], needBw: [], bw: null });
  });
  it('profil: tylko boje z wynikiem, masa z ostatniego pomiaru', () => {
    const p = strengthProfile({
      sessions: [sess('2026-12-01', 'Martwy ciąg', 140, 3, 9), sess('2026-12-02', 'Podciąganie', 0, 6)],
      tests: [],
      measurements: [{ date: '2026-10-01', weight: 90 }, { date: '2026-12-01', weight: 80 }],
      sex: 'm',
      dob: '1996-01-01',
      today: '2026-12-20',
    });
    expect(p.bw).toBe(80);
    expect(p.age).toBe(30);
    expect(p.lifts.map((l) => l.lift)).toEqual(['deadlift', 'pullup']);
    expect(p.lifts[1].value).toBe(6);
  });
});
