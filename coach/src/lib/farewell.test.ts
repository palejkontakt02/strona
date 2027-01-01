import { describe, expect, it } from 'vitest';
import { baseWeek, coverTitle, farewellPlan, farewellRange, farewellVideos, genitive, planDayNames, provenLoads } from './farewell';
import { fxPlan, fxSession } from './r10fixtures';

const today = '2027-01-29';
describe('na własną rękę', () => {
  it('sprawdzone ciężary z 4 tygodni, najcięższa zaliczona seria z ostatniego razu', () => {
    const s = [
      fxSession('1', '2027-01-25', 'w', [{ name: 'Przysiad', setsLog: [{ load: 40, reps: 8, warmup: true }, { load: 60, reps: 8 }, { load: 62.5, reps: 6, done: false }] }, { name: 'Deska', timed: true, reps: '40', load: '10' }]),
      fxSession('2', '2027-01-20', 'w', [{ name: 'przysiad', load: '100', reps: '1' }, { name: 'Wykroki z hantlami', load: '14', reps: '10' }]),
      fxSession('3', '2026-12-01', 'w', [{ name: 'Martwy ciąg', load: '90', reps: '5' }]),
    ];
    expect(provenLoads(s, today)).toEqual([{ name: 'Przysiad', text: '60 kg × 8' }, { name: 'Wykroki z hantlami', text: '2 × 14 kg × 10' }]);
  });
  it('plan: 8 takich samych tygodni, dni tygodnia, bez deloadu', () => {
    const p = fxPlan(4);
    p.weeks[3].name = 'Tydzień 4 (deload)';
    const done = p.weeks.slice(0, 3).flatMap((w) => w.workouts).map((k, i) => fxSession(`s${i}`, `2027-01-${String(5 + i).padStart(2, '0')}`, k.id, []));
    const w = baseWeek(p, done);
    expect(w.map((k) => k.id)).toEqual(p.weeks[2].workouts.map((k) => k.id));
    const f = farewellPlan(w, 2, 'c1');
    expect(f.weeks).toHaveLength(8);
    expect(f.weeks[0].workouts.length).toBeLessThanOrEqual(2);
    expect(planDayNames(f)).toMatch(/^[a-ząćęłńóśźż]+( i [a-ząćęłńóśźż]+)?$/);
    expect(baseWeek(null, [])).toEqual([]);
  });
  it('daty od najbliższego poniedziałku, 8 pełnych tygodni', () => {
    expect(farewellRange(today)).toEqual({ from: '2027-02-01', to: '2027-03-28' });
  });
  it('filmy tylko z prawdziwym linkiem', () => {
    const f = farewellPlan(fxPlan(1).weeks[0].workouts, 7, 'c1');
    const name = f.weeks[0].workouts[0].exercises[0].name;
    expect(farewellVideos(f, [{ id: 'l', name, cat: 'Dół ciała', video: 'https://youtu.be/abc' }])).toEqual([{ name, url: 'https://youtu.be/abc' }]);
    expect(farewellVideos(f, [{ id: 'l', name, cat: 'Dół ciała', video: 'javascript:1' }])).toEqual([]);
  });
  it('imię w dopełniaczu', () => {
    const t: [string, string | null][] = [['Zofia', 'Zofii'], ['Julia', 'Julii'], ['Anna', 'Anny'], ['Marta', 'Marty'], ['Kinga', 'Kingi'], ['Aleksandra', 'Aleksandry'], ['Natalia', 'Natalii'], ['Ania', 'Ani'], ['Kasia', 'Kasi'], ['Zosia', 'Zosi'], ['Maja', 'Mai'], ['Kacper', 'Kacpra'], ['Paweł', 'Pawła'], ['Tomasz', 'Tomasza'], ['Jan', 'Jana'], ['Marek', 'Marka'], ['Michał', 'Michała'], ['Jerzy', 'Jerzego'], ['Bruno', null], ['Ola', 'Oli'], ['Patrycja', 'Patrycji'], ['Dominika', 'Dominiki'], ['Maciej', 'Macieja']];
    for (const [a, b] of t) expect(genitive(a), a).toBe(b);
    expect(coverTitle('Zofia Dąbrowska')).toBe('tygodni Zofii');
    expect(coverTitle('Bruno Lis')).toBe('tygodni: Bruno');
  });
});
