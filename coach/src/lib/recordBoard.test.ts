import { describe, expect, it } from 'vitest';
import { liftDays } from './progressBase';
import { lift } from './progressFixtures';
import { exerciseChart, nearestRecord, nextLoad, recordBoard, repRecords, staleRepsText, timesMore } from './recordBoard';
import { mapSummary, mapTier, rankedMuscles, strengthMap } from './strengthMap';

const today = '2026-12-30';
const sessions = [
  lift('2026-09-07', 'Przysiad ze sztangą', 50, [5, 5]),
  lift('2026-10-12', 'Przysiad ze sztangą', 80, [10]),
  lift('2026-11-09', 'Przysiad ze sztangą', 87.5, [8]),
  lift('2026-12-21', 'Przysiad ze sztangą', 100, [5, 5, 4], {}, 8),
  lift('2026-09-09', 'Wyciskanie leżąc', 40, [5]),
  lift('2026-10-14', 'Wyciskanie leżąc', 60, [5]),
  lift('2026-11-18', 'Wyciskanie leżąc', 67.5, [5]),
  lift('2026-12-02', 'Wyciskanie leżąc', 67.5, [5]),
  lift('2026-12-23', 'Wyciskanie leżąc', 65, [5]),
];

describe('tablica rekordów', () => {
  it('najcięższa seria, data, przyrost od startu i świeżość', () => {
    const b = recordBoard(sessions, today);
    expect(b.map((r) => r.name)).toEqual(['Wyciskanie leżąc', 'Przysiad ze sztangą']);
    const sq = b[1];
    expect(sq).toMatchObject({ load: 100, reps: 5, date: '2026-12-21', fresh: true, gain: 50, firstLoad: 50, firstDate: '2026-09-07' });
    expect(b[0]).toMatchObject({ load: 67.5, date: '2026-11-18', fresh: false, gain: 27.5 });
    expect(sq.e1Gain).toBeGreaterThan(50);
  });
  it('rekord w zasięgu: ostatni trening na poziomie rekordu, z zapasem', () => {
    expect(nearestRecord(sessions, today)).toMatchObject({ name: 'Przysiad ze sztangą', load: 102.5, reps: 5, lastLoad: 100, spare: 2 });
    // ostatni trening poniżej rekordu albo dawno: brak podpowiedzi
    expect(nearestRecord(sessions.filter((s) => !s.exercises[0].name.startsWith('Przysiad')), today)).toBeNull();
    expect(nextLoad(100, 'Przysiad ze sztangą')).toBe(102.5);
  });
  it('rekordy wg liczby powtórzeń; bez próby jest szacunek', () => {
    const r = repRecords(liftDays(sessions, 'Przysiad ze sztangą'), 'Przysiad ze sztangą', today);
    expect(r.map((x) => [x.reps, x.load])).toEqual([[1, 100], [3, 100], [5, 100], [8, 87.5], [10, 80]]);
    expect(r[2].fresh).toBe(true);
    expect(staleRepsText(r, today)).toBe('Rekord na 8 i 10 powtórzeń ma ponad miesiąc. W lżejszym tygodniu łatwo je poprawić.');
    const one = repRecords(liftDays([lift('2026-12-01', 'Martwy ciąg', 100, [5])], 'Martwy ciąg'), 'Martwy ciąg', today);
    expect(one[4]).toMatchObject({ reps: 10, load: null });
    expect(one[4].est).toBeGreaterThan(80);
    expect(one[4].est).toBeLessThan(100);
  });
  it('wykres jednego ćwiczenia: pierwszy, najlepszy, ostatni', () => {
    const c = exerciseChart(sessions, 'Wyciskanie leżąc', '2026-10-01', today);
    expect(c.pts).toHaveLength(4);
    expect([c.first?.load, c.best?.load, c.last?.load, c.gain]).toEqual([60, 67.5, 65, 7.5]);
    expect(exerciseChart(sessions, 'Brak', '2026-10-01', today).best).toBeNull();
    expect(timesMore(50, 100)).toBe('×2');
    expect(timesMore(100, 105)).toBeNull();
  });
});

describe('mapa siły', () => {
  it('partia rośnie albo stoi wg ćwiczeń, w których pracuje jako główna', () => {
    const rows = strengthMap(sessions, '2026-10-20', today);
    const by = Object.fromEntries(rows.map((r) => [r.muscle, r]));
    expect(by.czworoglowe.tier).toBe(3);
    expect(by.klatka.pct).toBeCloseTo(65 / 60 - 1, 2);
    expect(by.biceps).toMatchObject({ pct: null, tier: 0 });
    expect(rankedMuscles(rows)[0].muscle).toBe('czworoglowe');
    expect([mapTier(null), mapTier(0), mapTier(-0.03), mapTier(0.02), mapTier(0.05)]).toEqual([0, 1, 1, 2, 3]);
  });
  it('zdanie pod listą', () => {
    const flat = [lift('2026-10-05', 'Wyciskanie leżąc', 60, [5]), lift('2026-11-18', 'Wyciskanie leżąc', 60, [5]), lift('2026-12-20', 'Wyciskanie leżąc', 60, [5])];
    expect(mapSummary(strengthMap([...flat, ...sessions.filter((s) => s.exercises[0].name.startsWith('Przysiad'))], '2026-10-20', today))).toBe('Stoi: klatka.');
    expect(mapSummary(strengthMap([], '2026-10-20', today))).toBeNull();
  });
});
