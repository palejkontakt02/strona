/**
 * 116. Komentarz trenera do konkretnej serii. Trener przy przeglądzie treningu wybiera serię i pisze uwagę:
 * „pokaż następnym razem” (podopieczny zobaczy ją przy tym ćwiczeniu na kolejnym treningu) albo „prywatny”
 * (zostaje tylko w notatkach trenera). Logika: lib/setComments.ts.
 */
import { useState } from 'react';
import type { SessionExercise, TrainingSession } from '../domain';
import { put } from '../data/db';
import { deleteClientFile } from '../data/files';
import { useStore } from '../data/store';
import { MAX_SET_NOTE, setNoteId, setShort, withPrivateSetNote, withSetComment, workNo } from '../lib/setComments';
import { Icon } from './ui';
import '../styles/r10-plany.css';

export function SetComments({ session, exIndex, e }: { session: TrainingSession; exIndex: number; e: SessionExercise }) {
  const { db, apply } = useStore();
  const log = e.setsLog ?? [];
  const tn = db.trainer_notes.find((n) => n.id === session.clientId);
  const priv = (i: number) => tn?.setNotes?.find((x) => x.id === setNoteId(session.id, exIndex, i));
  const [open, setOpen] = useState<number | null>(null);
  const [text, setText] = useState('');
  const [mode, setMode] = useState<'next' | 'private'>('next');
  if (!log.length || e.cardio) return null;
  const label = (i: number) => {
    const n = workNo(log, i);
    return `${n == null ? 'Rozgrzewka' : `Seria ${n}`} · ${setShort(log[i])}`;
  };
  const start = (i: number) => {
    const pub = log[i].coachNote?.text;
    const pr = priv(i)?.text;
    setOpen(i);
    setText(pub ?? pr ?? '');
    setMode(pub || !pr ? 'next' : 'private');
  };
  const save = async (i: number, value: string) => {
    const id = setNoteId(session.id, exIndex, i);
    const base = tn ?? { id: session.clientId, clientId: session.clientId };
    const pub = mode === 'next' ? value : '';
    const pr = mode === 'private' ? value : '';
    const changes = [
      ...(pub.trim() !== (log[i].coachNote?.text ?? '') ? [put('sessions', withSetComment(session, exIndex, i, pub))] : []),
      ...(pr.trim() !== (priv(i)?.text ?? '') ? [put('trainer_notes', withPrivateSetNote(base, id, pr))] : []),
    ];
    if (!changes.length) return setOpen(null);
    const msg = !value.trim() ? 'Komentarz usunięty.' : mode === 'next' ? 'Zapisano. Podopieczny zobaczy to przy tym ćwiczeniu następnym razem.' : 'Zapisano w prywatnych notatkach.';
    const img = log[i].coachNote?.img;
    if (await apply(changes, msg)) {
      if (img && !pub.trim()) void deleteClientFile(img);
      setOpen(null);
    }
  };
  const noted = log.map((x, i) => ({ i, pub: x.coachNote?.text, pr: priv(i)?.text })).filter((x) => x.pub || x.pr);
  return (
    <div className="r10-sc">
      {noted.map((x) =>
        open === x.i ? null : (
          <button key={x.i} type="button" className="r10-sc-note" onClick={() => start(x.i)} aria-label={`Zmień komentarz: ${label(x.i)}`}>
            <span className="eyebrow">
              {label(x.i)}{log[x.i].coachNote?.img ? ' · z rysunkiem' : ''} · {x.pub ? 'zobaczy następnym razem' : 'prywatny'}
            </span>
            <span>{x.pub ?? x.pr}</span>
          </button>
        ),
      )}
      {open == null ? (
        <label className="r10-sc-pick">
          <Icon name="chat" size={14} />
          <span className="r10-sr">Komentarz do serii: {e.name}</span>
          <select
            className="input"
            value=""
            onChange={(ev) => ev.target.value !== '' && start(Number(ev.target.value))}
            aria-label={`Komentarz do serii: ${e.name}`}
          >
            <option value="">Komentarz do serii…</option>
            {log.map((_, i) => (
              <option key={i} value={i}>
                {label(i)}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <div className="r10-sc-form">
          <span className="eyebrow">{label(open)}</span>
          <textarea className="input" rows={3} maxLength={MAX_SET_NOTE} value={text} onChange={(ev) => setText(ev.target.value)} placeholder="Np. kolana uciekają do środka. Zostań na tym ciężarze." aria-label={`Komentarz: ${label(open)}`} autoFocus />
          <div className="r10-chips" role="group" aria-label="Kto zobaczy komentarz">
            <button type="button" className={`chip ${mode === 'next' ? 'active' : ''}`} aria-pressed={mode === 'next'} onClick={() => setMode('next')}>
              pokaż następnym razem
            </button>
            <button type="button" className={`chip ${mode === 'private' ? 'active' : ''}`} aria-pressed={mode === 'private'} onClick={() => setMode('private')}>
              prywatny
            </button>
          </div>
          <div className="pt-actions">
            {(log[open].coachNote?.text || priv(open)?.text) && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void save(open, '')}>
                Usuń
              </button>
            )}
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(null)}>
              Anuluj
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void save(open, text)}>
              Zapisz uwagę do serii
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
