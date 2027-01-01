import { describe, expect, it } from 'vitest';
import { localDay } from './dates';
import { fits, fmtBytes, ownFilm, PACK_MAX_BYTES, packDone, packRefs, packRows } from './offlineFilms';
import { callItem, changeItem, reasonText, sinceText, stampTimes, whereIs } from './queueView';

describe('co wolno zapisać w telefonie', () => {
  it('tylko pliki trenera, nigdy YouTube i Vimeo', () => {
    expect(ownFilm('https://youtu.be/dQw4w9WgXcQ')).toBeUndefined();
    expect(ownFilm('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBeUndefined();
    expect(ownFilm('https://vimeo.com/123456789')).toBeUndefined();
    expect(ownFilm('http://example.com/a.mp4')).toBeUndefined();
    expect(ownFilm('https://example.com/a.mp4')).toBe('https://example.com/a.mp4');
    expect(ownFilm('sb:biblioteka/abc-1.mp4')).toBe('sb:biblioteka/abc-1.mp4');
  });
  it('nagranie innego podopiecznego nie przejdzie jako film z biblioteki', () => {
    expect(ownFilm('sb:klient1/abc.mp4')).toBeUndefined();
    expect(ownFilm('sb:biblioteka/../klient1/abc.mp4')).toBeUndefined();
  });
  it('lista ćwiczeń i pliki bez powtórek', () => {
    const lib = [{ name: 'A', video: 'https://x.pl/a.mp4' }, { name: 'B', video: 'https://youtu.be/dQw4w9WgXcQ' }] as never;
    const rows = packRows({ exercises: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'A' }, { name: '' }] } as never, lib);
    expect(rows.map((r) => r.kind)).toEqual(['film', 'online', 'text']);
    expect(packRefs(rows)).toEqual(['https://x.pl/a.mp4']);
  });
  it('miejsce: limit paczki i zapas przeglądarki', () => {
    expect(fits(PACK_MAX_BYTES + 1, 0)).toBe(false);
    expect(fits(50, 0, { quota: 100, usage: 45 })).toBe(false);
    expect(fits(50, 0, { quota: 1000, usage: 45 })).toBe(true);
    expect([fmtBytes(24 * 1048576), fmtBytes(1572864), fmtBytes(500)]).toEqual(['24 MB', '1,5 MB', '1 KB']);
  });
  it('sprzątanie po treningu, po dwóch tygodniach i po zmianie osoby', () => {
    const p = { clientId: 'c', workoutId: 'w', name: 'A', at: '2027-01-11T12:00:00Z', refs: [] };
    expect(packDone(p, 'c', [], '2027-01-12', localDay)).toBe(false);
    expect(packDone(p, 'c', [{ clientId: 'c', workoutId: 'w', date: '2027-01-12' } as never], '2027-01-12', localDay)).toBe(true);
    expect(packDone(p, 'c', [{ clientId: 'c', workoutId: 'w', date: '2027-01-04' } as never], '2027-01-12', localDay)).toBe(false);
    expect(packDone(p, 'c', [], '2027-02-12', localDay)).toBe(true);
    expect(packDone(p, 'inna', [], '2027-01-12', localDay)).toBe(true);
  });
});

describe('co czeka w telefonie', () => {
  const ch = { op: 'put', col: 'sessions', item: { id: 's1', clientId: 'c1', workoutName: 'Dół ciała', date: '2027-01-13' } } as never;
  it('opis po ludzku', () => {
    expect(changeItem(ch, undefined, () => 'Zofia')).toMatchObject({ key: 'sessions:s1', label: 'Trening, Dół ciała, Zofia', icon: 'dumbbell' });
    expect(callItem({ key: 'k', method: 'saveCheckin', args: [], label: 'Samopoczucie · 2027-01-14', at: 'x' }).label).toBe('Samopoczucie, 14.01');
  });
  it('od kiedy', () => {
    const now = new Date(2027, 0, 15, 12);
    expect(sinceText(new Date(2027, 0, 14, 9).toISOString(), now)).toBe('od wczoraj');
    expect(sinceText(new Date(2027, 0, 13, 9).toISOString(), now)).toBe('od środy');
    expect(sinceText(new Date(2027, 0, 2, 9).toISOString(), now)).toBe('od 2.01');
    expect(sinceText(undefined, now)).toBe('od dawna');
  });
  it('czas wejścia zostaje przy nowszej wersji tego samego zapisu', () => {
    expect(stampTimes({ a: '1', z: '2' }, ['a', 'b'], new Date(0))).toEqual({ a: '1', b: '1970-01-01T00:00:00.000Z' });
  });
  it('znak: czeka albo odrzucony = w telefonie, inaczej u trenera', () => {
    expect(whereIs('sessions:s1', new Set(['sessions:s1']), [])).toBe('phone');
    expect(whereIs('sessions:s1', new Set(), [{ id: 'r', at: '', label: '', error: '', change: ch }])).toBe('phone');
    expect(whereIs('sessions:s1', new Set(), [])).toBe('sent');
  });
  it('powód odmowy bez kodów', () => expect(reasonText('42501 · new row violates')).not.toMatch(/\d{5}/));
});
