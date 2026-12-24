import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Sheet } from '../components/Sheet';
import { Field, Icon, Tag } from '../components/ui';
import { useStore } from '../data/store';
import { closeTrial, createTrial, DbOutdated, loadTrials, onStaffChange, replyTrial } from '../data/staff';
import type { Lead } from '../lib/leads';
import { daysLeftLabel, defaultTrialWorkout, formatTrialCode, TRIAL_LIMITS, trialDaysLeft, trialLink, trialState, type TrialPass, type TrialWorkout } from '../lib/trial';

const APP_ORIGIN = 'https://sebastianpalej.pl';
const when = (iso: string) => new Date(iso).toLocaleString('pl-PL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
/** Link w demo prowadzi do tej samej kopii aplikacji (localhost), w chmurze do strony. */
const linkFor = (code: string) => trialLink(location.hostname === 'localhost' || location.hostname === '127.0.0.1' ? location.origin : APP_ORIGIN, code);

/**
 * Zainteresowani → zgłoszenie → „Tydzień próbny”: trening na start (z biblioteki, do edycji), link z kodem na 7 dni,
 * rozmowa z gościem i zamknięcie dostępu. Kod widać tylko zaraz po utworzeniu (baza trzyma jego skrót).
 */
export function TrialSheet({ lead, onClose }: { lead: Lead; onClose: () => void }) {
  const { db, toast, ask } = useStore();
  const [trials, setTrials] = useState<TrialPass[] | null>(null);
  const [err, setErr] = useState('');
  const [fresh, setFresh] = useState<TrialPass | null>(null);
  const [workout, setWorkout] = useState<TrialWorkout>(() => defaultTrialWorkout(db.library));
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState('');
  const refresh = useCallback(() => {
    void loadTrials().then(
      (l) => (l ? setTrials(l) : (setTrials([]), setErr(new DbOutdated().message))),
      (e: Error) => setErr(e.message),
    );
  }, []);
  useEffect(() => {
    refresh();
    return onStaffChange(refresh);
  }, [refresh]);
  const mine = (trials ?? []).filter((t) => t.leadId === lead.id);
  const current = fresh ?? mine.find((t) => trialState(t, new Date()) === 'active') ?? null;
  const past = mine.filter((t) => t.id !== current?.id);
  const now = new Date();

  const create = async () => {
    setBusy(true);
    setErr('');
    try {
      const p = await createTrial({ name: lead.name, email: lead.email, leadId: lead.id, workout });
      setFresh(p);
      refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const setEx = (i: number, patch: Partial<TrialWorkout['exercises'][number]>) => setWorkout({ ...workout, exercises: workout.exercises.map((e, j) => (j === i ? { ...e, ...patch } : e)) });
  const shareText = (code: string) => `Cześć ${lead.name.split(' ')[0]}! Oto Twój tydzień próbny: trening na start i czat ze mną. Link działa 7 dni: ${linkFor(code)}`;

  return createPortal(
    <Sheet label={`Tydzień próbny: ${lead.name}`} onClose={onClose}>
      <div className="between">
        <div>
          <span className="eyebrow">Tydzień próbny</span>
          <h3>{lead.name}</h3>
        </div>
        <button type="button" className="icon-btn" aria-label="Zamknij" onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      {err && <p className="auth-error">{err}</p>}
      {!trials ? (
        <p className="muted small">Wczytuję…</p>
      ) : current ? (
        <div className="stack trial-admin">
          <div className="row-inline wrap">
            <Tag tone="ok">aktywny</Tag>
            <span className="muted small">{daysLeftLabel(trialDaysLeft(current.expiresAt, now))} · do {new Date(current.expiresAt).toLocaleDateString('pl-PL')}</span>
            {current.openedAt && <span className="muted small">· otwarty</span>}
            {current.joinedAt && <Tag tone="warn">chce dołączyć</Tag>}
          </div>
          {current.code ? (
            <div className="card trial-link-card">
              <span className="eyebrow">Link dla {lead.name.split(' ')[0]}</span>
              <p className="small trial-link num">{linkFor(current.code)}</p>
              <p className="muted small">Kod: {formatTrialCode(current.code)}. Zapisz albo wyślij teraz, później już go tu nie zobaczysz.</p>
              <div className="row-inline wrap">
                <button type="button" className="btn btn-primary btn-sm" onClick={() => void navigator.clipboard?.writeText(shareText(current.code!)).then(() => toast('Skopiowano wiadomość z linkiem.'))}>
                  <Icon name="copy" size={14} /> Kopiuj wiadomość
                </button>
                {lead.phone && (
                  <a className="btn btn-secondary btn-sm" href={`sms:${lead.phone.replace(/[^\d+]/g, '')}?body=${encodeURIComponent(shareText(current.code))}`}>
                    <Icon name="chat" size={14} /> SMS
                  </a>
                )}
                {lead.email && (
                  <a className="btn btn-secondary btn-sm" href={`mailto:${lead.email}?subject=${encodeURIComponent('Tydzień próbny')}&body=${encodeURIComponent(shareText(current.code))}`}>
                    <Icon name="mail" size={14} /> E-mail
                  </a>
                )}
              </div>
            </div>
          ) : (
            <p className="muted small">Link został wysłany przy tworzeniu. Gdy go zgubisz, zamknij ten dostęp i utwórz nowy.</p>
          )}
          <div className="stack-sm">
            <h4 className="form-section">Rozmowa</h4>
            {current.messages.length ? (
              <ul className="trial-msgs">
                {current.messages.map((m) => (
                  <li key={m.id} className={`trial-msg ${m.from === 'trainer' ? 'me' : ''}`}>
                    <p>{m.text}</p>
                    <span className="muted small">{when(m.at)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted small">Jeszcze bez wiadomości.</p>
            )}
            <form
              className="trial-compose"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!reply.trim()) return;
                try {
                  const m = await replyTrial(current.id, reply);
                  setReply('');
                  if (fresh?.id === current.id) setFresh({ ...fresh, messages: m });
                  refresh();
                } catch (er) {
                  toast((er as Error).message);
                }
              }}
            >
              <textarea className="input" rows={2} maxLength={TRIAL_LIMITS.message} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Odpowiedz" aria-label="Odpowiedź" />
              <button type="submit" className="btn btn-primary" disabled={!reply.trim()}>
                Wyślij
              </button>
            </form>
          </div>
          <div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={async () => {
                if (!(await ask('Zamknąć tydzień próbny teraz? Link przestanie działać.', { confirm: 'Zamknij' }))) return;
                await closeTrial(current.id);
                setFresh(null);
                toast('Dostęp próbny zamknięty.');
              }}
            >
              Zamknij dostęp
            </button>
          </div>
        </div>
      ) : (
        <form
          className="stack trial-new"
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <p className="muted small">Gość dostaje link na 7 dni: jeden trening z filmami, czat z Tobą i przycisk „Dołącz”. Bez konta i bez płatności. Po tygodniu dostęp sam się zamyka.</p>
          <Field label="Nazwa treningu">
            <input className="input" maxLength={120} value={workout.name} onChange={(e) => setWorkout({ ...workout, name: e.target.value })} />
          </Field>
          <Field label="Wskazówka na start">
            <input className="input" maxLength={500} value={workout.note ?? ''} onChange={(e) => setWorkout({ ...workout, note: e.target.value })} />
          </Field>
          <ul className="rows trial-ex-edit">
            {workout.exercises.map((ex, i) => (
              <li key={i} className="row">
                <span className="grow">
                  <b>{ex.name}</b>
                  {ex.video && <Icon name="play" size={12} />}
                </span>
                <input className="input trial-dose" maxLength={40} value={ex.dose} onChange={(e) => setEx(i, { dose: e.target.value })} aria-label={`Serie: ${ex.name}`} />
                <button type="button" className="icon-btn icon-btn-sm" aria-label={`Usuń ${ex.name}`} onClick={() => setWorkout({ ...workout, exercises: workout.exercises.filter((_, j) => j !== i) })}>
                  <Icon name="x" size={14} />
                </button>
              </li>
            ))}
          </ul>
          {workout.exercises.length < TRIAL_LIMITS.exercises && (
            <select
              className="input"
              value=""
              aria-label="Dodaj ćwiczenie z biblioteki"
              onChange={(e) => {
                const x = db.library.find((l) => l.id === e.target.value);
                if (x) setWorkout({ ...workout, exercises: [...workout.exercises, { name: x.name, dose: '3 × 10', video: x.video, cues: x.cues }] });
              }}
            >
              <option value="">Dodaj ćwiczenie z biblioteki…</option>
              {db.library
                .filter((l) => !workout.exercises.some((e) => e.name === l.name))
                .map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                    {l.video ? ' (film)' : ''}
                  </option>
                ))}
            </select>
          )}
          <div className="actions">
            <button type="submit" className="btn btn-primary" disabled={busy || !workout.exercises.length}>
              Utwórz link na 7 dni
            </button>
          </div>
        </form>
      )}
      {past.length > 0 && (
        <div className="stack-sm">
          <h4 className="form-section">Wcześniejsze</h4>
          <ul className="rows">
            {past.map((t) => (
              <li key={t.id} className="row">
                <span className="grow small">
                  od {new Date(t.createdAt).toLocaleDateString('pl-PL')} · {t.messages.length} wiad.
                </span>
                <Tag tone="muted">{trialState(t, now) === 'closed' ? 'zamknięty' : 'minął'}</Tag>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Sheet>,
    document.body,
  );
}
