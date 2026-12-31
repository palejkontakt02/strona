import { describe, expect, it } from 'vitest';
import { DEFAULT_PRINT, lastShort, pagesFor, printParts, printSheetHtml, weekRange } from './printSheet';
import { fxClient, fxPlan, fxSession } from './r10fixtures';

describe('kartka z planem do wydruku', () => {
  const sessions = [fxSession('s1', '2027-01-04', 'a1', [{ name: 'Wyciskanie na suwnicy', setsLog: [{ load: 125, reps: 10 }, { load: 130, reps: 9 }] }])];
  it('zakres: cały plan, tydzień, jeden trening', () => {
    const p = fxPlan();
    expect(printParts(p, { ...DEFAULT_PRINT, scope: 'plan' })).toHaveLength(4);
    expect(printParts(p, { ...DEFAULT_PRINT, scope: 'week', weekIndex: 3 })[0].workouts).toHaveLength(2);
    expect(printParts(p, { ...DEFAULT_PRINT, scope: 'workout', weekIndex: 1, workoutId: 'b2' })[0].workouts.map((k) => k.id)).toEqual(['b2']);
  });
  it('tydzień z datami, wynik z ostatniego razu i puste kolumny', () => {
    expect(weekRange(fxPlan(), 3)).toBe('25–31 stycznia 2027');
    expect(lastShort(sessions, 'wyciskanie na suwnicy')).toBe('130 kg × 9');
    const html = printSheetHtml(fxPlan(), fxClient(), sessions, { ...DEFAULT_PRINT, weekIndex: 3, cols: 4 }, 'Sebastian');
    expect(html).toContain('Kacper Nowak · Siła 3 dni');
    expect(html).toContain('tydzień 4 z 4 · 25–31 stycznia 2027');
    expect(html).toContain('A – Siła dół · poniedziałek');
    expect(html).toContain('4 × 10 · 145 kg');
    expect(html).toContain('130 kg × 9');
    expect(html.match(/<th class="in">/g)).toHaveLength(8);
    expect(html).toContain('Trener: Sebastian');
    expect(html).toContain('Notatki');
  });
  it('wyłączone opcje znikają z kartki; tekst jest bezpieczny', () => {
    const p = fxPlan(1);
    p.weeks[0].workouts[0].exercises[0].notes = 'Kolana <na zewnątrz>';
    const on = printSheetHtml(p, fxClient(), [], { ...DEFAULT_PRINT });
    expect(on).toContain('Kolana &lt;na zewnątrz&gt;');
    const off = printSheetHtml(p, fxClient(), [], { ...DEFAULT_PRINT, cols: 0, last: false, cues: false, notes: false, big: true });
    expect(off).not.toContain('Ostatnio');
    expect(off).not.toContain('Kolana');
    expect(off).not.toContain('class="notes"');
    expect(off).not.toContain('<th class="in">');
  });
  it('liczba stron z wysokości treści', () => {
    expect(pagesFor(900)).toBe(1);
    expect(pagesFor(1500)).toBe(2);
  });
});
