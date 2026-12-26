import { describe, expect, it } from 'vitest';
import hardening from '../../supabase/hardening.sql?raw';
import { cleanRecoveryCode, cleanTotp, isRecoveryCode, isTotpCode, mfaStep, needsMfaCode } from './mfa';

describe('logowanie dwuetapowe', () => {
  it('kod z aplikacji: 6 cyfr, spacje i myślniki pomijane', () => {
    expect(isTotpCode('123 456')).toBe(true);
    expect(cleanTotp('123-456')).toBe('123456');
    expect(isTotpCode('12345')).toBe(false);
    expect(isTotpCode('12345a')).toBe(false);
  });

  it('kod zapasowy: wpisany w grupach po 4 znaki idzie do sprawdzenia bez myślników', () => {
    expect(cleanRecoveryCode('k4m9-x7qp 2ab8-ht3z')).toBe('k4m9x7qp2ab8ht3z');
    expect(isRecoveryCode('k4m9-x7qp-2ab8-ht3z')).toBe(true);
    expect(isRecoveryCode('')).toBe(false);
    expect(isRecoveryCode('abc')).toBe(false);
    expect(isRecoveryCode('k4m9 x7qp!')).toBe(false);
  });

  it('kiedy pytać o kod', () => {
    expect(needsMfaCode({ currentLevel: 'aal1', nextLevel: 'aal2' })).toBe(true);
    expect(needsMfaCode({ currentLevel: 'aal2', nextLevel: 'aal2' })).toBe(false);
    expect(needsMfaCode({ currentLevel: 'aal1', nextLevel: 'aal1' })).toBe(false);
    expect(needsMfaCode(null)).toBe(false);
  });

  it('ekran kodu nie przepuszcza dalej, gdy o kod poprosiła baza (bez pętli baza ↔ aplikacja)', () => {
    expect(mfaStep(true, false)).toBe('totp');
    expect(mfaStep(true, true)).toBe('totp');
    expect(mfaStep(false, false)).toBe('skip'); // nic nie wymaga kodu: jak dotąd, wchodzimy
    expect(mfaStep(false, true)).toBe('recovery'); // baza wymaga, kodu z aplikacji nie ma: kod zapasowy albo wylogowanie
  });

  it('baza (sekcja 54): same kody zapasowe nie wymuszają drugiego kroku', () => {
    const s54 = hardening.slice(hardening.indexOf('-- 54. '));
    expect(s54).toContain('create or replace function public.mfa_ok()');
    expect(s54).toMatch(/factor_type::text in \('totp', 'webauthn', 'phone'\)/);
  });
});
