import { describe, expect, it } from 'vitest';
import type { Db } from '../data/db';
import type { Client } from '../domain';
import { countByKind, highlight, matchRanges, searchAll, snippet } from './search';

const client = (id: string, name: string, extra: Partial<Client> = {}) => ({ id, name, status: 'aktywny', payments: [], measurements: [], tests: [], injuryLog: [], checkins: [], ...extra }) as Client;

const db: Db = {
  clients: [
    client('k', 'Kacper Nowak', { goal: 'Powrót po ACL', phone: '600 100 200', inbox: [{ id: 'm1', at: '2026-12-20T10:00:00Z', text: 'Boli mnie kolano po przysiadach' }], replies: [{ id: 'r1', at: '2026-12-20T11:00:00Z', text: 'Zrób dziś lżejszy trening, bez przysiadu.' }], notes: 'Lubi ćwiczyć rano' }),
    client('j', 'Julia Wiśniewska', { goal: 'Półmaraton' }),
  ],
  plans: [{ id: 'p1', clientId: 'k', name: 'Siła nóg', active: true, weeks: [{ id: 'w', name: 'T1', workouts: [{ id: 'a', name: 'A – dół', exercises: [{ id: 'x', name: 'Martwy ciąg rumuński', groups: [] }] }] }] }] as unknown as Db['plans'],
  sessions: [{ id: 's1', clientId: 'j', date: '2026-12-18', workoutName: 'Bieg', coachNote: 'Świetne tempo na końcówce', exercises: [] }] as unknown as Db['sessions'],
  appointments: [],
  library: [{ id: 'e1', name: 'Przysiad ze sztangą', cat: 'Nogi', muscles: ['Czworogłowe', 'Pośladki'] }] as unknown as Db['library'],
  locations: [],
  trainer_notes: [{ id: 'k', clientId: 'k', notes: 'Kolano lewe: uważać na głęboki zakres', visits: [{ id: 'v1', date: '2026-12-10', text: 'Ból kolana mniejszy' }] }],
};

describe('wyszukiwarka', () => {
  it('szuka we wszystkich grupach, bez ogonków', () => {
    const hits = searchAll(db, 'kolano');
    const kinds = countByKind(hits);
    expect(kinds.msg).toBe(1);
    expect(kinds.note).toBe(2); // notatka prywatna + z wizyty („kolana” to inne słowo, ale zawiera „kolan”)
    expect(searchAll(db, 'bol').some((h) => h.kind === 'note' && h.id === 'v-v1')).toBe(true);
    expect(searchAll(db, 'swietne').map((h) => h.id)).toEqual(['s-s1']);
    // komentarz do treningu prowadzi do okna tego treningu (na liście treningów komentarza nie widać)
    expect(searchAll(db, 'swietne')[0].target).toEqual({ to: 'session', clientId: 'j', sessionId: 's1' });
  });
  it('ćwiczenia z biblioteki i plany (także po ćwiczeniu w planie)', () => {
    expect(searchAll(db, 'przysiad').map((h) => h.kind).sort()).toEqual(['ex', 'msg', 'msg']);
    const plan = searchAll(db, 'rumunski');
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({ kind: 'plan', title: 'Siła nóg', target: { to: 'plan', planId: 'p1' } });
  });
  it('osoby po imieniu, celu i numerze; literówka', () => {
    expect(searchAll(db, 'wisniewska')[0]).toMatchObject({ kind: 'person', target: { to: 'client', clientId: 'j' } });
    expect(searchAll(db, 'polmaraton')[0].kind).toBe('person');
    expect(searchAll(db, '100200')[0].title).toBe('Kacper Nowak');
    expect(searchAll(db, 'przysaid').some((h) => h.kind === 'ex')).toBe(true);
  });
  it('trafienie w tytule wyżej; za krótkie zapytanie — nic', () => {
    expect(searchAll(db, 'k')).toEqual([]);
    const hits = searchAll(db, 'kacper');
    expect(hits[0].kind).toBe('person');
  });
  it('podświetlenie trafień z polskimi znakami', () => {
    expect(matchRanges('Świetne tempo', 'swietne')).toEqual([[0, 7]]);
    expect(highlight('Martwy ciąg rumuński', 'ciag')).toEqual([
      { t: 'Martwy ', hit: false },
      { t: 'ciąg', hit: true },
      { t: ' rumuński', hit: false },
    ]);
    expect(highlight('Plank', 'xyz')).toEqual([{ t: 'Plank', hit: false }]);
  });
  it('fragment wokół trafienia', () => {
    const long = 'Na początku rozgrzewka i mobilność bioder, potem dużo różnych rzeczy, a na samym końcu ćwiczenie przysiad bułgarski z hantlami i rozciąganie.';
    const s = snippet(long, 'bulgarski', 60);
    expect(s.startsWith('…')).toBe(true);
    expect(s).toContain('bułgarski');
  });
});
