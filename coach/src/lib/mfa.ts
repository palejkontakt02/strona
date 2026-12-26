/**
 * Logowanie dwuetapowe (Supabase Auth MFA, TOTP: Google Authenticator, Authy, 1Password…).
 * Czysta logika dla ekranów: kiedy prosić o kod, jak sprawdzić wpisany kod, jak pokazać sekret do przepisania.
 * Prawdziwe zabezpieczenie jest w bazie: is_trainer() wymaga poziomu aal2, gdy trener ma potwierdzony czynnik (sekcja 49).
 */

export type Aal = 'aal1' | 'aal2';
export interface AalInfo {
  /** Supabase podaje tu też inne ciągi (przyszłe poziomy) — porównujemy tylko z 'aal2'. */
  currentLevel: Aal | (string & {}) | null;
  nextLevel: Aal | (string & {}) | null;
}

/** Konto ma potwierdzony czynnik, a ta sesja jeszcze nie podała kodu — trzeba zapytać o kod. */
export const needsMfaCode = (a: AalInfo | null | undefined): boolean => !!a && a.nextLevel === 'aal2' && a.currentLevel !== 'aal2';

/** Kod z aplikacji: 6 cyfr (spacje i myślniki z kopiowania pomijamy). */
export const cleanTotp = (raw: string) => raw.replace(/[\s-]/g, '');
export const isTotpCode = (raw: string) => /^\d{6}$/.test(cleanTotp(raw));

/** Kod zapasowy (jednorazowy, z Ustawień): pokazujemy go w grupach po 4 znaki, do sprawdzenia idzie bez spacji i myślników. */
export const cleanRecoveryCode = (raw: string) => raw.replace(/[\s-]/g, '');
export const isRecoveryCode = (raw: string) => /^[A-Za-z0-9]{8,64}$/.test(cleanRecoveryCode(raw));

/**
 * Co pokazać na ekranie drugiego kroku:
 * - 'totp': konto ma potwierdzony kod z aplikacji, pytamy o 6 cyfr (kod zapasowy jako wyjście awaryjne),
 * - 'recovery': baza wymaga drugiego kroku, ale kodu z aplikacji już nie ma (został sam zestaw kodów zapasowych),
 * - 'skip': nic nie wymaga kodu, wpuszczamy dalej.
 * `required` = baza (account_role) odmówiła wejścia bez drugiego kroku. Wtedy NIE wolno przejść dalej bez kodu,
 * bo ekran wracałby w kółko: baza odsyła do kodu, a aplikacja z powrotem do bazy.
 */
export function mfaStep(hasTotp: boolean, required: boolean): 'totp' | 'recovery' | 'skip' {
  if (hasTotp) return 'totp';
  return required ? 'recovery' : 'skip';
}

/** Sekret do przepisania ręcznie: grupy po 4 znaki. */
export const groupSecret = (secret: string) => secret.replace(/\s/g, '').replace(/(.{4})(?=.)/g, '$1 ');

/** Adres otpauth:// (gdy biblioteka nie poda gotowego). */
export function otpauthUri(issuer: string, account: string, secret: string): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${encodeURIComponent(secret.replace(/\s/g, ''))}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

/** Komunikat po polsku dla błędu weryfikacji kodu. */
export function mfaError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('invalid') || m.includes('expired') || m.includes('code')) return 'Kod się nie zgadza. Wpisz aktualny kod z aplikacji (zmienia się co 30 sekund).';
  if (m.includes('rate') || m.includes('too many')) return 'Zbyt wiele prób. Odczekaj chwilę.';
  if (m.includes('aal2') || m.includes('assurance')) return 'Najpierw podaj kod z aplikacji, potem spróbuj ponownie.';
  if (m.includes('mfa') && m.includes('disabled')) return 'Logowanie dwuetapowe nie jest włączone w projekcie Supabase (Authentication, Multi-Factor).';
  return message;
}

/** Krótka instrukcja (Ustawienia → Bezpieczeństwo). */
export const MFA_STEPS: readonly string[] = [
  'Zainstaluj aplikację z kodami: Google Authenticator, Microsoft Authenticator, Authy albo 1Password.',
  'Zeskanuj kod QR w aplikacji albo przepisz klucz ręcznie.',
  'Wpisz 6 cyfr z aplikacji, żeby potwierdzić.',
  'Od teraz po zalogowaniu hasłem aplikacja poprosi o kod. Bez kodu panel trenera się nie otworzy, także przez API.',
];

/** Co zrobić, gdy telefon zginie. */
export const MFA_RECOVERY =
  'Zapisz klucz w bezpiecznym miejscu (np. menedżer haseł) albo dodaj go w dwóch aplikacjach. Jeśli masz kody zapasowe, na ekranie kodu wybierz „Użyj kodu zapasowego”. Gdy stracisz telefon i nie masz kodów: Supabase, Authentication, Users, Twoje konto, usuń czynnik MFA. Potem zaloguj się hasłem i włącz kod od nowa.';

/** Demo (bez chmury): ten kod „przechodzi”, każdy inny nie. */
export const DEMO_TOTP = '123456';
/** Przykładowy sekret do zrzutów w trybie demo (nie jest nigdzie używany). */
export const DEMO_SECRET = 'JBSWY3DPEHPK3PXP';
