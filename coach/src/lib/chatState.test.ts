import { describe, expect, it } from 'vitest';
import type { ChatMsg } from './comms';
import { msgState, reactOf, workLine } from './chatState';

const m = { id: 'm1', at: '', text: 'x', from: 'client' } as ChatMsg;
const q = { busy: false, unsent: new Set<string>(), rejected: [] };

describe('stan wiadomości', () => {
  it('podopieczny: wysyłam, czeka, wysłane, przeczytane, nie wysłane', () => {
    expect(msgState(m, 'client', 'c', { ...q, busy: true })).toBe('sending');
    expect(msgState(m, 'client', 'c', { ...q, unsent: new Set(['note:m1']) })).toBe('waiting');
    expect(msgState(m, 'client', 'c', q)).toBe('sent');
    expect(msgState({ ...m, read: true }, 'client', 'c', q)).toBe('read');
    expect(msgState(m, 'client', 'c', { ...q, rejected: [{ id: '1', at: '', label: '', error: '', call: { key: 'note:m1' } as never }] })).toBe('failed');
  });
  it('trener nigdy nie widzi „przeczytane”, bo tego nie wiadomo', () => {
    const r = { ...m, from: 'coach', read: true } as ChatMsg;
    expect(msgState(r, 'coach', 'c', q)).toBe('sent');
    expect(msgState(r, 'coach', 'c', { ...q, unsent: new Set(['clients:c']) })).toBe('waiting');
  });
  it('dawna reakcja nadal ma ikonę', () => {
    expect(reactOf('👍').icon).toBe('check');
    expect(reactOf('💪').icon).toBe('dumbbell');
  });
  it('godziny pracy trenera', () => {
    const wh = { from: '07:00', to: '20:00', days: [1, 2, 3, 4, 5] };
    expect(workLine(wh, '2027-01-05', 600)).toBe('dziś pracuje do 20:00');
    expect(workLine(wh, '2027-01-05', 300)).toBe('dziś pracuje od 7:00');
    expect(workLine(wh, '2027-01-05', 1230)).toBeNull();
    expect(workLine(wh, '2027-01-03', 600)).toBeNull();
    expect(workLine(undefined, '2027-01-05', 600)).toBeNull();
  });
});
