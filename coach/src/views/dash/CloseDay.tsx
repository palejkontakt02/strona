import { useEffect, useRef, useState } from 'react';
import { Sheet } from '../../components/Sheet';
import { Icon } from '../../components/ui';
import { useSendMessage } from '../../components/Chat';
import { put } from '../../data/db';
import { chargeProblem, clientById, saveSession } from '../../data/ops';
import { useStore } from '../../data/store';
import type { Appointment, Client } from '../../domain';
import { fmtLong, plural, uid } from '../../format';
import { dayClose, leftText, sessionAsPlanned, wholeDay, workoutFor, type DayClose, type Gap } from '../../lib/closeDay';
import { addDays, localDay, todayISO } from '../../lib/dates';
import { isFemale } from '../../lib/gender';
import { openCalendarDay } from '../../lib/calendarDay';
import { shortName } from '../../components/location';
import { useNav } from '../../nav';
import '../../styles/dzien-trenera.css';

const KEY = 'fitowa-day-skip';
/** Wizyty świadomie zostawione bez zapisu (tylko to urządzenie, tylko dziś). */
const readSkip = (today: string): string[] => {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { day?: string; ids?: string[] } | null;
    return r?.day === today && Array.isArray(r.ids) ? r.ids : [];
  } catch {
    return [];
  }
};

const clock = (t: string) => t.replace(/^0/, '');
const since = (at: string, today: string) => {
  const d = localDay(at);
  const time = new Date(at).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  return d === today ? `od ${clock(time)}` : d === addDays(today, -1) ? 'od wczoraj' : `od ${d.slice(8)}.${d.slice(5, 7)}`;
};

/** Koniec osi dnia na Pulpicie (230): pojawia się po ostatniej wizycie (albo wieczorem), gdy jest co domknąć. */
export function CloseDayCard({ nowMin }: { nowMin: number }) {
  const { db } = useStore();
  const today = todayISO();
  const [open, setOpen] = useState(false);
  const [skip, setSkip] = useState(() => readSkip(today));
  const d = dayClose(db, today, nowMin, skip);
  const over = d.visits.length > 0 && !d.visits.some((v) => v.state === 'ahead');
  const evening = nowMin >= 18 * 60;
  if (!open && !over && !(evening && d.gaps.length)) return null;
  const addSkip = (id: string) => {
    const ids = [...skip, id];
    setSkip(ids);
    try {
      localStorage.setItem(KEY, JSON.stringify({ day: today, ids }));
    } catch {
      /* bez zapamiętania */
    }
  };
  const n = d.gaps.length;
  return (
    <>
      <button type="button" className={`cd-card ax-close ${n ? '' : 'is-closed'}`} onClick={() => setOpen(true)}>
        <span className="cd-card-tx">
          <span className="muted small">{n ? 'Zamknij dzień' : 'Dzień zamknięty'}</span>
          <b>{n ? leftText(n) : d.next ? `${d.next.appt.date === addDays(today, 1) ? 'Jutro' : fmtLong(d.next.appt.date)} od ${clock(d.next.appt.time)}` : 'Nic nie czeka'}</b>
        </span>
        <Icon name={n ? 'chevR' : 'check'} size={20} />
      </button>
      {open && <CloseDaySheet d={d} onSkip={addSkip} onClose={() => setOpen(false)} />}
    </>
  );
}

function CloseDaySheet({ d, onSkip, onClose }: { d: DayClose; onSkip: (id: string) => void; onClose: () => void }) {
  const { go } = useNav();
  const today = todayISO();
  const n = d.gaps.length;
  // zamknięty dopiero na oczach: krótka animacja paska tylko po załatwieniu ostatniej sprawy
  const had = useRef(n > 0);
  const ahead = d.visits.filter((v) => v.state === 'ahead').length;
  return (
    <Sheet label="Zamknij dzień" onClose={onClose}>
      <div className="cd">
        <p className="cd-top">
          <b>{n ? 'Zamknij dzień' : 'Dzień zamknięty'}</b>
          {n ? <span>{fmtLong(today)}</span> : <Icon name="check" size={20} />}
        </p>
        {n > 0 && (
          <h2 className="cd-h" aria-live="polite">
            {leftText(n)}
          </h2>
        )}
        {d.visits.length > 0 && (
          <ol className={`cd-bar ${!n && had.current ? 'is-full' : ''}`} aria-label="Dzisiejsze wizyty">
            {d.visits.map((v) => (
              <li key={v.appt.id} data-state={v.state} aria-label={`${v.appt.time}: ${v.state === 'done' ? 'załatwione' : v.state === 'gap' ? 'bez zapisu' : 'przed Tobą'}`}>
                <i />
                <span>{clock(v.appt.time)}</span>
              </li>
            ))}
          </ol>
        )}
        {n > 0 ? (
          <ul className="cd-list">
            {d.gaps.map((g) => (
              <li key={`${g.id}:${g.kind}`}>
                <GapRow g={g} onSkip={onSkip} onClose={onClose} />
              </li>
            ))}
          </ul>
        ) : (
          <>
            <p className="muted cd-sum">
              {d.visits.length ? `${d.visits.length} ${plural(d.visits.length, 'wizyta', 'wizyty', 'wizyt')}, ${d.saved} ${plural(d.saved, 'zapis', 'zapisy', 'zapisów')}, ` : ''}
              {ahead ? `${ahead} ${plural(ahead, 'wizyta', 'wizyty', 'wizyt')} jeszcze przed Tobą` : 'wszystkie wiadomości odczytane'}
            </p>
            {d.next ? (
              <Tomorrow appt={d.next.appt} client={d.next.client} />
            ) : (
              <p className="cd-free">W najbliższych dwóch tygodniach nie masz wizyt.</p>
            )}
            {d.next && (
              <button
                type="button"
                className="btn btn-secondary btn-lg"
                onClick={() => {
                  onClose();
                  openCalendarDay(d.next!.appt.date);
                  go('Kalendarz');
                }}
              >
                Zobacz {wholeDay(d.next.appt.date)}
              </button>
            )}
          </>
        )}
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          {n ? 'Później' : 'Zamknij'}
        </button>
      </div>
    </Sheet>
  );
}

function Tomorrow({ appt, client }: { appt: Appointment; client?: Client }) {
  const { db } = useStore();
  const tomorrow = appt.date === addDays(todayISO(), 1);
  const loc = db.locations.find((l) => l.id === appt.locationId);
  const w = appt.kind ? null : workoutFor(db, appt);
  return (
    <div className="cd-next">
      <p className="muted">{tomorrow ? 'Jutro zaczynasz o' : `Następny raz: ${fmtLong(appt.date)}, o`}</p>
      <p className="cd-time">{clock(appt.time)}</p>
      <p className="cd-who">{client?.name}</p>
      <p className="muted small">{[loc && shortName(loc.name), appt.kind || w?.workout.name].filter(Boolean).join(', ')}</p>
    </div>
  );
}

function GapRow({ g, onSkip, onClose }: { g: Gap; onSkip: (id: string) => void; onClose: () => void }) {
  const { latestDb, apply, toast } = useStore();
  const { openModal } = useNav();
  const [busy, setBusy] = useState(false);
  const run = async (f: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    try {
      await f();
    } finally {
      setBusy(false);
    }
  };
  if (g.kind === 'message') return <MessageGap g={g} />;
  const { appt, client } = g;
  const head = (
    <p className="cd-who-line">
      {clock(appt.time)}, {client.name}
    </p>
  );
  if (g.kind === 'attend') {
    const fem = isFemale(client);
    const mark = (status: 'done' | 'noshow') =>
      run(async () => {
        const cur = latestDb().appointments.find((a) => a.id === appt.id);
        if (!cur || cur.status !== 'planned') return;
        const pkg = status === 'noshow' && !cur.kind && (clientById(latestDb(), cur.clientId)?.billing ?? 'pakiet') === 'pakiet';
        if (!(await apply([put('appointments', { ...cur, status })]))) return;
        if (status === 'noshow' || cur.kind)
          toast(status === 'noshow' ? `Zapisano nieobecność.${pkg ? ' Pakiet bez zmian.' : ''}` : `${cur.kind}: odbyta.`, {
            label: 'Cofnij',
            run: () => {
              const now = latestDb().appointments.find((a) => a.id === cur.id);
              if (now) void apply([put('appointments', { ...now, status: 'planned' })], 'Cofnięto.');
            },
          });
      });
    return (
      <div className="cd-gap">
        {head}
        <p className="cd-q">{appt.kind ? `${appt.kind}: odbyła się?` : fem ? 'Była na treningu?' : 'Był na treningu?'}</p>
        <div className="cd-acts">
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void mark('done')}>
            {appt.kind ? 'Tak' : fem ? 'Była' : 'Był'}
          </button>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void mark('noshow')}>
            {fem ? 'Nie było jej' : 'Nie było go'}
          </button>
        </div>
      </div>
    );
  }
  const asPlanned = () =>
    run(async () => {
      const db = latestDb();
      const cur = db.appointments.find((a) => a.id === appt.id);
      const w = cur && workoutFor(db, cur);
      if (!cur || cur.sessionId || !w) return;
      const session = sessionAsPlanned(db, cur, w, uid());
      const problem = chargeProblem(db, session.charge, session.locationId);
      if (problem) {
        toast(problem);
        onClose();
        return openModal({ kind: 'session', appt: cur, clientId: cur.clientId, date: cur.date });
      }
      const amount = session.withIds?.length && client.pairRate ? client.pairRate : client.singleRate;
      // płatność jak przy zapisie dla osoby z pary: „do zapłaty”, bez zgadywania, że już zapłacone
      const { changes, message } = saveSession(db, { session, isNew: true, appointmentId: cur.id, amount, paidNow: false });
      await apply(changes, message);
    });
  return (
    <div className="cd-gap">
      {head}
      <p className="cd-q">Trening bez zapisu</p>
      {g.workout && <p className="muted small cd-plan">W planie: {g.workout.workout.name}</p>}
      <div className="cd-acts">
        {g.workout && (
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void asPlanned()}>
            Jak w planie
          </button>
        )}
        <button
          type="button"
          className={`btn ${g.workout ? 'btn-secondary' : 'btn-primary'}`}
          disabled={busy}
          onClick={() => {
            onClose();
            openModal({ kind: 'session', appt, clientId: appt.clientId, date: appt.date });
          }}
        >
          Wpisz
        </button>
      </div>
      <button type="button" className="link small cd-skip" onClick={() => onSkip(g.id)}>
        Zostaw bez zapisu
      </button>
    </div>
  );
}

function MessageGap({ g }: { g: Extract<Gap, { kind: 'message' }> }) {
  const { latestDb, apply } = useStore();
  const send = useSendMessage(g.client, true);
  const today = todayISO();
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (text === '') ref.current?.focus();
  }, [text]);
  const question = /\?\s*$/.test(g.note.text ?? '');
  const go = async (t: string) => {
    if (busy || !t.trim()) return;
    setBusy(true);
    const ok = await send(t, { okMessage: 'Wysłane.' });
    setBusy(false);
    if (ok) setText(null);
  };
  const read = async () => {
    const seen = new Set((g.client.inbox ?? []).map((n) => n.id));
    const cur = clientById(latestDb(), g.client.id);
    if (!cur || busy) return;
    setBusy(true);
    await apply([put('clients', { ...cur, inbox: (cur.inbox ?? []).map((n) => (seen.has(n.id) ? { ...n, read: true } : n)) })], 'Oznaczono jako przeczytane.');
    setBusy(false);
  };
  return (
    <div className="cd-gap">
      <p className="cd-who-line">
        {g.client.name} czeka {since(g.note.at, today)}
        {g.count > 1 ? `, wiadomości: ${g.count}` : ''}
      </p>
      <p className="cd-q cd-quote">„{g.note.text}”</p>
      {text === null ? (
        <div className="cd-acts">
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => setText('')}>
            Odpisz
          </button>
          {question ? (
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void go('Tak, pasuje.')}>
              Tak, pasuje
            </button>
          ) : (
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void read()}>
              Przeczytane
            </button>
          )}
        </div>
      ) : (
        <div className="cd-reply">
          <textarea ref={ref} className="input" rows={2} maxLength={2000} value={text} aria-label={`Odpowiedź dla ${g.client.name}`} onChange={(e) => setText(e.target.value)} />
          <div className="cd-acts">
            <button type="button" className="btn btn-primary" disabled={busy || !text.trim()} onClick={() => void go(text)}>
              Wyślij
            </button>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setText(null)}>
              Anuluj
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
