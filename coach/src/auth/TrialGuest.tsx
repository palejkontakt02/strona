import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon, Seg } from '../components/ui';
import { openTrial, postTrial, type GuestTrial } from '../data/staff';
import { daysLeftLabel, JOIN_TEXT, safeVideo, TRIAL_LIMITS, TRIAL_LOCKED, trialDaysLeft, type TrialMessage } from '../lib/trial';
import { Screen } from './AuthGate';

const time = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('pl-PL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

/** Link z niepełnym, przekręconym albo nieznanym kodem. */
export function TrialInvalid() {
  return (
    <Screen title="Nieprawidłowy link">
      <p className="muted">Ten link do tygodnia próbnego jest niepełny albo nieaktualny. Poproś trenera o nowy.</p>
    </Screen>
  );
}

/**
 * Tydzień próbny dla gościa (link z kodem, bez konta): jeden trening z filmami, rozmowa z trenerem, licznik dni,
 * zablokowane części „po dołączeniu” i przycisk „Dołącz”. Dane i ograniczenia trzyma baza (sekcja 49: trial_open / trial_send / trial_join).
 */
export function TrialGuest({ code }: { code: string }) {
  const [trial, setTrial] = useState<GuestTrial | null | 'loading' | 'error'>('loading');
  const [tab, setTab] = useState<'trening' | 'czat'>('trening');
  const load = useCallback(() => {
    // odświeżanie w tle bez sieci nie zabiera treningu z ekranu: błąd pokazujemy tylko, gdy nie ma jeszcze czego pokazać
    void openTrial(code).then(setTrial, () => setTrial((cur) => (cur && cur !== 'loading' && cur !== 'error' ? cur : 'error')));
  }, [code]);
  useEffect(() => {
    load();
  }, [load]);
  // odświeżanie rozmowy co 30 s, gdy karta jest widoczna
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === 'visible' && load(), 30_000);
    return () => clearInterval(t);
  }, [load]);

  if (trial === 'loading') return <div className="center-screen muted">Wczytywanie…</div>;
  if (trial === 'error')
    return (
      <Screen title="Brak połączenia">
        <p className="muted">Nie udało się otworzyć tygodnia próbnego. Sprawdź internet i spróbuj ponownie.</p>
        <button className="btn btn-primary" onClick={load}>
          Spróbuj ponownie
        </button>
      </Screen>
    );
  if (!trial) return <TrialInvalid />;
  if (trial.status === 'expired')
    return (
      <Screen title="Tydzień próbny minął">
        <p>Dziękujemy za wspólny tydzień{trial.name ? `, ${trial.name.split(' ')[0]}` : ''}.</p>
        <p className="muted">Dostęp do treningu i rozmowy jest już zamknięty. Jeśli chcesz trenować dalej, napisz do trenera tak jak przy zapisie.</p>
      </Screen>
    );

  const left = trialDaysLeft(trial.expiresAt, new Date());
  const messages = trial.messages ?? [];
  const setMessages = (m: TrialMessage[], joinedAt?: string) => setTrial({ ...trial, messages: m, joinedAt: joinedAt ?? trial.joinedAt });
  return (
    <div className="ath trial">
      <div className="ath-top">
        <span className="ath-coach">
          <span className="trial-mark" aria-hidden>
            <Icon name="flame" size={16} />
          </span>
          {trial.trainer || 'Fitowa'}
        </span>
        <span className={`trial-days ${left <= 2 ? 'soon' : ''}`}>{daysLeftLabel(left)}</span>
      </div>
      <div className="ath-page fade">
        <section className="acard acard-hero trial-hero">
          <span className="eyebrow">Tydzień próbny</span>
          <h1 className="ath-page-title">Cześć{trial.name ? `, ${trial.name.split(' ')[0]}` : ''}</h1>
          <p className="muted">Masz jeden trening na start i rozmowę z trenerem. Reszta aplikacji otworzy się po dołączeniu.</p>
          <div className="trial-count" aria-label={daysLeftLabel(left)}>
            <b className="num">{left}</b>
            <span className="muted small">{left === 1 ? 'dzień do końca dostępu' : 'dni do końca dostępu'}</span>
          </div>
        </section>

        <div className="trial-tabs">
          <Seg options={['Trening', 'Czat z trenerem'] as const} value={tab === 'trening' ? 'Trening' : 'Czat z trenerem'} onChange={(v) => setTab(v === 'Trening' ? 'trening' : 'czat')} label="Tydzień próbny" />
        </div>

        {tab === 'trening' ? <TrialWorkoutCard trial={trial} /> : <TrialChat code={code} messages={messages} onSent={setMessages} />}

        <section className="ath-sec">
          <span className="eyebrow">Po dołączeniu</span>
          <ul className="trial-locked">
            {TRIAL_LOCKED.map((t) => (
              <li key={t.title} className="acard trial-lock">
                <Icon name={t.icon as 'cal'} size={18} />
                <div className="grow">
                  <b>{t.title}</b>
                  <div className="muted small">{t.hint}</div>
                </div>
                <Icon name="lock" size={16} />
              </li>
            ))}
          </ul>
        </section>

        <JoinCard code={code} joinedAt={trial.joinedAt} onSent={setMessages} />
      </div>
    </div>
  );
}

function TrialWorkoutCard({ trial }: { trial: GuestTrial }) {
  const w = trial.workout;
  const [open, setOpen] = useState<number | null>(null);
  if (!w) return null;
  return (
    <section className="acard trial-workout">
      <span className="eyebrow">Trening na start</span>
      <h2>{w.name}</h2>
      {w.note && <p className="muted small">{w.note}</p>}
      <ol className="trial-ex-list">
        {w.exercises.map((e, i) => {
          const video = safeVideo(e.video);
          return (
            <li key={i} className="trial-ex">
              <button type="button" className="trial-ex-head" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
                <span className="trial-ex-no num">{i + 1}</span>
                <span className="grow">
                  <b>{e.name}</b>
                  <span className="muted small"> {e.dose}</span>
                </span>
                {video && <Icon name="play" size={14} />}
                <Icon name={open === i ? 'chevU' : 'chevD'} size={16} />
              </button>
              {open === i && (
                <div className="trial-ex-body">
                  {e.cues && <p className="small">{e.cues}</p>}
                  {video &&
                    (/\.(mp4|webm|mov)(\?|$)/i.test(video) ? (
                      <video className="trial-video" src={video} controls playsInline preload="metadata" />
                    ) : (
                      <a className="btn btn-secondary btn-sm" href={video} target="_blank" rel="noopener noreferrer">
                        <Icon name="play" size={14} /> Zobacz film
                      </a>
                    ))}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function TrialChat({ code, messages, onSent }: { code: string; messages: TrialMessage[]; onSent: (m: TrialMessage[]) => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [messages.length]);
  const send = async () => {
    if (!text.trim()) return;
    setBusy(true);
    setErr('');
    try {
      const r = await postTrial(code, text, false);
      onSent(r.messages);
      setText('');
    } catch (e) {
      setErr((e as Error).message || 'Nie udało się wysłać.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="acard trial-chat">
      <span className="eyebrow">Czat z trenerem</span>
      {messages.length === 0 ? (
        <p className="muted small">Zapytaj o technikę, ciężar albo napisz, jak poszedł trening. Trener odpowie tutaj.</p>
      ) : (
        <ul className="trial-msgs">
          {messages.map((m) => (
            <li key={m.id} className={`trial-msg ${m.from === 'guest' ? 'me' : ''}`}>
              <p>{m.text}</p>
              <span className="muted small">{time(m.at)}</span>
            </li>
          ))}
        </ul>
      )}
      <div ref={end} />
      <form
        className="trial-compose"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <textarea className="input" rows={2} maxLength={TRIAL_LIMITS.message} value={text} onChange={(e) => setText(e.target.value)} placeholder="Napisz do trenera" aria-label="Wiadomość do trenera" />
        <button type="submit" className="btn btn-primary" disabled={busy || !text.trim()}>
          Wyślij
        </button>
      </form>
      {err && <p className="small warn-text">{err}</p>}
    </section>
  );
}

function JoinCard({ code, joinedAt, onSent }: { code: string; joinedAt?: string; onSent: (m: TrialMessage[], joinedAt?: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (joinedAt)
    return (
      <section className="acard trial-join done">
        <Icon name="check" size={18} />
        <div>
          <b>Wysłane</b>
          <p className="muted small">Trener wie, że chcesz dołączyć, i odezwie się w sprawie dalszej współpracy.</p>
        </div>
      </section>
    );
  return (
    <section className="acard trial-join">
      <b>Chcesz trenować dalej?</b>
      <p className="muted small">Jedno stuknięcie wyśle trenerowi wiadomość. Bez płatności w aplikacji, szczegóły ustalicie razem.</p>
      <button
        type="button"
        className="btn btn-primary btn-lg btn-block"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setErr('');
          try {
            const r = await postTrial(code, JOIN_TEXT, true);
            onSent(r.messages, r.joinedAt ?? new Date().toISOString());
          } catch (e) {
            setErr((e as Error).message || 'Nie udało się wysłać.');
          } finally {
            setBusy(false);
          }
        }}
      >
        Dołącz
      </button>
      {err && <p className="small warn-text">{err}</p>}
    </section>
  );
}
