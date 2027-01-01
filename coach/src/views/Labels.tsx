/**
 * 208. Własne etykiety osób: duże słowa nad listą podopiecznych (dotknięcie zawęża listę), dopisywanie osób i wiadomość
 * do wszystkich z etykietą. Etykiety są w prywatnych notatkach trenera. Logika: lib/labels.ts.
 */
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Sheet } from '../components/Sheet';
import { Avatar, Icon } from '../components/ui';
import { put, type Change } from '../data/db';
import { useStore } from '../data/store';
import type { Client } from '../domain';
import { plural } from '../format';
import { cleanLabel, isHealthWord, LABEL_MAX, labelCounts, labelSize, LABELS_PER_PERSON, sameLabel, withLabel, type LabelCount } from '../lib/labels';
import { BroadcastModal } from './Broadcast';
import { trainerNotesOf } from './client/Health';
import '../styles/b7-f.css';

const TOP = 4;

export function useLabels(): LabelCount[] {
  const { db } = useStore();
  return labelCounts(db.clients, db.trainer_notes);
}

export function LabelCloud({ active, onPick }: { active: string; onPick: (l: string) => void }) {
  const labels = useLabels();
  const [all, setAll] = useState(false);
  const [edit, setEdit] = useState<LabelCount | 'new' | null>(null);
  const [write, setWrite] = useState('');
  const { db } = useStore();
  const max = labels[0]?.ids.length ?? 1;
  const cur = labels.find((l) => active && sameLabel(l.label, active));
  const shown = all ? labels : labels.filter((l, i) => i < TOP || l === cur);
  const live = cur ? db.clients.filter((c) => c.status === 'aktywny' && cur.ids.includes(c.id)).length : 0;
  return (
    <div className="lb-box">
      {labels.length > 0 && (
        <div className="lb-cloud" role="group" aria-label="Etykiety">
          {shown.map((l) => (
            <button key={l.label} type="button" aria-pressed={l === cur} className={l === cur ? 'on' : ''} style={{ fontSize: labelSize(l.ids.length, max, l.label) }} onClick={() => onPick(l === cur ? '' : l.label)}>
              {l.label}
              <sup>{l.ids.length}</sup>
            </button>
          ))}
        </div>
      )}
      <div className="lb-row">
        {labels.length > TOP && (
          <button type="button" className="link small" onClick={() => setAll(!all)}>
            {all ? 'Mniej' : `Wszystkie etykiety (${labels.length})`}
          </button>
        )}
        {cur ? (
          <>
            <button type="button" className="btn btn-primary btn-sm" disabled={!live} title={live ? undefined : 'Nikt z tą etykietą nie jest teraz aktywny'} onClick={() => setWrite(cur.label)}>
              <Icon name="mail" size={14} /> {live === 1 ? 'Napisz do tej osoby' : `Napisz do tych ${live} osób`}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEdit(cur)}>
              Zmień
            </button>
          </>
        ) : (
          <button type="button" className="link small" onClick={() => setEdit('new')}>
            <Icon name="plus" size={14} /> Nowa etykieta
          </button>
        )}
      </div>
      {edit && createPortal(<LabelSheet label={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} onSaved={(l) => onPick(l)} />, document.body)}
      {write && createPortal(<BroadcastModal label={write} onClose={() => setWrite('')} />, document.body)}
    </div>
  );
}

/** Ostrzeżenie o słowie zdrowotnym z przeniesieniem do wywiadu (pole „schorzenia”, tylko trener). */
function HealthWarn({ word, people, onMoved, onChange }: { word: string; people: Client[]; onMoved: () => void; onChange: () => void }) {
  const { apply, latestDb } = useStore();
  const move = async () => {
    const notes = latestDb().trainer_notes;
    const changes: Change[] = people.map((c) => {
      const tn = trainerNotesOf(notes, c.id);
      const old = tn.health?.conditions?.trim() ?? '';
      return put('trainer_notes', { ...tn, health: { ...tn.health, conditions: old.toLowerCase().includes(word.toLowerCase()) ? old : [old, word].filter(Boolean).join(', ') } });
    });
    if (await apply(changes, `Zapisane w karcie zdrowia: ${people.map((c) => c.name).join(', ')}.`)) onMoved();
  };
  return (
    <div className="lb-warn" role="alert">
      <Icon name="alert" size={20} />
      <div>
        <b>To informacja o zdrowiu</b>
        <p className="muted small">Etykiety widać na liście, także gdy ktoś patrzy Ci przez ramię. Wpisz ją w karcie, w zakładce Zdrowie.</p>
        {!people.length && <p className="small">Zaznacz niżej, kogo dotyczy.</p>}
      </div>
      <div className="f-stack">
        <button type="button" className="btn btn-primary btn-block" disabled={!people.length} onClick={() => void move()}>
          Przenieś do karty zdrowia
        </button>
        <button type="button" className="btn btn-ghost btn-block" onClick={onChange}>
          Zmień słowo
        </button>
      </div>
    </div>
  );
}

/** Nowa etykieta albo zmiana istniejącej: słowo i osoby. */
function LabelSheet({ label, onClose, onSaved }: { label?: LabelCount; onClose: () => void; onSaved: (l: string) => void }) {
  const { db, apply, latestDb, ask, toast } = useStore();
  const [word, setWord] = useState(label?.label ?? '');
  const [ids, setIds] = useState<string[]>(label?.ids ?? []);
  const input = useRef<HTMLInputElement>(null);
  const w = cleanLabel(word);
  const bad = !!w && isHealthWord(w);
  const people = db.clients.filter((c) => c.status !== 'zakończony').sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  const write = async (name: string, who: string[]) => {
    const notes = latestDb().trainer_notes;
    const changes: Change[] = [];
    let full = 0;
    for (const c of people) {
      const tn = trainerNotesOf(notes, c.id);
      let next = tn;
      if (label) next = withLabel(next, label.label, false);
      const has = who.includes(c.id);
      if (has && (next.labels ?? []).filter((x) => !sameLabel(x, name)).length >= LABELS_PER_PERSON) full++;
      next = withLabel(next, name, has);
      if (JSON.stringify(next.labels ?? []) !== JSON.stringify(tn.labels ?? [])) changes.push(put('trainer_notes', next));
    }
    if (full) {
      toast(`Najwyżej ${LABELS_PER_PERSON} etykiet na osobę.`);
      return false;
    }
    return !changes.length || apply(changes, who.length ? 'Etykieta zapisana.' : 'Etykieta usunięta.');
  };
  const save = async () => {
    if (!w || bad || !ids.length) return;
    if (await write(w, ids)) {
      onSaved(w);
      onClose();
    }
  };
  return (
    <Sheet label={label ? 'Zmień etykietę' : 'Nowa etykieta'} onClose={onClose}>
      <h2>{label ? 'Zmień etykietę' : 'Nowa etykieta'}</h2>
      <input ref={input} className="input lb-input" value={word} maxLength={LABEL_MAX} autoFocus={!label} placeholder="np. rano, online, zawody" aria-label="Etykieta" onChange={(e) => setWord(e.target.value)} />
      {bad && <HealthWarn word={w} people={people.filter((c) => ids.includes(c.id))} onMoved={onClose} onChange={() => (setWord(''), input.current?.focus())} />}
      <ul className="lb-people" aria-label="Osoby z etykietą">
        {people.map((c) => {
          const on = ids.includes(c.id);
          return (
            <li key={c.id}>
              <label>
                <input type="checkbox" checked={on} onChange={() => setIds(on ? ids.filter((x) => x !== c.id) : [...ids, c.id])} />
                <Avatar name={c.name} size={28} />
                <b className="grow">{c.name}</b>
                {c.status === 'pauza' && <span className="muted small">pauza</span>}
              </label>
            </li>
          );
        })}
        {!people.length && <li className="muted small">Najpierw dodaj podopiecznego.</li>}
      </ul>
      {!bad && (
        <button type="button" className="btn btn-primary btn-lg btn-block lb-save" disabled={!w || !ids.length} onClick={() => void save()}>
          {ids.length ? `Zapisz dla ${ids.length} ${plural(ids.length, 'osoby', 'osób', 'osób')}` : 'Zaznacz osoby'}
        </button>
      )}
      {label && (
        <button
          type="button"
          className="btn btn-ghost btn-block"
          onClick={async () => {
            if (!(await ask(`Usunąć etykietę „${label.label}” u wszystkich osób?`, { confirm: 'Usuń etykietę' }))) return;
            if (await write(label.label, [])) {
              onSaved('');
              onClose();
            }
          }}
        >
          Usuń etykietę
        </button>
      )}
    </Sheet>
  );
}

/** Etykiety na karcie osoby (pod nagłówkiem): widać je od razu, dotknięcie otwiera wybór. */
export function ClientLabels({ client }: { client: Client }) {
  const { db, apply, latestDb } = useStore();
  const labels = useLabels();
  const mine = trainerNotesOf(db.trainer_notes, client.id).labels ?? [];
  const [open, setOpen] = useState(false);
  const [word, setWord] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const w = cleanLabel(word);
  const bad = !!w && isHealthWord(w);
  const full = mine.length >= LABELS_PER_PERSON;
  const set = (l: string, on: boolean) => apply([put('trainer_notes', withLabel(trainerNotesOf(latestDb().trainer_notes, client.id), l, on))]);
  return (
    <>
      <button type="button" className="lb-mine" onClick={() => setOpen(true)} aria-label={mine.length ? `Etykiety: ${mine.join(', ')}. Zmień` : 'Dodaj etykietę'}>
        {mine.map((l) => (
          <span key={l}>{l}</span>
        ))}
        <em>
          <Icon name="plus" size={13} /> {mine.length ? '' : 'etykieta'}
        </em>
      </button>
      {open && (
        <Sheet label="Etykiety" onClose={() => setOpen(false)}>
          <h2>Etykiety</h2>
          <p className="muted small">{client.name}. Widzisz je tylko Ty.</p>
          <div className="chips">
            {[...labels.map((l) => l.label), ...mine.filter((m) => !labels.some((l) => sameLabel(l.label, m)))].map((l) => {
              const on = mine.some((m) => sameLabel(m, l));
              return (
                <button key={l} type="button" aria-pressed={on} disabled={!on && full} className={`chip ${on ? 'active' : ''}`} onClick={() => void set(l, !on)}>
                  {l}
                </button>
              );
            })}
          </div>
          <form
            className="lb-add"
            onSubmit={(e) => {
              e.preventDefault();
              if (w && !bad && !full) void set(w, true).then((ok) => ok && setWord(''));
            }}
          >
            <input ref={input} className="input lb-input" value={word} maxLength={LABEL_MAX} placeholder="Nowe słowo" aria-label="Nowa etykieta" onChange={(e) => setWord(e.target.value)} />
            {!bad && (
              <button type="submit" className="btn btn-primary btn-block" disabled={!w || full}>
                Dodaj
              </button>
            )}
          </form>
          {full && <p className="muted small">Najwyżej {LABELS_PER_PERSON} etykiet na osobę.</p>}
          {bad && <HealthWarn word={w} people={[client]} onMoved={() => setWord('')} onChange={() => (setWord(''), input.current?.focus())} />}
        </Sheet>
      )}
    </>
  );
}
