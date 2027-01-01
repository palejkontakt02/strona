import { useState } from 'react';
import { useTrainerNotes } from '../../components/chatTrainer';
import { Icon } from '../../components/ui';
import { useStore } from '../../data/store';
import type { PromiseTask } from '../../domain';
import { todayISO } from '../../lib/dates';
import { lateLabel, promisesFor } from '../../lib/later';
import { useNav } from '../../nav';
import { openInbox } from '../Inbox';
import '../../styles/rozmowa.css';

/** „Obiecane” pod dzisiejszymi wizytami: zadania zrobione z wiadomości (184). Dziś i zaległe; następne w „Później”. */
export function PromisedCard() {
  const { db, toast } = useStore();
  const { go } = useNav();
  const save = useTrainerNotes();
  const [all, setAll] = useState(false);
  const today = todayISO();
  const now = promisesFor(db.trainer_notes, db.clients, today);
  const every = promisesFor(db.trainer_notes, db.clients, today, 366);
  const list = all ? every : now;
  if (!every.length) return null;
  const set = (clientId: string, id: string, change: (p: PromiseTask) => PromiseTask | null) =>
    save(clientId, (tn) => ({ ...tn, promises: (tn.promises ?? []).flatMap((p) => (p.id === id ? (change(p) ?? []) : p)) }));
  const undone = ({ doneAt: _, ...p }: PromiseTask): PromiseTask => p;
  return (
    <section className="card span-2 prom" aria-label="Obiecane">
      <h3 className="rz-big">Obiecane</h3>
      {!list.length && <p className="muted small">Na dziś nic.</p>}
      <ul>
        {list.map(({ c, p, late }) => {
          const first = c.name.split(' ')[0];
          return (
            <li key={p.id} className={p.doneAt ? 'd' : ''}>
              <button
                type="button"
                role="checkbox"
                aria-checked={!!p.doneAt}
                aria-label={`Zrobione: ${p.text}`}
                className={`talk-chk${p.doneAt ? ' on' : ''}`}
                onClick={() => void set(c.id, p.id, (x) => (x.doneAt ? undone(x) : { ...x, doneAt: new Date().toISOString() }))}
              >
                {p.doneAt && <Icon name="check" size={18} />}
              </button>
              <button type="button" className="prom-open" onClick={() => openInbox(go, { clientId: c.id, msgId: p.msgId })} aria-label={`${p.text}, ${first}: otwórz wiadomość`}>
                <span>
                  <b>{p.text}</b>
                  <small>
                    {late ? (
                      <>
                        <i className="dot-acc" aria-hidden="true" /> {first}, {lateLabel(p.due, today)}
                      </>
                    ) : p.due > today ? (
                      `${first}, na ${new Date(`${p.due}T12:00:00`).toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'short' })}`
                    ) : (
                      `${first}${p.quote ? `, „${p.quote.length > 48 ? `${p.quote.slice(0, 47)}…` : p.quote}”` : ''}`
                    )}
                  </small>
                </span>
                <Icon name="chevR" size={18} />
              </button>
              <button
                type="button"
                className="talk-x"
                aria-label={`Usuń zadanie: ${p.text}`}
                onClick={() => {
                  void set(c.id, p.id, () => null).then(
                    (ok) =>
                      ok &&
                      toast('Zadanie usunięte.', {
                        label: 'Cofnij',
                        run: () => void save(c.id, (tn) => ({ ...tn, promises: [...(tn.promises ?? []).filter((x) => x.id !== p.id), p] })),
                      }),
                  );
                }}
              >
                <Icon name="x" size={16} />
              </button>
            </li>
          );
        })}
      </ul>
      {every.length > now.length && (
        <button type="button" className="btn btn-ghost btn-sm" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Tylko dziś' : `Później (${every.length - now.length})`}
        </button>
      )}
    </section>
  );
}
