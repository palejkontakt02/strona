import { useState } from 'react';
import { useStore } from '../data/store';
import type { Client, TalkItem } from '../domain';
import { uid } from '../format';
import { openTalk, TALK_LEN, TALK_MAX, talkForStart, withoutDone } from '../lib/chatOps';
import { localDay, todayISO } from '../lib/dates';
import { notesOf, useTrainerNotes } from './chatTrainer';
import { SheetHead } from './ChatLater';
import { Sheet } from './Sheet';
import { Icon } from './ui';
import '../styles/rozmowa.css';

/* „Do omówienia na treningu” (183). Wspólne tematy: clients.data.talk, prywatne trenera: trainer_notes.data.talk. */

const weekday = (iso: string) => new Date(iso).toLocaleDateString('pl-PL', { weekday: 'long' });
const isToday = (at: string) => localDay(at) === todayISO();
const clean = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, TALK_LEN);

/** Dodawanie, usuwanie i odhaczanie od strony trenera. */
export function useTrainerTalk(client: Client) {
  const { db, chatOp, toast } = useStore();
  const saveNotes = useTrainerNotes();
  const priv = notesOf(db, client.id).talk ?? [];
  const items = [...talkForStart(client.talk, isToday).map((x) => ({ ...x, secret: false })), ...talkForStart(priv, isToday).map((x) => ({ ...x, secret: true }))].sort((a, b) => a.at.localeCompare(b.at));
  const now = () => new Date().toISOString();
  const add = async (text: string, secret: boolean): Promise<boolean> => {
    const t = clean(text);
    if (!t) return false;
    if (openTalk(secret ? priv : client.talk).length >= TALK_MAX) {
      toast(`Najwyżej ${TALK_MAX} tematów naraz. Odhacz albo usuń któryś.`);
      return false;
    }
    const x: TalkItem = { id: uid(), text: t, by: 'trainer', at: now() };
    return secret ? saveNotes(client.id, (tn) => ({ ...tn, talk: [...(tn.talk ?? []).filter((y) => !y.doneAt || isToday(y.doneAt)), x] })) : chatOp({ t: 'talk', clientId: client.id, by: 'trainer', op: 'add', id: x.id, text: t, at: x.at }, `Temat na trening: ${t.slice(0, 40)}`);
  };
  const toggle = (x: TalkItem & { secret: boolean }) =>
    x.secret
      ? saveNotes(client.id, (tn) => ({ ...tn, talk: (tn.talk ?? []).map((y) => (y.id !== x.id ? y : y.doneAt ? withoutDone(y) : { ...y, doneAt: now() })) }))
      : chatOp({ t: 'talk', clientId: client.id, by: 'trainer', op: x.doneAt ? 'undone' : 'done', id: x.id, at: now() }, `Temat na trening: ${x.text.slice(0, 40)}`);
  const remove = (x: TalkItem & { secret: boolean }) =>
    x.secret ? saveNotes(client.id, (tn) => ({ ...tn, talk: (tn.talk ?? []).filter((y) => y.id !== x.id) })) : chatOp({ t: 'talk', clientId: client.id, by: 'trainer', op: 'del', id: x.id, at: now() }, `Temat na trening: ${x.text.slice(0, 40)}`);
  return { items, open: items.filter((x) => !x.doneAt).length, add, toggle, remove };
}

/** Lista trenera: odhaczanie, prywatne z kłódką, dopisywanie. */
export function TrainerTalk({ client, title = 'Zanim zaczniecie', bare, initial = '' }: { client: Client; /** Tekst wpisany na start (z wiadomości). */ initial?: string; title?: string; /** Bez listy, gdy pusto: sam przycisk dopisania. */ bare?: boolean }) {
  const t = useTrainerTalk(client);
  const [text, setText] = useState(initial);
  const [secret, setSecret] = useState(false);
  const [adding, setAdding] = useState(!bare);
  const first = client.name.split(' ')[0];
  const submit = async () => {
    if (await t.add(text, secret)) setText('');
  };
  if (bare && !t.items.length && !adding)
    return (
      <button type="button" className="btn btn-ghost btn-sm talk-open" onClick={() => setAdding(true)}>
        <Icon name="plus" size={16} /> Dopisz temat do omówienia
      </button>
    );
  return (
    <section className="talk" aria-label="Do omówienia">
      <span className="talk-h">{title}</span>
      {t.items.length === 0 && <p className="talk-none">Brak tematów.</p>}
      <ul>
        {t.items.map((x) => (
          <li key={x.id} className={x.doneAt ? 'd' : ''}>
            <button type="button" role="checkbox" aria-checked={!!x.doneAt} aria-label={x.text} className={`talk-chk${x.doneAt ? ' on' : ''}`} onClick={() => void t.toggle(x)}>
              {x.doneAt && <Icon name="check" size={20} />}
            </button>
            <p>
              <span>{x.text}</span>
              <small>
                {x.secret ? (
                  <>
                    <Icon name="lock" size={15} /> widzisz tylko Ty
                  </>
                ) : (
                  `${x.by === 'trainer' ? 'Ty' : first}, ${weekday(x.at)}`
                )}
              </small>
            </p>
            <button type="button" className="talk-x" aria-label={`Usuń temat: ${x.text}`} onClick={() => void t.remove(x)}>
              <Icon name="x" size={16} />
            </button>
          </li>
        ))}
      </ul>
      {adding ? (
        <form
          className="talk-add"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <input value={text} maxLength={TALK_LEN} onChange={(e) => setText(e.target.value)} placeholder="Dopisz temat…" aria-label="Nowy temat" />
          <button type="button" className={`talk-lock${secret ? ' on' : ''}`} aria-pressed={secret} title={secret ? 'Widzisz tylko Ty' : `${first} też zobaczy`} onClick={() => setSecret(!secret)}>
            <Icon name="lock" size={18} />
            <span>{secret ? 'tylko Ty' : 'wspólny'}</span>
          </button>
          <button type="submit" className="talk-plus" aria-label="Dodaj temat" disabled={!text.trim()}>
            <Icon name="plus" size={20} />
          </button>
        </form>
      ) : (
        <button type="button" className="talk-more" onClick={() => setAdding(true)}>
          <Icon name="plus" size={16} /> Dopisz temat
        </button>
      )}
    </section>
  );
}

export function TrainerTalkSheet({ client, initial, onClose }: { client: Client; initial?: string; onClose: () => void }) {
  return (
    <Sheet label="Do omówienia na treningu" onClose={onClose}>
      <SheetHead title="Do omówienia na treningu" onClose={onClose} />
      <TrainerTalk client={client} title="Na najbliższy trening" initial={initial} />
      <p className="muted small">Lista pokaże się sama przed pierwszą serią. Nieodhaczone przejdą na następny raz.</p>
    </Sheet>
  );
}

/** Podopieczny: wspólna lista. `readOnly`: podgląd trenera, nic nie zapisuje. */
export function ClientTalkSheet({ client, coach, next, readOnly, onClose }: { client: Client; coach: string; next?: string; readOnly?: boolean; onClose: () => void }) {
  const { chatOp, toast } = useStore();
  const [text, setText] = useState('');
  const list = openTalk(client.talk);
  const add = async () => {
    const t = clean(text);
    if (!t) return;
    if (list.length >= TALK_MAX) return toast(`Najwyżej ${TALK_MAX} tematów naraz.`);
    setText('');
    if (!(await chatOp({ t: 'talk', clientId: client.id, by: 'client', op: 'add', id: uid(), text: t, at: new Date().toISOString() }, `Temat na trening: ${t.slice(0, 40)}`))) setText(t);
  };
  return (
    <Sheet label="O czym pogadamy?" onClose={onClose}>
      <div className="ctalk">
        <div className="between ctalk-bar">
          <span>{next ? 'Następny trening' : 'Na najbliższy trening'}</span>
          <span className="row-inline">
            {next}
            <button type="button" className="icon-btn" aria-label="Zamknij" onClick={onClose}>
              <Icon name="x" />
            </button>
          </span>
        </div>
        <h2 className="ctalk-h rz-big">O czym pogadamy?</h2>
        {list.length ? (
          <ul className="ctalk-list">
            {list.map((x) => (
              <li key={x.id}>
                <span>
                  {x.text}
                  <small>
                    {x.by === 'client' ? 'Ty' : coach}, {weekday(x.at)}
                  </small>
                </span>
                {x.by === 'client' && !readOnly && (
                  <button type="button" className="icon-btn" aria-label={`Usuń temat: ${x.text}`} onClick={() => void chatOp({ t: 'talk', clientId: client.id, by: 'client', op: 'del', id: x.id, at: new Date().toISOString() }, `Temat na trening: ${x.text.slice(0, 40)}`)}>
                    <Icon name="x" size={16} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Jeszcze pusto. Pytanie o ćwiczenie, buty, wyjazd: dopisz, zanim wyleci z głowy.</p>
        )}
        {!readOnly && (
          <form
            className="ctalk-add"
            onSubmit={(e) => {
              e.preventDefault();
              void add();
            }}
          >
            <input value={text} maxLength={TALK_LEN} onChange={(e) => setText(e.target.value)} placeholder="Dopisz temat…" aria-label="Nowy temat" />
            <button type="submit" aria-label="Dodaj temat" disabled={!text.trim()}>
              <Icon name="plus" size={20} />
            </button>
          </form>
        )}
        <p className="muted small">{coach} zobaczy to przed rozgrzewką.</p>
      </div>
    </Sheet>
  );
}

/** Nad „Zaczynamy”: co stanie się z nieodhaczonymi. */
export function TalkNote({ client }: { client: Client }) {
  return useTrainerTalk(client).open ? <p className="muted small talk-note">Nieodhaczone przejdą na następny raz.</p> : null;
}
