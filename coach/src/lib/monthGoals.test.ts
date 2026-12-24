import { describe, expect, it } from 'vitest';
import type { Appointment, Client } from '../domain';
import { daysLeftText, goalsDraft, goalsFor, goalsProgress, goalsTitle, monthValues, normalizeGoals } from './monthGoals';

const client = (id: string, over: Partial<Client> = {}): Client => ({
  id,
  name: id,
  status: 'aktywny',
  payments: [],
  measurements: [],
  tests: [],
  injuryLog: [],
  checkins: [],
  ...over,
});
const ap = (id: string, date: string, status: Appointment['status'] = 'done'): Appointment => ({ id, clientId: 'a', date, time: '08:00', status });

describe('monthGoals', () => {
  it('porządkuje zapis: miesiąc i liczby dodatnie, bez celów = brak', () => {
    expect(normalizeGoals({ month: '2026-01', revenue: 12000.456, visits: 80.4, newClients: -1, reviews: 'x' })).toEqual({ month: '2026-01', revenue: 12000.46, visits: 80 });
    expect(normalizeGoals({ month: '2026-13', revenue: 5 })).toBeUndefined();
    expect(normalizeGoals({ month: '2026-01' })).toBeUndefined();
    expect(normalizeGoals(null)).toBeUndefined();
  });
  it('cele tylko na swój miesiąc; podpowiedź przenosi stare liczby', () => {
    const g = { month: '2026-01', visits: 50 };
    expect(goalsFor(g, '2026-01')).toEqual(g);
    expect(goalsFor(g, '2026-02')).toBeNull();
    expect(goalsDraft(g, '2026-02')).toEqual({ month: '2026-02', visits: 50 });
    expect(goalsDraft(undefined, '2026-02')).toEqual({ month: '2026-02' });
  });
  it('tytuł i dni do końca', () => {
    expect(goalsTitle('2026-01')).toBe('Cele stycznia');
    expect(goalsTitle('2026-12')).toBe('Cele grudnia');
    expect(daysLeftText(8)).toBe('zostało 8 dni');
    expect(daysLeftText(3)).toBe('zostały 3 dni');
    expect(daysLeftText(22)).toBe('zostały 22 dni');
    expect(daysLeftText(12)).toBe('zostało 12 dni');
    expect(daysLeftText(1)).toBe('ostatni dzień miesiąca');
  });
  it('postęp: przychód, wizyty, nowi, prośby o opinię', () => {
    const today = '2026-01-24';
    const clients = [
      client('a', { startDate: '2025-05-01', reviewAskedAt: '2026-01-10T10:00:00Z', payments: [{ id: 'p', type: 'pojedyncza', amount: 3000, date: '2026-01-05', status: 'paid', paidDate: '2026-01-05' }] }),
      client('b', { startDate: '2026-01-12', reviewAskedAt: '2025-12-30T10:00:00Z' }),
    ];
    const input = { clients, sessions: [], appointments: [ap('1', '2026-01-05'), ap('2', '2026-01-06'), ap('3', '2026-01-07', 'cancel'), ap('4', '2025-12-30')] };
    expect(monthValues(input, today)).toEqual({ revenue: 3000, visits: 2, newClients: 1, reviews: 1 });
    const p = goalsProgress(input, { month: '2026-01', revenue: 10000, visits: 2, reviews: 4 }, today)!;
    expect(p.title).toBe('Cele stycznia');
    expect(p.daysLeft).toBe(8);
    expect(p.elapsedPct).toBe(74);
    expect(p.items.map((i) => [i.key, i.value, i.pct, i.done])).toEqual([
      ['revenue', 3000, 30, false],
      ['visits', 2, 100, true],
      ['reviews', 1, 25, false],
    ]);
    expect(p.doneCount).toBe(1);
    expect(goalsProgress(input, { month: '2025-12', visits: 2 }, today)).toBeNull();
  });
});
