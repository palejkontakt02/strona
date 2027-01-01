import { describe, expect, it } from 'vitest';
import { plainWorkout, simpleOn, visitLine } from './simpleScreen';

const on = { on: true, at: '2027-01-10T10:00:00Z' };
const off = { on: false, at: '2027-01-11T10:00:00Z' };
describe('prosty ekran', () => {
  it('liczy się późniejszy wybór', () => {
    expect(simpleOn({}, null)).toBe(false);
    expect(simpleOn({}, on)).toBe(true);
    expect(simpleOn({ simpleScreen: on }, null)).toBe(true);
    expect(simpleOn({ simpleScreen: on }, off)).toBe(false);
    expect(simpleOn({ simpleScreen: off }, on)).toBe(false);
  });
  it('kiedy się widzimy', () => {
    expect(visitLine({ date: '2027-01-11', time: '09:30' }, '2027-01-11')).toBe('Dziś o 9:30');
    expect(visitLine({ date: '2027-01-12', time: '10:00' }, '2027-01-11')).toBe('Jutro, wtorek, o 10:00');
    expect(visitLine({ date: '2027-01-20', time: '10:00' }, '2027-01-11')).toBe('Środa, 20 stycznia, o 10:00');
  });
  it('nazwa treningu', () => {
    expect(plainWorkout('A – Całe ciało')).toBe('całe ciało');
    expect(plainWorkout('FBW')).toBe('FBW');
  });
});
