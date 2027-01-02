import { describe, expect, it } from 'vitest';
import type { Appointment, Client } from '../domain';
import { dayLine, gapPeople, spanText, visitTiming } from './dayLine';
import { blockAppts } from './timeBlocks';

const D = '2027-01-13';
const a = (time: string, x: Partial<Appointment> = {}): Appointment => ({ id: x.id ?? time, clientId: 'c1', date: D, time, duration: 60, status: 'planned', ...x });

describe('oś dnia', () => {
  it('pokazuje przerwę za nami, wolne przed nami i najdłuższe okno', () => {
    const l = dayLine([a('07:00'), a('08:00'), a('11:00'), a('15:30'), a('16:30')], [{ from: 720, to: 930 }, { from: 1050, to: 1260 }], 680)!;
    expect([l.from, l.to]).toEqual([420, 1050]);
    expect(l.gaps).toEqual([
      { from: 540, to: 660, past: true },
      { from: 720, to: 930, past: false, free: { from: 720, to: 930 } },
    ]);
    expect(l.widest).toEqual({ from: 720, to: 930 });
    expect(l.after).toEqual({ from: 1050, to: 1260 });
    expect(l.before).toBeUndefined();
  });
  it('przerwa w toku dzieli się na tę, która minęła, i resztę', () => {
    const l = dayLine([a('08:00'), a('13:00')], [{ from: 660, to: 780 }], 650)!;
    expect(l.gaps).toEqual([
      { from: 540, to: 650, past: true },
      { from: 650, to: 780, past: false, free: { from: 660, to: 780 } },
    ]);
  });
  it('poza godzinami pracy to przerwa, a nie wolne', () => {
    const l = dayLine([a('08:00'), a('13:00')], [], 400)!;
    expect(l.gaps).toEqual([{ from: 540, to: 780, past: false, free: undefined }]);
    expect(l.widest).toBeUndefined();
  });
  it('para to jeden wiersz, a kolizja dwie kolumny', () => {
    const l = dayLine([a('10:00', { id: 'x', groupId: 'g' }), a('10:00', { id: 'y', groupId: 'g' }), a('10:30', { id: 'z' })], [], 0)!;
    expect(l.visits).toHaveLength(2);
    expect(l.visits[0].with.map((v) => v.id)).toEqual(['y']);
    expect(l.visits.map((v) => [v.lane, v.of])).toEqual([[0, 2], [1, 2]]);
  });
  it('blokada czasu jest na osi, a krótka wizyta mieści palec', () => {
    const b = blockAppts([{ id: 'b', kind: 'Przerwa', from: '12:00', to: '13:00', date: D }], D, D);
    const l = dayLine([a('11:00', { duration: 30 }), ...b], [], 0)!;
    expect(l.visits[1].block).toBe(true);
    expect(l.hour).toBe(88);
  });
  it('pusty dzień', () => expect(dayLine([], [], 0)).toBeNull());
  it('czas słownie', () => {
    expect([spanText(210), spanText(45), spanText(120)]).toEqual(['3 h 30 min', '45 min', '2 h']);
    expect(visitTiming(660, 720, 680)).toBe('od 11:00, zostało 40 min');
    expect(visitTiming(660, 720, 635)).toBe('za 25 min');
    expect(visitTiming(660, 720, 720)).toBe('');
  });
});

describe('kto zmieści się w przerwie', () => {
  const c = (id: string, x: Partial<Client> = {}) => ({ id, name: id, status: 'aktywny', ...x }) as Client;
  it('bez terminu: ostatnio widziani pierwsi; bez zaplanowanych, nieobecnych, na pauzie i prowadzonych zdalnie', () => {
    const db = {
      clients: [c('dawno'), c('ostatnio'), c('ma termin'), c('urlop', { absences: [{ id: 'u', from: D, to: D, reason: 'urlop' }] as Client['absences'] }), c('pauza', { status: 'pauza' }), c('zdalnie'), c('nowy')],
      appointments: [a('10:00', { id: '1', clientId: 'dawno', date: '2026-11-02', status: 'done' }), a('10:00', { id: '2', clientId: 'ostatnio', date: '2027-01-08', status: 'done' }), a('10:00', { id: '3', clientId: 'ma termin', date: '2027-01-20' })],
      sessions: [{ id: 's', clientId: 'zdalnie', date: '2027-01-01' }],
    } as unknown as Parameters<typeof gapPeople>[0];
    expect(gapPeople(db, D).map((x) => x.client.id)).toEqual(['ostatnio', 'dawno', 'nowy']);
  });
});
