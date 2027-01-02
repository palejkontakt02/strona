import { describe, expect, it } from 'vitest';
import { dayName, newsTiles, type NewsInput } from './whatsNew';

const quiet: NewsInput = { today: '2027-01-13', waiting: false, unread: 0, planNew: false, weekLeft: 0, fresh: null };
const on = (p: Partial<NewsInput>) => newsTiles({ ...quiet, ...p }).filter((t) => t.on).map((t) => t.key);
const sub = (p: Partial<NewsInput>, k: string) => newsTiles({ ...quiet, ...p }).find((t) => t.key === k)!.sub;

describe('Co u Ciebie (222)', () => {
  it('bez niczego nowego żadna ikona się nie zapala', () => {
    expect(on({})).toEqual([]);
    expect(newsTiles(quiet)).toHaveLength(8);
  });
  it('przeszły rekord i ostatni pomiar opisane, ale bez koloru', () => {
    expect(on({ record: { name: 'Przysiad', kg: 90 }, measure: { kg: 87.9, date: '2026-12-21' } })).toEqual([]);
    expect(sub({ record: { name: 'Przysiad', kg: 90 } }, 'records')).toBe('Przysiad 90 kg');
    expect(sub({ measure: { kg: 87.9, date: '2026-12-21' } }, 'measures')).toBe('87,9 kg, 21 gru');
  });
  it('każda rzecz zapala tylko swoją ikonę', () => {
    expect(on({ waiting: true })).toEqual(['training']);
    expect(on({ run: 'A' })).toEqual(['training']);
    expect(on({ unread: 2 })).toEqual(['messages']);
    expect(on({ visit: { date: '2027-01-15', time: '17:00' } })).toEqual(['calendar']);
    expect(on({ planNew: true })).toEqual(['plan']);
    expect(on({ weekLeft: 1 })).toEqual(['plan']);
    expect(on({ fresh: 'rekord' })).toEqual(['records']);
    expect(on({ fresh: 'raport' })).toEqual(['progress']);
    expect(on({ goal: { text: '4 z 12', done: false } })).toEqual(['goal']);
  });
  it('odmiana i dni', () => {
    expect([1, 2, 5, 12, 22].map((n) => sub({ unread: n }, 'messages'))).toEqual(['1 nowa', '2 nowe', '5 nowych', '12 nowych', '22 nowe']);
    expect(sub({ visit: { date: '2027-01-15', time: '17:00' } }, 'calendar')).toBe('piątek, 17:00');
    expect(dayName('2027-01-13', '2027-01-13')).toBe('dziś');
    expect(dayName('2027-01-14', '2027-01-13')).toBe('jutro');
    expect(dayName('2027-01-20', '2027-01-13')).toBe('20 sty');
  });
  it('ukryta waga nie pojawia się w podpisie', () => {
    expect(sub({ measure: { kg: 87.9, date: '2026-12-21', hidden: true } }, 'measures')).toBe('21 gru');
  });
  it('trening zaległy to trening na dziś', () => {
    expect(sub({ next: { name: 'Góra ciała', date: '2027-01-11' }, waiting: true }, 'training')).toBe('Góra ciała, dziś');
  });
});
