import { describe, expect, it } from 'vitest';
import type { Absence } from '../domain';
import { lift, planOf } from './progressFixtures';
import { attendance, mostMissed, quarterGrid, weekRun, yearGrid } from './regularity';
import { weekStreak } from './weekStreak';

// plan od pon. 2026-11-02, 6 tygodni, pn / śr / pt
const plan = planOf('2026-11-02', 6, [1, 3, 5]);
const done = (date: string, w: number, d: number) => lift(date, 'Przysiad', 100, [5], { planId: 'p', workoutId: `k${w}-${d}` });
const sessions = [
  done('2026-11-02', 0, 1), done('2026-11-04', 0, 3), done('2026-11-06', 0, 5),
  done('2026-11-09', 1, 1), done('2026-11-11', 1, 3), // piątek 13.11 opuszczony
  // tydzień 16–22.11: choroba
  done('2026-11-23', 3, 1), done('2026-11-25', 3, 3), done('2026-11-28', 3, 5), // piątkowy zrobiony w sobotę
  done('2026-11-30', 4, 1),
];
const absences: Absence[] = [{ id: 'a', from: '2026-11-16', to: '2026-11-22', reason: 'choroba', at: '2026-11-15T10:00:00Z' }];
const today = '2026-12-02'; // środa

describe('kalendarz regularności', () => {
  it('kwartał: trening, opuszczony, nieobecność, w planie', () => {
    const g = quarterGrid([plan], sessions, today, absences, 6);
    const state = (d: string) => g.weeks.flat().find((c) => c.date === d)?.state;
    expect(g.weeks).toHaveLength(6);
    expect(g.weeks[0][0].date).toBe('2026-10-26');
    expect(state('2026-11-02')).toBe('done');
    expect(state('2026-11-13')).toBe('missed');
    expect(state('2026-11-18')).toBe('absent');
    expect(state('2026-11-27')).toBe('none'); // zrobiony dzień później, nie opuszczony
    expect(state('2026-11-28')).toBe('done');
    expect(state('2026-12-02')).toBe('planned');
    expect(state('2026-12-04')).toBe('planned');
    expect(state('2026-12-05')).toBe('future');
    expect(g.months.map((m) => m.month)).toEqual([10, 11, 12]);
  });
  it('seria tygodni: nieobecność nie przerywa, pusty tydzień przerywa', () => {
    const r = weekRun(sessions, today, absences);
    expect(r.current).toBe(4);
    expect(r.currentFrom).toBe('2026-11-02');
    expect(r.bridged).toEqual(['2026-11-16']);
    expect(weekRun(sessions, today).current).toBe(2);
    expect(weekRun(sessions, today).longest).toBe(2);
    expect(weekRun([], today).current).toBe(0);
    // bieżący tydzień bez treningu jeszcze nie przerywa
    expect(weekRun(sessions.slice(0, -1), today, absences).current).toBe(3);
  });
  it('frekwencja: tydzień nieobecności i bieżący niedokończony nie zaniżają', () => {
    const cells = weekStreak([plan], sessions, today, (m) => m === '2026-11-16', 60).cells;
    const a = attendance(cells, '2026-11-02', today);
    expect(a).toMatchObject({ done: 9, planned: 10 });
    expect(a.pct).toBeCloseTo(0.9, 5);
    // bez planu: do liczby dni z profilu
    const by = new Map([['2026-11-02', 3], ['2026-11-09', 1]]);
    expect(attendance([], '2026-11-02', '2026-11-18', 2, by)).toMatchObject({ done: 3, planned: 4 });
    expect(attendance([], '2026-11-02', today).pct).toBeNull();
  });
  it('najczęściej wypada', () => {
    expect(mostMissed([plan], sessions, '2026-11-02', today, absences)).toEqual({ day: 4, name: 'piątek', count: 1 });
    expect(mostMissed([plan], sessions.slice(0, 3), '2026-11-02', '2026-11-08', absences)).toBeNull();
  });
  it('rok tydzień po tygodniu', () => {
    const cells = weekStreak([plan], sessions, today, (m) => m === '2026-11-16', 60).cells;
    const y = yearGrid(cells, today, absences);
    const flat = y.rows.flat();
    expect(flat).toHaveLength(52);
    expect(flat[flat.length - 1].monday).toBe('2026-11-30');
    expect(flat.slice(-5).map((c) => c.state)).toEqual(['full', 'part', 'absent', 'full', 'part']);
    expect(flat[0].state).toBe('before');
    expect(y).toMatchObject({ full: 2, counted: 4, empty: 0 });
  });
});
