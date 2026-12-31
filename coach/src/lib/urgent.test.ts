import { describe, expect, it } from 'vitest';
import type { Client, ClientNote } from '../domain';
import { URGENT_OVER_NOTE, telHref, urgentInbox, urgentLeft, urgentNote, urgentUnread, urgentUsed } from './urgent';

const now = new Date('2026-12-24T12:00:00Z');
const n = (id: string, at: string, extra: Partial<ClientNote> = {}): ClientNote => ({ id, at, text: 'x', ...extra });
const client = (id: string, inbox: ClientNote[], extra: Partial<Client> = {}) => ({ id, name: id, status: 'aktywny', payments: [], measurements: [], tests: [], injuryLog: [], checkins: [], inbox, ...extra }) as Client;

describe('pilne wiadomości', () => {
  it('liczy tylko pilne z ostatnich 7 dni', () => {
    const inbox = [n('a', '2026-12-23T10:00:00Z', { urgent: true }), n('b', '2026-12-16T10:00:00Z', { urgent: true }), n('c', '2026-12-24T10:00:00Z')];
    expect(urgentUsed(inbox, now)).toBe(1);
    expect(urgentLeft(client('x', inbox), now)).toBe(2);
  });
  it('po 3 pilnych w tygodniu kolejna idzie jako zwykła z dopiskiem', () => {
    const inbox = ['1', '2', '3'].map((id) => n(id, '2026-12-22T10:00:00Z', { urgent: true }));
    const c = client('x', inbox);
    expect(urgentLeft(c, now)).toBe(0);
    const r = urgentNote(c, 'Boli kolano', true, now);
    expect(r.urgent).toBeUndefined();
    expect(r.over).toBe(true);
    expect(r.text).toContain('Boli kolano');
    expect(r.text).toContain(URGENT_OVER_NOTE);
  });
  it('w limicie: flaga pilne, treść bez zmian; bez zaznaczenia zwykła', () => {
    const c = client('x', []);
    expect(urgentNote(c, 'Odwołuję dziś', true, now)).toEqual({ text: 'Odwołuję dziś', urgent: true, over: false });
    expect(urgentNote(c, 'Hej', false, now)).toEqual({ text: 'Hej', over: false });
  });
  it('skrzynka: nieprzeczytane pilne od wszystkich, najnowsze pierwsze', () => {
    const a = client('a', [n('1', '2026-12-24T08:00:00Z', { urgent: true }), n('2', '2026-12-24T09:00:00Z', { urgent: true, read: true })]);
    const b = client('b', [n('3', '2026-12-24T10:00:00Z', { urgent: true }), n('4', '2026-12-24T11:00:00Z', { urgent: true, hidden: true }), n('5', '2026-12-24T11:30:00Z')]);
    expect(urgentInbox([a, b]).map((x) => x.note.id)).toEqual(['3', '1']);
    expect(urgentUnread(a)).toBe(1);
  });
  it('link do telefonu', () => {
    expect(telHref('600 100 200')).toBe('tel:+48600100200');
    expect(telHref('')).toBeNull();
    expect(telHref('abc')).toBeNull();
  });
});
