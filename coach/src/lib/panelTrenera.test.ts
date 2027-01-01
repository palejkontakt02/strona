import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Group } from '../domain';
import { yearsText } from '../format';
import { localDay } from './dates';
import { classFromSlot, staleClasses, withAttendance } from './groups';
import { backupAge, backupDue, monthClient } from './monthClient';
import { clientReviewItems } from './reviewQueue';
import { fxClient } from './r10fixtures';
import { parseCommand } from './searchCommands';

const penv = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;

describe('dzień z chwili zapisanej w ISO (czas polski)', () => {
  const tz = penv.TZ;
  beforeAll(() => void (penv.TZ = 'Europe/Warsaw'));
  afterAll(() => void (tz === undefined ? delete penv.TZ : (penv.TZ = tz)));
  it('0:30 w Nowy Rok to już 1 stycznia, sama data zostaje bez zmian', () => {
    expect(localDay('2026-12-31T23:30:00.000Z')).toBe('2027-01-01');
    expect(localDay('2027-06-30T22:30:00.000Z')).toBe('2027-07-01');
    expect(localDay('2026-12-31')).toBe('2026-12-31');
    expect(localDay('')).toBe('');
  });
  it('komentarz napisany po północy ma w kolejce właściwy dzień', () => {
    const c = fxClient({ inbox: [{ id: 'n', at: '2026-12-31T23:30:00.000Z', text: 'x', sessionId: 's' }] });
    expect(clientReviewItems(c, [], '2027-01-01')[0].date).toBe('2027-01-01');
  });
  it('kopia zrobiona tuż po północy 1 stycznia liczy się jako dzisiejsza', () => {
    expect(backupAge('2026-12-31T23:30:00.000Z', '2027-01-01')).toBe(0);
    expect(backupDue('2026-12-31T23:30:00.000Z', '2027-01-01', true)).toBe(false);
  });
});

describe('polecenia: daty', () => {
  const clients = [fxClient({ id: 'k', name: 'Kacper Nowak' })];
  it('wpłata bez roku: najbliższa taka data, także z końca poprzedniego roku', () => {
    expect(parseCommand('wpłata Kacper 200 30.12', clients, '2027-01-01')).toMatchObject({ amount: 200, date: '2026-12-30', missing: [] });
    expect(parseCommand('wpłata Kacper 200 02.01', clients, '2026-12-30')).toMatchObject({ date: '2027-01-02' });
  });
  it('dzień, którego nie ma w kalendarzu, nie zapisuje się po cichu', () => {
    for (const q of ['wizyta Kacper 30.02 18', 'wizyta Kacper 29.02.2027 18', 'wpłata Kacper 200 31.04']) {
      const c = parseCommand(q, clients, '2027-01-10')!;
      expect(c.date).toBeUndefined();
      expect(c.missing).toHaveLength(1);
    }
    expect(parseCommand('wizyta Kacper 29.02 18', clients, '2028-01-10')).toMatchObject({ date: '2028-02-29', missing: [] });
  });
});

describe('grupy: zmiana terminów i poprawianie listy', () => {
  const g: Group = { id: 'g1', name: 'Siła', memberIds: ['a', 'b'], slots: [{ day: 1, time: '07:00' }] };
  const now = new Date('2027-01-01T10:00:00Z');
  const cls = classFromSlot(g, '2027-01-04', g.slots[0]);
  const mon = { ...cls, signups: [{ clientId: 'a', status: 'out' as const, at: 'x' }] };
  it('po zmianie dnia stare zajęcia znikają, a te z zapisem spoza grupy zostają do decyzji', () => {
    expect(staleClasses(g, g.slots, [mon], now)).toEqual({ drop: [], keep: [] });
    expect(staleClasses(g, [{ day: 2, time: '07:00' }], [mon], now).drop).toEqual([mon]);
    const guest = { ...mon, signups: [{ clientId: 'z', status: 'in' as const, at: 'x' }] };
    expect(staleClasses(g, [], [guest], now)).toEqual({ drop: [], keep: [guest] });
    const past = { ...mon, date: '2026-12-28' };
    expect(staleClasses(g, [], [past], now)).toEqual({ drop: [], keep: [] });
  });
  it('poprawka listy nie kasuje obecności osoby, która odeszła z grupy', () => {
    const saved = withAttendance({ ...cls, signups: [] }, g, ['a', 'b'], now);
    const after = withAttendance(saved, { ...g, memberIds: ['a'] }, [], now);
    expect(after.attendance).toEqual({ a: false, b: true });
  });
});

it('raport miesięczny pomija pomiary ukryte przez trenera', () => {
  const c = fxClient({ selfMeasurements: [{ id: '1', date: '2026-12-01', weight: 80 }, { id: '2', date: '2026-12-10', weight: 8, hidden: true }, { id: '3', date: '2026-12-20', weight: 79 }] as never });
  expect(monthClient(c, [], '2026-12').measures).toEqual([{ label: 'Masa ciała', from: 80, to: 79, unit: 'kg' }]);
  const d = fxClient({ selfMeasurements: [{ id: '1', date: '2026-12-01', weight: 80 }, { id: '2', date: '2026-12-30', weight: 8, hidden: true }] as never });
  expect(monthClient(d, [], '2026-12').measures).toEqual([]);
});

it('wiek z odmianą', () => {
  expect([1, 22, 25, 12, 34].map(yearsText)).toEqual(['1 rok', '22 lata', '25 lat', '12 lat', '34 lata']);
});
