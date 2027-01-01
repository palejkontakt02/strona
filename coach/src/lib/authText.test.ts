import { describe, expect, it } from 'vitest';
import { authErrorText, linkErrorText, withoutLinkError } from './authText';

describe('komunikaty logowania', () => {
  it('brak sieci i awaria serwera po polsku, bez angielskiego „Failed to fetch”', () => {
    for (const m of ['Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.', 'Request timed out']) expect(authErrorText(new Error(m))).toMatch(/Brak połączenia/);
    expect(authErrorText({ name: 'AuthRetryableFetchError', message: '{}', status: 503 })).toMatch(/Brak połączenia/);
  });
  it('znane odmowy', () => {
    expect(authErrorText({ code: 'invalid_credentials', message: 'Invalid login credentials' })).toBe('Nieprawidłowy e-mail lub hasło.');
    expect(authErrorText({ message: 'Email not confirmed' })).toMatch(/potwierdź adres/);
    expect(authErrorText({ code: 'same_password', message: 'New password should be different from the old password.' })).toMatch(/dotychczasowe hasło/);
    expect(authErrorText({ message: 'For security purposes, you can only request this after 30 seconds.' })).toMatch(/Zbyt wiele/);
    expect(authErrorText(new Error('password should be at least 8'))).toMatch(/co najmniej 8/);
  });
  it('wygasły link z wiadomości', () => {
    expect(linkErrorText('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired', '')).toMatch(/wygasł/);
    expect(linkErrorText('', '?error=server_error&error_code=unexpected_failure')).toMatch(/nie zadziałał/);
    expect(linkErrorText('', '?zaproszenie=a%40b.pl')).toBeNull();
    expect(withoutLinkError('/app/', '?zaproszenie=a%40b.pl&error_code=x&error=y')).toBe('/app/?zaproszenie=a%40b.pl');
  });
});
