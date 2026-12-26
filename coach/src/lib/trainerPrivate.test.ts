import { describe, expect, it } from 'vitest';
import { isMissingTable, mergeProfile, normalizePrivate, privateChanged, publicChanged, splitProfile } from './trainerPrivate';

const goals = { month: '2026-12', revenue: 9000 };

describe('prywatna część profilu trenera', () => {
  it('dzieli profil: cele i dojazdy osobno, reszta bez nich', () => {
    const { pub, priv } = splitProfile({ name: 'Seba', monthGoals: goals, travel: { 'a|b': 15 } });
    expect(pub).toEqual({ name: 'Seba' });
    expect(priv).toEqual({ monthGoals: goals, travel: { 'a|b': 15 } });
    expect(splitProfile({ name: 'Seba' }).priv).toEqual({});
  });
  it('składa profil: wiersz prywatny wygrywa, brak wiersza zostawia stare wartości', () => {
    expect(mergeProfile({ name: 'Seba', monthGoals: { month: '2026-01', visits: 5 } }, { monthGoals: goals })).toEqual({ name: 'Seba', monthGoals: goals });
    expect(mergeProfile({ name: 'Seba', monthGoals: goals }, {})).toEqual({ name: 'Seba' });
    expect(mergeProfile({ name: 'Seba', monthGoals: goals }, null)).toEqual({ name: 'Seba', monthGoals: goals });
  });
  it('porządkuje dane z bazy', () => {
    expect(normalizePrivate({ monthGoals: { month: 'x' }, travel: { 'a|a': 5, 'a|b': -1 }, inne: 1 })).toEqual({});
    expect(normalizePrivate(null)).toEqual({});
    expect(normalizePrivate({ travel: { 'b|a': 12.4 } })).toEqual({ travel: { 'a|b': 12 } });
  });
  it('wykrywa zmianę niezależnie od kolejności pól', () => {
    expect(privateChanged({ monthGoals: { month: '2026-12', revenue: 1, visits: 2 } }, { monthGoals: { visits: 2, revenue: 1, month: '2026-12' } })).toBe(false);
    expect(privateChanged({ monthGoals: goals }, {})).toBe(true);
    expect(publicChanged({ name: 'A', monthGoals: goals }, { name: 'A' })).toBe(false);
    expect(publicChanged({ name: 'A' }, { name: 'B' })).toBe(true);
  });
  it('rozpoznaje brak tabeli', () => {
    expect(isMissingTable({ message: 'relation "public.trainer_private" does not exist', code: '42P01' })).toBe(true);
    expect(isMissingTable({ message: "Could not find the table 'public.trainer_private' in the schema cache", code: 'PGRST205' })).toBe(true);
    expect(isMissingTable({ message: 'Failed to fetch' })).toBe(false);
    expect(isMissingTable(null)).toBe(false);
  });
});
