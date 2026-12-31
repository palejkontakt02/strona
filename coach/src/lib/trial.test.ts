import { describe, expect, it } from 'vitest';
import hardening from '../../supabase/hardening.sql?raw';
import type { LibraryExercise } from '../domain';
import type { TrialMessage } from './trial';
import {
  cleanTrialWorkout,
  daysLeftLabel,
  defaultTrialWorkout,
  formatTrialCode,
  isTrialCode,
  newTrialCode,
  normalizeTrialCode,
  readTrialCode,
  safeVideo,
  trialDaysLeft,
  trialExpiry,
  trialLink,
  trialState,
  withTrialMessage,
} from './trial';
import { cleanTotp, groupSecret, isTotpCode, mfaError, needsMfaCode, otpauthUri } from './mfa';

describe('kod tygodnia próbnego', () => {
  it('16 znaków z alfabetu bez I, L, O, U, w grupach po 4', () => {
    const c = newTrialCode((n) => new Uint8Array(n).map((_, i) => i * 37));
    expect(c).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}$/);
    expect(isTrialCode(c)).toBe(true);
    expect(newTrialCode()).not.toBe(newTrialCode());
  });
  it('wpisany ręcznie: małe litery, spacje, O i I/L poprawiane', () => {
    expect(normalizeTrialCode('ab1o-il23 xyzw-0000')).toBe('AB101123XYZW0000');
    expect(isTrialCode('ab1o-il23 xyzw-0000')).toBe(true);
    expect(isTrialCode('ABCD')).toBe(false);
    expect(isTrialCode('ABCD-EFGH-JKMN-PQRU')).toBe(false); // U nie ma w alfabecie
    expect(formatTrialCode('ab1oil23xyzw0000')).toBe('AB10-1123-XYZW-0000');
  });
  it('link i odczyt z adresu', () => {
    const l = trialLink('https://sebastianpalej.pl', 'ab1oil23xyzw0000');
    expect(l).toBe('https://sebastianpalej.pl/app/?proba=AB10-1123-XYZW-0000');
    expect(readTrialCode(new URL(l).search)).toBe('AB101123XYZW0000');
    expect(readTrialCode('?proba=zly')).toBeNull();
    expect(readTrialCode('')).toBeNull();
  });
  it('to samo poprawianie kodu co w bazie (trial_code_hash)', () => {
    expect(hardening).toContain("translate(regexp_replace(upper(coalesce(p_code, '')), '[\\s-]', '', 'g'), 'OIL', '011')");
    expect(hardening).toContain("'^[0-9A-HJKMNP-TV-Z]{16}$'");
  });
});

describe('termin', () => {
  const start = new Date('2026-12-20T10:00:00Z');
  const exp = trialExpiry(start);
  it('7 dni od utworzenia', () => {
    expect(exp).toBe('2026-12-27T10:00:00.000Z');
    expect(trialDaysLeft(exp, start)).toBe(7);
    expect(trialDaysLeft(exp, new Date('2026-12-22T11:00:00Z'))).toBe(5);
    expect(trialDaysLeft(exp, new Date('2026-12-27T09:00:00Z'))).toBe(1);
    expect(trialDaysLeft(exp, new Date('2026-12-27T10:00:00Z'))).toBe(0);
  });
  it('stan: aktywny, wygasł, zamknięty', () => {
    expect(trialState({ expiresAt: exp }, start)).toBe('active');
    expect(trialState({ expiresAt: exp }, new Date('2026-12-28T00:00:00Z'))).toBe('expired');
    expect(trialState({ expiresAt: exp, closedAt: '2026-12-21' }, start)).toBe('closed');
  });
  it('licznik po polsku', () => {
    expect(daysLeftLabel(5)).toBe('Zostało 5 dni');
    expect(daysLeftLabel(2)).toBe('Zostały 2 dni');
    expect(daysLeftLabel(4)).toBe('Zostały 4 dni');
    expect(daysLeftLabel(7)).toBe('Zostało 7 dni');
    expect(daysLeftLabel(12)).toBe('Zostało 12 dni');
    expect(daysLeftLabel(22)).toBe('Zostały 22 dni');
    expect(daysLeftLabel(1)).toBe('Ostatni dzień');
    expect(daysLeftLabel(0)).toBe('Tydzień próbny minął');
  });
});

describe('trening próbny', () => {
  const lib = [
    { id: '1', name: 'Przysiad goblet', cat: 'Dół ciała', video: 'https://youtu.be/a' },
    { id: '2', name: 'Wiosłowanie hantlem', cat: 'Góra ciała', video: 'javascript:alert(1)' },
    { id: '3', name: 'Pompki', cat: 'Góra ciała' },
    { id: '4', name: 'Deska', cat: 'Core', cues: 'Brzuch napięty' },
  ] as LibraryExercise[];
  it('z biblioteki: tylko filmy https', () => {
    const w = defaultTrialWorkout(lib);
    expect(w.exercises.map((e) => e.name)).toEqual(['Przysiad goblet', 'Wiosłowanie hantlem', 'Pompki', 'Deska']);
    expect(w.exercises[0].video).toBe('https://youtu.be/a');
    expect(w.exercises[1].video).toBeUndefined();
    expect(w.exercises[3]).toMatchObject({ dose: '3 × 30 s', cues: 'Brzuch napięty' });
  });
  it('pusta biblioteka: pusty trening, który trener uzupełni', () => {
    expect(defaultTrialWorkout([]).exercises).toEqual([]);
  });
  it('czyszczenie: limity, filmy, puste nazwy', () => {
    const w = cleanTrialWorkout({ name: ' ', exercises: [...Array(20)].map((_, i) => ({ name: i === 0 ? ' ' : `Ćw ${i}`, dose: '3 × 10', video: i === 1 ? 'http://x' : undefined })) });
    expect(w.name).toBe('Trening próbny');
    expect(w.exercises).toHaveLength(12);
    expect(w.exercises[0]).toEqual({ name: 'Ćw 1', dose: '3 × 10', video: undefined, cues: undefined });
    expect(safeVideo('https://x.pl/a b')).toBeUndefined();
    expect(safeVideo(' https://x.pl/film ')).toBe('https://x.pl/film');
  });
  it('rozmowa: najwyżej 100 ostatnich, bez dubli', () => {
    let list: TrialMessage[] = [...Array(100)].map((_, i) => ({ id: `${i}`, at: '', from: 'guest' as const, text: 'x' }));
    list = withTrialMessage(list, { id: 'n', at: '', from: 'trainer', text: 'y' });
    expect(list).toHaveLength(100);
    expect(list[0].id).toBe('1');
    expect(withTrialMessage(list, { id: 'n', at: '', from: 'trainer', text: 'z' }).filter((m) => m.id === 'n')).toHaveLength(1);
  });
});

describe('MFA', () => {
  it('kiedy prosić o kod', () => {
    expect(needsMfaCode({ currentLevel: 'aal1', nextLevel: 'aal2' })).toBe(true);
    expect(needsMfaCode({ currentLevel: 'aal2', nextLevel: 'aal2' })).toBe(false);
    expect(needsMfaCode({ currentLevel: 'aal1', nextLevel: 'aal1' })).toBe(false);
    expect(needsMfaCode(null)).toBe(false);
  });
  it('kod z aplikacji', () => {
    expect(isTotpCode('123 456')).toBe(true);
    expect(isTotpCode('12345')).toBe(false);
    expect(isTotpCode('12a456')).toBe(false);
    expect(cleanTotp('123-456')).toBe('123456');
  });
  it('sekret i adres otpauth', () => {
    expect(groupSecret('JBSWY3DPEHPK3PXP')).toBe('JBSW Y3DP EHPK 3PXP');
    expect(otpauthUri('Fitowa', 'trener@x.pl', 'JBSW Y3DP')).toBe('otpauth://totp/Fitowa%3Atrener%40x.pl?secret=JBSWY3DP&issuer=Fitowa&algorithm=SHA1&digits=6&period=30');
  });
  it('błędy po polsku', () => {
    expect(mfaError('Invalid TOTP code entered')).toMatch(/Kod się nie zgadza/);
    expect(mfaError('Too many requests')).toMatch(/Odczekaj/);
  });
});
