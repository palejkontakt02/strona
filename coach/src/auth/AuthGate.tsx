import { clearOfflineFilms } from '../data/offlineFilms';
import type { Session } from '@supabase/supabase-js';
import { ReferLanding } from './ReferLanding';
import { refFromSearch } from '../lib/referral';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ClientEntry } from './ClientEntry';
import { cloudMode, SUPABASE_URL } from '../data/config';
import { createLocalRepository } from '../data/localRepository';
import { createEmpty } from '../data/seed';
import { StoreProvider } from '../data/store';
import { supabase } from '../data/supabase';
import { createSupabaseRepository } from '../data/supabaseRepository';
import type { Db } from '../data/db';
import { LoginScreen, NewPassword } from './LoginScreen';
import { lazyChunk } from '../lib/lazyChunk';
import { readTrialCode, hasTrialParam } from '../lib/trial';
import { needsMfaCode } from '../lib/mfa';
import { MfaChallenge } from './MfaChallenge';
import { TrialGuest, TrialInvalid } from './TrialGuest';
import { HallScreen, isHallUrl } from '../views/HallScreen';
import { AccessProvider } from '../data/access';
import { createStaffCloudRepository, createStaffDemoRepository, fetchStaffSnapshot, type StaffSnapshot } from '../data/staffRepository';
import { DEMO_AS_KEY, localAccess, localStaffMember } from '../data/staff';

// panel trenera w osobnej paczce: podopieczny go nie pobiera (szybszy start na telefonie)
const App = lazy(() => lazyChunk(() => import('../App')).then((m) => ({ default: m.App })));
const Loading = () => <BootSkeleton />;
import { isShowcase } from '../lib/showcaseBoot';
import { ShowcaseBar } from '../components/Showcase';
import { Icon } from '../components/ui';
import { AppMark, BootSkeleton, Splash } from '../components/BootSkeleton';
import { OAuthConsent, pendingAuthorizationId } from './OAuthConsent';
import { clearSnapshots } from '../data/snapshot';
import { disablePush } from '../data/push';

/** Punkt wejścia: lokalnie (podgląd) bez logowania, na stronie — logowanie przez Supabase. */
export function Root() {
  // tydzień próbny: link z kodem (?proba=…) — gość bez konta, przed logowaniem (lib/trial.ts, sekcja 49)
  const trial = useMemo(() => readTrialCode(location.search), []);
  if (trial) return <TrialGuest code={trial} />;
  // ucięty albo przekręcony link: gość nie ma konta, więc ekran logowania nic by mu nie powiedział
  if (hasTrialParam(location.search)) return <TrialInvalid />;
  // link polecający od podopiecznego (?od=KOD): formularz kontaktu dla znajomego, bez konta
  const ref = refFromSearch(location.search);
  if (ref) return <ReferLanding code={ref} cloud={cloudMode()} />;
  // ekran sali (telewizor na zajęciach grupowych): bez logowania, łączy się kodem z telefonu trenera (sekcja 63)
  if (isHallUrl(location.search)) return <HallScreen />;
  return (
    <>
      {isShowcase() && <ShowcaseBar />}
      <RootApp />
    </>
  );
}

/** Demo: podgląd panelu oczami współpracownika (Ustawienia → Współpracownicy → „Podejrzyj panel”), także ?jako=<id>. */
function demoStaffId(): string | null {
  try {
    return new URLSearchParams(location.search).get('jako') || localStorage.getItem(DEMO_AS_KEY);
  } catch {
    return null;
  }
}

function RootApp() {
  const local = useMemo(() => (cloudMode() ? null : createLocalRepository()), []);
  const asStaff = useMemo(() => (local ? demoStaffId() : null), [local]);
  const staffMember = asStaff ? localStaffMember(asStaff) : null;
  const staffRepo = useMemo(() => (local && staffMember ? createStaffDemoRepository(local, staffMember.id) : null), [local, staffMember?.id]);
  // podgląd lokalny konta podopiecznego (zgody, tryb „współpraca zakończona”): ?athlete=<id klienta>
  const athlete = useMemo(() => (local ? new URLSearchParams(location.search).get('athlete') : null), [local]);
  if (local && athlete)
    return (
      <StoreProvider repo={local}>
        <ClientEntry clientId={athlete} onExit={() => location.assign(location.pathname)} />
      </StoreProvider>
    );
  if (local && staffMember && staffRepo) {
    const exit = () => {
      try {
        localStorage.removeItem(DEMO_AS_KEY);
      } catch {
        // brak localStorage
      }
      location.assign(location.pathname);
    };
    return (
      <AccessProvider value={{ kind: 'staff', me: staffMember, access: localAccess(), demo: true, onExit: exit }}>
        <StoreProvider repo={staffRepo} signOut={exit}>
          <Suspense fallback={<Loading />}>
            <App />
          </Suspense>
        </StoreProvider>
      </AccessProvider>
    );
  }
  if (local)
    return (
      <StoreProvider repo={local}>
        <Suspense fallback={<Loading />}>
            <App />
          </Suspense>
      </StoreProvider>
    );
  return <CloudGate />;
}

/** Sesja zapisana w przeglądarce (bez sieci i bez odświeżania tokenu). */
function storedSession(): Session | null {
  try {
    const raw = localStorage.getItem(`sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`);
    const s = raw ? (JSON.parse(raw) as Session) : null;
    return s?.user?.id && s.refresh_token ? s : null;
  } catch {
    return null;
  }
}

function CloudGate() {
  // sesja zapisana na urządzeniu od razu (bez czekania na sprawdzenie w sieci): z wygasłym tokenem i bez zasięgu
  // biblioteka ponawia odświeżenie ok. 30 s i dopiero wtedy odpowiada — przez ten czas stałby ekran „Wczytywanie…”
  const [session, setSession] = useState<Session | null | undefined>(() => storedSession() ?? undefined);
  const [recovery, setRecovery] = useState(false);
  const [oauthId, setOauthId] = useState(pendingAuthorizationId);

  useEffect(() => {
    // bez internetu wygasły token się nie odświeży i biblioteka oddaje „brak sesji” — wtedy zostaje sesja zapisana
    // na urządzeniu (start z ostatnich danych zamiast ekranu logowania na siłowni bez zasięgu)
    void supabase.auth
      .getSession()
      // brak sesji z biblioteki przy nieudanym odświeżeniu (sieć, awaria logowania) to nie wylogowanie:
      // sesję unieważnioną naprawdę biblioteka sama usuwa z urządzenia — wtedy storedSession() jest puste
      .then(({ data }) => setSession(data.session ?? storedSession()))
      .catch(() => setSession(storedSession()));
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true);
      setSession(s ?? (event !== 'SIGNED_OUT' ? storedSession() : null));
    });
    return () => data.subscription.unsubscribe();
  }, []);

  if (session === undefined) return <Splash />;
  if (recovery) return <NewPassword onDone={() => setRecovery(false)} />;
  if (!session) return <LoginScreen connecting={!!oauthId} />;
  if (oauthId) return <OAuthConsent authorizationId={oauthId} onDone={() => setOauthId(null)} />;
  return <MfaGate key={session.user.id} email={session.user.email ?? ''} />;
}

/**
 * Logowanie dwuetapowe: konto z potwierdzonym kodem z aplikacji, a sesja tylko z hasłem (aal1) → najpierw kod.
 * Bez sieci (sesja z urządzenia) sprawdzenie się nie uda — wtedy dalej jak dotąd, a baza i tak nie odda danych bez aal2.
 */
function MfaGate({ email }: { email: string }) {
  const [state, setState] = useState<'check' | 'code' | 'ok'>('check');
  useEffect(() => {
    let live = true;
    void supabase.auth.mfa
      .getAuthenticatorAssuranceLevel()
      .then(({ data, error }) => live && setState(!error && needsMfaCode(data) ? 'code' : 'ok'))
      .catch(() => live && setState('ok'));
    return () => {
      live = false;
    };
  }, []);
  const done = useCallback(() => setState('ok'), []);
  // o kod poprosiła baza (account_role): ekran kodu nie może wtedy sam przepuścić dalej (pętla baza ↔ aplikacja)
  const [required, setRequired] = useState(false);
  const needCode = useCallback(() => {
    setRequired(true);
    setState('code');
  }, []);
  if (state === 'check') return <Splash />;
  if (state === 'code') return <MfaChallenge onDone={done} onSignOut={signOut} required={required} />;
  return <RoleGate email={email} onNeedCode={needCode} />;
}

type Role = { kind: 'loading' } | { kind: 'trainer' } | { kind: 'staff' } | { kind: 'staffPaused' } | { kind: 'client'; clientId: string } | { kind: 'unclaimed' } | { kind: 'nolink' } | { kind: 'error'; message: string };

const signOut = async () => {
  // powiadomienia tego konta przestają przychodzić na to urządzenie (najwyżej 3 s — bez sieci nie czekamy)
  await Promise.race([disablePush().catch(() => undefined), new Promise((ok) => setTimeout(ok, 3000))]);
  // dane z urządzenia (kopia do pracy offline, zapamiętana rola) nie zostają po wylogowaniu
  await clearSnapshots();
  await clearOfflineFilms();
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith('fitowa-role:') || k.startsWith('fitowa-fresh-at:') || k === 'fitowa-imie') localStorage.removeItem(k);
  } catch {
    // bez localStorage
  }
  // bez sieci biblioteka potrafi nie wylogować (wygasły token) — sesję z urządzenia usuwamy sami
  await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
  try {
    localStorage.removeItem(`sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`);
  } catch {
    // bez localStorage
  }
  // czysty start (bez danych poprzedniego konta w pamięci karty)
  location.replace(location.pathname);
};

/** Czytelny opis błędu (błędy Supabase to zwykłe obiekty, nie Error). */
export function errorText(e: unknown): string {
  if (e && typeof e === 'object') {
    const o = e as { message?: string; code?: string; details?: string; hint?: string };
    return [o.code, o.message, o.details, o.hint].filter(Boolean).join(' · ') || JSON.stringify(e);
  }
  return String(e);
}

/** Pusta baza trenera przy pierwszym uruchomieniu: biblioteka ćwiczeń i jedno miejsce. */
// tylko gdy w bazie nie ma NIC (replaceAll czyści tabele) — inaczej istniejące plany, treningi i wizyty by zniknęły
const seedEmpty = (db: Db) => (Object.values(db).some((v) => Array.isArray(v) && v.length > 0) ? null : createEmpty());

function RoleGate({ email, onNeedCode }: { email: string; onNeedCode: () => void }) {
  // rola zapamiętana na tym urządzeniu — bez internetu aplikacja startuje z ostatnimi danymi zamiast ekranu błędu
  const roleKey = `fitowa-role:${email}`;
  const rememberRole = (r: Role) => {
    try {
      if (r.kind === 'trainer' || r.kind === 'client' || r.kind === 'staff') localStorage.setItem(roleKey, JSON.stringify(r));
    } catch {
      // bez localStorage
    }
    setRole(r);
  };
  const remembered = (): Role | null => {
    try {
      const r = JSON.parse(localStorage.getItem(roleKey) ?? 'null') as Role | null;
      return r && (r.kind === 'trainer' || r.kind === 'client' || r.kind === 'staff') ? r : null;
    } catch {
      return null;
    }
  };
  // start od zapamiętanej roli (bez czekania na sieć); sprawdzenie w chmurze idzie w tle i poprawia, gdy coś się zmieniło
  const [role, setRole] = useState<Role>(() => remembered() ?? { kind: 'loading' });
  const resolve = useCallback(async () => {
    const known = remembered();
    const same = (a: Role, b: Role | null) => !!b && a.kind === b.kind && (a.kind !== 'client' || (b.kind === 'client' && a.clientId === b.clientId));
    const remember = (r: Role) => (same(r, known) ? undefined : rememberRole(r));
    if (!known) setRole({ kind: 'loading' });
    try {
      // sekcja 49: jedna funkcja zna wszystkie role (trener, współpracownik, podopieczny). Współpracownik NIE jest
      // trenerem i nie może trafić do panelu podopiecznego — dlatego jego rolę sprawdzamy przed listą podopiecznych.
      const ar = await supabase.rpc('account_role');
      if (!ar.error) {
        const k = ar.data as string;
        if (k === 'trainer') return remember({ kind: 'trainer' });
        if (k === 'trainer_mfa' || k === 'staff_mfa') return onNeedCode();
        if (k === 'staff') return remember({ kind: 'staff' });
        if (k === 'staff_paused') {
          try {
            localStorage.removeItem(roleKey);
          } catch {
            // bez localStorage
          }
          return setRole({ kind: 'staffPaused' });
        }
      } else if (!/account_role|PGRST202|42883|schema cache/i.test(`${ar.error.code ?? ''} ${ar.error.message ?? ''}`)) throw ar.error;
      const t = await supabase.rpc('is_trainer');
      if (t.error) throw t.error;
      if (t.data) return remember({ kind: 'trainer' });
      const c = await supabase.from('clients').select('id').limit(1);
      if (c.error) throw c.error;
      if (c.data && c.data.length) return remember({ kind: 'client', clientId: (c.data[0] as { id: string }).id });
      const ex = await supabase.rpc('trainer_exists');
      if (ex.error) throw ex.error;
      try {
        localStorage.removeItem(roleKey);
      } catch {
        // bez localStorage
      }
      setRole({ kind: ex.data ? 'nolink' : 'unclaimed' });
    } catch (e) {
      // zapamiętana rola zostaje na ekranie (słaby zasięg, chwilowy błąd) — bez niej ekran błędu
      if (known) return;
      setRole({ kind: 'error', message: errorText(e) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roleKey, onNeedCode]);

  useEffect(() => {
    void resolve();
  }, [resolve]);
  // ekran błędu: po powrocie internetu spróbuj sam
  useEffect(() => {
    if (role.kind !== 'error') return;
    const on = () => void resolve();
    window.addEventListener('online', on);
    return () => window.removeEventListener('online', on);
  }, [role.kind, resolve]);

  const trainerRepo = useMemo(() => createSupabaseRepository('trainer'), []);
  const clientRepo = useMemo(() => createSupabaseRepository('client'), []);

  switch (role.kind) {
    case 'loading':
      return <Splash />;
    case 'trainer':
      return (
        <StoreProvider repo={trainerRepo} cloud signOut={signOut} onEmpty={seedEmpty}>
          <Suspense fallback={<Loading />}>
            <App />
          </Suspense>
        </StoreProvider>
      );
    case 'staff':
      return <StaffGate onPaused={() => setRole({ kind: 'staffPaused' })} />;
    case 'staffPaused':
      return (
        <Screen title="Dostęp wstrzymany">
          <p>
            Trener wstrzymał dostęp konta <strong>{email}</strong> do panelu.
          </p>
          <p className="muted">Gdy trener go przywróci, stuknij „Sprawdź ponownie”.</p>
          <div className="actions">
            <button className="btn btn-primary" onClick={() => void resolve()}>
              Sprawdź ponownie
            </button>
            <button className="btn btn-ghost" onClick={signOut}>
              Wyloguj
            </button>
          </div>
        </Screen>
      );
    case 'client':
      return (
        <StoreProvider repo={clientRepo} cloud signOut={signOut} skeleton="dzis">
          <ClientEntry clientId={role.clientId} onExit={signOut} />
        </StoreProvider>
      );
    case 'unclaimed':
      return (
        <Screen title="Pierwsze uruchomienie">
          <p>
            W aplikacji nie ma jeszcze trenera. Jeśli to Ty prowadzisz treningi, stuknij poniżej. Konto <strong>{email}</strong> dostanie pełny dostęp do panelu.
          </p>
          <p className="muted small">Robi się to tylko raz. Każda kolejna osoba, która założy konto, będzie podopiecznym.</p>
          <div className="actions">
            <button
              className="btn btn-primary"
              onClick={async () => {
                const r = await supabase.rpc('claim_trainer');
                if (r.error) setRole({ kind: 'error', message: r.error.message });
                else void resolve();
              }}
            >
              Jestem trenerem
            </button>
            <button className="btn btn-ghost" onClick={signOut}>
              Wyloguj
            </button>
          </div>
        </Screen>
      );
    case 'nolink':
      return (
        <Screen title="Prawie gotowe">
          <p>
            Twoje konto <strong>{email}</strong> nie jest jeszcze połączone z profilem u trenera.
          </p>
          <p className="muted">Poproś trenera, żeby wpisał ten adres e-mail w Twoim profilu w aplikacji. Potem stuknij „Sprawdź ponownie”.</p>
          <div className="actions">
            <button className="btn btn-primary" onClick={() => void resolve()}>
              Sprawdź ponownie
            </button>
            <button className="btn btn-ghost" onClick={signOut}>
              Wyloguj
            </button>
          </div>
        </Screen>
      );
    case 'error':
      return (
        <Screen title="Coś poszło nie tak">
          <p className="muted">Nie udało się połączyć z bazą. Sprawdź internet i spróbuj ponownie.</p>
          <p className="muted small">{role.message}</p>
          <div className="actions">
            <button className="btn btn-primary" onClick={() => void resolve()}>
              Spróbuj ponownie
            </button>
            <button className="btn btn-ghost" onClick={signOut}>
              Wyloguj
            </button>
          </div>
        </Screen>
      );
  }
}

/** Współpracownik (asystent / specjalista): okrojony panel trenera na danych z staff_snapshot (sekcja 49). */
function StaffGate({ onPaused }: { onPaused: () => void }) {
  const [snap, setSnap] = useState<StaffSnapshot | null>(null);
  const [error, setError] = useState('');
  const paused = useRef(onPaused);
  paused.current = onPaused;
  useEffect(() => {
    void fetchStaffSnapshot()
      .then(setSnap)
      .catch((e: unknown) => {
        const t = errorText(e);
        if (/Brak dostępu|42501/.test(t)) paused.current();
        else setError(t);
      });
  }, []);
  const repo = useMemo(() => (snap ? createStaffCloudRepository(snap) : null), [snap]);
  if (error)
    return (
      <Screen title="Coś poszło nie tak">
        <p className="muted">Nie udało się wczytać panelu współpracownika. Sprawdź internet i spróbuj ponownie.</p>
        <p className="muted small">{error}</p>
        <div className="actions">
          <button className="btn btn-primary" onClick={() => location.reload()}>
            Spróbuj ponownie
          </button>
          <button className="btn btn-ghost" onClick={signOut}>
            Wyloguj
          </button>
        </div>
      </Screen>
    );
  if (!snap || !repo) return <Loading />;
  return (
    <AccessProvider value={{ kind: 'staff', me: snap.me, access: snap.access }}>
      <StoreProvider repo={repo} cloud signOut={signOut}>
        <Suspense fallback={<Loading />}>
          <App />
        </Suspense>
      </StoreProvider>
    </AccessProvider>
  );
}

export function Screen({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="auth-split">
      <aside className="auth-hero" aria-hidden="true">
        <div className="auth-logo">
          Fitowa
        </div>
        <div className="auth-sheet">
          <div className="auth-sheet-band">
            <span>Tydzień 3 · siła</span>
            <span>pon</span>
          </div>
          <div className="auth-sheet-row done">
            <span>Przysiad ze sztangą</span>
            <b>4 × 6</b>
            <b>100 kg</b>
            <i><Icon name="check" size={14} /></i>
          </div>
          <div className="auth-sheet-row done">
            <span>Wyciskanie leżąc</span>
            <b>4 × 8</b>
            <b>72,5 kg</b>
            <i><Icon name="check" size={14} /></i>
          </div>
          <div className="auth-sheet-row next">
            <span>Martwy ciąg rumuński</span>
            <b>3 × 10</b>
            <b>80 kg</b>
            <i />
          </div>
          <div className="auth-sheet-row">
            <span>Podciąganie</span>
            <b>3 × 8</b>
            <b>+10 kg</b>
            <i />
          </div>
        </div>
        <div className="auth-claim">
          <h1>
            Trenuj
            <br />
            z planem.
            <br />
            <em>Wracaj silniejszy.</em>
          </h1>
          <ul className="auth-points">
            <li>
              <b>01</b> Plan na każdy tydzień
            </li>
            <li>
              <b>02</b> Seria po serii, z podpowiedzią ciężaru
            </li>
            <li>
              <b>03</b> Postęp, obciążenie i samopoczucie
            </li>
          </ul>
        </div>
        <p className="auth-sign">Sebastian Palej · S&amp;C · Return to Sport · Kraków</p>
      </aside>
      <main className="auth-side">
        <div className="auth-card">
          <AppMark size={60} />
          <div className="auth-logo auth-logo-mobile">
            Fitowa
          </div>
          <h2 className="auth-h">{title}</h2>
          {children}
        </div>
      </main>
    </div>
  );
}
