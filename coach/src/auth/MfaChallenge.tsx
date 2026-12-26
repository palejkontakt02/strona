import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../data/supabase';
import { cleanRecoveryCode, cleanTotp, isRecoveryCode, isTotpCode, mfaError, mfaStep } from '../lib/mfa';
import { Screen } from './AuthGate';

/**
 * Drugi krok logowania: konto ma włączony kod z aplikacji (TOTP), a ta sesja zalogowała się tylko hasłem.
 * Po poprawnym kodzie sesja ma poziom aal2: dopiero wtedy baza otwiera dane trenera (is_trainer, sekcja 49).
 * `required`: o kod poprosiła baza (account_role), a nie tylko pamięć tej przeglądarki. Wtedy bez kodu nie
 * przechodzimy dalej (inaczej baza i aplikacja odsyłałyby do siebie w kółko), zostaje kod zapasowy albo wylogowanie.
 */
export function MfaChallenge({ onDone, onSignOut, required = false }: { onDone: () => void; onSignOut: () => void; required?: boolean }) {
  const [factorId, setFactorId] = useState<string | null>(null);
  const [mode, setMode] = useState<'loading' | 'totp' | 'recovery' | 'failed'>('loading');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setMode('loading');
    setError('');
    void supabase.auth.mfa
      .listFactors()
      .then(({ data, error: e }) => {
        if (e) {
          setError(mfaError(e.message));
          return setMode('failed');
        }
        const f = data?.totp?.find((x) => x.status === 'verified');
        const step = mfaStep(!!f, required);
        if (step === 'skip') return onDone(); // brak potwierdzonego czynnika i baza o nic nie pyta
        setFactorId(f?.id ?? null);
        setMode(step);
      })
      .catch(() => {
        setError('Brak połączenia. Sprawdź internet i spróbuj ponownie.');
        setMode('failed');
      });
  }, [onDone, required]);
  useEffect(load, [load]);

  const verify = async () => {
    setError('');
    if (mode === 'recovery') {
      if (!isRecoveryCode(code)) return setError('Wpisz cały kod zapasowy.');
      setBusy(true);
      try {
        const { error: e } = await supabase.auth.mfa.recoveryCodes.verify({ code: cleanRecoveryCode(code) });
        if (e) return setError(/invalid|expired|not.?found|used/i.test(e.message) ? 'Ten kod zapasowy nie pasuje albo był już użyty.' : mfaError(e.message));
      } catch {
        return setError('Kody zapasowe nie są włączone w tym projekcie. Wpisz kod z aplikacji albo usuń czynnik MFA w Supabase.');
      } finally {
        setBusy(false);
      }
      return onDone();
    }
    if (!factorId || !isTotpCode(code)) return setError('Wpisz 6 cyfr z aplikacji.');
    setBusy(true);
    const { error: e } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: cleanTotp(code) });
    setBusy(false);
    if (e) return setError(mfaError(e.message));
    onDone();
  };

  const swap = (m: 'totp' | 'recovery') => {
    setMode(m);
    setCode('');
    setError('');
  };
  const recovery = mode === 'recovery';

  return (
    <Screen title={recovery ? 'Kod zapasowy' : 'Kod z aplikacji'}>
      {mode === 'failed' ? (
        <>
          <p className="auth-error">{error || 'Nie udało się sprawdzić ustawień logowania.'}</p>
          <button type="button" className="btn btn-primary btn-lg btn-block" onClick={load}>
            Spróbuj ponownie
          </button>
        </>
      ) : (
        <>
          <p className="muted">
            {recovery
              ? factorId
                ? 'Wpisz jeden z kodów zapasowych zapisanych przy włączaniu logowania dwuetapowego. Każdy działa tylko raz.'
                : 'To konto wymaga drugiego kroku logowania, a kod z aplikacji nie jest już ustawiony. Wpisz jeden z kodów zapasowych.'
              : 'Na tym koncie jest włączone logowanie dwuetapowe. Otwórz aplikację z kodami (np. Google Authenticator) i wpisz 6 cyfr dla Fitowej.'}
          </p>
          <form
            className="auth-form"
            onSubmit={(e) => {
              e.preventDefault();
              void verify();
            }}
          >
            <label className="field">
              <span>{recovery ? 'Kod zapasowy' : 'Kod'}</span>
              {recovery ? (
                <input id="mfa-code" key="rec" className="input mfa-code" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={80} value={code} onChange={(e) => setCode(e.target.value)} autoFocus required />
              ) : (
                <input id="mfa-code" key="totp" className="input mfa-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]*" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} autoFocus required />
              )}
            </label>
            {error && <p className="auth-error">{error}</p>}
            <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy || mode === 'loading'}>
              {busy ? 'Sprawdzam…' : 'Potwierdź'}
            </button>
          </form>
          {recovery
            ? factorId && (
                <button type="button" className="link small" onClick={() => swap('totp')}>
                  Wróć do kodu z aplikacji
                </button>
              )
            : mode === 'totp' && (
                <button type="button" className="link small" onClick={() => swap('recovery')}>
                  Użyj kodu zapasowego
                </button>
              )}
          <p className="muted small">Nie masz telefonu ani kodów zapasowych? Usuń czynnik MFA w Supabase (Authentication, Users, Twoje konto), zaloguj się hasłem i włącz kod od nowa.</p>
        </>
      )}
      <button type="button" className="link small" onClick={onSignOut}>
        Wyloguj
      </button>
    </Screen>
  );
}
