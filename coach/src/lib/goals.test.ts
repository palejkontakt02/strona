import { describe, expect, it } from 'vitest';
import { bodyDirection, goalFeasibility, goalForecastText, goalProgress, goalTitle, targetFor, type DatedGoal } from './goals';
import { lift, meas } from './progressFixtures';

const today = '2026-12-30';
const weightGoal: DatedGoal = { id: 'g1', kind: 'weight', start: 84.2, startDate: '2026-09-27', target: 79.2, due: '2027-06-01', at: '2026-09-27T10:00:00Z' };
// co tydzień pomiar, −0,2 kg na tydzień
const ms = Array.from({ length: 14 }, (_x, i) => meas(`2026-${i < 1 ? '09' : i < 5 ? '10' : i < 10 ? '11' : '12'}-${String([27, 4, 11, 18, 25, 1, 8, 15, 22, 29, 6, 13, 20, 27][i]).padStart(2, '0')}`, Math.round((84.2 - i * 0.2) * 10) / 10));

describe('cel z datą i prognozą', () => {
  it('masa: pasek, tempo i prognoza z zapasem', () => {
    const p = goalProgress(weightGoal, { sessions: [], measurements: ms }, today);
    expect(p.current).toBe(81.6);
    expect(p.moved).toBe(-2.6);
    expect(p.frac).toBeCloseTo(0.52, 2);
    expect(p.pace).toBeCloseTo(-0.2, 2);
    expect(p.state).toBe('onTrack');
    expect(p.forecast! < weightGoal.due).toBe(true);
    expect(p.slackWeeks).toBeGreaterThan(5);
    expect(goalTitle(weightGoal)).toBe('Minus 5 kg do 1 czerwca');
    expect(goalForecastText(p, today)).toMatch(/^\*Prognoza: ok\. \d+ \S+\.\* Chudniesz średnio 0,2 kg na tydzień, to \d+ tygodni zapasu\.$/);
  });
  it('siła: prognoza po terminie mówi wprost, ile brakuje', () => {
    const g: DatedGoal = { id: 'g2', kind: 'lift', exName: 'Przysiad', start: 85, startDate: '2026-09-27', target: 110, due: '2027-01-31', at: '2026-09-27T10:00:00Z' };
    const sessions = [lift('2026-09-27', 'Przysiad', 85, [5]), lift('2026-11-10', 'Przysiad', 92.5, [5]), lift('2026-12-21', 'Przysiad', 100, [5])];
    const p = goalProgress(g, { sessions, measurements: [] }, today);
    expect(p.current).toBe(100);
    expect(p.frac).toBeCloseTo(0.6, 5);
    expect(p.state).toBe('late');
    expect(p.slackWeeks).toBeLessThan(0);
    expect(goalForecastText(p, today)).toContain('po terminie. Porozmawiaj z trenerem o przesunięciu daty.');
    expect(goalTitle(g)).toBe('Przysiad 110 kg do 31 stycznia');
  });
  it('osiągnięty, bez danych i tempo w drugą stronę', () => {
    expect(goalProgress({ ...weightGoal, target: 82 }, { sessions: [], measurements: ms }, today).state).toBe('done');
    expect(goalProgress(weightGoal, { sessions: [], measurements: [] }, today).state).toBe('nodata');
    const up = ms.map((m, i) => ({ ...m, weight: 84.2 + i * 0.1 }));
    const p = goalProgress(weightGoal, { sessions: [], measurements: up }, today);
    expect(p.state).toBe('stalled');
    expect(p.frac).toBe(0);
    expect(goalForecastText(p, today)).not.toContain('Prognoza');
  });
  it('ocena przy ustawianiu celu', () => {
    const p = goalProgress(weightGoal, { sessions: [], measurements: ms }, today);
    expect(goalFeasibility(p, 'Kacper')).toEqual({ ok: true, text: 'Realne. Potrzeba 0,1 kg na tydzień, Kacper traci teraz 0,2 kg.' });
    const hard = goalProgress({ ...weightGoal, due: '2027-01-20' }, { sessions: [], measurements: ms }, today);
    expect(goalFeasibility(hard, 'Kacper').ok).toBe(false);
    expect(goalFeasibility(goalProgress({ ...weightGoal, due: '2026-12-01' }, { sessions: [], measurements: ms }, today), 'Kacper').text).toBe('Termin musi być w przyszłości.');
  });
  it('kierunek masy z celu albo z opisu w profilu; cel dla pomiaru', () => {
    expect(bodyDirection([weightGoal])).toBe('down');
    expect(bodyDirection([], 'Redukcja przed latem')).toBe('down');
    expect(bodyDirection(undefined, 'Budowa masy mięśniowej')).toBe('up');
    expect(bodyDirection(undefined, 'Siła i szybkość przed rundą')).toBeNull();
    expect(targetFor([weightGoal], 'weight')).toBe(79.2);
    expect(targetFor([weightGoal], 'waist')).toBeNull();
  });
});
