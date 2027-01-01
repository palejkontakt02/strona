import { useEffect, useState, type ReactNode } from 'react';
import { useStore } from '../data/store';
import { schedError, type Scheduled, type useScheduled } from '../data/scheduled';
import type { Client } from '../domain';
import { fmtDay, uid } from '../format';
import { diffWords, editLeft, EDIT_MIN, TALK_LEN } from '../lib/chatOps';
import type { ChatMsg } from '../lib/comms';
import { addDays, todayISO } from '../lib/dates';
import { at, dueLabel, hm, laterOptions, laterState, morningDay, round5, taskDays, taskTitle } from '../lib/later';
import { notesOf, useTrainerNotes } from './chatTrainer';
import { Sheet } from './Sheet';
import { Icon } from './ui';
import '../styles/rozmowa.css';

/* Rozmowa, runda 7: menu wiadomości (181), „Wyślij jutro rano” (180), „Odpisz później” (182), zadanie z wiadomości (184). */

export function SheetHead({ title, big, onClose }: { title: string; big?: boolean; onClose: () => void }) {
  return (
    <div className="between">
      <h3 className={big ? 'rz-big' : undefined}>{title}</h3>
      <button type="button" className="icon-btn" aria-label="Zamknij" onClick={onClose}>
        <Icon name="x" />
      </button>
    </div>
  );
}

/** Odświeża ekran co `ms`, żeby minuty na ekranie były prawdziwe. */
export function useNow(ms: number, on = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms, on]);
  return now;
}

/* ---------- 181: menu wiadomości ---------- */

const minutes = (n: number) => `jeszcze ${n} ${n === 1 ? 'minuta' : n >= 2 && n <= 4 ? 'minuty' : 'minut'}`;

export interface MenuItem {
  key: string;
  label: string;
  hint?: string;
  icon?: string;
  ring?: number;
  danger?: boolean;
  run: () => void;
}

export function MsgMenu({ m, mine, items, onClose }: { m: ChatMsg; mine: boolean; items: MenuItem[]; onClose: () => void }) {
  const now = useNow(10_000);
  const left = editLeft(m, now);
  return (
    <Sheet label="Wiadomość" onClose={onClose}>
      <div className={`msgm${mine ? ' me' : ''}`}>
        <div className="chat-bubble msgm-bub">
          <p>{m.text.length > 220 ? `${m.text.slice(0, 219)}…` : m.text}</p>
        </div>
        <ul className="msgm-list">
          {items
            .filter((x) => x.ring == null || left > 0)
            .map((x) => (
              <li key={x.key}>
                <button type="button" className={`msgm-row${x.ring != null ? ' is-edit' : ''}${x.danger ? ' danger' : ''}`} onClick={x.run}>
                  <span>
                    {x.label}
                    {(x.ring != null || x.hint) && <small>{x.ring != null ? minutes(left) : x.hint}</small>}
                  </span>
                  {x.ring != null ? <Ring left={left} /> : <Icon name={x.icon ?? 'chevR'} size={20} />}
                </button>
              </li>
            ))}
        </ul>
      </div>
    </Sheet>
  );
}

/** Kółko z 15 części: ile minut zostało na poprawkę. */
function Ring({ left }: { left: number }) {
  return (
    <svg className="msgm-ring" viewBox="0 0 36 36" aria-hidden="true">
      <circle className="bg" cx="18" cy="18" r="14" />
      <circle cx="18" cy="18" r="14" pathLength={EDIT_MIN} strokeDasharray={`${left} ${EDIT_MIN}`} transform="rotate(-90 18 18)" />
    </svg>
  );
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Treść po poprawce: zmieniony fragment podkreślony. */
export function EditedText({ m, render }: { m: ChatMsg; render: (t: string) => ReactNode }) {
  const was = m.prev?.[m.prev.length - 1]?.text;
  if (!m.editedAt || was == null) return <>{render(m.text)}</>;
  const d = diffWords(was, m.text);
  if (!d.now.trim()) return <>{render(m.text)}</>;
  return (
    <p>
      {d.pre}
      <b className="msg-new">{d.now}</b>
      {d.post}
    </p>
  );
}

/** „Poprawiona 14:12” i poprzednia treść (obie strony widzą to samo). */
export function EditedNote({ m, mine }: { m: ChatMsg; mine: boolean }) {
  const [open, setOpen] = useState(!mine);
  if (!m.editedAt || !m.prev?.length) return null;
  const versions = [...m.prev].reverse();
  return (
    <div className={`msg-prev${mine ? ' me' : ''}`}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <b>Poprawiona {hm(new Date(m.editedAt))}</b>
        <span>
          {open ? 'ukryj' : 'poprzednia treść'} <Icon name={open ? 'chevU' : 'chevD'} size={14} />
        </span>
      </button>
      {open &&
        versions.map((v, i) => {
          const d = diffWords(i === 0 ? m.text : versions[i - 1].text, v.text);
          return (
            <p key={i}>
              Wcześniej: „{d.pre}
              {d.now && <s>{d.now}</s>}
              {d.post}”
            </p>
          );
        })}
    </div>
  );
}

/* ---------- 180: wyślij jutro rano ---------- */

const CHIPS = ['07:00', '07:30', '08:00'];

/** Łuk nocy: od teraz do godziny wysyłki. */
function NightArc({ from, to }: { from: string; to: string }) {
  return (
    <div className="night">
      <svg viewBox="0 0 320 60" aria-hidden="true">
        <path className="bg" d="M8 14 Q160 88 312 14" />
        <path key={to} className="go" d="M8 14 Q160 88 312 14" pathLength={1} />
        <circle cx="8" cy="14" r="5" />
        <circle key={`d${to}`} className="end" cx="312" cy="14" r="7" />
        <path className="moon" d="M169 16a9 9 0 1 1-9-13 7 7 0 0 0 9 13z" />
      </svg>
      <span>{from}</span>
      <span>{to}</span>
    </div>
  );
}

export function ScheduleSheet({ client, sched, text: text0, replyTo, edit, onClose, onDone }: { client: Client; sched: ReturnType<typeof useScheduled>; text: string; replyTo?: string; /** Zmiana już zaplanowanej. */ edit?: Scheduled; onClose: () => void; onDone: () => void }) {
  const { toast, cloud } = useStore();
  const [now] = useState(() => new Date());
  const morning = morningDay(now);
  const e0 = edit ? new Date(edit.dueAt) : null;
  const [date, setDate] = useState(e0 ? todayISO(e0) : morning);
  const [time, setTime] = useState(e0 ? e0.toTimeString().slice(0, 5) : '07:30');
  const [custom, setCustom] = useState(!!e0 && !(todayISO(e0) === morning && CHIPS.includes(e0.toTimeString().slice(0, 5))));
  const [text, setText] = useState(text0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const first = client.name.split(' ')[0];
  const ok = /^\d{2}:\d{2}$/.test(time) && !!date;
  const due = ok ? at(date, round5(time)) : null;
  const today = todayISO(now);
  const word = date === today ? 'Dojdzie dziś o' : date === addDays(today, 1) ? 'Dojdzie jutro o' : `Dojdzie ${fmtDay(date)} o`;

  const save = async () => {
    if (!due || busy) return;
    if (due.getTime() <= Date.now()) return setErr('Ta godzina już minęła. Wybierz późniejszą.');
    if (due.getTime() > Date.now() + 30 * 86_400_000) return setErr('Najdalej 30 dni naprzód.');
    if (!text.trim()) return setErr('Wpisz treść wiadomości.');
    setErr('');
    setBusy(true);
    try {
      const r = await sched.save({ id: edit?.id ?? crypto.randomUUID(), clientId: client.id, text: text.trim().slice(0, 2000), dueAt: due.toISOString(), replyTo }, !edit);
      if (r === 'gone') toast('Ta wiadomość już wyszła.');
      else toast(`${edit ? 'Zmienione' : 'Zaplanowane'}: ${dueLabel(due.toISOString())}.`);
      onDone();
    } catch (e) {
      setErr(schedError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet label="Wyślij o wybranej godzinie" onClose={onClose}>
      <div className="sch">
        <SheetHead title={edit ? 'Zmień zaplanowaną' : 'Wyślij później'} onClose={onClose} />
        {edit && <textarea className="input" rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} aria-label="Treść wiadomości" />}
        <p className="muted sch-word" aria-live="polite">{word}</p>
        <div className="sch-time">{due ? hm(due) : '…'}</div>
        <NightArc from={hm(now)} to={due ? hm(due) : ''} />
        <div className="sch-chips" role="group" aria-label="Godzina">
          {CHIPS.map((t) => {
            const on = !custom && time === t && date === morning;
            return (
              <button key={t} type="button" className={`chip-btn${on ? ' active' : ''}`} aria-pressed={on} onClick={() => (setTime(t), setDate(morning), setCustom(false), setErr(''))}>
                {t.replace(/^0/, '')}
              </button>
            );
          })}
          <button type="button" className={`chip-btn${custom ? ' active' : ''}`} aria-pressed={custom} onClick={() => setCustom(true)}>
            Inna
          </button>
        </div>
        {custom && (
          <div className="sch-own">
            <label className="field">
              <span className="small">Dzień</span>
              <input className="input" type="date" min={today} max={addDays(today, 30)} value={date} onChange={(e) => (setDate(e.target.value), setErr(''))} />
            </label>
            <label className="field">
              <span className="small">Godzina</span>
              <input className="input" type="time" step={300} value={time} onChange={(e) => (setTime(e.target.value), setErr(''))} />
            </label>
          </div>
        )}
        {err && (
          <p className="small warn-text" role="alert">
            {err}
          </p>
        )}
        <button type="button" className="btn btn-primary btn-lg btn-block" disabled={busy || !ok} onClick={() => void save()}>
          {busy ? 'Zapisuję…' : edit ? 'Zapisz' : 'Zaplanuj'}
        </button>
        <p className="muted small sch-note">
          {cloud ? `Wyśle ją serwer, także gdy Twoja aplikacja będzie zamknięta. Do tego czasu ${first} nic nie zobaczy.` : 'Wersja próbna nie ma serwera: wiadomość wyjdzie, gdy panel będzie otwarty w tej przeglądarce.'}
        </p>
      </div>
    </Sheet>
  );
}

/** Zaplanowane na końcu rozmowy. Widzi je tylko trener. */
export function ScheduledBubbles({ client, sched, onBack }: { client: Client; sched: ReturnType<typeof useScheduled>; onBack: (text: string) => void }) {
  const { toast, cloud } = useStore();
  const [edit, setEdit] = useState<Scheduled | null>(null);
  const [busy, setBusy] = useState('');
  const now = useNow(20_000, sched.list.length > 0);
  const first = client.name.split(' ')[0];
  const run = async (id: string, f: () => Promise<void>) => {
    if (busy) return;
    setBusy(id);
    try {
      await f();
    } catch (e) {
      toast(schedError(e));
    } finally {
      setBusy('');
    }
  };
  if (!sched.list.length) return null;
  return (
    <div className="sch-list">
      {sched.list.map((s) => {
        const due = new Date(s.dueAt);
        const over = due.getTime() <= now;
        const when = due.getHours() < 10 ? 'rano' : `o ${hm(due)}`;
        return (
          <article key={s.id} className="sch-wait" aria-label={`Zaplanowana: ${dueLabel(s.dueAt)}`}>
            <div className="sch-bub">
              <b className="sch-when">
                <Icon name="timer" size={16} /> {over ? 'wychodzi za chwilę' : dueLabel(s.dueAt)}
              </b>
              <p>{s.text}</p>
              <div className="sch-act">
                <button type="button" disabled={!!busy} onClick={() => setEdit(s)}>
                  Zmień
                </button>
                <button type="button" disabled={!!busy} onClick={() => void run(s.id, async () => toast((await sched.sendNow(s.id)) ? 'Wysłane.' : 'Ta wiadomość już wyszła.'))}>
                  Wyślij teraz
                </button>
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() =>
                    void run(s.id, async () => {
                      const t = await sched.cancel(s.id);
                      if (t == null) return toast('Ta wiadomość już wyszła.');
                      onBack(t);
                      toast('Cofnięta. Treść wróciła do pola pisania.');
                    })
                  }
                >
                  Cofnij
                </button>
              </div>
            </div>
            <small className="muted">{cloud ? `${first} zobaczy ją dopiero ${when}` : `Wersja próbna: wyjdzie ${when}, gdy panel będzie otwarty`}</small>
          </article>
        );
      })}
      {edit && <ScheduleSheet client={client} sched={sched} text={edit.text} replyTo={edit.replyTo} edit={edit} onClose={() => setEdit(null)} onDone={() => setEdit(null)} />}
    </div>
  );
}

/* ---------- 182: odpisz później ---------- */

export function LaterSheet({ client, msg, onClose }: { client: Client; msg: ChatMsg; onClose: () => void }) {
  const { db, toast, latestDb } = useStore();
  const saveNotes = useTrainerNotes();
  const [now] = useState(() => new Date());
  const today = todayISO(now);
  const options = laterOptions(db.appointments, now);
  const cur = laterState(notesOf(db, client.id), client, now.getTime());
  const [own, setOwn] = useState(false);
  const [date, setDate] = useState(today);
  const [time, setTime] = useState('');
  const set = async (iso: string | null) => {
    const before = notesOf(latestDb(), client.id).replyLater;
    const put = (r: typeof before) =>
      saveNotes(client.id, (tn) => {
        const { replyLater: _, ...rest } = tn;
        return r ? { ...rest, replyLater: r } : rest;
      });
    onClose();
    if (await put(iso ? { at: iso, msgId: msg.id, setAt: new Date().toISOString() } : undefined)) toast(iso ? `Rozmowa wróci na górę: ${dueLabel(iso)}.` : 'Przypomnienie usunięte.', { label: 'Cofnij', run: () => void put(before) });
  };
  const ownAt = own && /^\d{2}:\d{2}$/.test(time) && date ? at(date, time) : null;
  return (
    <Sheet label="Odpisz później" onClose={onClose}>
      <SheetHead title="Odpisz później" onClose={onClose} />
      <ul className="when-list">
        {options.map((o, i) => (
          <li key={o.at}>
            <button type="button" className={`when-row${i === 0 ? ' on' : ''}`} onClick={() => void set(o.at)}>
              <span className="when-time">{o.time}</span>
              <span>
                <b>{o.title}</b>
                {o.hint}
              </span>
              <Icon name="chevR" size={18} />
            </button>
          </li>
        ))}
      </ul>
      {own ? (
        <div className="sch-own">
          <label className="field">
            <span className="small">Dzień</span>
            <input className="input" type="date" min={today} max={addDays(today, 30)} value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="field">
            <span className="small">Godzina</span>
            <input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </label>
          <button type="button" className="btn btn-primary" disabled={!ownAt || ownAt.getTime() <= Date.now()} onClick={() => ownAt && void set(ownAt.toISOString())}>
            Ustaw
          </button>
        </div>
      ) : (
        <button type="button" className="btn btn-ghost btn-block" onClick={() => setOwn(true)}>
          Inna pora
        </button>
      )}
      {cur && (
        <button type="button" className="btn btn-ghost btn-block" onClick={() => void set(null)}>
          Nie przypominaj ({dueLabel(cur.at)})
        </button>
      )}
      <p className="muted small">Widzisz to tylko Ty. Rozmowa wróci na górę skrzynki, {client.name.split(' ')[0]} nic o tym nie wie.</p>
    </Sheet>
  );
}

/* ---------- 184: zadanie z wiadomości ---------- */

export function TaskSheet({ client, msg, onClose }: { client: Client; msg: ChatMsg; onClose: () => void }) {
  const { toast } = useStore();
  const saveNotes = useTrainerNotes();
  const today = todayISO();
  const days = taskDays(today);
  const [text, setText] = useState(() => taskTitle(msg.text));
  const [due, setDue] = useState(days[1].date);
  const [own, setOwn] = useState(false);
  const [busy, setBusy] = useState(false);
  const quote = msg.text.replace(/\s+/g, ' ').trim();
  const add = async () => {
    const t = text.replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!t || !due || busy) return;
    setBusy(true);
    const p = { id: uid(), text: t, due, msgId: msg.id, quote: quote.slice(0, 80), at: new Date().toISOString() };
    const ok = await saveNotes(client.id, (tn) => ({ ...tn, promises: [...(tn.promises ?? []).filter((x) => !x.doneAt || x.doneAt.slice(0, 10) >= addDays(today, -30)), p].slice(-100) }));
    setBusy(false);
    if (!ok) return;
    onClose();
    toast(`Dodane na ${due === today ? 'dziś' : due === addDays(today, 1) ? 'jutro' : fmtDay(due)}. Znajdziesz je na Pulpicie, w „Obiecane”.`, {
      label: 'Cofnij',
      run: () => void saveNotes(client.id, (tn) => ({ ...tn, promises: (tn.promises ?? []).filter((x) => x.id !== p.id) })),
    });
  };
  return (
    <Sheet label="Zadanie z wiadomości" onClose={onClose}>
      <SheetHead title="Zadanie dla Ciebie" onClose={onClose} />
      <blockquote className="task-quote">„{quote.length > 120 ? `${quote.slice(0, 119)}…` : quote}”</blockquote>
      <label className="field">
        <span className="small">Co masz zrobić</span>
        <input className="input" maxLength={120} value={text} onChange={(e) => setText(e.target.value)} placeholder="Np. wysłać przepis na owsiankę" />
      </label>
      <div className="sch-chips" role="group" aria-label="Na kiedy">
        {days.map((d) => (
          <button key={d.date} type="button" className={`chip-btn${!own && due === d.date ? ' active' : ''}`} aria-pressed={!own && due === d.date} onClick={() => (setDue(d.date), setOwn(false))}>
            {d.label}
          </button>
        ))}
        <button type="button" className={`chip-btn${own ? ' active' : ''}`} aria-pressed={own} onClick={() => setOwn(true)}>
          Inny dzień
        </button>
      </div>
      {own && (
        <label className="field">
          <span className="small">Dzień</span>
          <input className="input" type="date" min={today} value={due} onChange={(e) => setDue(e.target.value)} />
        </label>
      )}
      <button type="button" className="btn btn-primary btn-lg btn-block" disabled={!text.trim() || !due || busy} onClick={() => void add()}>
        Dodaj zadanie
      </button>
      <p className="muted small">Zadanie widzisz tylko Ty.</p>
    </Sheet>
  );
}

export const talkText = (m: ChatMsg) => m.text.replace(/\s+/g, ' ').trim().slice(0, TALK_LEN);
