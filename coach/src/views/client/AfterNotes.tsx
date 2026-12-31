import { useState } from 'react';
import { AfterNoteAudio, AfterNoteInput, afterDraftEmpty, afterNoteFrom, emptyAfterDraft, type AfterDraft } from '../../components/AfterNote';
import { Sheet } from '../../components/Sheet';
import { Card, Icon } from '../../components/ui';
import type { Client, ClinicalNote } from '../../domain';
import { deleteChatMedia } from '../../data/chatMedia';
import { put } from '../../data/db';
import { useStore } from '../../data/store';
import { fmtDay, fmtWeekday } from '../../format';
import { todayISO } from '../../lib/dates';
import { trainerNotesOf } from './Health';

/**
 * Notatki po treningu w karcie podopiecznego: nagranie głosowe (do 20 s) albo tekst, z etykietami.
 * Trafiają tu z ekranu „Trening zapisany” i z przycisku na karcie. Prywatne (notatki trenera).
 */
export function AfterNotesCard({ client }: { client: Client }) {
  const { db, apply, ask, toast } = useStore();
  const rec = trainerNotesOf(db.trainer_notes, client.id);
  const notes = (rec.visits ?? []).filter((v) => v.after).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<AfterDraft>(emptyAfterDraft);
  const [busy, setBusy] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [all, setAll] = useState(false);
  const saveVisits = (visits: ClinicalNote[], msg: string) => apply([put('trainer_notes', { ...trainerNotesOf(db.trainer_notes, client.id), visits })], msg);
  const add = async () => {
    if (afterDraftEmpty(draft) || busy) return;
    setBusy(true);
    try {
      const note = await afterNoteFrom(draft, client.id, todayISO());
      if (await saveVisits([...(rec.visits ?? []), note], 'Notatka zapisana w karcie.')) {
        setAdding(false);
        setDraft(emptyAfterDraft());
      }
    } catch (e) {
      toast(`Nie udało się zapisać nagrania (${(e as Error).message}).`);
    } finally {
      setBusy(false);
    }
  };
  const sessionName = (id?: string) => (id ? db.sessions.find((s) => s.id === id)?.workoutName : undefined);
  const shown = all ? notes : notes.slice(0, 3);
  return (
    <Card
      title="Notatki po treningu"
      className="an-card"
      action={
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAdding(true)}>
          <Icon name="mic" size={14} /> Dodaj notatkę
        </button>
      }
    >
      {notes.length === 0 && <p className="muted small">Jeszcze nic. Po treningu nagraj 20 sekund albo wpisz dwa zdania: następnym razem zobaczysz je przed pierwszą serią.</p>}
      <ul className="an-list">
        {shown.map((n) => (
          <li key={n.id} className="an-item">
            <div className="an-item-head">
              <b>
                {fmtWeekday(n.date)} {fmtDay(n.date)}
              </b>
              <span className="muted small">po treningu{sessionName(n.sessionId) ? ` · ${sessionName(n.sessionId)}` : ''}</span>
            </div>
            {n.audio && <AfterNoteAudio media={n.audio} />}
            {editId === n.id ? (
              <div className="an-edit">
                <textarea className="input" rows={3} value={editText} maxLength={4000} onChange={(e) => setEditText(e.target.value)} aria-label="Treść notatki" />
                <div className="actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={async () => {
                      const text = editText.trim() || (n.audio ? 'Notatka głosowa' : '');
                      if (!text) return toast('Wpisz treść albo usuń notatkę.');
                      if (await saveVisits((rec.visits ?? []).map((v) => (v.id === n.id ? { ...v, text } : v)), 'Notatka poprawiona.')) setEditId(null);
                    }}
                  >
                    Zapisz
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditId(null)}>
                    Anuluj
                  </button>
                </div>
              </div>
            ) : (
              !(n.audio && n.text === 'Notatka głosowa') && <p className="an-text">{n.text}</p>
            )}
            {n.tags?.length ? (
              <p className="an-tags">
                {n.tags.map((t) => (
                  <span key={t} className="tag tag-muted">
                    {t}
                  </span>
                ))}
              </p>
            ) : null}
            {editId !== n.id && (
              <div className="an-item-actions">
                <button
                  type="button"
                  className="link small"
                  onClick={() => {
                    setEditId(n.id);
                    setEditText(n.audio && n.text === 'Notatka głosowa' ? '' : n.text);
                  }}
                >
                  {n.audio && n.text === 'Notatka głosowa' ? 'Dopisz tekst' : 'Popraw'}
                </button>
                <button
                  type="button"
                  className="link small muted"
                  onClick={async () => {
                    if (!(await ask('Usunąć tę notatkę po treningu?', { confirm: 'Usuń' }))) return;
                    if ((await saveVisits((rec.visits ?? []).filter((v) => v.id !== n.id), 'Notatka usunięta.')) && n.audio) void deleteChatMedia(n.audio);
                  }}
                >
                  Usuń
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {notes.length > 3 && (
        <button type="button" className="link small" onClick={() => setAll(!all)}>
          {all ? 'Pokaż mniej' : `Pokaż wszystkie (${notes.length})`}
        </button>
      )}
      {adding && (
        <Sheet label="Notatka po treningu" onClose={() => setAdding(false)}>
          <h2>Notatka · {client.name}</h2>
          <p className="muted small lt-sub">Nagraj do 20 sekund albo wpisz tekst. Widzisz ją tylko Ty.</p>
          <AfterNoteInput value={draft} onChange={setDraft} />
          <button type="button" className="btn btn-primary btn-lg btn-block" disabled={afterDraftEmpty(draft) || busy} aria-busy={busy} onClick={() => void add()}>
            {busy ? 'Zapisywanie…' : 'Zapisz w karcie'}
          </button>
          <button type="button" className="btn btn-ghost btn-block" onClick={() => setAdding(false)}>
            Anuluj
          </button>
        </Sheet>
      )}
    </Card>
  );
}
