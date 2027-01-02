import { describe, expect, it } from 'vitest';
import type { Appointment } from '../domain';
import { dropAt, freeStarts, snapTo, type DragDay } from './dragVisit';

const D = '2027-01-05'; // wtorek
const v = (id: string, time: string, x: Partial<Appointment> = {}): Appointment => ({ id, clientId: id, date: D, time, duration: 60, status: 'planned', ...x }) as Appointment;
const marta = v('marta', '10:00');
const day = (x: Partial<DragDay> = {}): DragDay => ({
  date: D,
  today: '2027-01-04',
  nowMin: 0,
  appts: [v('zofia', '09:00'), marta, v('michal', '11:00'), v('julia', '15:30'), v('kacper', '18:00')],
  workHours: { from: '09:00', to: '19:00', days: [1, 2, 3, 4, 5] },
  ...x,
});
const H = (h: number, m = 0) => h * 60 + m;

describe('przenoszenie wizyty palcem', () => {
  it('wolne miejsca jak w makiecie', () => expect(freeStarts(marta, day())).toEqual([H(12), H(13), H(14), H(16, 30)]));
  it('wolne: puść, żeby zapisać', () => expect(dropAt(marta, day(), H(13))).toEqual({ state: 'ok', hits: [] }));
  it('kolizja: zajęte do 16:30 i ta godzina do ustawienia', () => expect(dropAt(marta, day(), H(16))).toEqual({ state: 'busy', hits: ['julia'], until: H(16, 30), suggest: H(16, 30) }));
  it('na swoim miejscu nic się nie zmienia', () => expect(dropAt(marta, day(), H(10)).state).toBe('same'));
  it('kolizja tuż przed końcem pracy: podpowiada wcześniejszą', () => expect(dropAt(marta, day(), H(18))).toMatchObject({ state: 'busy', until: H(19), suggest: H(17) }));
  it('godziny pracy z przerwą, dzień wolny, urlop, przeszłość', () => {
    const week = { from: '09:00', to: '19:00', days: [2], week: { '2': [{ from: '09:00', to: '12:00' }, { from: '16:30', to: '19:00' }] } };
    expect(freeStarts(marta, day({ workHours: week }))).toEqual([H(16, 30)]);
    expect(dropAt(marta, day({ workHours: week }), H(13)).state).toBe('off');
    expect(dropAt(marta, day({ workHours: { ...week, week: {} } }), H(13))).toEqual({ state: 'off', hits: [], suggest: undefined });
    expect(dropAt(marta, day({ vacation: { from: D, to: D } }), H(13)).state).toBe('off');
    expect(dropAt(marta, day({ today: D, nowMin: H(14, 5) }), H(13)).state).toBe('past');
    expect(freeStarts(marta, day({ today: D, nowMin: H(14, 5) }))).toEqual([H(14, 15), H(16, 30)]);
  });
  it('inne miejsce: liczy się dojazd', () => {
    const a = v('marta', '10:00', { locationId: 'a' });
    const d = day({ appts: [a, v('julia', '15:30', { locationId: 'b' })], travel: { 'a|b': 30 } });
    expect(dropAt(a, d, H(16, 30))).toEqual({ state: 'travel', hits: ['julia'], suggest: H(17) });
    expect(dropAt(a, d, H(17)).state).toBe('ok');
  });
  it('para nie koliduje sama ze sobą', () => {
    const a = v('marta', '10:00', { groupId: 'g' });
    expect(dropAt(a, day({ appts: [a, v('ola', '10:00', { groupId: 'g' })] }), H(10, 30)).state).toBe('ok');
  });
  it('kwadranse w granicach osi', () => {
    expect(snapTo(H(13, 6), { from: H(9), to: H(19) }, 60)).toBe(H(13));
    expect(snapTo(H(18, 50), { from: H(9), to: H(19) }, 60)).toBe(H(18));
  });
});
