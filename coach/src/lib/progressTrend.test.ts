import { describe, expect, it } from 'vitest';
import type { TrainingSession } from '../domain';
import type { DatedGoal } from './goals';
import { lift, meas, planOf } from './progressFixtures';
import { bestNext, peopleRow, progressScore, scoreActions, scoreHistory, snapshot, sortPeople, strengthTrend, threeAnswers, type ProgressData } from './progressTrend';
import { addDays } from './dates';

const today = '2026-12-30'; // środa
const start = '2026-11-02';
const plan = planOf(start, 10, [1, 3, 5]);
const wid = (date: string) => {
  const day = Math.round((Date.parse(date) - Date.parse(start)) / 864e5);
  return `k${Math.floor(day / 7)}-${(day % 7) + 1}`;
};
/** Treningi wg planu od `start`: przysiad w pn, wyciskanie w śr, martwy w pt; `gain` kg na tydzień; `skip` — daty opuszczone. */
function train(gain: number, skip: string[] = [], until = today): TrainingSession[] {
  const out: TrainingSession[] = [];
  for (let w = 0; w < 9; w++)
    [['Przysiad', 0, 90], ['Wyciskanie', 2, 60], ['Martwy ciąg', 4, 110]].forEach(([name, off, base]) => {
      const date = addDays(start, w * 7 + (off as number));
      if (date > until || skip.includes(date)) return;
      out.push(lift(date, name as string, (base as number) + w * gain, [5, 5, 5], { planId: 'p', workoutId: wid(date) }));
    });
  return out;
}
const weights = (per: number) => Array.from({ length: 9 }, (_x, w) => meas(addDays(start, w * 7), Math.round((84 + w * per) * 10) / 10, 90 - Math.floor(w / 4)));
const goal: DatedGoal = { id: 'g', kind: 'weight', start: 84, startDate: start, target: 80, due: '2027-04-01', at: `${start}T10:00:00Z` };
const data = (over: Partial<ProgressData> = {}): ProgressData => ({ sessions: train(2.5), plans: [plan], measurements: weights(-0.2), goals: [goal], ...over });

describe('trzy pytania, trzy odpowiedzi', () => {
  it('wszystko idzie: Tak, Tak, Tak', () => {
    const s = snapshot(data(), today, '8w');
    const [st, bo, re] = threeAnswers(s);
    expect(st).toMatchObject({ word: 'Tak', arrow: 'up', tone: 'ok' });
    expect(st.text).toContain('Rośnie każde główne ćwiczenie.');
    expect(bo).toMatchObject({ word: 'Tak', arrow: 'down', tone: 'ok' });
    expect(bo.text).toMatch(/^Masa \*−1,\d kg\*, talia \*−\d cm\*\./);
    expect(re.word).toBe('Tak');
    expect(re.text).toMatch(/^Zrobione \*(\d+) z \1\* treningów\./);
    expect(st.spark).toHaveLength(8);
    expect(st.spark[7]).toBeGreaterThan(st.spark[0]);
  });
  it('masa stoi mimo celu: spokojny komunikat i wskazówka', () => {
    const s = snapshot(data({ measurements: weights(0).map((m) => ({ ...m, waist: 90 })) }), today, '8w');
    const bo = threeAnswers(s)[1];
    expect(bo).toMatchObject({ word: 'Stoi', arrow: 'flat', tone: 'muted' });
    expect(bo.text).toContain('Siła rośnie, więc trening działa. Trener sprawdzi jedzenie.');
    expect(bestNext(s).kind).toBe('nutrition');
  });
  it('opuszczone piątki: Prawie, z dniem, który wypada', () => {
    const skip = [addDays(start, 4 + 7 * 2), addDays(start, 4 + 7 * 5), addDays(start, 4 + 7 * 6)];
    const s = snapshot(data({ sessions: train(2.5, skip) }), today, '8w');
    const re = threeAnswers(s)[2];
    expect(re.word).toBe('Prawie');
    expect(re.text).toContain('wypadł piątek.');
    expect(s.missed).toMatchObject({ name: 'piątek', count: 3 });
    expect(bestNext(s, 'Trening 5')).toEqual({ kind: 'plan', text: 'Trening 5 w tym tygodniu' });
  });
  it('bez danych: za wcześnie, bez straszenia', () => {
    const a = threeAnswers(snapshot({ sessions: [], plans: [], measurements: [] }, today, '8w'));
    expect(a.map((x) => x.word)).toEqual(['Za wcześnie', 'Za wcześnie', 'Za wcześnie']);
    expect(a.every((x) => x.tone === 'muted')).toBe(true);
  });
  it('ciężary w dół: spokojnie', () => {
    const st = strengthTrend(train(-2.5), addDays(today, -56), today);
    expect(st.pct).toBeLessThan(-0.02);
    expect(threeAnswers(snapshot(data({ sessions: train(-2.5) }), today, '8w'))[0]).toMatchObject({ word: 'Trochę słabiej', tone: 'warn' });
  });
});

describe('wynik postępu', () => {
  it('składa się z siły, regularności i pomiarów; brakujący składnik nie zaniża', () => {
    const sc = progressScore(data(), today);
    expect(sc.parts.map((p) => [p.key, p.max])).toEqual([['strength', 40], ['regular', 35], ['body', 25]]);
    expect(sc.value).toBeGreaterThanOrEqual(85);
    expect(sc.label).toBe('Świetne tempo');
    const noBody = progressScore(data({ measurements: [] }), today);
    expect(noBody.parts.map((p) => p.key)).toEqual(['strength', 'regular']);
    expect(noBody.value).toBeGreaterThanOrEqual(85);
    expect(progressScore({ sessions: [], plans: [], measurements: [] }, today).value).toBeNull();
  });
  it('gorsza frekwencja i stojące ciężary dają niższy wynik', () => {
    const skip = Array.from({ length: 9 }, (_x, w) => addDays(start, 4 + 7 * w));
    const low = progressScore(data({ sessions: train(0, skip) }), today).value!;
    expect(low).toBeLessThan(progressScore(data(), today).value!);
    expect(low).toBeLessThan(60);
  });
  it('historia tydzień po tygodniu i lista rzeczy, które podniosą wynik', () => {
    const h = scoreHistory(data(), today, 6);
    expect(h.length).toBeGreaterThan(3);
    expect(h[h.length - 1].y).toBe(progressScore(data(), today).value);
    // stary pomiar: +pomiar; w tym tygodniu został piątek
    const old = data({ measurements: weights(-0.2).filter((m) => m.date < addDays(today, -20)) });
    const a = scoreActions(old, today, { nextNames: ['Trening C'], liftHint: { title: 'Martwy ciąg 132,5 kg × 5', sub: 'ostatnio 130 kg × 5' } });
    expect(a.actions.map((x) => [x.kind, x.done])).toEqual([['training', true], ['training', false], ['measure', false], ['lift', false]]);
    expect(a.actions[1].title).toBe('Trening C');
    expect(a.actions.every((x) => x.gain >= 1)).toBe(true);
    expect(a.reach).toBeGreaterThan(a.now!);
    expect(a.reach).toBeLessThanOrEqual(100);
  });
});

describe('panel „Jak komu idzie”', () => {
  it('sygnały: idzie, stoi, cofa się, za mało danych, z gotowym krokiem', () => {
    expect(peopleRow(data(), today, '8w')).toMatchObject({ signal: 'forward', action: 'open', weightTone: 'ok' });
    const flat = peopleRow(data({ sessions: train(0) }), today, '8w');
    expect(flat).toMatchObject({ signal: 'flat', action: 'plan' });
    expect(flat.reason).toContain('bez zmian');
    const food = peopleRow(data({ measurements: weights(0) }), today, '8w');
    expect(food).toMatchObject({ signal: 'flat', action: 'food' });
    expect(food.reason).toContain('Cel: redukcja');
    const skip = Array.from({ length: 9 }, (_x, w) => [addDays(start, 2 + 7 * w), addDays(start, 4 + 7 * w)]).flat();
    const back = peopleRow(data({ sessions: train(-2.5, skip) }), today, '8w');
    expect(back.signal).toBe('back');
    expect(back.action).toBe('call');
    expect(back.attPct).toBeLessThan(0.5);
    expect(peopleRow({ sessions: [], plans: [], measurements: [] }, today, '8w').signal).toBe('nodata');
  });
  it('kolejność: najpierw wymagający reakcji', () => {
    const rows = [
      { name: 'Anna', row: peopleRow(data(), today, '8w') },
      { name: 'Ola', row: peopleRow(data({ sessions: train(0) }), today, '8w') },
      { name: 'Paweł', row: peopleRow(data({ sessions: train(-2.5) }), today, '8w') },
    ];
    expect(sortPeople(rows, 'react').map((r) => r.name)).toEqual(['Paweł', 'Ola', 'Anna']);
    expect(sortPeople(rows, 'name').map((r) => r.name)).toEqual(['Anna', 'Ola', 'Paweł']);
  });
});
