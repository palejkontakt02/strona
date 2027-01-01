import { describe, expect, it } from 'vitest';
import { notifWhen, splitByDay, type Notif } from './notifications';

describe('powiadomienia tuż po północy', () => {
  it('wiadomość z 0:30 czasu lokalnego jest dzisiejsza, a z 23:30 wczorajsza', () => {
    const n = (id: string, at: Date): Notif => ({ id, group: 'trener', title: id, text: '', at: at.toISOString(), go: 'trainer' });
    const night = n('noc', new Date(2026, 6, 15, 0, 30));
    const eve = n('wieczór', new Date(2026, 6, 14, 23, 30));
    const r = splitByDay([night, eve], '2026-07-15');
    expect(r.today.map((x) => x.id)).toEqual(['noc']);
    expect(r.earlier.map((x) => x.id)).toEqual(['wieczór']);
    expect(notifWhen(night.at, '2026-07-15')).toBe('0:30');
  });
});
