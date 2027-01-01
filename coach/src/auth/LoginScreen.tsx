import { useEffect, useState } from 'react';
import { supabase } from '../data/supabase';
import { Screen } from './AuthGate';
import { readInviteEmail } from '../lib/onboarding';
import { authErrorText, linkErrorText, withoutLinkError } from '../lib/authText';
import { Icon } from '../components/ui';
import { MfaChallenge } from './MfaChallenge';

const REDIRECT = () => `${location.origin}/app/`;

/** Logowanie, które nie odpowie w tym czasie, kończy się komunikatem (przycisk nie „wisi” na słabej sieci). */
const AUTH_TIMEOUT_MS = 25_000;
const inTime = <T,>(p: Promise<T>): Promise<T> => Promise.race([p, new Promise<T>((_, no) => setTimeout(() => no(new Error('Request timed out')), AUTH_TIMEOUT_MS))]);

export function LoginScreen({ connecting = false }: { connecting?: boolean }) {
  // link z zaproszenia trenera (?zaproszenie=<e-mail>): wpisany adres i od razu „Nowe konto”
  const [invited] = useState(() => readInviteEmail(location.search));
  const [mode, setMode] = useState<'login' | 'signup' | 'reset'>(invited ? 'signup' : 'login');
  const [email, setEmail] = useState(invited ?? '');
  const [password, setPassword] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  // powrót z linku w wiadomości, który wygasł: powiedz to wprost zamiast pustego ekranu logowania
  const [error, setError] = useState(() => linkErrorText(location.hash, location.search) ?? '');
  const [info, setInfo] = useState('');
  useEffect(() => {
    if (linkErrorText(location.hash, location.search)) history.replaceState(history.state, '', withoutLinkError(location.pathname, location.search));
  }, []);
  // komunikat dotyczy poprzedniego ekranu, więc znika przy zmianie (np. „Nieprawidłowe hasło” nad zakładaniem konta)
  const go = (m: 'login' | 'signup' | 'reset') => {
    setMode(m);
    setError('');
    setInfo('');
  };

  const submit = async () => {
    setBusy(true);
    setError('');
    setInfo('');
    try {
      if (mode === 'login') {
        const { error: e } = await inTime(supabase.auth.signInWithPassword({ email: email.trim(), password }));
        if (e) throw e;
      } else if (mode === 'signup') {
        if (password.length < 8) throw new Error('password should be at least 8');
        const { data, error: e } = await inTime(
          supabase.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: REDIRECT(), data: { consent_health_at: new Date().toISOString(), privacy_version: '2026-10' } } }),
        );
        if (e) throw e;
        // istniejące konto: serwer nie zgłasza błędu i nie wysyła wiadomości, oddaje tylko konto bez tożsamości
        if (!data.session && data.user?.identities?.length === 0) throw new Error('User already registered');
        if (!data.session) setInfo(`Wysłaliśmy link potwierdzający na ${email.trim()}. Kliknij go, a potem zaloguj się tutaj.`);
      } else {
        const { error: e } = await inTime(supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: REDIRECT() }));
        if (e) throw e;
        setInfo('Jeśli konto istnieje, wysłaliśmy link do ustawienia nowego hasła.');
      }
    } catch (e) {
      setError(authErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title={mode === 'login' ? 'Zaloguj się' : mode === 'signup' ? 'Załóż konto' : 'Nowe hasło'}>
      {connecting && <p className="muted small">Zaloguj się kontem Fitowej, żeby połączyć je z Claude. Na następnym ekranie zobaczysz, do czego dostanie dostęp.</p>}
      {mode !== 'reset' && (
        <div className="seg">
          <button type="button" className={mode === 'login' ? 'active' : ''} aria-pressed={mode === 'login'} onClick={() => go('login')}>
            Logowanie
          </button>
          <button type="button" className={mode === 'signup' ? 'active' : ''} aria-pressed={mode === 'signup'} onClick={() => go('signup')}>
            Nowe konto
          </button>
        </div>
      )}
      {invited && mode === 'signup' && (
        <p className="auth-info auth-invite">
          Zaproszenie od trenera. Załóż konto na adres <strong>{invited}</strong>, wtedy od razu zobaczysz swój plan. Masz już konto? Stuknij „Logowanie”.
        </p>
      )}
      <form
        className="auth-form"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label className="field">
          <span>E-mail</span>
          <input id="auth-email" className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        {mode !== 'reset' && (
          <label className="field">
            <span>Hasło{mode === 'signup' ? ' (min. 8 znaków)' : ''}</span>
            <input
              id="auth-password"
              className="input"
              type="password"
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={mode === 'signup' ? 8 : undefined}
            />
          </label>
        )}
        {mode === 'signup' && (
          <label className="check consent">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} required />
            <span>
              Znam{' '}
              <a href="/polityka-prywatnosci.html" target="_blank" rel="noreferrer">
                politykę prywatności
              </a>{' '}
              i zgadzam się na przetwarzanie moich danych, w tym danych o zdrowiu (urazy, ból, samopoczucie), w celu prowadzenia treningów.
            </span>
          </label>
        )}
        {error && <p className="auth-error">{error}</p>}
        {info && <p className="auth-info">{info}</p>}
        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy || (mode === 'signup' && !consent)}>
          {busy ? 'Chwila…' : mode === 'login' ? 'Zaloguj' : mode === 'signup' ? 'Załóż konto' : 'Wyślij link'}
        </button>
      </form>
      {mode === 'login' && (
        <button type="button" className="link small" onClick={() => go('reset')}>
          Nie pamiętam hasła
        </button>
      )}
      {mode === 'reset' && (
        <button type="button" className="link small" onClick={() => go('login')}>
          <Icon name="chevL" size={14} /> Wróć do logowania
        </button>
      )}
    </Screen>
  );
}

export function NewPassword({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // konto z logowaniem dwuetapowym: baza zmieni hasło dopiero po kodzie z aplikacji
  const [needCode, setNeedCode] = useState(false);
  if (needCode) return <MfaChallenge required onDone={() => setNeedCode(false)} onSignOut={() => void supabase.auth.signOut({ scope: 'local' }).finally(() => location.replace(location.pathname))} />;
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const { error: err } = await inTime(supabase.auth.updateUser({ password }));
      if (!err) return onDone();
      if (/insufficient_aal|aal2/i.test(`${err.code ?? ''} ${err.message}`)) return setNeedCode(true);
      setError(authErrorText(err));
    } catch (e) {
      setError(authErrorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen title="Ustaw nowe hasło">
      <form
        className="auth-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label className="field">
          <span>Nowe hasło (min. 8 znaków)</span>
          <input id="auth-new-password" className="input" type="password" autoComplete="new-password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        {error && <p className="auth-error">{error}</p>}
        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy}>
          Zapisz hasło
        </button>
      </form>
    </Screen>
  );
}
