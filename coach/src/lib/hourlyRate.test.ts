import { describe, expect, it } from 'vitest';
import type { Appointment, Client, Location } from '../domain';
import { blocks, cleanTravel, dayTime, fmtHours, hourlyRate, travelKey, travelMin } from './hourlyRate';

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
let n = 0;
const ap = (clientId: string, date: string, time: string, over: Partial<Appointment> = {}): Appointment => ({ id: `a${++n}`, clientId, date, time, duration: 60, status: 'done', ...over });
const loc = (id: string, over: Partial<Location> = {}): Location => ({ id, name: id.toUpperCase(), kind: 'własne', hue: 100, payouts: [], ...over });

describe('hourlyRate: dojazdy', () => {
  it('para miejsc bez kolejności, 0 dla tego samego miejsca i braku wpisu', () => {
    expect(travelKey('b', 'a')).toBe('a|b');
    const t = { 'a|b': 20 };
    expect(travelMin(t, 'b', 'a')).toBe(20);
    expect(travelMin(t, 'a', 'a')).toBe(0);
    expect(travelMin(t, 'a', 'c')).toBe(0);
    expect(travelMin(undefined, 'a', 'b')).toBe(0);
  });
  it('porządkuje zapis tabeli', () => {
    expect(cleanTravel({ 'b|a': 19.6, 'a|a': 5, 'x|y': 0, zly: 4, 'c|d': 9999 })).toEqual({ 'a|b': 20, 'c|d': 600 });
    expect(cleanTravel({})).toBeUndefined();
    expect(cleanTravel('x')).toBeUndefined();
  });
});

describe('hourlyRate: czas jednego dnia', () => {
  it('wizyty, dojazd między miejscami, krótka przerwa liczy się, długa nie', () => {
    const day = blocks(
      [
        ap('k', '2026-03-02', '08:00', { locationId: 'a' }),
        ap('k', '2026-03-02', '09:30', { locationId: 'b' }), // 30 min odstępu: 20 dojazdu + 10 przerwy
        ap('k', '2026-03-02', '10:45', { locationId: 'b' }), // 15 min przerwy
        ap('k', '2026-03-02', '14:00', { locationId: 'b' }), // 2 h 15 min wolnego: nie liczy się
      ],
      '2026-03-01',
      '2026-03-31',
    );
    expect(dayTime(day, { 'a|b': 20 })).toEqual({ visits: 240, travel: 20, cancelled: 0, gaps: 25 });
  });
  it('dojazd nie dłuższy niż odstęp; odwołana bez opłaty to zarezerwowany czas', () => {
    const day = blocks(
      [
        ap('k', '2026-03-02', '08:00', { locationId: 'a' }),
        ap('k', '2026-03-02', '09:10', { locationId: 'b' }), // odstęp 10 min, dojazd 30 → 10
        ap('k', '2026-03-02', '10:10', { locationId: 'b', status: 'cancel', reply: { kind: 'cancel', at: '2026-03-01T10:00:00Z' } }),
      ],
      '2026-03-01',
      '2026-03-31',
    );
    expect(dayTime(day, { 'a|b': 30 })).toEqual({ visits: 120, travel: 10, cancelled: 60, gaps: 0 });
  });
  it('późne odwołanie (płatne) i nieobecność liczą się jak wizyta; zaplanowane i spoza okresu pomijane', () => {
    const bs = blocks(
      [
        ap('k', '2026-03-02', '08:00', { status: 'cancel', reply: { kind: 'cancel', at: 'x', late: true } }),
        ap('k', '2026-03-03', '08:00', { status: 'noshow' }),
        ap('k', '2026-03-04', '08:00', { status: 'planned' }),
        ap('k', '2026-04-04', '08:00'),
      ],
      '2026-03-01',
      '2026-03-31',
    );
    expect(bs.map((b) => b.kind)).toEqual(['visit', 'visit']);
  });
  it('trening w parze to jeden termin, nakładające się terminy liczą się raz', () => {
    const bs = blocks(
      [
        ap('a', '2026-03-02', '08:00', { groupId: 'g' }),
        ap('b', '2026-03-02', '08:00', { groupId: 'g' }),
        ap('c', '2026-03-02', '08:30', { duration: 60 }),
      ],
      '2026-03-01',
      '2026-03-31',
    );
    expect(bs).toHaveLength(2);
    expect(dayTime(bs)).toEqual({ visits: 90, travel: 0, cancelled: 0, gaps: 0 });
  });
});

describe('hourlyRate: stawka w okresie', () => {
  it('naprawdę zł/h vs cennik i według miejsca', () => {
    const clients = [
      client('k', { locationId: 'a', payments: [{ id: 'p1', type: 'pakiet', amount: 1000, sessions: 10, date: '2026-03-01', status: 'paid', paidDate: '2026-03-01' }] }),
      client('m', { locationId: 'b', payments: [{ id: 'p2', type: 'pojedyncza', amount: 200, date: '2026-03-05', status: 'paid', paidDate: '2026-03-05' }, { id: 'p3', type: 'pojedyncza', amount: 999, date: '2026-03-05', status: 'due' }] }),
    ];
    const appointments = [
      ap('k', '2026-03-02', '08:00', { locationId: 'a' }),
      ap('m', '2026-03-02', '09:30', { locationId: 'b' }),
      ap('k', '2026-03-03', '08:00', { locationId: 'a' }),
      ap('k', '2026-03-20', '08:00', { locationId: 'a' }), // po „dziś”
    ];
    const r = hourlyRate({ clients, appointments, locations: [loc('a'), loc('b')], travel: { 'a|b': 30 } }, 'month', '2026-03-15');
    // 3 wizyty po 60 min + 30 min dojazdu = 3,5 h; przychód 1200 zł
    expect(r.revenue).toBe(1200);
    expect(r.split).toEqual({ visits: 180, travel: 30, cancelled: 0, gaps: 0 });
    expect(r.real).toBeCloseTo(342.86, 2);
    // cennik: (1000 + 200) / 11 wizyt, wizyta 60 min
    expect(r.perVisit).toBeCloseTo(109.09, 2);
    expect(r.list).toBeCloseTo(109.09, 2);
    expect(r.listSource).toBe('payments');
    expect(r.visits).toBe(3);
    expect(r.days).toBe(2);
    const a = r.byLocation.find((l) => l.id === 'a')!;
    const b = r.byLocation.find((l) => l.id === 'b')!;
    expect(a).toMatchObject({ name: 'A', revenue: 1000, minutes: 120, rate: 500 });
    expect(b).toMatchObject({ revenue: 200, minutes: 90, rate: 133.33 });
  });
  it('bez wpłat za wizyty: cena z profilu; wypłata klubu trafia do klubu', () => {
    const club = loc('c', { kind: 'klub', clubRate: 50, payouts: [{ id: 'po', month: '2026-02', amount: 400, sessions: 8, paidDate: '2026-03-10' }] });
    const r = hourlyRate({ clients: [client('k', { locationId: 'c' })], appointments: [ap('k', '2026-03-02', '08:00', { duration: 30 })], locations: [club], listPrice: 150 }, 'month', '2026-03-15');
    expect(r.revenue).toBe(400);
    expect(r.real).toBe(800);
    expect(r.perVisit).toBe(50); // z wypłaty klubu: 400 / 8
    expect(r.list).toBe(100); // 50 zł za 30 min
    const r2 = hourlyRate({ clients: [client('k')], appointments: [ap('k', '2026-03-02', '08:00')], listPrice: 150 }, 'month', '2026-03-15');
    expect(r2).toMatchObject({ perVisit: 150, list: 150, listSource: 'profile', real: 0 });
    expect(r.byLocation[0]).toMatchObject({ id: 'c', revenue: 400, minutes: 30 });
  });
  it('liczniki wizyt jak w kafelku „odbyte wizyty”: każda osoba osobno, nieobecności i odwołane osobno', () => {
    const r = hourlyRate(
      {
        clients: [client('a'), client('b')],
        appointments: [
          ap('a', '2026-03-02', '08:00', { groupId: 'g' }),
          ap('b', '2026-03-02', '08:00', { groupId: 'g' }),
          ap('a', '2026-03-03', '08:00', { status: 'noshow' }),
          ap('a', '2026-03-04', '08:00', { status: 'cancel', reply: { kind: 'cancel', at: 'x', late: true } }),
          ap('a', '2026-03-05', '08:00', { status: 'cancel' }),
          ap('a', '2026-03-06', '08:00', { status: 'planned' }),
          ap('a', '2026-04-06', '08:00'),
        ],
      },
      'month',
      '2026-03-20',
    );
    expect(r.counts).toEqual({ done: 2, absent: 2, cancelled: 1 });
    expect(r.visits).toBe(3); // terminy w kalendarzu: para to jeden termin
  });
  it('brak wizyt: brak stawki', () => {
    const r = hourlyRate({ clients: [], appointments: [] }, 'quarter', '2026-03-15');
    expect(r.real).toBeNull();
    expect(r.list).toBeNull();
    expect(r.totalMin).toBe(0);
  });
  it('format godzin', () => {
    expect(fmtHours(45)).toBe('45 min');
    expect(fmtHours(120)).toBe('2 h');
    expect(fmtHours(150)).toBe('2 h 30 min');
  });
});
