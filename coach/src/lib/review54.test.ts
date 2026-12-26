import { describe, expect, it } from 'vitest';
import hardening from '../../supabase/hardening.sql?raw';
import { newStaffId } from './staffPerms';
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

  it('sekcja 54 w bazie: limit notatek, jest na końcu pliku', () => {
    const at = hardening.indexOf('-- 54. ');
    expect(at).toBeGreaterThan(hardening.indexOf('-- 49. '));
    const s = hardening.slice(at);
    expect(s).toMatch(/interval '1 day'\)\s*>= 50/);
  });
});
