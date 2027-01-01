import { useMemo, useState } from 'react';
import { Avatar, Icon, Modal } from '../../components/ui';
import { put } from '../../data/db';
import { allPayments, clientById, groupOf, lastSessionDate, parallelPlansOf, plansOf, sessionsOf, undoChanges } from '../../data/ops';
import { useStore } from '../../data/store';
import { useTrainerProfile } from '../../data/trainerProfile';
import type { Appointment, Client, CoachReply, ISODate } from '../../domain';
import { fmtDay, fmtLong, plural, pln, uid } from '../../format';
import { dropReasons } from '../../lib/adherence';
import { clientAlerts } from '../../lib/alerts';
import { athleteWeek, noteHints, weekFacts, weekNoteOf, withWeekNote } from '../../lib/athleteWeek';
import { attentionList, attnActions, snooze, type AttnPerson, type AttnSignal } from '../../lib/attention';
import { isOverdue, packageStatus, PACKAGE_WARN_AT } from '../../lib/billing';
import { plansToRenew } from '../../lib/dashboard';
import { addDays, daysBetween, todayISO, weekStart, localDay } from '../../lib/dates';
import { daySpan, startsIn, visitBrief } from '../../lib/dayPlan';
import { moveClashes, whenLabel } from '../../lib/moveAppt';
import { acceptedMoves, acceptMove, offerDay } from '../../lib/moveAnswer';
import { karnetOf } from '../../lib/karnet';
import { skipAlerts } from '../../lib/plan';
import { wantsPackageAt } from '../../lib/pkgReply';
import { blockAppts } from '../../lib/timeBlocks';
import { isReviewDay, rangeLabel, signed, weekReview } from '../../lib/weekReview';
import { useNav } from '../../nav';
import { healthFlags, trainerNotesOf } from '../client/Health';
import { openInbox } from '../Inbox';
import { useStandingSync } from '../calendar/standingSync';
import '../../styles/b5-trener.css';

/* ---------- 18: plan dnia rano ---------- */

/** „Pierwszy o 7:00 · koniec ok. 19:00” nad listą dzisiejszych wizyt. */
export function DaySpanLine({ appts }: { appts: Appointment[] }) {
  useStandingSync();
  const s = daySpan(appts);
  if (!s || s.count < 2) return null;
  return (
    <p className="b5-dayspan muted small">
      Pierwszy o {s.first} · koniec ok. {s.end}
    </p>
  );
}

/** Pod nazwiskiem w wizycie: miejsce, plan na dziś i jedna uwaga (ból, pakiet, rekord). */
export function VisitBriefLine({ a }: { a: Appointment }) {
  const { db } = useStore();
  const today = todayISO();
  const now = new Date();
  const b = useMemo(() => visitBrief(a, clientById(db, a.clientId), sessionsOf(db, a.clientId), plansOf(db, a.clientId), db.locations, today), [a, db, today]);
  const soon = a.status === 'planned' ? startsIn(a, now.getHours() * 60 + now.getMinutes()) : '';
  if (!b.plan && !b.note && !soon) return null;
  return (
    <span className="b5-brief">
      {soon && <span className="b5-brief-soon">{soon}</span>}
      {b.plan && (
        <span className="b5-brief-item">
          <i>Plan</i> {b.plan}
        </span>
      )}
      {b.note && (
        <span className={`b5-brief-item ${b.note.tone === 'warn' ? 'is-warn' : ''}`}>
          <i>{b.note.label}</i> {b.note.text}
        </span>
      )}
    </span>
  );
}

/* ---------- 110: kto wymaga uwagi ---------- */

const LATER_KEY = 'fitowa-attn-later';
const readLater = (): Record<string, ISODate> => {
  try {
    return (JSON.parse(localStorage.getItem(LATER_KEY) ?? '{}') ?? {}) as Record<string, ISODate>;
  } catch {
    return {};
  }
};
const cut = (s: string, n = 44) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** Sygnały z istniejących źródeł pulpitu, po jednym wierszu na sprawę. */
function useSignals(today: ISODate): AttnSignal[] {
  const { db } = useStore();
  return useMemo(() => {
    const out: AttnSignal[] = [];
    const active = db.clients.filter((c) => c.status === 'aktywny');
    const renew = plansToRenew(db.clients, db.plans, today, 7, db.sessions);
    const overdue = allPayments(db).filter((p) => isOverdue(p, today));
    for (const c of active) {
      const ss = sessionsOf(db, c.id);
      const base = { clientId: c.id, name: c.name };
      for (const a of clientAlerts(c, ss, today, [...healthFlags(trainerNotesOf(db.trainer_notes, c.id).health, c.intake), ...skipAlerts(plansOf(db, c.id), today, ss)])) {
        const pain = /b[óo]l|przerwany/i.test(a.text);
        out.push({ ...base, kind: pain ? 'pain' : 'alert', reason: cut(lower(a.text)), urgent: a.level === 'red', ref: pain ? ss.find((s) => (s.pain ?? 0) > 0 || s.stoppedForPain)?.id : undefined });
      }
      const want = wantsPackageAt(c, today);
      if (want) out.push({ ...base, kind: 'wantsPackage', reason: 'chce kolejny pakiet', sub: `odpowiedź z ${fmtDay(want.slice(0, 10))}` });
      const moves = acceptedMoves(c, db.appointments, today);
      for (const m of moves) out.push({ ...base, kind: 'moveVisit', reason: `pasuje ${offerDay(m.move.date)}, ${m.move.time}`, sub: `wizyta z ${offerDay(m.move.fromDate)}, ${m.move.fromTime}`, ref: m.appt.id });
      const waiting = (c.inbox ?? []).filter((n) => !n.read && !n.hidden && !moves.some((m) => m.noteId === n.id)).sort((x, y) => (x.at || '').localeCompare(y.at || ''))[0];
      if (waiting && !want) {
        const d = daysBetween(localDay(waiting.at), today);
        if (d >= 1) out.push({ ...base, kind: 'message', reason: `czeka ${d} ${plural(d, 'dzień', 'dni', 'dni')}`, sub: cut(waiting.text, 40), urgent: !!waiting.urgent });
      }
      const od = overdue.filter((p) => p.client.id === c.id);
      if (od.length) out.push({ ...base, kind: 'payment', reason: `zaległe ${pln(od.reduce((x, p) => x + p.amount, 0))}`, sub: `termin ${fmtDay(od.map((p) => p.dueDate!).sort()[0])}` });
      const last = lastSessionDate(db, c.id);
      for (const r of dropReasons(c, [...plansOf(db, c.id), ...parallelPlansOf(db, c.id)], ss, today, last ?? undefined)) out.push({ ...base, kind: 'idle', reason: cut(lower(r.text)), sub: last ? `ostatni trening ${fmtDay(last)}` : undefined, urgent: r.level === 'red' });
      const pk = c.billing === 'pakiet' || !c.billing ? packageStatus(c, ss) : null;
      if (pk && pk.left <= PACKAGE_WARN_AT) out.push({ ...base, kind: 'package', reason: pk.left > 0 ? `pakiet: ${plural(pk.left, 'został', 'zostały', 'zostało')} ${pk.left} ${plural(pk.left, 'trening', 'treningi', 'treningów')}` : 'pakiet wykorzystany', urgent: pk.left < 0 });
      const k = karnetOf(c, ss, today);
      if (k?.soon) out.push({ ...base, kind: 'karnet', reason: k.daysLeft === 0 ? 'karnet ważny do dziś' : `karnet ważny jeszcze ${k.daysLeft} ${plural(k.daysLeft!, 'dzień', 'dni', 'dni')}`, sub: `zostało wejść: ${k.left}` });
    }
    for (const r of renew) out.push({ clientId: r.client.id, name: r.client.name, kind: 'renew', reason: r.ended ? 'plan się skończył' : `koniec planu za ${r.daysLeft} ${plural(r.daysLeft, 'dzień', 'dni', 'dni')}`, sub: `plan ${r.plan.name}` });
    return out;
  }, [db, today]);
}

/** Jedna lista osób od najpilniejszej, z powodem i gotową akcją przy każdej. */
export function AttentionCard({ limit }: { limit?: number }) {
  const { db, apply, ask, toast } = useStore();
  const { openClient, openModal, go } = useNav();
  const { profile } = useTrainerProfile();
  const today = todayISO();
  const [later, setLater] = useState(readLater);
  const [all, setAll] = useState(false);
  const list = attentionList(useSignals(today), later, today);
  const people = new Set(list.map((p) => p.clientId)).size;
  const shown = all || !limit ? list : list.slice(0, limit);
  const first = (name: string) => name.split(' ')[0];
  /** Podopieczny odpowiedział „Pasuje”: wizyta idzie na zaproponowany termin (38). */
  const moveAccepted = async (c: Client, apptId?: string) => {
    const x = acceptedMoves(c, db.appointments, today).find((m) => m.appt.id === apptId);
    if (!x) return toast('Ta wizyta została już zmieniona.');
    const { date, time } = x.move;
    const pair = groupOf(db.appointments, x.appt).filter((a) => a.id !== x.appt.id && a.status === 'planned');
    const hit = moveClashes(x.appt, date, time, [...db.appointments, ...blockAppts(profile.blocks, date, date)]).filter((a) => !pair.some((q) => q.id === a.id));
    const warn = [
      hit.length ? `Kolizja ${offerDay(date)}: ${hit.map((a) => `${clientById(db, a.clientId)?.name ?? a.kind ?? 'zajęty czas'} ${a.time}`).join(', ')}.` : '',
      ...pair.filter((a) => !acceptedMoves(clientById(db, a.clientId) ?? c, db.appointments, today).some((m) => m.appt.id === a.id)).map((a) => `To wizyta w parze: ${clientById(db, a.clientId)?.name ?? 'druga osoba'} przeniesie się razem, a jeszcze nie potwierdza terminu.`),
    ].filter(Boolean);
    if (warn.length && !(await ask(`${warn.join(' ')} Przenieść mimo to?`, { confirm: 'Przenieś mimo to', danger: false }))) return;
    const changes = acceptMove(db, x);
    const undo = undoChanges(db, changes);
    const read = put('clients', { ...c, inbox: (c.inbox ?? []).map((n) => (n.id === x.noteId ? { ...n, read: true } : n)) });
    if (await apply([...changes, read])) toast(`${first(c.name)}: wizyta przeniesiona na ${whenLabel(date, time, today)}.`, { label: 'Cofnij', run: () => void apply(undo, 'Cofnięto przeniesienie.') });
  };
  const run = async (p: AttnPerson, label: string) => {
    const c = clientById(db, p.clientId);
    if (!c) return;
    if (label === 'Później') {
      const next = snooze(later, p.clientId, today);
      try {
        localStorage.setItem(LATER_KEY, JSON.stringify(next));
      } catch {
        /* bez zapisu: schowane do odświeżenia */
      }
      setLater(next);
      return toast(`${first(p.name)}: przypomnę za 3 dni.`, { label: 'Cofnij', run: () => (localStorage.setItem(LATER_KEY, JSON.stringify(later)), setLater(later)) });
    }
    if (label === 'Przenieś wizytę') return moveAccepted(c, p.ref);
    if (label === 'Zobacz trening') {
      const s = db.sessions.find((x) => x.id === p.ref) ?? sessionsOf(db, p.clientId)[0];
      return s ? openModal({ kind: 'session', session: s }) : openClient(p.clientId, 'Treningi');
    }
    if (label === 'Przygotuj pakiet' || label === 'Nowy pakiet') return openModal({ kind: 'payment', clientId: p.clientId, type: 'pakiet' });
    if (label === 'Przypomnij') return openClient(p.clientId, 'Płatności');
    if (label === 'Przedłuż plan') return openClient(p.clientId, 'Plan');
    if (label === 'Zobacz kartę') return openClient(p.clientId, 'Przegląd');
    if (label.startsWith('Wyślij')) {
      const text = `Cześć ${first(p.name)}, co słychać? Dawno Cię nie było na treningu. Daj znać, czy wszystko w porządku i kiedy wracamy.`;
      if (!(await ask(`Wysłać wiadomość do: ${p.name}?\n\n„${text}”`, { confirm: 'Wyślij', danger: false }))) return;
      const r: CoachReply = { id: uid(), at: new Date().toISOString(), text };
      return void apply([put('clients', { ...c, replies: [...(c.replies ?? []), r].slice(-200) })], `Wysłane do: ${first(p.name)}.`);
    }
    openInbox(go, { clientId: p.clientId });
  };
  return (
    <section className="card b5-attn" aria-label="Kto wymaga uwagi">
      <div className="card-head">
        <h4>Kto wymaga uwagi</h4>
        {list.length > 0 && (
          <span className="muted small">
            {people} {plural(people, 'osoba', 'osoby', 'osób')}
          </span>
        )}
      </div>
      {list.length === 0 ? (
        <p className="muted small">Nikt nie wymaga teraz uwagi.</p>
      ) : (
        <ul className="b5-attn-list">
          {shown.map((p) => {
            const [main, side] = attnActions(p);
            return (
              <li key={p.kind === 'moveVisit' ? p.ref : p.clientId} className={`b5-attn-item ${p.urgent ? 'is-urgent' : ''}`}>
                <button type="button" className="b5-attn-who" onClick={() => openClient(p.clientId, 'Przegląd')} aria-label={`${p.name}: karta podopiecznego`}>
                  <Avatar name={p.name} size={36} />
                  <span className="b5-attn-txt">
                    <b className="ellipsis">{p.name}</b>
                    {p.sub && <span className="muted small ellipsis">{p.sub}</span>}
                  </span>
                  <span className="b5-attn-why" title={p.others.join(' · ') || undefined}>
                    {p.reason}
                    {p.more > 0 && <small className="muted"> +{p.more}</small>}
                  </span>
                </button>
                <span className="b5-attn-acts">
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => void run(p, main)}>
                    {main}
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void run(p, side)}>
                    {side}
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {!!limit && list.length > limit && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAll(!all)}>
          {all ? 'Pokaż mniej' : `Pokaż wszystkich (${list.length})`}
        </button>
      )}
    </section>
  );
}

/* ---------- 112: niedzielny przegląd tygodnia; 53: zdanie na niedzielę ---------- */

const SEEN_KEY = 'fitowa-week-review-seen';

/** W niedzielę karta „Twój tydzień” na górze Pulpitu; w pozostałe dni mały odnośnik do tego samego przeglądu. */
export function WeekReviewCard() {
  const today = todayISO();
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState(false);
  const [seen, setSeen] = useState(() => {
    try {
      return localStorage.getItem(SEEN_KEY) === weekStart(today);
    } catch {
      return false;
    }
  });
  const sunday = isReviewDay(today);
  const done = () => {
    try {
      localStorage.setItem(SEEN_KEY, weekStart(today));
    } catch {
      /* brak zapisu: karta wróci po odświeżeniu */
    }
    setSeen(true);
    setOpen(false);
  };
  return (
    <>
      {sunday && !seen ? (
        <section className="card b5-review-card">
          <div>
            <span className="eyebrow">Niedziela</span>
            <h4>Przegląd Twojego tygodnia</h4>
            <p className="muted small">Liczby, co się udało, do kogo się odezwać i co czeka w przyszłym tygodniu. Pięć minut.</p>
          </div>
          <div className="b5-review-acts">
            <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}>
              Otwórz przegląd
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setNotes(true)}>
              Zdanie na niedzielę
            </button>
          </div>
        </section>
      ) : (
        <div className="b5-review-links">
          <button type="button" className="link small" onClick={() => setOpen(true)}>
            Przegląd tygodnia
          </button>
          <button type="button" className="link small" onClick={() => setNotes(true)}>
            Zdanie na niedzielę dla podopiecznych
          </button>
        </div>
      )}
      {open && <WeekReviewModal onClose={() => setOpen(false)} onDone={done} onNotes={() => (setOpen(false), setNotes(true))} />}
      {notes && <WeekNotesModal onClose={() => setNotes(false)} />}
    </>
  );
}

function WeekReviewModal({ onClose, onDone, onNotes }: { onClose: () => void; onDone: () => void; onNotes: () => void }) {
  const { db } = useStore();
  const { profile } = useTrainerProfile();
  const { openClient, go } = useNav();
  const today = todayISO();
  const r = useMemo(() => weekReview(db, today, { wh: profile.workHours, off: profile.vacation, busy: blockAppts(profile.blocks, addDays(weekStart(today), 7), addDays(weekStart(today), 13)) }), [db, today, profile]);
  return (
    <Modal title="Twój tydzień" onClose={onClose} wide>
      <p className="muted small b5-review-range">{rangeLabel(r.from, r.to)}</p>
      <dl className="b5-load-kpi">
        <div>
          <dt>Wizyt</dt>
          <dd>
            {r.visits} {r.visitsDelta !== 0 && <small className={r.visitsDelta > 0 ? 'ok-text' : 'muted'}>{signed(r.visitsDelta)}</small>}
          </dd>
        </div>
        <div>
          <dt>Treningów z planu</dt>
          <dd>{r.planTotal ? `${r.planDone} z ${r.planTotal}` : 'brak planów'}</dd>
        </div>
        <div>
          <dt>Wpłat</dt>
          <dd>
            {pln(r.paid)} {r.paidDelta !== 0 && <small className={r.paidDelta > 0 ? 'ok-text' : 'muted'}>{signed(r.paidDelta, ' zł')}</small>}
          </dd>
        </div>
      </dl>
      <h4 className="form-section">Co się udało</h4>
      {r.wins.length === 0 ? (
        <p className="muted small">W tym tygodniu bez rekordów i nowych osób. Zdarza się.</p>
      ) : (
        <ul className="b5-review-wins">
          {r.wins.map((w, i) => (
            <li key={i}>
              <Icon name="check" size={14} />
              <span>
                <b>{w.name}</b>: {w.text}
              </span>
            </li>
          ))}
        </ul>
      )}
      <h4 className="form-section">Odezwij się</h4>
      {r.reach.length === 0 ? (
        <p className="muted small">Nikt nie czeka na kontakt.</p>
      ) : (
        <ul className="rows">
          {r.reach.map((x) => (
            <li key={x.clientId} className="row">
              <span className="grow">
                <b>{x.name}</b> <span className="muted small b5-block">{x.why}</span>
              </span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => (onClose(), x.action === 'Przypomnij' ? openClient(x.clientId, 'Płatności') : openInbox(go, { clientId: x.clientId }))}>
                {x.action}
              </button>
            </li>
          ))}
        </ul>
      )}
      <h4 className="form-section">Przyszły tydzień, {rangeLabel(r.next.from, r.next.to).replace(/ \d{4}$/, '')}</h4>
      <dl className="b5-review-next">
        <div>
          <dt>Umówione wizyty</dt>
          <dd>{r.next.visits}</dd>
        </div>
        <div>
          <dt>Wolne okna do zapełnienia</dt>
          <dd>{r.next.freeSlots}</dd>
        </div>
        <div>
          <dt>Plany do odnowienia</dt>
          <dd>{r.next.renew}</dd>
        </div>
        {r.next.back.length > 0 && (
          <div>
            <dt>Wraca po nieobecności</dt>
            <dd>{r.next.back.join('; ')}</dd>
          </div>
        )}
      </dl>
      <div className="stack-sm">
        <button type="button" className="btn btn-secondary" onClick={onNotes}>
          Napisz zdanie na niedzielę dla podopiecznych
        </button>
        <button type="button" className="btn btn-primary" onClick={onDone}>
          Gotowe, miłego tygodnia
        </button>
      </div>
      <p className="muted small">Przegląd pokazuje się sam w niedzielę na Pulpicie. W inne dni otworzysz go odnośnikiem pod listą wizyt.</p>
    </Modal>
  );
}

/** Jedno zdanie dla każdego podopiecznego do niedzielnego podsumowania tygodnia, z gotową podpowiedzią. */
function WeekNotesModal({ onClose }: { onClose: () => void }) {
  const { db, apply } = useStore();
  const today = todayISO();
  const week = weekStart(today);
  const people = useMemo(
    () =>
      db.clients
        .filter((c) => c.status === 'aktywny')
        .map((c) => ({ c, w: athleteWeek(c, sessionsOf(db, c.id), db.plans.filter((p) => p.clientId === c.id), db.appointments.filter((a) => a.clientId === c.id), today) }))
        .sort((a, b) => Number(!!weekNoteOf(a.c, week)) - Number(!!weekNoteOf(b.c, week)) || a.c.name.localeCompare(b.c.name, 'pl')),
    // kolejność ustalona przy otwarciu (zapisana osoba nie skacze na koniec listy w trakcie pisania)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const [cur, setCur] = useState<string | null>(people.find((p) => !weekNoteOf(p.c, week))?.c.id ?? null);
  const [text, setText] = useState('');
  const written = db.clients.filter((c) => c.status === 'aktywny' && weekNoteOf(c, week)).length;
  const pick = (c: Client) => {
    setCur(c.id);
    setText(weekNoteOf(clientById(db, c.id) ?? c, week) ?? '');
  };
  const next = (id: string) => {
    const i = people.findIndex((p) => p.c.id === id);
    const n = people.slice(i + 1).find((p) => !weekNoteOf(clientById(db, p.c.id) ?? p.c, week));
    setCur(n?.c.id ?? null);
    setText('');
  };
  const saveNote = async (c: Client) => {
    const live = clientById(db, c.id) ?? c;
    if (await apply([put('clients', { ...live, weekNotes: withWeekNote(live, week, text) })], text.trim() ? `Zdanie dla: ${c.name.split(' ')[0]} zapisane.` : 'Zdanie usunięte.')) next(c.id);
  };
  return (
    <Modal title={`Zdanie na niedzielę · ${written} z ${people.length}`} onClose={onClose}>
      <p className="muted small">Podopieczny zobaczy zdanie w niedzielę, w karcie podsumowania tygodnia ({rangeLabel(week, addDays(week, 6))}). Bez zdania karta też się pokaże, tylko z liczbami.</p>
      <ul className="b5-notes-list">
        {people.map(({ c, w }) => {
          const saved = weekNoteOf(clientById(db, c.id) ?? c, week);
          const open = cur === c.id;
          return (
            <li key={c.id} className={open ? 'is-open' : ''}>
              <button type="button" className="b5-notes-head" aria-expanded={open} onClick={() => (open ? setCur(null) : pick(c))}>
                <Avatar name={c.name} size={32} />
                <span className="grow">
                  <b>{c.name}</b>
                  <span className="muted small b5-block">
                    {w.goal ? `${w.done} z ${w.goal}` : `${w.done} ${plural(w.done, 'trening', 'treningi', 'treningów')}`}
                    {weekFacts(w) ? ` · ${weekFacts(w)}` : ''}
                  </span>
                  {!open && saved && <span className="small b5-block">„{saved}”</span>}
                </span>
                {saved ? <Icon name="check" size={16} /> : <Icon name="chevD" size={16} />}
              </button>
              {open && (
                <div className="b5-notes-edit">
                  <textarea className="input" rows={3} maxLength={300} value={text} onChange={(e) => setText(e.target.value)} placeholder="Jedno zdanie od Ciebie, np. co poszło dobrze i co zmieniamy." aria-label={`Zdanie dla: ${c.name}`} />
                  <div className="repeat-chips" role="group" aria-label="Gotowe podpowiedzi">
                    {noteHints(w).map((h) => (
                      <button key={h.label} type="button" className="chip-btn" onClick={() => setText(h.text)}>
                        {h.label}
                      </button>
                    ))}
                  </div>
                  <div className="b5-notes-acts">
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => next(c.id)}>
                      Pomiń
                    </button>
                    <button type="button" className="btn btn-primary btn-sm" disabled={!text.trim() && !saved} onClick={() => void saveNote(c)}>
                      Zapisz i dalej
                    </button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="muted small first-cap">{fmtLong(today)}: zdania możesz pisać przez cały tydzień, liczy się to ostatnie.</p>
    </Modal>
  );
}
