/**
 * 205. „Odezwij się we wrześniu”: miesiąc, notatka do siebie i zgoda przy końcu współpracy; potem karta na Pulpicie.
 * Dane leżą w prywatnych notatkach trenera (lib/recontact.ts). Usuwanie zawsze potwierdza trener.
 */
import { useState } from 'react';
import { CallOrWrite } from '../../components/CallOrWrite';
import { Sheet } from '../../components/Sheet';
import { useTrash } from '../../components/Trash';
import { put } from '../../data/db';
import { sessionsOf } from '../../data/ops';
import { useStore } from '../../data/store';
import type { Client } from '../../domain';
import { clientDeleteChanges } from '../../lib/clientDelete';
import { todayISO } from '../../lib/dates';
import { pastForm } from '../../lib/gender';
import { dayMonth } from '../../lib/pause';
import { defaultDeleteAfter, inMonth, laterRecontact, minDelete, MONTHS_SHORT, monthOption, recontactProblem, recontactsDue, withRecontact, type Recontact, type RecontactDue } from '../../lib/recontact';
import { useNav } from '../../nav';
import { openInbox } from '../Inbox';
import { trainerNotesOf } from './Health';
import '../../styles/b7-f.css';

const dayYear = (d: string) => `${dayMonth(d)} ${d.slice(0, 4)}`;
const MONTH_FULL = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];

export function RecontactForm({ client, initial, submitLabel, onSave, onSkip, skipLabel }: { client: Client; initial?: Recontact; submitLabel: string; onSave: (r: Recontact) => void; onSkip?: () => void; skipLabel?: string }) {
  const today = todayISO();
  const first = client.name.split(' ')[0];
  const [month, setMonth] = useState<Recontact['month'] | ''>(initial?.month ?? '');
  const [note, setNote] = useState(initial?.note ?? '');
  // zgoda zawsze zaznaczana na nowo: to osobne potwierdzenie przy każdym zapisie
  const [consent, setConsent] = useState(false);
  const [own, setOwn] = useState(initial?.deleteAfter ?? '');
  const [editDate, setEditDate] = useState(false);
  const deleteAfter = own || (month ? defaultDeleteAfter(month) : '');
  const problem = recontactProblem({ month: month || undefined, consent, deleteAfter });
  return (
    <>
      <h2>Kiedy się odezwać?</h2>
      <div className="rc-months" role="radiogroup" aria-label="Miesiąc kontaktu">
        {MONTHS_SHORT.map((m, i) => {
          const ym = monthOption(i + 1, today);
          const on = !!month && ym === month;
          return (
            <button key={m} type="button" role="radio" aria-checked={on} aria-label={`${MONTH_FULL[i]}${ym ? ` ${ym.slice(0, 4)}` : ', bieżący miesiąc'}`} disabled={!ym} className={on ? 'on' : ''} onClick={() => (setMonth(ym!), setOwn(''))}>
              {m}
              {ym && ym.slice(0, 4) !== today.slice(0, 4) && <small>{ym.slice(0, 4)}</small>}
            </button>
          );
        })}
      </div>
      <label className="field">
        <span>O czym wtedy porozmawiać</span>
        <textarea className="input" rows={3} maxLength={600} value={note} placeholder="np. Od września chce wrócić na dwa razy w tygodniu, rano." onChange={(e) => setNote(e.target.value)} />
      </label>
      <p className="muted small">Notatkę widzisz tylko Ty.</p>
      <label className="tp-check">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>
          {first} {pastForm(client, 'zgodziła się', 'zgodził się')} na kontakt.{deleteAfter ? ` Dane usuniemy ${dayYear(deleteAfter)}.` : ''}
        </span>
      </label>
      {deleteAfter &&
        (editDate ? (
          <label className="field">
            <span>Dane usuniemy</span>
            <input className="input" type="date" value={deleteAfter} min={minDelete(today)} onChange={(e) => setOwn(e.target.value)} />
          </label>
        ) : (
          <button type="button" className="link small" onClick={() => setEditDate(true)}>
            Zmień datę usunięcia
          </button>
        ))}
      {deleteAfter && <p className="muted small">Tego dnia Pulpit poprosi Cię o usunięcie. Samo nic nie zniknie.</p>}
      {month && problem && consent && <p className="small warn-text">{problem}</p>}
      <div className="f-stack">
        <button
          type="button"
          className="btn btn-primary btn-lg btn-block"
          disabled={!!problem}
          onClick={() => onSave({ month: month as Recontact['month'], ...(note.trim() ? { note: note.trim() } : {}), consentAt: today, deleteAfter, at: today })}
        >
          {submitLabel}
        </button>
        {onSkip && (
          <button type="button" className="btn btn-ghost btn-block" onClick={onSkip}>
            {skipLabel ?? 'Bez przypomnienia'}
          </button>
        )}
      </div>
    </>
  );
}

/** Karta zakończonej osoby: ustaw, zmień albo usuń przypomnienie. */
export function RecontactRow({ client }: { client: Client }) {
  const { db, apply, latestDb } = useStore();
  const [open, setOpen] = useState(false);
  const r = trainerNotesOf(db.trainer_notes, client.id).recontact;
  const save = async (next: Recontact | null) => {
    if (await apply([put('trainer_notes', withRecontact(trainerNotesOf(latestDb().trainer_notes, client.id), next))], next ? 'Przypomnienie zapisane.' : 'Przypomnienie usunięte.')) setOpen(false);
  };
  return (
    <>
      <button type="button" className="f-rowbtn" onClick={() => setOpen(true)}>
        <span className="grow">
          <b>{r ? `Odezwij się ${inMonth(`${r.month}-01`)}` : 'Kiedy się odezwać?'}</b>
          <span className="muted small f-block">{r ? `${r.doneAt ? 'rozmowa odbyta, ' : ''}dane do usunięcia ${dayYear(r.deleteAfter)}` : 'miesiąc i notatka do siebie'}</span>
        </span>
        <span aria-hidden="true">›</span>
      </button>
      {open && (
        <Sheet label="Kiedy się odezwać?" onClose={() => setOpen(false)}>
          <RecontactForm client={client} initial={r} submitLabel="Zapisz" onSave={(x) => void save(x)} onSkip={r ? () => void save(null) : undefined} skipLabel="Usuń przypomnienie" />
        </Sheet>
      )}
    </>
  );
}

function DueCard({ due }: { due: RecontactDue }) {
  const { client, r, kind } = due;
  const { db, apply, ask, latestDb, toast } = useStore();
  const { go, openClient } = useNav();
  const trash = useTrash();
  const [edit, setEdit] = useState(false);
  const today = todayISO();
  const lastS = sessionsOf(db, client.id).reduce((m, s) => (s.date > m ? s.date : m), '');
  const write = async (next: Recontact, msg: string) => {
    const save = (x: Recontact) => apply([put('trainer_notes', withRecontact(trainerNotesOf(latestDb().trainer_notes, client.id), x))]);
    if (await save(next)) toast(msg, { label: 'Cofnij', run: () => void save(r) });
  };
  const remove = async () => {
    if (!(await ask(`Usunąć dane: ${client.name}? Znikną plany, treningi, wizyty i wpłaty. Przez 30 dni da się to przywrócić z Kosza.`, { confirm: 'Usuń dane' }))) return;
    await trash({ kind: 'client', title: client.name, sub: 'z planami, treningami i wizytami' }, clientDeleteChanges(latestDb(), client), `${client.name}: przeniesiono do Kosza.`);
  };
  const later = laterRecontact(r, today);
  return (
    <section className="card rc-card" aria-label={kind === 'call' ? `Odezwij się: ${client.name}` : `Usuń dane: ${client.name}`}>
      <div className="rc-head">
        <button type="button" className="f-name" onClick={() => openClient(client.id, 'Przegląd')}>
          {client.name}
        </button>
        <p className="muted small">{kind === 'delete' ? `dane miały zniknąć ${dayYear(r.deleteAfter)}` : lastS ? `ostatni trening ${dayMonth(lastS)}${lastS.slice(0, 4) !== today.slice(0, 4) ? ` ${lastS.slice(0, 4)}` : ''}` : 'bez zapisanych treningów'}</p>
      </div>
      {kind === 'call' ? (
        <>
          {r.note && (
            <>
              <blockquote className="rc-quote">{r.note}</blockquote>
              <p className="muted small rc-when">zapisane {inMonth(r.at)}</p>
            </>
          )}
          <CallOrWrite client={client} label="Zadzwoń" className="btn btn-primary btn-lg btn-block" />
          <div className="f-two">
            {client.phone ? (
              <button type="button" className="btn btn-secondary" onClick={() => openInbox(go, { clientId: client.id })}>
                Napisz
              </button>
            ) : null}
            <button type="button" className="btn btn-secondary" disabled={!later} title={later ? undefined : 'Następny miesiąc jest po dacie usunięcia danych'} onClick={() => later && void write(later, `Wrócę z tym ${inMonth(`${later.month}-01`)}.`)}>
              Za miesiąc
            </button>
          </div>
          <button type="button" className="link small" onClick={() => void write({ ...r, doneAt: today }, 'Zapisane. Już nie przypominam.')}>
            Rozmowa odbyta
          </button>
        </>
      ) : (
        <>
          <p className="small">Zgoda na trzymanie danych się skończyła.</p>
          <div className="f-actions">
            <button type="button" className="btn btn-danger" onClick={() => void remove()}>
              Usuń dane
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setEdit(true)}>
              Mam nową zgodę
            </button>
          </div>
        </>
      )}
      {edit && (
        <Sheet label="Nowa zgoda" onClose={() => setEdit(false)}>
          <RecontactForm client={client} initial={{ ...r, month: '' as Recontact['month'], deleteAfter: '' }} submitLabel="Zapisz" onSave={(x) => (setEdit(false), void write(x, 'Nowa zgoda zapisana.'))} />
        </Sheet>
      )}
    </section>
  );
}

export function RecontactDashCards() {
  const { db } = useStore();
  return (
    <>
      {recontactsDue(db.clients, db.trainer_notes, todayISO()).map((d) => (
        <DueCard key={d.client.id} due={d} />
      ))}
    </>
  );
}
