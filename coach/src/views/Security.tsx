import { useCallback, useEffect, useState } from 'react';
import { Field, Icon, Tag } from '../components/ui';
import { cloudMode } from '../data/config';
import { supabase } from '../data/supabase';
import { useStore } from '../data/store';
import { encodeQr, qrSvgPath } from '../lib/qr';
import { cleanTotp, DEMO_SECRET, DEMO_TOTP, groupSecret, isTotpCode, MFA_RECOVERY, MFA_STEPS, mfaError, otpauthUri } from '../lib/mfa';

const DEMO_KEY = 'fitowa-demo-mfa';
type Enroll = { factorId: string; secret: string; uri: string };
type State = { loading: true } | { loading: false; factorId: string | null; codesLeft?: number | null };

function Qr({ text }: { text: string }) {
  const qr = encodeQr(text, { ecc: 'M' });
  const n = qr.size + 8;
  return (
    <svg className="mfa-qr" viewBox={`0 0 ${n} ${n}`} role="img" aria-label="Kod QR do aplikacji z kodami" shapeRendering="crispEdges">
      <rect width={n} height={n} fill="#fff" />
      <path d={qrSvgPath(qr, 4)} fill="#000" />
    </svg>
  );
}

/**
 * Ustawienia → Bezpieczeństwo: logowanie dwuetapowe (kod z aplikacji, TOTP). W trybie demo tylko wygląd (kod 123456).
 * Po włączeniu baza otwiera panel trenera wyłącznie po podaniu kodu (sekcja 49, is_trainer + aal2).
 */
export function SecuritySettings() {
  const { toast, ask } = useStore();
  const cloud = cloudMode();
  const [state, setState] = useState<State>({ loading: true });
  const [enroll, setEnroll] = useState<Enroll | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);

  const refresh = useCallback(async () => {
    if (!cloud) {
      let on = false;
      try {
        on = localStorage.getItem(DEMO_KEY) === '1';
      } catch {
        // brak localStorage
      }
      return setState({ loading: false, factorId: on ? 'demo' : null });
    }
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (error) {
      setErr(mfaError(error.message));
      return setState({ loading: false, factorId: null });
    }
    const f = data.totp.find((x) => x.status === 'verified');
    let left: number | null = null;
    if (f) {
      const r = await supabase.auth.mfa.recoveryCodes.getStatus().catch(() => null);
      left = r && !r.error ? (r.data as { remaining?: number } | null)?.remaining ?? null : null;
    }
    setState({ loading: false, factorId: f?.id ?? null, codesLeft: left });
  }, [cloud]);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const start = async () => {
    setErr('');
    setCode('');
    if (!cloud) return setEnroll({ factorId: 'demo', secret: DEMO_SECRET, uri: otpauthUri('Fitowa', 'trener@example.com', DEMO_SECRET) });
    setBusy(true);
    // poprzednia, niedokończona próba (czynnik niepotwierdzony) — usuwamy, żeby nie było dwóch
    const list = await supabase.auth.mfa.listFactors();
    for (const f of list.data?.all ?? []) if (f.factor_type === 'totp' && f.status !== 'verified') await supabase.auth.mfa.unenroll({ factorId: f.id });
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Fitowa', issuer: 'Fitowa' });
    setBusy(false);
    if (error) return setErr(mfaError(error.message));
    setEnroll({ factorId: data.id, secret: data.totp.secret, uri: data.totp.uri });
  };

  const confirm = async () => {
    if (!enroll) return;
    if (!isTotpCode(code)) return setErr('Wpisz 6 cyfr z aplikacji.');
    setBusy(true);
    setErr('');
    if (!cloud) {
      setBusy(false);
      if (cleanTotp(code) !== DEMO_TOTP) return setErr(`W trybie demo wpisz ${DEMO_TOTP}.`);
      try {
        localStorage.setItem(DEMO_KEY, '1');
      } catch {
        // brak localStorage
      }
      setEnroll(null);
      toast('Logowanie dwuetapowe włączone (demo).');
      return void refresh();
    }
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: enroll.factorId, code: cleanTotp(code) });
    setBusy(false);
    if (error) return setErr(mfaError(error.message));
    setEnroll(null);
    toast('Logowanie dwuetapowe włączone. Przy następnym logowaniu aplikacja poprosi o kod.');
    void refresh();
  };

  const turnOff = async () => {
    if (state.loading || !state.factorId) return;
    if (!(await ask('Wyłączyć logowanie dwuetapowe? Do panelu wystarczy wtedy samo hasło.', { confirm: 'Wyłącz' }))) return;
    if (!cloud) {
      try {
        localStorage.removeItem(DEMO_KEY);
      } catch {
        // brak localStorage
      }
      setCodes(null);
      return void refresh();
    }
    setBusy(true);
    const { error } = await supabase.auth.mfa.unenroll({ factorId: state.factorId });
    if (error) {
      setBusy(false);
      return setErr(mfaError(error.message));
    }
    // kody zapasowe to osobny czynnik: bez tego baza dalej wymagałaby drugiego kroku, a kodu z aplikacji już by nie było
    try {
      await supabase.auth.mfa.recoveryCodes.unenroll();
    } catch {
      // kody zapasowe nie są włączone w projekcie: nie ma czego usuwać
    }
    setBusy(false);
    setCodes(null);
    await supabase.auth.refreshSession().catch(() => undefined);
    toast('Logowanie dwuetapowe wyłączone.');
    void refresh();
  };

  const makeCodes = async () => {
    setErr('');
    if (!cloud) return setCodes(['k4m9x7qp2ab8ht3z', '9wze6r5npd4cmq7v', 'h2n8c5ty7rbq3mz1', 'p6v3xk9dw2jt5qh8', 'm7c4zr8nq1wy6tb2', 'x3b9kd5hm8pq2vr7'].map((c) => c.match(/.{1,4}/g)!.join('-')));
    const has = (state as { codesLeft?: number | null }).codesLeft != null;
    const r = has ? await supabase.auth.mfa.recoveryCodes.regenerate() : await supabase.auth.mfa.recoveryCodes.generate({ friendlyName: 'Kody zapasowe' });
    if (r.error) return setErr(/not_enabled|disabled|experimental/i.test(`${r.error.code ?? ''} ${r.error.message}`) ? 'Kody zapasowe nie są włączone w projekcie Supabase. Zapisz klucz z aplikacji w bezpiecznym miejscu (instrukcja niżej).' : mfaError(r.error.message));
    setCodes((r.data?.codes ?? []).map((c) => c.match(/.{1,4}/g)?.join('-') ?? c));
    void refresh();
  };

  if (state.loading) return <p className="muted small">Sprawdzam…</p>;
  const on = !!state.factorId;
  return (
    <div className="stack-sm mfa-set">
      <div className="row-inline">
        <b>Logowanie dwuetapowe</b>
        {on ? <Tag tone="ok">włączone</Tag> : <Tag tone="muted">wyłączone</Tag>}
      </div>
      <p className="muted small">Po haśle aplikacja prosi o 6 cyfr z aplikacji na telefonie (Google Authenticator, Authy, 1Password). Bez kodu nikt nie otworzy panelu trenera, nawet znając hasło.{!cloud ? ' W trybie demo to tylko podgląd ekranów.' : ''}</p>

      {!on && !enroll && (
        <div>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void start()}>
            <Icon name="lock" size={14} /> Włącz kod z aplikacji
          </button>
        </div>
      )}

      {enroll && (
        <div className="card mfa-enroll">
          <span className="eyebrow">Krok 1 z 2</span>
          <p className="small">Zeskanuj kod w aplikacji z kodami albo przepisz klucz.</p>
          <div className="mfa-qr-wrap">
            <Qr text={enroll.uri} />
          </div>
          <p className="small mfa-secret">
            Klucz: <code className="num">{groupSecret(enroll.secret)}</code>
          </p>
          <span className="eyebrow">Krok 2 z 2</span>
          {/* bez <form>: Ustawienia same są formularzem (Modal), zagnieżdżony formularz przeładowałby stronę */}
          <div className="stack-sm">
            <Field label="Kod z aplikacji" hint={!cloud ? `Demo: wpisz ${DEMO_TOTP}` : 'Kod zmienia się co 30 sekund.'}>
              <input
                className="input mfa-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={7}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  void confirm();
                }}
                placeholder="000000"
              />
            </Field>
            <div className="row-inline">
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void confirm()}>
                Potwierdź i włącz
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => (setEnroll(null), setErr(''))}>
                Anuluj
              </button>
            </div>
          </div>
        </div>
      )}

      {on && (
        <div className="row-inline wrap">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void makeCodes()}>
            <Icon name="clipboard" size={14} /> {(state as { codesLeft?: number | null }).codesLeft != null ? 'Nowe kody zapasowe' : 'Kody zapasowe'}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void turnOff()}>
            Wyłącz
          </button>
          {(state as { codesLeft?: number | null }).codesLeft != null && <span className="muted small">Kody zapasowe: zostało {(state as { codesLeft?: number }).codesLeft}</span>}
        </div>
      )}

      {codes && (
        <div className="card mfa-codes">
          <span className="eyebrow">Kody zapasowe</span>
          <p className="small">Każdy działa raz, zamiast kodu z aplikacji. Zapisz je teraz, drugi raz się nie pokażą.</p>
          <ul className="mfa-code-list num">
            {codes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void navigator.clipboard?.writeText(codes.join('\n')).then(() => toast('Skopiowano kody.'))}>
            <Icon name="copy" size={14} /> Kopiuj
          </button>
        </div>
      )}

      {err && <p className="auth-error">{err}</p>}

      <details className="mfa-help">
        <summary className="small">Jak to działa i co, gdy zgubię telefon</summary>
        <ol className="small mfa-steps">
          {MFA_STEPS.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        <p className="muted small">{MFA_RECOVERY}</p>
      </details>
    </div>
  );
}
