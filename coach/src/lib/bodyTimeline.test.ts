import { describe, expect, it } from 'vitest';
import { bodyLanes, comparison, perWeek, photoDelta, smooth3 } from './bodyTimeline';
import type { DatedGoal } from './goals';
import { agoRows, forecast, liftPts, nextRound, roundCrossings, stones, togetherText, whenReached } from './journey';
import { liftDays } from './progressBase';
import { lift, meas } from './progressFixtures';

const today = '2026-12-30';
const ms = [meas('2026-09-27', 84.2, 92, { hips: 102 }), meas('2026-10-25', 83.4, 91), meas('2026-11-22', 82.5, 89, { hips: 100 }), meas('2026-12-27', 81.6, 88, { hips: 99.5 })];
const goal: DatedGoal = { id: 'g', kind: 'weight', start: 84.2, startDate: '2026-09-27', target: 79.2, due: '2027-06-01', at: '2026-09-27T10:00:00Z' };
const sessions = [
  ...['2025-12-22', '2026-01-05'].map((d) => lift(d, 'Przysiad', 70, [5])),
  lift('2026-09-21', 'Przysiad', 85, [5]),
  lift('2026-10-19', 'Przysiad', 90, [5]),
  lift('2026-11-16', 'Przysiad', 95, [5]),
  lift('2026-12-21', 'Przysiad', 100, [5]),
];

describe('ciało na jednej osi czasu', () => {
  it('pasy tylko dla pól z pomiarami, ze zmianą i celem', () => {
    const lanes = bodyLanes(ms, [goal], '2026-09-27', today);
    expect(lanes.map((l) => l.field)).toEqual(['weight', 'waist', 'hips']);
    expect(lanes[0]).toMatchObject({ current: 81.6, delta: -2.6, target: 79.2, toTarget: 2.4 });
    expect(lanes[1]).toMatchObject({ delta: -2.7, target: null, toTarget: null });
    expect(lanes[0].raw).toHaveLength(4);
    // krótszy zakres: mniej punktów, zmiana od ostatniego pomiaru sprzed zakresu
    expect(bodyLanes(ms, [], '2026-11-30', today)[0]).toMatchObject({ delta: -0.9 });
    expect(smooth3([{ x: 'a', y: 90 }, { x: 'b', y: 92 }, { x: 'c', y: 88 }]).map((p) => p.y)).toEqual([90, 91, 90]);
  });
  it('porównanie: wtedy i dziś, zielono w stronę celu', () => {
    const c = comparison(sessions, ms, '2026-09-30', today, 'down');
    expect(c.strength).toEqual([{ label: 'Przysiad', then: '85 kg', now: '100 kg', change: '+15 kg', tone: 'ok' }]);
    expect(c.body[0]).toEqual({ label: 'Masa ciała', then: '84,2 kg', now: '81,6 kg', change: '−2,6 kg', tone: 'ok' });
    expect(c.body.map((r) => r.label)).toEqual(['Masa ciała', 'Talia', 'Biodra']);
    expect(c.body[2].tone).toBe('muted');
    expect(c.training[0]).toMatchObject({ label: 'W tygodniu' });
    expect(perWeek(sessions, today)).toBe(0.25);
    // cel: masa w górę, więc spadek nie jest zielony
    expect(comparison(sessions, ms, '2026-09-30', today, 'up').body[0].tone).toBe('bad');
  });
  it('liczby pod zdjęciami: pomiary najbliższe datom', () => {
    expect(photoDelta(ms, '2026-09-27', '2026-12-27')).toEqual({ weeks: 13, weight: -2.6, waist: -4 });
    expect(photoDelta(ms, '2026-08-01', '2026-12-27')).toEqual({ weeks: 21, weight: null, waist: null });
  });
});

describe('moja droga', () => {
  it('rok temu o tej porze', () => {
    const rows = agoRows(sessions, [meas('2025-12-28', 87.4), ...ms], today, '2025-12-30');
    expect(rows[0]).toEqual({ label: 'Przysiad', then: '70 kg × 5', now: '100 kg × 5' });
    expect(rows[1]).toEqual({ label: 'Masa ciała', then: '87,4 kg', now: '81,6 kg' });
    expect(rows[2].label).toBe('Treningi na tydzień');
    expect(togetherText('2025-09-08', today)).toBe('15 miesięcy razem');
    expect(togetherText(null, today)).toBe('Początek drogi');
  });
  it('porównanie od pierwszego dnia: „wtedy” to pierwsze 4 tygodnie, nie okno sprzed startu', () => {
    const days = ['2026-10-26', '2026-10-29', '2026-11-02', '2026-11-05', '2026-11-09', '2026-11-12', '2026-11-16', '2026-11-19'];
    const row = agoRows(days.map((d) => lift(d, 'Przysiad', 80, [5])), [], today, '2026-10-26').find((r) => r.label === 'Treningi na tydzień');
    expect(row?.then).toBe('2');
  });
  it('kamienie: pierwszy trening, okrągłe ciężary, tu jesteś', () => {
    const st = stones(sessions, ms, today);
    expect(st[0]).toMatchObject({ kind: 'start', title: 'Pierwszy trening', sub: 'przysiad 70 kg × 5' });
    expect(st.map((s) => s.title)).toContain('Przysiad 100 kg');
    expect(st[st.length - 1]).toMatchObject({ kind: 'now', title: 'Tu jesteś' });
    expect(roundCrossings(liftDays(sessions, 'Przysiad')).map((c) => c.target)).toEqual([80, 90, 100]);
    expect(nextRound(100)).toBe(110);
  });
  it('prognoza z tempa z 3 miesięcy', () => {
    const f = forecast(liftPts(liftDays(sessions, 'Przysiad')), today)!;
    expect(f.now).toBe(100);
    expect(f.perMonth).toBeCloseTo(5, 0);
    expect(f.then).toBeGreaterThan(110);
    expect(whenReached(f, 110, today)! > today).toBe(true);
    expect(whenReached(f, 90, today)).toBeNull();
    expect(forecast([{ x: '2026-12-20', y: 80 }], today)).toBeNull();
    const w = forecast(ms.map((m) => ({ x: m.date, y: m.weight! })), today)!;
    expect(w.perMonth).toBeLessThan(0);
  });
});
