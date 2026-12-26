import { describe, expect, it } from 'vitest';
import hardening from '../../supabase/hardening.sql?raw';
import { newStaffId } from './staffPerms';
import { mergeProfileRows, normalizeProfile, PRIVATE_PROFILE_KEYS, profileRowData } from './trainerProfile';
import { hasTrialParam, readTrialCode } from './trial';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('poprawki po przeglądzie współpracowników, tygodnia próbnego i MFA', () => {
  it('nowy współpracownik dostaje identyfikator uuid (kolumna staff.id w bazie ma typ uuid)', () => {
    expect(hardening).toMatch(/create table if not exists public\.staff \(\s*id uuid primary key/);
    const a = newStaffId();
    expect(a).toMatch(UUID);
    expect(newStaffId()).not.toBe(a);
  });

  it('identyfikator uuid powstaje także bez crypto.randomUUID (starsza przeglądarka)', () => {
    const d = Object.getOwnPropertyDescriptor(globalThis.crypto, 'randomUUID') ?? Object.getOwnPropertyDescriptor(Object.getPrototypeOf(globalThis.crypto), 'randomUUID');
    Object.defineProperty(globalThis.crypto, 'randomUUID', { value: undefined, configurable: true, writable: true });
    try {
      expect(newStaffId()).toMatch(UUID);
    } finally {
      if (d) Object.defineProperty(globalThis.crypto, 'randomUUID', d);
      else delete (globalThis.crypto as { randomUUID?: unknown }).randomUUID;
    }
  });

  it('ucięty link do tygodnia próbnego jest rozpoznany jako link próbny (ekran „Nieprawidłowy link”, nie logowanie)', () => {
    expect(readTrialCode('?proba=ABCD')).toBeNull();
    expect(hasTrialParam('?proba=ABCD')).toBe(true);
    expect(hasTrialParam('?proba=')).toBe(true);
    expect(hasTrialParam('?zaproszenie=a@b.pl')).toBe(false);
    expect(hasTrialParam('')).toBe(false);
  });

  it('profil trenera: pola prywatne wracają z wiersza private, podopieczny dostaje tylko wiersz me', () => {
    const goals = { month: '2026-12', revenue: 12000 };
    const me = { id: 'me', data: { name: 'Sebastian', phone: '600100200' } };
    const full = mergeProfileRows([me, { id: 'private', data: { monthGoals: goals, travel: { 'a|b': 20 }, name: 'nadpisanie' } }]);
    expect(full.name).toBe('Sebastian'); // z wiersza private bierzemy tylko pola prywatne
    expect(full.monthGoals).toEqual(normalizeProfile({ monthGoals: goals }).monthGoals);
    expect(full.travel).toEqual(normalizeProfile({ travel: { 'a|b': 20 } }).travel);
    const client = mergeProfileRows([me]);
    expect(client.name).toBe('Sebastian');
    expect(client.monthGoals).toBeUndefined();
    expect(client.travel).toBeUndefined();
    expect(mergeProfileRows(null)).toEqual({});
    // baza sprzed sekcji 54: wszystko w jednym wierszu
    expect(mergeProfileRows([{ id: 'me', data: { name: 'S', monthGoals: goals } }]).monthGoals).toEqual(full.monthGoals);
  });

  it('zapis profilu: puste pole prywatne idzie jako null (baza je usuwa), reszta bez zmian', () => {
    const row = profileRowData({ name: 'Sebastian' });
    expect(row.name).toBe('Sebastian');
    for (const k of PRIVATE_PROFILE_KEYS) expect(row[k]).toBeNull();
    const withTravel = profileRowData({ name: 'S', travel: { 'a|b': 15 } });
    expect(withTravel.travel).toEqual({ 'a|b': 15 });
    expect(normalizeProfile(row)).toEqual({ name: 'Sebastian' }); // null nie psuje odczytu
  });

  it('sekcja 54 w bazie: prywatny wiersz profilu, limit notatek, jest na końcu pliku', () => {
    const at = hardening.indexOf('-- 54. ');
    expect(at).toBeGreaterThan(hardening.indexOf('-- 49. '));
    const s = hardening.slice(at);
    expect(s).toContain("check (id in ('me', 'private'))");
    expect(s).toContain("create policy read_all on public.trainer_profile for select to authenticated using (id = 'me')");
    for (const k of PRIVATE_PROFILE_KEYS) expect(s).toContain(`'${k}'`);
    expect(s).toMatch(/interval '1 day'\)\s*>= 50/);
    // powtórne uruchomienie: bez „create policy” / „create trigger” bez wcześniejszego drop
    expect(s).toContain('drop policy if exists read_all on public.trainer_profile');
    expect(s).toContain('drop trigger if exists trainer_profile_split on public.trainer_profile');
  });
});
