import { useState } from 'react';
import { AfterNoteInput, afterDraftEmpty, afterNoteFrom, emptyAfterDraft, type AfterDraft } from '../components/AfterNote';
import { Icon } from '../components/ui';
import type { CoachReply } from '../domain';
import { put, type Change } from '../data/db';
import { useStore } from '../data/store';
import { fmtDay, fmtWeekday, plural, uid } from '../format';
import { todayISO } from '../lib/dates';
import { coachMessage } from '../lib/preWorkout';
import { useNav } from '../nav';
import '../styles/prowadzenie.css';

export interface CoachDoneRow {
  label?: string;
  name: string;
  /** Plan: liczba serii roboczych i zapis ciężaru / RPE z planu. */
  plan: string;
  /** Wykonanie: zaliczone serie i najlepsza seria. */
  done: string;
  state: 'ok' | 'part' | 'skip';
}
export interface CoachDone {
  clientId: string;
  name: string;
  date: string;
  duration?: number;
  rows: CoachDoneRow[];
  /** Zapisany trening (notatka do karty wskazuje na niego). */
  sessionId?: string;
  /** Rekordy pobite w tym treningu. */
  records?: { name: string; text: string }[];
}

/**
 * Podsumowanie po treningu prowadzonym przez trenera: liczby, rekordy i pominięte ćwiczenia, plan a wykonanie,
 * notatka do karty (nagranie albo tekst) i gotowa wiadomość do podopiecznego. Jeden przycisk zapisuje notatkę i ją wysyła.
 */
export function TrainerDone({ info, onDone }: { info: CoachDone; onDone: () => void }) {
  const { db, apply, toast } = useStore();
  const { openClient, openModal } = useNav();
  const client = db.clients.find((c) => c.id === info.clientId);
  const first = (client?.name ?? '').split(' ')[0];
  const today = todayISO();
  const next = db.appointments
    .filter((a) => a.clientId === info.clientId && a.status === 'planned' && (a.date > today || (a.date === today && a.time > new Date().toTimeString().slice(0, 5))))
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0];
  const ok = info.rows.filter((r) => r.state === 'ok').length;
  const did = info.rows.filter((r) => r.state !== 'skip').length;
  const records = info.records ?? [];
  const skipped = info.rows.filter((r) => r.state === 'skip');
  const [note, setNote] = useState<AfterDraft>(emptyAfterDraft);
  const [msg, setMsg] = useState(() => coachMessage({ first, records, next, today, done: ok, total: info.rows.length }));
  const [busy, setBusy] = useState(false);
  const [tableOpen, setTableOpen] = useState(false);

  /** Zapis notatki do karty (prywatne notatki trenera) i, na życzenie, wiadomość do podopiecznego. */
  const finish = async (send: boolean) => {
    if (busy) return;
    const text = msg.trim();
    if (send && !text) return toast('Wiadomość jest pusta. Wpisz ją albo wybierz „Tylko zapisz”.');
    const changes: Change[] = [];
    setBusy(true);
    try {
      if (!afterDraftEmpty(note)) {
        const rec = db.trainer_notes.find((n) => n.clientId === info.clientId) ?? { id: info.clientId, clientId: info.clientId };
        changes.push(put('trainer_notes', { ...rec, visits: [...(rec.visits ?? []), await afterNoteFrom(note, info.clientId, info.date, info.sessionId)] }));
      }
      if (send && client) {
        const r: CoachReply = { id: uid(), at: new Date().toISOString(), text: text.slice(0, 2000) };
        changes.push(put('clients', { ...client, replies: [...(client.replies ?? []), r].slice(-200) }));
      }
      if (changes.length && !(await apply(changes, send ? (afterDraftEmpty(note) ? 'Wiadomość wysłana.' : 'Notatka zapisana, wiadomość wysłana.') : 'Notatka zapisana w karcie.'))) return;
      onDone();
    } catch (e) {
      toast(`Nie udało się zapisać nagrania (${(e as Error).message}). Spróbuj jeszcze raz albo wpisz tekst.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="tdone fade">
      <header className="tdone-head">
        <p className="eyebrow">
          Trening zapisany · {fmtWeekday(info.date)} {fmtDay(info.date)}
        </p>
        <h1>{[first, info.name].filter(Boolean).join(' · ')}</h1>
      </header>
      <div className="tdone-kpis">
        <div className="tdone-kpi">
          <b className="num">
            {did} z {info.rows.length}
          </b>
          <span>ćwiczeń</span>
        </div>
        <div className="tdone-kpi">
          <b className="num">{info.duration ? `${info.duration} min` : 'brak'}</b>
          <span>czas</span>
        </div>
        <div className="tdone-kpi">
          <b className="num">{records.length}</b>
          <span>{plural(records.length, 'rekord', 'rekordy', 'rekordów')}</span>
        </div>
      </div>
      {(records.length > 0 || skipped.length > 0) && (
        <section className="tdone-card tdone-high" aria-label="Rekordy i pominięte">
          {records.map((r) => (
            <div key={r.name} className="tdone-hrow">
              <span className="tdone-name">{r.name}</span>
              <span className="tag tag-ok">rekord</span>
              <b className="num">{r.text}</b>
            </div>
          ))}
          {skipped.map((r, i) => (
            <div key={`s${i}`} className="tdone-hrow is-skip">
              <span className="tdone-name">{r.name}</span>
              <span className="muted">{r.done}</span>
            </div>
          ))}
        </section>
      )}
      <section className="tdone-card" aria-label="Plan a wykonanie">
        <button type="button" className="tdone-toggle" aria-expanded={tableOpen} onClick={() => setTableOpen(!tableOpen)}>
          <span>
            Plan a wykonanie <span className="muted">· {ok} z {info.rows.length} w całości</span>
          </span>
          <Icon name={tableOpen ? 'chevU' : 'chevD'} size={16} />
        </button>
        {tableOpen && (
          <>
            <div className="tdone-row tdone-th" aria-hidden="true">
              <span>Ćwiczenie</span>
              <span>Plan</span>
              <span>Zrobione</span>
            </div>
            {info.rows.map((r, i) => (
              <div key={i} className={`tdone-row is-${r.state}`}>
                <span className="tdone-name">
                  {r.label && <span className="ex-label">{r.label}</span>} {r.name}
                </span>
                <span className="tdone-plan">{r.plan}</span>
                <span className="tdone-done">
                  {r.state === 'ok' && <Icon name="check" size={14} />} {r.done}
                </span>
              </div>
            ))}
          </>
        )}
      </section>
      <section className="tdone-card tdone-form" aria-label="Notatka do karty">
        <span className="eyebrow">Notatka do karty</span>
        <AfterNoteInput value={note} onChange={setNote} />
      </section>
      <section className="tdone-card tdone-form" aria-label={`Wiadomość do ${first}`}>
        <span className="eyebrow">Wiadomość do: {first || 'podopiecznego'}</span>
        <textarea className="input" rows={4} value={msg} maxLength={2000} onChange={(e) => setMsg(e.target.value)} aria-label="Treść wiadomości" />
        <p className="muted small">Gotowa do wysłania, możesz ją poprawić. Trafi do rozmowy w aplikacji podopiecznego.</p>
      </section>
      <section className="tdone-card tdone-next" aria-label="Co dalej">
        <p className="tdone-visit">
          <Icon name="cal" size={16} />
          {next ? (
            <span>
              Następna wizyta: <b>{fmtDay(next.date)} {next.time}</b>
            </span>
          ) : (
            <span>Brak kolejnej wizyty w kalendarzu.</span>
          )}
        </p>
        {!next && (
          <button
            type="button"
            className="btn btn-secondary btn-block"
            onClick={() => {
              onDone();
              openModal({ kind: 'appt', clientId: info.clientId });
            }}
          >
            Umów następną wizytę
          </button>
        )}
        <button
          type="button"
          className="btn btn-secondary btn-block"
          onClick={() => {
            onDone();
            openClient(info.clientId, 'Plan');
          }}
        >
          Popraw ciężary na następny tydzień
        </button>
      </section>
      <button type="button" className="btn btn-primary btn-lg btn-block" disabled={busy} aria-busy={busy} onClick={() => void finish(true)}>
        {busy ? 'Zapisywanie…' : afterDraftEmpty(note) ? 'Wyślij wiadomość i zakończ' : 'Zapisz i wyślij'}
      </button>
      <button type="button" className="btn btn-ghost btn-block" disabled={busy} onClick={() => void finish(false)}>
        {afterDraftEmpty(note) ? 'Zakończ bez wiadomości' : 'Tylko zapisz'}
      </button>
    </div>
  );
}
