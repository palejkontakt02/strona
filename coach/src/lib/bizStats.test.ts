import { describe, expect, it } from 'vitest';
import type { Client, TrainingSession } from '../domain';
import { bizStats, coopEnd, endReasonOf, periodRange } from './bizStats';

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
const sess = (clientId: string, date: string): TrainingSession => ({ id: `${clientId}-${date}`, clientId, date, charge: 'brak', exercises: [] });

describe('bizStats', () => {
  it('okresy kalendarzowe i poprzednie', () => {
    expect(periodRange('month', '2026-03-15')).toMatchObject({ from: '2026-03-01', to: '2026-03-31', prev: { from: '2026-02-01', to: '2026-02-28' } });
    const q = periodRange('quarter', '2026-05-20');
    expect(q).toMatchObject({ from: '2026-04-01', to: '2026-06-30', prev: { from: '2026-01-01', to: '2026-03-31' } });
    expect(q.months).toEqual(['2026-04', '2026-05', '2026-06']);
    expect(periodRange('year', '2026-01-02')).toMatchObject({ from: '2026-01-01', to: '2026-12-31', prev: { from: '2025-01-01', to: '2025-12-31' } });
  });

  it('koniec współpracy: zapisana data, a bez niej ostatni trening (szacunek)', () => {
    expect(coopEnd({ status: 'aktywny' }, [], '2026-01-01')).toBeNull();
    expect(coopEnd({ status: 'zakończony', endedAt: '2026-03-03' }, [], null)).toEqual({ date: '2026-03-03', estimated: false });
    expect(coopEnd({ status: 'zakończony' }, [{ date: '2026-02-01' }, { date: '2026-02-20' }], '2026-01-01')).toEqual({ date: '2026-02-20', estimated: true });
  });

  it('aktywni, retencja, odejścia z powodem, średni czas, treningi, wizyty', () => {
    const today = '2026-03-15';
    const clients = [
      client('a', { startDate: '2025-01-01' }), // aktywny ponad rok
      client('b', { startDate: '2025-06-01', status: 'zakończony', endedAt: '2026-03-05', endReason: 'Finanse' }), // 9 mies., odszedł w marcu
      client('c', { startDate: '2025-08-01', status: 'zakończony', endedAt: '2025-10-01', endReason: 'Brak czasu' }), // 2 mies.
      client('d', { startDate: '2026-03-02', source: 'instagram' }), // nowy w marcu
      client('e', { startDate: '2025-02-01', status: 'pauza' }),
      client('f', { startDate: '2026-01-10', status: 'zakończony', source: 'polecenie' }), // bez daty końca → ostatni trening
    ];
    const sessions = [sess('a', '2026-03-03'), sess('a', '2026-02-10'), sess('f', '2026-03-08'), sess('d', '2026-03-04')];
    const s = bizStats(
      { clients, sessions, appointments: [{ id: 'x', clientId: 'a', date: '2026-03-03', time: '10:00', status: 'done' }, { id: 'y', clientId: 'a', date: '2026-03-20', time: '10:00', status: 'planned' }] },
      'month',
      today,
    );
    expect(s.active).toEqual({ now: 2, atStart: 3, diff: -1 }); // a, b, f na 28.02 (e na pauzie pominięta)
    expect(s.retention6).toEqual({ eligible: 4, stayed: 3, pct: 75 }); // a, b, e zostali ≥ 6 mies., c odszedł po 2
    expect(s.ended.count).toBe(2);
    expect(s.ended.estimated).toBe(1);
    expect(s.ended.topReason).toEqual({ reason: 'Finanse', count: 1 });
    expect(s.sessions).toEqual({ count: 3, prev: 1 });
    expect(s.visits).toBe(1);
    expect(s.newClients).toBe(1);
    expect(s.sources.period).toEqual([{ key: 'instagram', label: 'Instagram', count: 1 }]);
    expect(s.sources.all.map((b) => b.key)).toEqual(['polecenie', 'instagram']);
    expect(s.sources.allUnknown).toBe(4);
    expect(s.avgMonths).not.toBeNull();
  });

  it('przychód: suma wpłat okresu i porównanie z poprzednim (wg daty wpłaty)', () => {
    const c = client('a', {
      payments: [
        { id: '1', type: 'pakiet', amount: 1000, date: '2026-03-01', paidDate: '2026-03-02', status: 'paid', sessions: 10 },
        { id: '2', type: 'pojedyncza', amount: 150, date: '2026-02-01', status: 'paid' },
        { id: '3', type: 'pojedyncza', amount: 150, date: '2026-03-10', status: 'due' },
        { id: '4', type: 'abonament', amount: 300, date: '2026-01-25', paidDate: '2026-02-03', status: 'paid' },
      ],
    });
    const m = bizStats({ clients: [c], sessions: [] }, 'month', '2026-03-15');
    expect(m.revenue).toEqual({ total: 1000, prev: 450, diff: 550, pct: 122.2 });
    const q = bizStats({ clients: [c], sessions: [] }, 'quarter', '2026-03-15');
    expect(q.revenue.total).toBe(1450);
    expect(q.revenue.pct).toBeNull();
  });

  it('powód zakończenia z prywatnych notatek trenera (pierwszeństwo przed starszym zapisem w danych klienta)', () => {
    const clients = [
      client('b', { startDate: '2025-06-01', status: 'zakończony', endedAt: '2026-03-05' }),
      client('c', { startDate: '2025-06-01', status: 'zakończony', endedAt: '2026-03-06', endReason: 'Finanse' }),
      client('d', { startDate: '2025-06-01', status: 'zakończony', endedAt: '2026-03-07' }),
    ];
    const trainerNotes = [
      { id: 'b', clientId: 'b', endReason: 'Przeprowadzka' },
      { id: 'c', clientId: 'c', endReason: 'Przeprowadzka' },
    ];
    expect(endReasonOf(clients[1], trainerNotes)).toBe('Przeprowadzka');
    expect(endReasonOf(clients[1], [])).toBe('Finanse');
    expect(endReasonOf(clients[2], trainerNotes)).toBeUndefined();
    const s = bizStats({ clients, sessions: [], trainerNotes }, 'month', '2026-03-15');
    expect(s.ended.topReason).toEqual({ reason: 'Przeprowadzka', count: 2 });
  });
});
