/**
 * 116 (strona podopiecznego). Uwaga trenera do konkretnej serii z ostatniego treningu, pokazana przy tym samym
 * ćwiczeniu na kolejnym treningu. „Rozumiem” chowa ją na tym urządzeniu. Logika: lib/setComments.ts.
 */
import { useState } from 'react';
import { sessionsOf } from '../data/ops';
import { useStore } from '../data/store';
import { fmtShort } from '../format';
import { commentsForExercise } from '../lib/setComments';
import { NoteCard } from '../components/SetNotes';
import '../styles/r10-plany.css';

const KEY = 'coach.setCommentsSeen.v1';
const readSeen = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

export function SetCommentCard({ clientId, name, excludeId, before, trainer }: { clientId: string; name: string; /** Trening właśnie poprawiany. */ excludeId?: string; before?: string; /** Trener prowadzi trening: widzi uwagę, ale jej nie chowa. */ trainer?: boolean }) {
  const { db } = useStore();
  const [seen, setSeen] = useState(readSeen);
  const list = commentsForExercise(sessionsOf(db, clientId), name, { excludeId, before }).filter((c) => trainer || !seen.includes(c.key));
  if (!list.length) return null;
  const ok = () => {
    const next = [...new Set([...seen, ...list.map((c) => c.key)])].slice(-300);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* pełna pamięć przeglądarki: uwaga schowa się tylko do odświeżenia */
    }
    setSeen(next);
  };
  return (
    <aside className="r10-setnote" aria-label="Uwaga trenera z ostatniego treningu">
      <span className="eyebrow">{trainer ? 'Twoja uwaga' : 'Trener'} · do treningu z {fmtShort(list[0].sessionDate)}</span>
      {list.map((c) => c.img ? (
        <NoteCard key={c.key} x={{ coachNote: { text: c.text, at: c.at, img: c.img }, video: c.video }} title={`${name}, ${c.setNo == null ? 'rozgrzewka' : `seria ${c.setNo}`}`} />
      ) : (
        <p key={c.key}>
          <span className="muted small">
            {c.setNo == null ? 'Rozgrzewka' : `Seria ${c.setNo}`} ({c.setText}):
          </span>{' '}
          {c.text}
        </p>
      ))}
      {!trainer && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={ok}>
          Rozumiem
        </button>
      )}
    </aside>
  );
}
