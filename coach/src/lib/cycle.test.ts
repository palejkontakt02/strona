import { describe, expect, it } from 'vitest';
import { addStart, cycleHint, cycleLength, cycleState, normalizeCycle, normalizeRule, phaseForDay, removeStart, ruleText, validStart, setSymptoms, sharedSummary } from './cycle';

describe('długość cyklu', () => {
  it('bez historii 28 dni', () => {
    expect(cycleLength([])).toBe(28);
    expect(cycleLength(['2026-11-01'])).toBe(28);
  });
  it('średnia z odstępów, nietypowe odstępy pominięte', () => {
    expect(cycleLength(['2026-09-01', '2026-10-01', '2026-10-31'])).toBe(30);
    // 12 dni (pomyłka / plamienie) i 60 dni (przerwa we wpisach) nie liczą się
    expect(cycleLength(['2026-06-01', '2026-06-13', '2026-08-12', '2026-09-08'])).toBe(27);
  });
});

describe('faza cyklu (szacunek)', () => {
  it('cykl 28 dni', () => {
    expect(phaseForDay(1)).toBe('menstruacja');
    expect(phaseForDay(5)).toBe('menstruacja');
    expect(phaseForDay(6)).toBe('folikularna');
    expect(phaseForDay(12)).toBe('folikularna');
    expect(phaseForDay(13)).toBe('owulacja');
    expect(phaseForDay(15)).toBe('owulacja');
    expect(phaseForDay(16)).toBe('lutealna');
    expect(phaseForDay(28)).toBe('lutealna');
  });
  it('dłuższy cykl przesuwa owulację', () => {
    expect(phaseForDay(16, 32)).toBe('folikularna');
    expect(phaseForDay(18, 32)).toBe('owulacja');
  });
  it('stan na dziś', () => {
    const st = cycleState({ starts: ['2026-11-04', '2026-12-02'] }, '2026-12-21');
    expect(st).toMatchObject({ day: 20, length: 28, phase: 'lutealna', nextStart: '2026-12-30', lastStart: '2026-12-02' });
    expect(cycleState({ starts: [] }, '2026-12-21')).toBeNull();
    // wpis z przyszłości się nie liczy
    expect(cycleState({ starts: ['2026-12-30'] }, '2026-12-21')).toBeNull();
  });
  it('wyraźnie po terminie: bez zgadywania fazy', () => {
    const st = cycleState({ starts: ['2026-11-01'] }, '2026-12-15');
    expect(st?.day).toBe(45);
    expect(st?.phase).toBeNull();
  });
});

describe('zapis', () => {
  it('normalizeCycle: daty bez powtórzeń, oceny 1–5', () => {
    const d = normalizeCycle({ starts: ['2026-12-02', 'zła', '2026-11-04', '2026-12-02'], symptoms: [{ date: '2026-12-02', pain: 4, energy: 9 }, { date: 'x', pain: 2 }], share: 'tak', periodDays: 4 });
    expect(d).toEqual({ starts: ['2026-11-04', '2026-12-02'], symptoms: [{ date: '2026-12-02', pain: 4 }], share: false, periodDays: 4 });
    expect(normalizeCycle(null)).toEqual({ starts: [], symptoms: [], share: false });
  });
  it('dodanie / usunięcie początku i objawy', () => {
    let d = normalizeCycle({});
    d = addStart(d, '2026-12-02');
    d = addStart(d, '2026-12-02');
    expect(d.starts).toEqual(['2026-12-02']);
    d = setSymptoms(d, { date: '2026-12-03', pain: 3 });
    d = setSymptoms(d, { date: '2026-12-03', pain: 2, energy: 4 });
    expect(d.symptoms).toEqual([{ date: '2026-12-03', pain: 2, energy: 4 }]);
    d = setSymptoms(d, { date: '2026-12-03' });
    expect(d.symptoms).toEqual([]);
    expect(removeStart(d, '2026-12-02').starts).toEqual([]);
  });
});

describe('reguła trenera i widok trenera', () => {
  const data = normalizeCycle({ starts: ['2026-11-04', '2026-12-02'], share: true });
  const st = cycleState(data, '2026-12-21');
  it('podpowiedź tylko w fazie z reguły', () => {
    expect(cycleHint({ phase: 'lutealna', pct: 10 }, st)).toMatch(/ok\. 10% mniej ciężaru/);
    expect(cycleHint({ phase: 'folikularna', pct: 10 }, st)).toBeNull();
    expect(cycleHint({ phase: 'lutealna', pct: 10, off: true }, st)).toBeNull();
    expect(cycleHint(undefined, st)).toBeNull();
    expect(cycleHint({ phase: 'lutealna', pct: 10 }, null)).toBeNull();
  });
  it('granice reguły i tekst', () => {
    expect(normalizeRule({ phase: 'lutealna', pct: 80 })).toEqual({ phase: 'lutealna', pct: 30 });
    expect(normalizeRule({ phase: 'zła', pct: 10 })).toBeUndefined();
    expect(ruleText({ phase: 'lutealna', pct: 10 })).toBe('W fazie lutealnej: sugestia −10% ciężaru');
  });
  it('trener widzi fazę tylko po zgodzie', () => {
    expect(sharedSummary(data, '2026-12-21')).toBe('Faza lutealna, 20. dzień cyklu (szacunek)');
    expect(sharedSummary({ ...data, share: false }, '2026-12-21')).toBeNull();
    expect(sharedSummary(null, '2026-12-21')).toBeNull();
  });
});

describe('data początku miesiączki', () => {
  it('nie przyjmuje przyszłości, dat sprzed 120 dni ani śmieci', () => {
    expect(validStart('2026-12-26', '2026-12-26')).toBe(true);
    expect(validStart('2026-08-28', '2026-12-26')).toBe(true);
    expect(validStart('2026-12-27', '2026-12-26')).toBe(false);
    expect(validStart('2026-08-27', '2026-12-26')).toBe(false);
    expect(validStart('', '2026-12-26')).toBe(false);
    expect(validStart('2026-13-40', '2026-12-26')).toBe(false);
  });
});
