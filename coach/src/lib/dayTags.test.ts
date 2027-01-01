import { describe, expect, it } from 'vitest';
import { cleanTags, forTrainer, marksFor, markText, trendWord, withTags, type DayTags } from './dayTags';

const d = (date: string, tags: DayTags['tags'], x: Partial<DayTags> = {}): DayTags => ({ date, tags, share: true, shareAlcohol: false, ...x });
describe('195 co było inaczej', () => {
  it('alkohol bez zgody nie trafia do trenera', () => {
    expect(forTrainer([d('2026-05-01', ['alkohol', 'stres'])])[0].tags).toEqual(['stres']);
    expect(forTrainer([d('2026-05-01', ['alkohol'])])).toEqual([]);
    expect(forTrainer([d('2026-05-01', ['alkohol', 'stres'], { share: false, shareAlcohol: true })])[0].tags).toEqual(['alkohol']);
  });
  it('czyści nieznane dane; zgoda na alkohol domyślnie wyłączona', () => {
    expect(cleanTags({ date: '2026-05-01', tags: ['stres', 'x'] })).toEqual(d('2026-05-01', ['stres']));
    expect(cleanTags({ date: 'x' })).toBeNull();
  });
  it('pusty dzień znika z listy', () => {
    expect(withTags([d('2026-05-01', ['stres'])], d('2026-05-01', []))).toEqual([]);
  });
  it('znacznik z dnia przed i wyjaśnienie tylko przy prawdziwym powrocie', () => {
    const pts = [{ date: '2026-05-01', load: 80 }, { date: '2026-05-05', load: 70 }, { date: '2026-05-07', load: 80 }];
    const [m] = marksFor(pts.map((p) => p.date), [d('2026-05-04', ['alkohol'])]);
    expect(m).toMatchObject({ date: '2026-05-05', before: 1 });
    expect(markText(m, pts)).toBe('Dzień wcześniej: alkohol. Dwa dni później było już 80 kg, więc to nie spadek siły.');
    expect(markText(m, pts.slice(0, 2))).toBe('Dzień wcześniej: alkohol.');
  });
  it('kierunek', () => {
    expect(trendWord([{ load: 1 }, { load: 2 }])).toBe('Za wcześnie na ocenę');
    expect(trendWord([{ load: 1 }, { load: 2 }, { load: 3 }])).toBe('Forma rośnie');
  });
});
