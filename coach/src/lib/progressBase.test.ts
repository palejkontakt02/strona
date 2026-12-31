import { describe, expect, it } from 'vitest';
import type { TrainingSession } from '../domain';
import { fieldChange, levelAt, liftChange, liftDays, liftList, mainLifts, plainE1, rangeFrom, signedPl, workRows } from './progressBase';
import { lift } from './progressFixtures';

describe('serie ćwiczenia dzień po dniu', () => {
  it('rozgrzewki, niezaliczone i serie na czas się nie liczą; podsumowanie trenera rozwija się na serie', () => {
    expect(workRows({ name: 'Przysiad', setsLog: [{ load: 40, reps: 5, warmup: true }, { load: 100, reps: 5 }, { load: 100, reps: 3, done: false }, { load: 20, reps: 30, unit: 's' }] })).toEqual([{ load: 100, reps: 5, rpe: undefined }]);
    expect(workRows({ name: 'Przysiad', sets: '3', reps: '5', load: '97,5', rpe: '8' })).toHaveLength(3);
    expect(workRows({ name: 'Deska', sets: '3', reps: '30 s', load: '' })).toEqual([]);
    expect(workRows({ name: 'Bieg', cardio: true, setsLog: [{ load: 5, reps: 30 }] })).toEqual([]);
  });
  it('najcięższa seria dnia i szacowane maksimum; ta sama nazwa mimo wielkości liter', () => {
    const s = [lift('2026-11-02', 'Przysiad', 100, [5, 5, 4]), { ...lift('2026-11-02', 'przysiad', 105, [3]), id: 'x' } as TrainingSession, lift('2026-11-09', 'Przysiad', 102.5, [5])];
    const d = liftDays(s, 'PRZYSIAD');
    expect(d.map((x) => [x.date, x.load, x.reps])).toEqual([['2026-11-02', 105, 3], ['2026-11-09', 102.5, 5]]);
    expect(d[0].e1).toBe(Math.round(plainE1(100, 5) * 10) / 10);
    expect(d[0].sets).toHaveLength(4);
  });
  it('główne ćwiczenia: najczęstsze, co najmniej 3 dni, nie starsze niż 120 dni', () => {
    const s = [
      ...['2026-10-05', '2026-10-12', '2026-10-19', '2026-10-26'].map((d) => lift(d, 'Przysiad', 100, [5])),
      ...['2026-10-06', '2026-10-13', '2026-10-20'].map((d) => lift(d, 'Wyciskanie', 60, [5])),
      ...['2026-10-07', '2026-10-14'].map((d) => lift(d, 'Biceps', 12, [10])),
      ...['2026-01-05', '2026-01-12', '2026-01-19'].map((d) => lift(d, 'Stare', 50, [5])),
    ];
    expect(mainLifts(s, '2026-11-01')).toEqual(['Przysiad', 'Wyciskanie']);
    expect(liftList(s).find((l) => l.name === 'Biceps')?.count).toBe(2);
  });
});

describe('zmiana między datami', () => {
  const s = ['2026-09-01', '2026-09-08', '2026-09-15', '2026-10-13', '2026-10-27'].map((d, i) => lift(d, 'Przysiad', 90 + i * 2.5, [5]));
  const days = liftDays(s, 'Przysiad');
  it('poziom z okna 4 tygodni', () => {
    expect(levelAt(days, '2026-09-20')?.load).toBe(95);
    expect(levelAt(days, '2026-08-01')).toBeNull();
  });
  it('zmiana w kg i procentach; start z pierwszego treningu, gdy wcześniej nic nie było', () => {
    const c = liftChange(days, 'Przysiad', '2026-09-20', '2026-10-28')!;
    expect(c.kg).toBe(5);
    expect(c.pct).toBeCloseTo(100 / 95 - 1, 2);
    expect(liftChange(days, 'Przysiad', '2026-08-01', '2026-10-28')!.startLoad).toBe(90);
    // pierwszy trening za blisko końca zakresu: nie ma z czym porównać
    expect(liftChange(liftDays([lift('2026-10-20', 'X', 50, [5])], 'X'), 'X', '2026-09-01', '2026-10-28')).toBeNull();
  });
  it('zmiana pomiaru: punkt sprzed zakresu (do 21 dni) albo pierwszy w zakresie', () => {
    const pts = [{ x: '2026-09-01', y: 84 }, { x: '2026-09-20', y: 83.2 }, { x: '2026-10-25', y: 81.6 }];
    expect(fieldChange(pts, '2026-09-25', '2026-10-28')).toMatchObject({ start: 83.2, end: 81.6, delta: -1.6 });
    expect(fieldChange(pts, '2026-06-01', '2026-10-28')?.start).toBe(84);
    expect(fieldChange([pts[0]], '2026-06-01', '2026-10-28')).toBeNull();
  });
  it('zakres i zapis ze znakiem', () => {
    expect(rangeFrom('8w', '2026-12-30')).toBe('2026-11-04');
    expect(rangeFrom('start', '2026-12-30', '2025-09-08')).toBe('2025-09-08');
    expect(rangeFrom('start', '2026-12-30', null)).toBe('2026-12-30');
    expect([signedPl(1.5), signedPl(-2), signedPl(0)]).toEqual(['+1,5', '−2', '0']);
  });
});
