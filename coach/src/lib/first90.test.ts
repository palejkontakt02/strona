import { describe, expect, it } from 'vitest';
import { first90, isSlowing, questionsFor, weekTarget, withTalk, type Week90 } from './first90';
import { fxClient, fxSession } from './r10fixtures';
import { addDays } from './dates';

const start = '2026-11-30';
const c = fxClient({ name: 'Julia Wiśniewska', startDate: start, daysPerWeek: 3 });
const at = (perWeek: number[]) => perWeek.flatMap((n, w) => Array.from({ length: n }, (_, i) => fxSession(`${w}-${i}`, addDays(start, w * 7 + i), 'w', [])));
const wk = (...done: number[]): Week90[] => done.map((d, i) => ({ n: i + 1, from: '', to: '', target: 3, done: d, full: true, away: false }));

describe('pierwsze 90 dni', () => {
  it('makieta: dzień 43, trzy treningi, potem spadek: telefon dziś, następna rozmowa 25 stycznia', () => {
    const f = first90(c, null, at([3, 3, 3, 2, 2, 1]), [{ key: 'w4', at: '2026-12-28' }], '2027-01-11')!;
    expect(f.day).toBe(43);
    expect(f.weeks.map((w) => w.done)).toEqual([3, 3, 3, 2, 2, 1, 0]);
    expect(f.last).toMatchObject({ done: 1, target: 3 });
    expect(f.slowing).toBe(true);
    expect(f.call).toMatchObject({ key: 'slow' });
    expect(f.call!.questions).toEqual(['Co Ci ostatnio przeszkodziło?', 'Który trening lubisz najmniej?', 'Czy trzy razy w tygodniu to nie za dużo?']);
    expect(f.next).toMatchObject({ key: 'w8', date: '2027-01-25' });
  });
  it('po rozmowie podpowiedź milczy dwa tygodnie', () => {
    const s = at([3, 3, 3, 2, 2, 1]);
    const talks = withTalk([], ['slow'], '2027-01-11');
    expect(first90(c, null, s, talks, '2027-01-12')!.call).toBeNull();
  });
  it('planowa rozmowa tylko w oknie 7 dni', () => {
    expect(first90(c, null, at([3, 3]), [], '2026-12-15')!.call?.key).toBe('w2');
    expect(first90(c, null, at([3, 3, 3]), [], '2026-12-23')!.call).toBeNull();
  });
  it('nic poza okresem, na pauzie, przed startem i bez daty', () => {
    expect(first90(c, null, [], [], addDays(start, 89))!.day).toBe(90);
    expect(first90(c, null, [], [], addDays(start, 90))).toBeNull();
    expect(first90({ ...c, status: 'pauza' }, null, [], [], '2026-12-05')).toBeNull();
    expect(first90(c, null, [], [], '2026-11-01')).toBeNull();
    expect(first90(fxClient(), null, [], [], '2026-12-05')).toBeNull();
  });
  it('tempo: pierwszy tydzień niczego nie przesądza, nieobecność się nie liczy', () => {
    expect(isSlowing(wk(0))).toBe(false);
    expect(isSlowing(wk(3, 1))).toBe(true);
    expect(isSlowing(wk(3, 2, 2))).toBe(true);
    expect(isSlowing(wk(2, 2, 2))).toBe(false);
    expect(isSlowing(wk(3, 3))).toBe(false);
    expect(isSlowing([...wk(3, 3), { ...wk(0)[0], away: true }])).toBe(false);
  });
  it('cel tygodnia i pytania', () => {
    expect(weekTarget({ daysPerWeek: undefined })).toBe(2);
    expect(weekTarget({ daysPerWeek: 4 })).toBe(4);
    expect(questionsFor('w8', 1)[2]).toMatch(/częściej/);
  });
});
