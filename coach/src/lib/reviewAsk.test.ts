import { describe, expect, it } from 'vitest';
import type { Client, TrainingSession } from '../domain';
import { recentPain, reviewAsksSent, reviewCandidate, reviewLinkProblem, reviewMessage, reviewReason, snoozeClient } from './reviewAsk';

const client = (id: string, over: Partial<Client> = {}): Client => ({
  id,
  name: `${id} Kowalski`,
  status: 'aktywny',
  payments: [],
  measurements: [],
  tests: [],
  injuryLog: [],
  checkins: [],
  ...over,
});
const lift = (clientId: string, date: string, load: number, over: Partial<TrainingSession> = {}): TrainingSession => ({
  id: `${clientId}-${date}`,
  clientId,
  date,
  charge: 'brak',
  exercises: [{ name: 'Przysiad', sets: '3', reps: '5', load: String(load) }],
  ...over,
});
const today = '2026-06-10';

describe('reviewAsk', () => {
  it('link: https i adres Google', () => {
    expect(reviewLinkProblem('')).toBeNull();
    expect(reviewLinkProblem('https://g.page/r/abc123/review')).toBeNull();
    expect(reviewLinkProblem('https://search.google.com/local/writereview?placeid=XYZ')).toBeNull();
    expect(reviewLinkProblem('http://g.page/r/abc/review')).toMatch(/https/);
    expect(reviewLinkProblem('g.page/r/abc')).toMatch(/https/);
    expect(reviewLinkProblem('https://example.com/opinie')).toMatch(/Google/);
  });

  it('powody: rekord z 3 dni > pół roku > pakiet', () => {
    const ss = [lift('a', '2026-05-01', 100), lift('a', '2026-06-09', 110)];
    expect(reviewReason(client('a', { startDate: '2025-01-01' }), ss, today)).toMatchObject({ reason: 'record', label: 'Rekord: Przysiad 110 kg' });
    // rekord starszy niż 3 dni się nie liczy
    expect(reviewReason(client('a'), [lift('a', '2026-05-01', 100), lift('a', '2026-06-05', 110)], today)).toBeNull();
    expect(reviewReason(client('b', { startDate: '2025-11-01' }), [], today)).toMatchObject({ reason: 'halfYear', label: 'Trenujecie razem 7 miesięcy' });
    // bez daty początku: pierwszy trening
    expect(reviewReason(client('b'), [lift('b', '2025-12-01', 50)], today)?.reason).toBe('halfYear');
    expect(reviewReason(client('b', { startDate: '2026-03-01' }), [], today)).toBeNull();
    const pk = client('c', { startDate: '2026-04-01', payments: [{ id: 'p', type: 'pakiet', sessions: 10, amount: 1000, date: '2026-04-01', status: 'paid' }] as Client['payments'] });
    const used = Array.from({ length: 8 }, (_, i) => ({ ...lift('c', `2026-05-${String(i + 10).padStart(2, '0')}`, 40), charge: 'pakiet' as const }));
    expect(reviewReason(pk, used, today)).toMatchObject({ reason: 'package', label: 'W pakiecie zostały 2 treningi' });
    expect(reviewReason(pk, used.slice(0, 7), today)).toBeNull();
  });

  it('pomija nieaktywnych, wysłane prośby, ból z 7 dni i odłożone; wybiera najlepszy powód', () => {
    const half = client('h', { startDate: '2025-01-01' });
    const rec = client('r');
    const ss: Record<string, TrainingSession[]> = { r: [lift('r', '2026-05-01', 100), lift('r', '2026-06-10', 120)], h: [] };
    const of = (id: string) => ss[id] ?? [];
    expect(reviewCandidate([half, rec], of, today)?.client.id).toBe('r');
    expect(reviewCandidate([half, { ...rec, status: 'pauza' }], of, today)?.client.id).toBe('h');
    expect(reviewCandidate([half, { ...rec, reviewAskedAt: '2026-01-01T10:00:00Z' }], of, today)?.client.id).toBe('h');
    expect(reviewCandidate([half, rec], of, today, { r: '2026-06-20' })?.client.id).toBe('h');
    expect(reviewCandidate([half, rec], of, today, { r: '2026-06-10' })?.client.id).toBe('r'); // odłożenie minęło
    ss.r[1] = { ...ss.r[1], pain: 3 };
    expect(reviewCandidate([half, rec], of, today)?.client.id).toBe('h');
    expect(reviewCandidate([{ ...half, injuryLog: [{ id: 'i', name: 'Kolano', date: '2026-06-08', status: 'aktywny' }] }], of, today)).toBeNull();
    expect(reviewCandidate([], of, today)).toBeNull();
  });

  it('ból: trening, następny dzień, mapa, kontuzja', () => {
    expect(recentPain(client('a'), [lift('a', '2026-06-01', 50, { pain: 2 })], today)).toBe(false); // 9 dni temu
    expect(recentPain(client('a'), [lift('a', '2026-06-05', 50, { painNext: { level: 4, at: '' } })], today)).toBe(true);
    expect(recentPain(client('a'), [lift('a', '2026-06-05', 50, { pain: 2 })], today)).toBe(false); // lekkie zmęczenie
    expect(recentPain(client('a'), [lift('a', '2026-06-05', 50, { painMap: [{ id: 'knee' }] as never })], today)).toBe(true);
    expect(recentPain(client('a'), [lift('a', '2026-06-05', 50, { pain: 0 })], today)).toBe(false);
  });

  it('wiadomość, statystyka i „Później”', () => {
    const m = reviewMessage({ client: client('Ania'), sentence: 'Gratuluję nowego rekordu: Przysiad 110 kg!' }, 'https://g.page/r/x/review');
    expect(m).toMatch(/^Cześć Ania! Gratuluję nowego rekordu: Przysiad 110 kg!/);
    expect(m).toContain('https://g.page/r/x/review');
    expect(reviewAsksSent([{ reviewAskedAt: '2026-05-01T08:00:00Z' }, { reviewAskedAt: '2026-01-01T08:00:00Z' }, {}], today)).toBe(1);
    expect(snoozeClient({ old: '2026-06-01', keep: '2026-06-15' }, 'x', today)).toEqual({ keep: '2026-06-15', x: '2026-06-24' });
  });
});
