import { describe, expect, it } from 'vitest';
import type { Client, TrainingSession } from '../domain';
import { coopStart, coopSummary, coopSummaryText, liftChanges, measureChanges, packageStart, periodFrom, photoPair } from './coopSummary';

const client = (over: Partial<Client> = {}): Client => ({
  id: 'c1',
  name: 'Kacper Nowak',
  status: 'aktywny',
  payments: [],
  measurements: [],
  tests: [],
  injuryLog: [],
  checkins: [],
  ...over,
});

const sq = (id: string, date: string, load: number, reps: number, name = 'Przysiad'): TrainingSession => ({
  id,
  clientId: 'c1',
  date,
  charge: 'pakiet',
  exercises: [{ name, setsLog: [{ load: 40, reps: 5, warmup: true }, { load, reps }] }],
});

describe('coopSummary', () => {
  it('początek współpracy: profil, potem konto, potem pierwszy trening', () => {
    expect(coopStart({ startDate: '2026-01-10', createdAt: '2025-12-01T10:00:00Z' }, [])).toBe('2026-01-10');
    expect(coopStart({ createdAt: '2025-12-01T10:00:00Z' }, [])).toBe('2025-12-01');
    expect(coopStart({}, [{ date: '2026-03-02' }, { date: '2026-02-01' }])).toBe('2026-02-01');
    expect(coopStart({}, [])).toBeNull();
  });

  it('początek pakietu: ostatni kupiony pakiet, bez zwrotów', () => {
    const c = client({
      payments: [
        { id: 'a', type: 'pakiet', amount: 1000, date: '2026-01-05', status: 'paid', sessions: 10 },
        { id: 'b', type: 'pakiet', amount: 1000, date: '2026-04-05', status: 'paid', sessions: 10 },
        { id: 'z', type: 'pakiet', amount: -200, date: '2026-05-01', status: 'paid', sessions: -2 },
      ],
    });
    expect(packageStart(c)).toBe('2026-04-05');
    expect(periodFrom('pkg', c, [], '2026-06-01')).toBe('2026-04-05');
    expect(periodFrom('3m', c, [], '2026-06-01')).toBe('2026-03-02');
    expect(periodFrom('pkg', client(), [], '2026-06-01')).toBeNull();
  });

  it('rekordy: pierwszy wynik → najlepszy, tylko ćwiczenia z ≥ 2 treningów, rozgrzewka się nie liczy', () => {
    const ss = [sq('1', '2026-01-10', 100, 5), sq('2', '2026-02-10', 110, 5), sq('3', '2026-03-10', 105, 5), sq('4', '2026-02-11', 50, 5, 'Wiosłowanie')];
    const l = liftChanges(ss, '2026-01-01', '2026-12-31');
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ name: 'Przysiad', firstE1: 116.7, bestE1: 128.3, firstLoad: 100, bestLoad: 110, firstDate: '2026-01-10', bestDate: '2026-02-10', count: 3 });
    // okres ucina początek
    expect(liftChanges(ss, '2026-02-01', '2026-12-31')[0].firstLoad).toBe(110);
  });

  it('pomiary: pierwszy i ostatni w okresie dla każdego wymiaru, pomiary podopiecznego bez ukrytych', () => {
    const c = client({
      measurements: [
        { id: 'm1', date: '2026-01-05', weight: 90, waist: 100 },
        { id: 'm2', date: '2026-03-05', weight: 86 },
      ],
      selfMeasurements: [
        { id: 's1', date: '2026-04-01', weight: 84, by: 'client' },
        { id: 's2', date: '2026-05-01', weight: 70, by: 'client', hidden: true },
      ],
    });
    const s = coopSummary(c, [], '2026-01-01', '2026-06-01');
    expect(s.measures).toEqual([{ key: 'weight', label: 'Waga', unit: 'kg', first: 90, last: 84, firstDate: '2026-01-05', lastDate: '2026-04-01' }]);
    expect(measureChanges(c.measurements, '2026-02-01', '2026-06-01')).toEqual([]);
  });

  it('zdjęcia: para tej samej pozy z dwóch dni, bez ukrytych', () => {
    const ph = [
      { id: 'a', date: '2026-01-05', ref: 'idb:a', pose: 'przód' as const, at: '1' },
      { id: 'b', date: '2026-04-05', ref: 'idb:b', pose: 'przód' as const, at: '2' },
      { id: 'c', date: '2026-05-05', ref: 'idb:c', pose: 'przód' as const, at: '3', hidden: true },
      { id: 'd', date: '2026-05-05', ref: 'idb:d', pose: 'bok' as const, at: '3' },
    ];
    const p = photoPair(ph, '2026-01-01', '2026-06-01');
    expect(p?.pose).toBe('przód');
    expect(p?.first.id).toBe('a');
    expect(p?.last.id).toBe('b');
    expect(photoPair(ph.slice(3), '2026-01-01', '2026-06-01')).toBeUndefined();
  });

  it('liczba treningów, tygodnie i tekst wiadomości', () => {
    const ss = [sq('1', '2026-01-10', 100, 5), sq('2', '2026-02-10', 110, 5), { ...sq('x', '2026-02-12', 100, 5), clientId: 'inny' }];
    const c = client({ measurements: [{ id: 'm1', date: '2026-01-05', weight: 90 }, { id: 'm2', date: '2026-03-05', weight: 86.5 }] });
    const s = coopSummary(c, ss, '2026-01-01', '2026-03-12');
    expect(s.sessions).toBe(2);
    expect(s.weeks).toBe(10);
    expect(s.perWeek).toBe(0.2);
    const t = coopSummaryText('Kacper', s, 'Etap 2: siła, 12 tygodni');
    expect(t).toContain('Cześć Kacper!');
    expect(t).toContain('od 01.01.2026 do 12.03.2026');
    expect(t).toContain('Treningi: 2 treningi w 10 tygodni');
    expect(t).toContain('- Przysiad: 116,7 → 128,3 kg (+11,6 kg), najcięższa seria 100 → 110 kg');
    expect(t).toContain('- Waga: 90 → 86,5 kg (−3,5 kg)');
    expect(t).toContain('Propozycja kolejnego etapu: Etap 2: siła, 12 tygodni');
    expect(t).not.toContain('—');
    expect(coopSummaryText('Kacper', s)).not.toContain('Propozycja');
  });
});
