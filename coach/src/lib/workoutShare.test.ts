import { describe, expect, it } from 'vitest';
import type { TrainingSession } from '../domain';
import { bestSetText, fmtDuration, fmtTonnage, recordLine, sessionRecordsFrom, shareChart, topExercises, workoutShare } from './workoutShare';

const strength: TrainingSession = {
  id: 's1',
  clientId: 'k',
  date: '2026-12-22',
  charge: 'brak',
  workoutName: 'Dół A',
  duration: 64,
  exercises: [
    { name: 'Przysiad', setsLog: [{ load: 60, reps: 5, warmup: true }, { load: 120, reps: 5 }, { load: 127.5, reps: 3 }, { load: 120, reps: 5 }] },
    { name: 'Wykroki', setsLog: [{ load: 20, reps: 10 }, { load: 20, reps: 10 }] },
    { name: 'Deska', timed: true, setsLog: [{ reps: 45, unit: 's' }, { reps: 60, unit: 's' }] },
    { name: 'Martwy ciąg rumuński', setsLog: [{ load: 90, reps: 8 }, { load: 90, reps: 8 }, { load: 90, reps: 8 }] },
  ],
};
const run: TrainingSession = {
  id: 'r1',
  clientId: 'k',
  date: '2026-12-20',
  charge: 'brak',
  workoutName: 'Interwały',
  exercises: [{ name: 'Bieg', cardio: true, setsLog: [{ reps: 10, dist: 2, label: 'Rozgrzewka' }, { reps: 4, dist: 1 }, { reps: 4.2, dist: 1 }, { reps: 4.1, dist: 1 }] }],
};

describe('workoutShare', () => {
  it('formatowanie', () => {
    expect(fmtTonnage(12_430)).toEqual({ value: '12,4', unit: 't' });
    expect(fmtTonnage(850)).toEqual({ value: '850', unit: 'kg' });
    expect(fmtDuration(48)).toEqual({ value: '48', unit: 'min' });
    expect(fmtDuration(65)).toEqual({ value: '1:05', unit: 'h' });
    expect(recordLine({ name: 'Przysiad', load: 127.5 })).toBe('Przysiad 127,5 kg');
    expect(recordLine({ name: 'Podciąganie' })).toBe('Podciąganie');
  });

  it('najlepsza seria i 3 główne ćwiczenia (wg tonażu)', () => {
    expect(bestSetText(strength.exercises[0])).toBe('3 × 127,5 kg');
    expect(bestSetText(strength.exercises[2])).toBe('60 s');
    expect(bestSetText({ name: 'Pompki', setsLog: [{ reps: 12 }, { reps: 15 }] })).toBe('2 × 15');
    expect(bestSetText({ name: 'Wiosłowanie', sets: '4', reps: '10', load: '50' })).toBe('4 × 10 · 50 kg');
    expect(topExercises(strength).map((x) => x.name)).toEqual(['Martwy ciąg rumuński', 'Przysiad', 'Wykroki']);
  });

  it('wykres: tonaż ćwiczeń, ciężary serii, odcinki biegu', () => {
    expect(shareChart(strength)).toEqual({ values: [120, 127.5, 120, 20, 20, 90, 90, 90], caption: 'Ciężar kolejnych serii' });
    const four: TrainingSession = { ...strength, exercises: [...strength.exercises, { name: 'Hip thrust', setsLog: [{ load: 100, reps: 10 }] }] };
    expect(shareChart(four)).toEqual({ values: [1582.5, 400, 2160, 1000], caption: 'Tonaż kolejnych ćwiczeń' });
    const one: TrainingSession = { ...strength, exercises: [strength.exercises[0]] };
    expect(shareChart(one)).toEqual({ values: [120, 127.5, 120], caption: 'Ciężar kolejnych serii: Przysiad' });
    const summary: TrainingSession = { ...strength, exercises: [{ name: 'Przysiad', sets: '3', reps: '5', load: '130' }, { name: 'RDL', sets: '2', reps: '8', load: '100' }] };
    expect(shareChart(summary)).toEqual({ values: [130, 130, 130, 100, 100], caption: 'Ciężar kolejnych serii' });
    expect(shareChart(run)).toEqual({ values: [1, 1, 1], caption: 'Dystans kolejnych odcinków' });
    expect(shareChart({ ...strength, exercises: [] })).toBeNull();
  });

  it('siła: czas, tonaż, serie, rekordy; bieg: dystans, czas, tempo', () => {
    const w = workoutShare(strength, { records: [{ name: 'Przysiad', load: 127.5 }, { name: 'Przysiad', load: 120 }], trainer: 'Sebastian Palej' });
    expect(w.kind).toBe('strength');
    expect(w.stats).toEqual([
      { label: 'Czas', value: '1:04', unit: 'h' },
      { label: 'Tonaż', value: '4,1', unit: 't' },
      { label: 'Serie', value: '10' },
    ]);
    expect(w.records).toEqual(['Przysiad 127,5 kg']);
    expect(w.trainer).toBe('Sebastian Palej');
    expect(w.fileBase).toBe('trening-2026-12-22');
    const r = workoutShare(run);
    expect(r.kind).toBe('cardio');
    expect(r.stats.map((x) => x.label)).toEqual(['Dystans', 'Czas', 'Tempo']);
    expect(r.stats[0]).toEqual({ label: 'Dystans', value: '5', unit: 'km' });
    expect(r.top).toEqual([]);
  });

  it('rekordy z historii dla danego treningu', () => {
    const all = [
      { date: '2026-12-22', name: 'Przysiad', load: '127,5' },
      { date: '2026-12-22', name: 'Wyciskanie', load: 80 },
      { date: '2026-12-01', name: 'Przysiad', load: 120 },
    ];
    expect(sessionRecordsFrom(all, strength)).toEqual([{ name: 'Przysiad', load: 127.5 }]);
  });
});
