import { describe, expect, it } from 'vitest';
import type { Run, RunExercise, RunSet } from './run';
import { runToExercises } from './run';
import { applyCut, cutGroups, cutMark, minutesToEnd, pairable, pairRest, proposeCut, remainingRows, restoreCut, toMin, totalSec } from './shortTime';

const set = (p: Partial<RunSet> = {}): RunSet => ({ load: '20', reps: '10', rpe: '', done: false, warmup: false, sug: '', edited: false, tRpe: '', spec: '', rest: '', ...p });
const ex = (name: string, n: number, p: Partial<RunExercise> = {}): RunExercise => ({ name, planExId: name, rest: '2:00', tempo: null, tempoStr: '', notes: '', sets: Array.from({ length: n }, () => set()), ...p });
const run = (e: RunExercise[]): Run => ({ planId: 'p', workoutId: 'w', name: 'B', planName: '', weekName: '', date: '2026-12-30', startedAt: 1, idx: 0, ex: e });
const five = () => run([ex('RDL', 4), ex('Wiosłowanie', 3), ex('Wyciskanie', 3), ex('Uginanie', 3), ex('Deska', 3)]);

describe('propozycja', () => {
  it('mieści się w czasie: nic się nie zmienia', () => {
    const r = five();
    const rows = proposeCut(r, 60);
    expect(rows.every((x) => x.keep && !x.pair && x.sets == null)).toBe(true);
  });
  it('20 minut: główne bez zmian, dwa na zmianę, reszta odpada i razem mieści się w czasie', () => {
    const r = five();
    const rows = proposeCut(r, 20);
    expect(rows[0]).toMatchObject({ keep: true, pair: false });
    expect(rows[0].sets).toBeUndefined();
    expect(rows[2]).toMatchObject({ keep: true, pair: true });
    expect(rows.slice(3).some((x) => !x.keep)).toBe(true);
    expect(toMin(totalSec(r, rows))).toBeLessThanOrEqual(20);
  });
  it('bardzo mało czasu: zostaje pierwsze ćwiczenie z mniejszą liczbą serii', () => {
    const r = run([ex('RDL', 8, { rest: '3:00' }), ex('B', 3)]);
    const rows = proposeCut(r, 10);
    expect(rows[0].keep).toBe(true);
    expect(rows[0].sets).toBeLessThan(8);
    expect(rows[1].keep).toBe(false);
  });
  it('zaczęte i z gwiazdką mają pierwszeństwo', () => {
    const r = five();
    const rows = proposeCut(r, 10, new Set(['Deska']));
    expect(rows[4].keep).toBe(true);
    expect(rows[0].keep).toBe(false);
  });
  it('skończone ćwiczenia nie są na liście, a pusty trening daje pustą listę', () => {
    const r = five();
    r.ex[0].sets.forEach((s) => (s.done = true));
    expect(remainingRows(r)).toHaveLength(4);
    expect(proposeCut(run([]), 20)).toEqual([]);
  });
});

describe('na zmianę', () => {
  it('nie łączy cardio, gotowego bloku ani trzeciego ćwiczenia', () => {
    const r = run([ex('A', 3), ex('Bieg', 1, { cardio: true }), ex('C', 3), ex('D', 3)]);
    const rows = remainingRows(r);
    expect(pairable(r, rows, 1)).toBe(false);
    expect(pairable(r, rows, 3)).toBe(true);
    rows[2].pair = true;
    rows[3].pair = true;
    expect(pairable(r, [rows[0], rows[2], rows[3]], 2)).toBe(false);
  });
  it('przerwa po rundzie to połowa zwykłej, 45 do 90 s', () => {
    expect(pairRest(120, 90)).toBe(60);
    expect(pairRest(240, 60)).toBe(90);
    expect(pairRest(30, 30)).toBe(45);
  });
});

describe('zastosowanie', () => {
  it('zmienia trening w toku, zostawia plan i zaliczone serie', () => {
    const r = five();
    r.ex[3].sets[0].done = true;
    const rows = proposeCut(r, 20).map((x, i) => (i === 3 ? { ...x, keep: false } : i === 1 ? { ...x, keep: true, pair: false, sets: undefined } : i === 2 ? { ...x, keep: true, pair: true, sets: undefined } : i === 4 ? { ...x, keep: false } : x));
    const c = applyCut(r, rows, 20);
    expect(c.planId).toBe('p');
    expect(c.workoutId).toBe('w');
    expect(c.ex.map((e) => e.name)).toEqual(['RDL', 'Wiosłowanie', 'Wyciskanie', 'Uginanie']);
    expect(c.ex[2].linked).toBe(true);
    expect(c.ex[1].rest).toBe('');
    expect(c.ex[2].rest).toBe('1:00');
    expect(c.ex[3].sets).toHaveLength(1);
    expect(runToExercises(c).map((e) => e.name)).toEqual(['Uginanie']);
    expect(cutMark(c)).toEqual({ min: 20, dropped: ['Deska'] });
    expect(r.ex).toHaveLength(5);
  });
  it('przywraca pełny układ razem z tym, co zrobiono po skróceniu', () => {
    const r = five();
    const c = applyCut(r, proposeCut(r, 10), 10);
    c.ex[0].sets[0].done = true;
    c.ex.push(ex('Dodane', 1));
    const b = restoreCut(c);
    expect(b.cut).toBeUndefined();
    expect(b.ex.map((e) => [e.name, e.sets.length, e.linked, e.rest])).toEqual([['RDL', 4, undefined, '2:00'], ['Wiosłowanie', 3, undefined, '2:00'], ['Wyciskanie', 3, undefined, '2:00'], ['Uginanie', 3, undefined, '2:00'], ['Deska', 3, undefined, '2:00'], ['Dodane', 1, undefined, '2:00']]);
    expect(b.ex[0].sets[0].done).toBe(true);
  });
  it('drugie skrócenie liczy od pełnego układu', () => {
    const r = five();
    const a = applyCut(r, proposeCut(r, 10), 10);
    const full = restoreCut(a);
    const b = applyCut(a, proposeCut(full, 30), 30);
    expect(b.cut?.full).toHaveLength(5);
    expect(b.ex.length).toBeGreaterThan(a.ex.length);
  });
  it('grupy: para liczy się razem', () => {
    const r = five();
    const rows = remainingRows(r).map((x, i) => ({ ...x, keep: i < 3, pair: i === 2 }));
    expect(cutGroups(r, rows).map((g) => g.rows)).toEqual([[0], [1, 2]]);
  });
});

describe('minuty do końca wizyty', () => {
  const now = new Date('2026-12-30T17:40:00');
  it('bierze koniec wizyty, a bez wizyty 20', () => {
    expect(minutesToEnd(now, { date: '2026-12-30', time: '17:00', duration: 60 })).toBe(20);
    expect(minutesToEnd(now, { date: '2026-12-30', time: '17:00', duration: 50 })).toBe(10);
    expect(minutesToEnd(now, { date: '2026-12-30', time: '17:30', duration: 60 })).toBe(20);
    expect(minutesToEnd(now)).toBe(20);
  });
});
