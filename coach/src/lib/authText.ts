/** Komunikaty logowania po polsku (błędy z Supabase Auth i z sieci są po angielsku). */
export function authErrorText(e: unknown): string {
  const x = (e ?? {}) as { message?: unknown; code?: unknown; status?: unknown; name?: unknown };
  const raw = typeof x.message === 'string' ? x.message : String(e);
  const m = `${typeof x.code === 'string' ? x.code : ''} ${raw}`.toLowerCase();
  if (m.includes('invalid login') || m.includes('invalid_credentials')) return 'Nieprawidłowy e-mail lub hasło.';
  if (m.includes('email not confirmed') || m.includes('email_not_confirmed')) return 'Najpierw potwierdź adres e-mail linkiem z wiadomości, którą wysłaliśmy. Sprawdź też folder ze spamem.';
  if (m.includes('already registered') || m.includes('already been registered') || m.includes('user_already_exists')) return 'Konto z tym adresem już istnieje. Zaloguj się.';
  if (m.includes('same_password') || m.includes('should be different from the old')) return 'To jest Twoje dotychczasowe hasło. Wpisz inne.';
  if (m.includes('weak_password') && !/at least|characters/.test(m)) return 'To hasło jest zbyt łatwe do odgadnięcia. Wpisz inne.';
  if (m.includes('password should be') || m.includes('at least')) return 'Hasło musi mieć co najmniej 8 znaków.';
  if (m.includes('rate limit') || m.includes('too many') || m.includes('security purposes') || x.status === 429) return 'Zbyt wiele prób. Odczekaj chwilę i spróbuj ponownie.';
  if (m.includes('invalid email') || m.includes('unable to validate email') || m.includes('email_address_invalid')) return 'Sprawdź adres e-mail.';
  if (/session_not_found|session missing|session_expired|jwt expired|invalid jwt/.test(m)) return 'Link stracił ważność. Wyślij sobie nowy: „Nie pamiętam hasła” na ekranie logowania.';
  if (/failed to fetch|load failed|networkerror|network request failed|timed? ?out|aborterror|authretryablefetcherror/.test(`${m} ${String(x.name ?? '').toLowerCase()}`) || (typeof x.status === 'number' && x.status >= 500))
    return 'Brak połączenia z serwerem. Sprawdź internet i spróbuj ponownie.';
  return `Nie udało się. Spróbuj ponownie za chwilę. (${raw.slice(0, 160)})`;
}

/** Powrót z linku w wiadomości, który wygasł albo był już użyty: Supabase dopisuje błąd do adresu strony. */
export function linkErrorText(hash: string, search: string): string | null {
  const h = new URLSearchParams(hash.replace(/^#/, ''));
  const s = new URLSearchParams(search);
  const get = (k: string) => h.get(k) ?? s.get(k);
  const code = get('error_code') ?? '';
  const desc = get('error_description') ?? '';
  if (!code && !desc) return null;
  if (/otp_expired|expired|invalid/i.test(`${code} ${desc}`))
    return 'Ten link wygasł albo był już użyty. Jeśli potwierdzasz nowe konto, spróbuj się zalogować: adres mógł się już potwierdzić. Jeśli zmieniasz hasło, stuknij „Nie pamiętam hasła” i wyślij nowy link.';
  return 'Link z wiadomości nie zadziałał. Zaloguj się albo wyślij nowy link.';
}

/** Adres bez dopisanego błędu (żeby po odświeżeniu komunikat nie wracał); zaproszenie i inne parametry zostają. */
export function withoutLinkError(path: string, search: string): string {
  const s = new URLSearchParams(search);
  for (const k of ['error', 'error_code', 'error_description', 'sb']) s.delete(k);
  const q = s.toString();
  return path + (q ? `?${q}` : '');
}
