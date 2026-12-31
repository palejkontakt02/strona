import { describe, expect, it } from 'vitest';
import { extendWeek, extendedEnd, nextCycleStart, planEnding, repeatCycle } from './planEnding';
import { fxPlan, fxSession } from './r10fixtures';

// plan: 4 tygodnie od pon. 4 stycznia 2027, ostatni trening w środę 27 stycznia
describe('kończący się plan', () => {
  it('ostrzeżenie od 7 dni przed końcem, nie wcześniej i nie po końcu', () => {
    const p = fxPlan();
    expect(planEnding(p, [], '2027-01-19')).toBeNull();
    const e = planEnding(p, [fxSession('s', '2027-01-04', 'a1', [])], '2027-01-20')!;
    expect(e).toMatchObject({ endDate: '2027-01-27', daysLeft: 7, week: 3, weeks: 4, done: 1, total: 8 });
    expect(planEnding(p, [], '2027-01-27')!.daysLeft).toBe(0);
    expect(planEnding(p, [], '2027-01-28')).toBeNull();
    expect(planEnding({ ...p, active: false }, [], '2027-01-25')).toBeNull();
  });
  it('przedłuż o tydzień: kopia ostatniego tygodnia z nowymi id', () => {
    const p = fxPlan();
    const x = extendWeek(p);
    expect(x.weeks).toHaveLength(5);
    expect(x.weeks[4].name).toBe('Tydzień 5');
    expect(x.weeks[4].workouts[0].id).not.toBe(p.weeks[3].workouts[0].id);
    expect(x.weeks[4].workouts[0].exercises[0].groups[0].load).toBe('145');
    expect(extendedEnd(p)).toBe('2027-02-03');
    expect(p.weeks).toHaveLength(4);
  });
  it('powtórz cykl z progresją: nowy blok od poniedziałku po końcu, krok ciężaru i powtórzenie', () => {
    const p = fxPlan();
    expect(nextCycleStart(p)).toBe('2027-02-01');
    const b = repeatCycle(p, { load: true, rep: true }, '2027-01-25');
    expect(b.id).not.toBe(p.id);
    expect(b.startDate).toBe('2027-02-01');
    expect(b.active).toBe(false);
    const e = b.weeks[0].workouts[0].exercises;
    expect(e[0].groups[0]).toMatchObject({ load: '132,5', reps: '11' });
    expect(e[1].groups[0]).toMatchObject({ load: '', reps: '7' });
    expect(b.weeks[0].workouts[1].exercises[1].groups[0].load).toBe('26');
    const same = repeatCycle(p, { load: false, rep: false }, '2027-01-25');
    expect(same.weeks[0].workouts[0].exercises[0].groups[0]).toMatchObject({ load: '130', reps: '10' });
  });
});
