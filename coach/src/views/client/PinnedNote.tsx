import { useState } from 'react';
import { Sheet } from '../../components/Sheet';
import { Icon } from '../../components/ui';
import type { Client } from '../../domain';
import { put } from '../../data/db';
import { useStore } from '../../data/store';
import { fnum } from '../../format';
import { cleanPinned } from '../../lib/liveCoach';
import { trainerNotesOf } from './Health';
import '../../styles/prowadzenie.css';

/**
 * Przypięta notatka na górze karty podopiecznego: jedna najważniejsza uwaga, zawsze na wierzchu.
 * Ta sama notatka pokazuje się w prowadzeniu treningu (pasek u góry i przy ćwiczeniu, którego dotyczy).
 * Zapis w prywatnych notatkach trenera (podopieczny jej nie widzi).
 */
export function PinnedNoteCard({ client }: { client: Client }) {
  const { db, apply } = useStore();
  const rec = trainerNotesOf(db.trainer_notes, client.id);
  const p = rec.pinned;
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState({ title: '', text: '', ex: '', limitKg: '' });
  const open = () => {
    setF({ title: p?.title ?? '', text: p?.text ?? '', ex: p?.ex ?? '', limitKg: p?.limitKg != null ? String(p.limitKg).replace('.', ',') : '' });
    setEdit(true);
  };
  const save = async (clear = false) => {
    const next = clear ? undefined : cleanPinned(f, new Date().toISOString());
    const { pinned: _old, ...rest } = rec;
    void _old;
    if (await apply([put('trainer_notes', next ? { ...rest, pinned: next } : rest)], next ? 'Notatka przypięta.' : 'Notatka odpięta.')) setEdit(false);
  };
  return (
    <>
      {p ? (
        <section className="pin-card" aria-label="Przypięta notatka">
          <div className="pin-card-head">
            <b>{p.title}</b>
            <span className="tag tag-warn">przypięta</span>
          </div>
          {p.text && <p className="pin-card-text">{p.text}</p>}
          {(p.ex || p.limitKg) && (
            <p className="muted small pin-card-meta">
              {p.ex ? `Dotyczy: ${p.ex}` : ''}
              {p.ex && p.limitKg ? ' · ' : ''}
              {p.limitKg ? `limit ${fnum(p.limitKg)} kg` : ''}
            </p>
          )}
          <button type="button" className="link small" onClick={open}>
            Zmień albo odepnij notatkę
          </button>
        </section>
      ) : (
        <button type="button" className="link small pin-add" onClick={open}>
          <Icon name="plus" size={14} /> Przypnij najważniejszą uwagę (widać ją też w treningu)
        </button>
      )}
      {edit && (
        <Sheet label="Przypięta notatka" onClose={() => setEdit(false)}>
          <h2>Przypięta notatka</h2>
          <p className="muted small lt-sub">Jedna najważniejsza uwaga o {client.name.split(' ')[0]}. Widzisz ją tylko Ty: na karcie i przez cały trening.</p>
          <label className="field">
            <span>Krótko (pasek w treningu)</span>
            <input className="input" value={f.title} maxLength={80} placeholder="np. Przepuklina L5: osiowo do 60 kg" onChange={(e) => setF({ ...f, title: e.target.value })} />
          </label>
          <label className="field">
            <span>Szczegóły (opcjonalnie)</span>
            <textarea className="input" rows={3} value={f.text} maxLength={600} placeholder="np. Bez skłonów z rotacją. Martwy ciąg tylko z podwyższenia." onChange={(e) => setF({ ...f, text: e.target.value })} />
          </label>
          <label className="field">
            <span>Których ćwiczeń dotyczy (fragmenty nazw po przecinku)</span>
            <input className="input" value={f.ex} maxLength={200} placeholder="np. martwy ciąg, przysiad" onChange={(e) => setF({ ...f, ex: e.target.value })} />
          </label>
          <label className="field">
            <span>Limit ciężaru przy tych ćwiczeniach (kg, opcjonalnie)</span>
            <input className="input" inputMode="decimal" value={f.limitKg} placeholder="np. 60" onChange={(e) => setF({ ...f, limitKg: e.target.value })} />
          </label>
          <button type="button" className="btn btn-primary btn-lg btn-block" disabled={!f.title.trim() && !f.text.trim()} onClick={() => void save()}>
            {p ? 'Zapisz zmiany' : 'Przypnij'}
          </button>
          {p && (
            <button type="button" className="btn btn-ghost btn-block" onClick={() => void save(true)}>
              Odepnij notatkę
            </button>
          )}
        </Sheet>
      )}
    </>
  );
}
