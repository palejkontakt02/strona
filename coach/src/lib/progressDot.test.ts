import { describe, expect, it } from 'vitest';
import { markText, parseMark, progressMark, progressNews } from './progressDot';
import { fxSession } from './r10fixtures';

const ses = (id: string, date: string, load: number) => fxSession(id, date, 'a', [{ name: 'Przysiad ze sztangą', setsLog: [{ load, reps: 5 }] }]);
const base = [ses('s1', '2026-11-02', 90), ses('s2', '2026-11-09', 95), ses('s3', '2026-11-16', 95)];
const rep = (id: string, sentAt: string) => ({ id, picks: [], note: '', plan: [], sentAt });

describe('kropka „nowy wynik” przy Postępach', () => {
  it('pierwsze uruchomienie na telefonie: bez kropki', () => {
    expect(progressNews(null, progressMark(base, undefined, '2026-12-01'))).toBeNull();
  });
  it('nowy rekord po ostatniej wizycie w Postępach', () => {
    const seen = progressMark(base, undefined, '2026-12-01');
    expect(seen.record).toBe('2026-11-09');
    expect(progressNews(seen, progressMark(base, undefined, '2026-12-01'))).toBeNull();
    const now = progressMark([...base, ses('s4', '2026-12-07', 100)], undefined, '2026-12-08');
    expect(progressNews(seen, now)).toBe('rekord');
    // trening bez rekordu niczego nie zapala
    expect(progressNews(seen, progressMark([...base, ses('s4', '2026-12-07', 90)], undefined, '2026-12-08'))).toBeNull();
  });
  it('nowy raport od trenera, także poprawiona wersja tego samego miesiąca', () => {
    const seen = progressMark(base, [rep('2026-11', '2026-11-30T10:00:00Z')], '2026-12-01');
    expect(progressNews(seen, progressMark(base, [rep('2026-11', '2026-11-30T10:00:00Z')], '2026-12-01'))).toBeNull();
    expect(progressNews(seen, progressMark(base, [rep('2026-11', '2026-11-30T10:00:00Z'), rep('2026-12', '2026-12-31T10:00:00Z')], '2026-12-31'))).toBe('raport');
    expect(progressNews(seen, progressMark(base, [rep('2026-11', '2026-12-01T08:00:00Z')], '2026-12-01'))).toBe('raport');
  });
  it('pierwszy zapis ćwiczenia to nie rekord', () => {
    expect(progressMark([ses('s1', '2026-11-02', 90)], undefined, '2026-12-01').record).toBe('');
  });
  it('zapis na telefonie: tam i z powrotem, śmieci ignorowane', () => {
    const m = { record: '2026-11-09', report: '2026-11|x' };
    expect(parseMark(markText(m))).toEqual(m);
    expect(parseMark('coś')).toBeNull();
    expect(parseMark(null)).toBeNull();
  });
});
