import { useEffect, useState } from 'react';
import { supabase } from '../data/supabase';
import { cleanTotp, isTotpCode, mfaError } from '../lib/mfa';
import { Screen } from './AuthGate';

/**
 * Drugi krok logowania: konto ma włączony kod z aplikacji (TOTP), a ta sesja zalogowała się tylko hasłem.
 * Po poprawnym kodzie sesja ma poziom aal2 — dopiero wtedy baza otwiera dane trenera (is_trainer, sekcja 49).
 */
export function MfaChallenge({ onDone, onSignOut }: { onDone: () => void; onSignOut: () => void }) {
  const [factorId, setFactorId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    void supabase.auth.mfa.listFactors().then(({ data, error: e }) => {
      if (e) return setError(mfaError(e.message));
      const f = data?.totp?.find((x) => x.status === 'verified');
      if (f) setFactorId(f.id);
      else onDone(); // brak potwierdzonego czynnika — nie ma o co pytać
    });
  }, [onDone]);

  const verify = async () => {
    if (!factorId || !isTotpCode(code)) return setError('Wpisz 6 cyfr z aplikacji.');
    setBusy(true);
    setError('');
    const { error: e } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: cleanTotp(code) });
    setBusy(false);
    if (e) return setError(mfaError(e.message));
    onDone();
  };

  return (
    <Screen title="Kod z aplikacji">
      <p className="muted">Na tym koncie jest włączone logowanie dwuetapowe. Otwórz aplikację z kodami (np. Google Authenticator) i wpisz 6 cyfr dla Fitowej.</p>
      <form
        className="auth-form"
        onSubmit={(e) => {
          e.preventDefault();
          void verify();
        }}
      >
        <label className="field">
          <span>Kod</span>
          <input
            id="mfa-code"
            className="input mfa-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 ]*"
            maxLength={7}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            autoFocus
            required
          />
        </label>
        {error && <p className="auth-error">{error}</p>}
        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy || !factorId}>
          {busy ? 'Sprawdzam…' : 'Potwierdź'}
        </button>
      </form>
      <p className="muted small">Nie masz dostępu do telefonu? Usuń czynnik MFA w Supabase (Authentication, Users, Twoje konto), zaloguj się hasłem i włącz kod od nowa.</p>
      <button type="button" className="link small" onClick={onSignOut}>
        Wyloguj
      </button>
    </Screen>
  );
}
