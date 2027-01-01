import { describe, expect, it } from 'vitest';
import type { Plan } from '../domain';
import { dueLimits, editLimit, healthWithLimits, historyText, hitsAvoid, limitHits, limitQuestion, prolong, takeOff } from './healthLimits';

const base = editLimit(null, { id: 'l', text: 'Bez skoków', why: 'kolano', check: '2026-02-26', avoid: ['Skok na skrzynię'] }, '2026-01-04');
describe('199 ograniczenie z datą sprawdzenia', () => {
  it('nic nie znika samo: po terminie dalej działa i czeka na decyzję', () => {
    expect(dueLimits({ limits: [base] }, '2026-02-25')).toHaveLength(0);
    expect(dueLimits({ limits: [base] }, '2026-06-01')).toHaveLength(1);
    expect(healthWithLimits({ limits: [base] })?.contraindications).toBe('Bez skoków (Skok na skrzynię)');
  });
  it('zdjęte zostaje w historii i nie ostrzega', () => {
    const off = takeOff(base, '2026-02-26');
    expect(dueLimits({ limits: [off] }, '2026-03-01')).toHaveLength(0);
    expect(healthWithLimits({ limits: [off] })).toBeUndefined();
    expect(historyText(off)).toBe('4 stycznia wpisane, 26 lutego zdjęte');
  });
  it('przedłużenie i zmiana zapisują się w historii', () => {
    expect(prolong(base, '2026-02-26').check).toBe('2026-03-26');
    expect(editLimit(base, { id: 'l', text: 'Bez biegania', why: '', check: '', avoid: [] }, '2026-02-26').log).toHaveLength(2);
  });
  it('pytanie i ostrzeżenie w planie', () => {
    expect(limitQuestion(base, 'Marta').title).toBe('Czy Marta może już skakać?');
    expect(hitsAvoid('Skok na skrzynię 50 cm', 'skok na skrzynię')).toBe(true);
    expect(hitsAvoid('Przysiad', '')).toBe(false);
    const plan = { weeks: [{ name: 'T1', workouts: [{ exercises: [{ name: 'Skok na skrzynię 50 cm' }, { name: 'Przysiad' }] }] }] } as unknown as Plan;
    expect(limitHits(plan, { limits: [base] }).map((h) => h.name)).toEqual(['Skok na skrzynię 50 cm']);
    expect(limitHits(plan, undefined)).toEqual([]);
  });
});
