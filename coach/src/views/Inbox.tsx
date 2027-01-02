import { useCan } from '../data/access';
import { useEffect, useMemo, useState } from 'react';
import type { Client, CoachReply, WeeklyReport } from '../domain';
import { Chat } from '../components/Chat';
import { BarChart, LineChart } from '../components/charts';
import { Avatar, Icon, Tag, type Tone } from '../components/ui';
import { EmptyArt } from '../components/EmptyArt';
import { put } from '../data/db';
import { useStore } from '../data/store';
import { fmtDay, plural, uid } from '../format';
import { mediaLabel, refFor } from '../lib/chat';
import { chatThread, dayLabel, msgDay, trainerUnread, weekLabel, type ChatMsg } from '../lib/comms';
import { todayISO } from '../lib/dates';
import { REVIEW_LABEL, reviewContext, reviewQueue, withReviewed, type ReviewItem, type ReviewKind } from '../lib/reviewQueue';
import { dueLabel, laterState, waitingLabel } from '../lib/later';
import { openTalk } from '../lib/chatOps';
import { LaterSheet, useNow } from '../components/ChatLater';
import { TrainerTalkSheet } from '../components/TalkList';
import { useNav } from '../nav';
import { BroadcastModal } from './Broadcast';
import { UrgentList } from './UrgentList';
import { urgentUnread } from '../lib/urgent';

/* Skrzynka trenera: rozmowy pogrupowane po podopiecznym + kolejka „Do przejrzenia”. */

const TABS = ['Rozmowy', 'Do przejrzenia'] as const;
type InboxTab = (typeof TABS)[number];

/** Przekazanie z Pulpitu: otwórz od razu rozmowę / zakładkę (sessionStorage, jednorazowo). */
const OPEN_KEY = 'inbox-open';
const TAB_KEY = 'inbox-tab';
const MSG_KEY = 'inbox-msg';
export function openInbox(go: (s: 'Wiadomości') => void, opts: { clientId?: string; tab?: InboxTab; /** Przewiń do tej wiadomości. */ msgId?: string } = {}) {
  try {
    if (opts.clientId) sessionStorage.setItem(OPEN_KEY, opts.clientId);
    if (opts.msgId) sessionStorage.setItem(MSG_KEY, opts.msgId);
    if (opts.tab) sessionStorage.setItem(TAB_KEY, opts.tab);
  } catch {
    /* bez sessionStorage — zwykłe przejście */
  }
  go('Wiadomości');
}
/** Odczyt bez czyszczenia (inicjalizator stanu może być wołany dwa razy); czyści efekt po zamontowaniu. */
function peek(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}
function clearHandoff() {
  try {
    sessionStorage.removeItem(OPEN_KEY);
    sessionStorage.removeItem(TAB_KEY);
    sessionStorage.removeItem(MSG_KEY);
  } catch {
    /* bez sessionStorage */
  }
}

const clock = (at: string, today: string) => {
  if (!at) return '';
  const d = msgDay(at);
  return d === today ? new Date(at).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' }) : dayLabel(d, today);
};

export interface Convo {
  c: Client;
  last: ChatMsg;
  unread: number;
  /** Ostatnia wiadomość podopiecznego dotyczy treningu / ma nagranie. */
  workout: boolean;
  media?: 'video' | 'audio' | 'image' | 'file';
  /** Nieprzeczytane pilne (lib/urgent.ts) — rozmowa na samej górze. */
  urgent?: number;
}

export function conversations(clients: Client[]): Convo[] {
  return clients
    .map((c) => {
      const t = chatThread(c);
      if (!t.length) return null;
      const last = t[t.length - 1];
      const lastClient = [...t].reverse().find((m) => m.from === 'client');
      return {
        c,
        last,
        unread: trainerUnread(c),
        workout: !!(lastClient && (lastClient.ref?.sessionId || lastClient.sessionId)),
        media: lastClient?.media?.[0]?.kind,
        urgent: urgentUnread(c),
      } as Convo;
    })
    .filter((x): x is Convo => !!x)
    .sort((a, b) => Number((b.urgent ?? 0) > 0) - Number((a.urgent ?? 0) > 0) || Number(b.unread > 0) - Number(a.unread > 0) || (b.last.at || '').localeCompare(a.last.at || ''));
}

/** Kolejność z „Odpisz później”: pilne, te na które przyszła pora, nowe, reszta; odłożone czekają wśród zwykłych. */
export function withLater(list: Convo[], state: (clientId: string) => 'later' | 'due' | undefined): Convo[] {
  const rank = (x: Convo) => (x.urgent ? 0 : state(x.c.id) === 'due' ? 1 : x.unread > 0 && state(x.c.id) !== 'later' ? 2 : 3);
  return list
    .map((x, i) => ({ x, i, r: rank(x) }))
    .sort((a, b) => a.r - b.r || (a.r === 3 ? (b.x.last.at || '').localeCompare(a.x.last.at || '') : a.i - b.i))
    .map((y) => y.x);
}

export function Inbox() {
  const { db, apply, ask } = useStore();
  const { openClient, openModal } = useNav();
  const today = todayISO();
  // współpracownik: tylko czytanie rozmów (bez kolejki przeglądu, wysyłki i oznaczania)
  const readOnly = useCan().staff;
  const [tab0, setTab] = useState<InboxTab>(() => (peek(TAB_KEY) === 'Do przejrzenia' ? 'Do przejrzenia' : 'Rozmowy'));
  const tab: InboxTab = readOnly ? 'Rozmowy' : tab0;
  const [openId, setOpenId] = useState<string | null>(() => peek(OPEN_KEY));
  const [focus] = useState(() => ({ id: peek(OPEN_KEY), msg: peek(MSG_KEY) ?? undefined }));
  useEffect(clearHandoff, []);
  const [bcast, setBcast] = useState(false);
  // „Odpisz później”: odłożone znikają z góry, a o ustawionej porze wracają na samą górę
  const now = useNow(20_000, db.trainer_notes.some((n) => n.replyLater));
  const later = useMemo(() => new Map(db.clients.map((c) => [c.id, readOnly ? null : laterState(db.trainer_notes.find((n) => n.clientId === c.id), c, now)])), [db.clients, db.trainer_notes, now, readOnly]);
  const convos = useMemo(() => withLater(conversations(db.clients), (id) => later.get(id)?.state), [db.clients, later]);
  const [tool, setTool] = useState<'later' | 'talk' | null>(null);
  const queue = useMemo(() => reviewQueue(db.clients, db.sessions, today), [db.clients, db.sessions, today]);
  const unread = convos.reduce((a, x) => a + x.unread, 0);
  const open = db.clients.find((c) => c.id === openId);
  const openLater = open && later.get(open.id);
  // odłożyć można rozmowę, w której ostatnie słowo ma podopieczny
  const lastOpen = open && chatThread(open).filter((m) => !m.auto).at(-1);
  const lastOfClient = lastOpen?.from === 'client' ? lastOpen : undefined;
  const talkCount = open ? openTalk(open.talk).length + openTalk(db.trainer_notes.find((n) => n.clientId === open.id)?.talk).length : 0;
  const without = db.clients.filter((c) => c.status === 'aktywny' && !convos.some((x) => x.c.id === c.id)).sort((a, b) => a.name.localeCompare(b.name, 'pl'));

  const readAll = async () => {
    const who = db.clients.filter((c) => trainerUnread(c) > 0);
    if (!who.length) return;
    const ok = await ask(`Oznaczyć ${unread} ${plural(unread, 'wiadomość', 'wiadomości', 'wiadomości')} od ${who.length} ${plural(who.length, 'podopiecznego', 'podopiecznych', 'podopiecznych')} jako przeczytane?`, { confirm: 'Oznacz' });
    if (!ok) return;
    await apply(
      who.map((c) => put('clients', { ...c, inbox: (c.inbox ?? []).map((n) => ({ ...n, read: true })) })),
      'Wszystkie wiadomości oznaczone jako przeczytane.',
    );
  };

  return (
    <div className="page fade inbox-page">
      <div className="page-head inbox-head">
        <div>
          <h2>Wiadomości</h2>
          <p className="muted small">
            {unread ? `${unread} ${plural(unread, 'nieprzeczytana', 'nieprzeczytane', 'nieprzeczytanych')}` : 'Wszystko przeczytane'}
            {!readOnly && ` · ${queue.length} do przejrzenia`}
          </p>
        </div>
        {!readOnly && <div className="actions inbox-head-actions">
          {tab === 'Rozmowy' && unread > 0 && (
            <button className="btn btn-secondary btn-sm" onClick={() => void readAll()}>
              <Icon name="check" size={14} /> Oznacz wszystkie jako przeczytane
            </button>
          )}
          <button className="btn btn-primary btn-sm" onClick={() => setBcast(true)}>
            <Icon name="users" size={14} /> Nowa wiadomość do…
          </button>
        </div>}
      </div>
      {bcast && <BroadcastModal onClose={() => setBcast(false)} />}

      {!readOnly && <div className="inbox-tabs" role="tablist" aria-label="Skrzynka">
        {TABS.map((t) => {
          const n = t === 'Rozmowy' ? unread : queue.length;
          return (
            <button key={t} role="tab" aria-selected={tab === t} className={`inbox-tab${tab === t ? ' active' : ''}`} onClick={() => setTab(t)}>
              {t}
              {n > 0 && <span className="nav-badge">{n}</span>}
            </button>
          );
        })}
      </div>}

      {tab === 'Rozmowy' && !readOnly && (
        <div className={`inbox-urgent${open ? ' with-detail' : ''}`}>
          <UrgentList
            clients={db.clients}
            onReply={(id) => {
              setOpenId(id);
              // rozmowa otwiera się pod listą pilnych: przewiń do niej, żeby było widać pole odpowiedzi
              window.setTimeout(() => document.querySelector('.inbox-detail')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 80);
            }}
          />
        </div>
      )}
      {tab === 'Rozmowy' ? (
        <div className={`inbox-md${open ? ' show-detail' : ''}`}>
          <div className="inbox-list-wrap">
            {convos.length === 0 ? (
              <div className="b5-empty">
                <EmptyArt kind="chat" />
                <h3>Tu będą rozmowy</h3>
                <p className="muted">Jeszcze nikt nie napisał. Wiadomości od podopiecznych pojawią się tutaj.</p>
              </div>
            ) : (
              <ul className="inbox-list">
                {convos.map((x) => (
                  <li key={x.c.id}>
                    <button className={`inbox-row${x.c.id === openId ? ' selected' : ''}${x.unread ? ' is-unread' : ''}${x.urgent ? ' is-urgent' : ''}${later.get(x.c.id)?.state === 'due' ? ' is-due' : ''}`} onClick={() => setOpenId(x.c.id)}>
                      <Avatar name={x.c.name} size={40} />
                      <span className="inbox-row-body">
                        <span className="inbox-row-top">
                          <b className="ellipsis">{x.c.name}</b>
                          <span className="muted small nowrap">{clock(x.last.at, today)}</span>
                        </span>
                        <span className="inbox-row-bottom">
                          {x.workout && (
                            <span className="inbox-ico" title="Komentarz do treningu" aria-label="komentarz do treningu">
                              <Icon name="dumbbell" size={14} />
                            </span>
                          )}
                          {x.media && (
                            <span className="inbox-ico" title={mediaLabel(x.media)} aria-label={mediaLabel(x.media)}>
                              <Icon name={x.media === 'video' ? 'cam' : x.media === 'audio' ? 'mic' : x.media === 'file' ? 'clip' : 'image'} size={14} />
                            </span>
                          )}
                          <span className="muted small ellipsis grow">
                            {x.last.from === 'coach' ? 'Ty: ' : ''}
                            {x.last.text}
                          </span>
                          {x.unread > 0 && (
                            <span className="nav-badge" aria-label={`${x.unread} nieprzeczytanych`}>
                              {x.unread}
                            </span>
                          )}
                        </span>
                        {later.get(x.c.id) && (
                          <span className={`inbox-later${later.get(x.c.id)!.state === 'due' ? ' due' : ''}`}>
                            {later.get(x.c.id)!.state === 'due' ? (
                              <>
                                <i aria-hidden="true" /> {waitingLabel(later.get(x.c.id)!.since, now)}
                              </>
                            ) : (
                              <>
                                <Icon name="timer" size={14} /> wróci {dueLabel(later.get(x.c.id)!.at, new Date(now))}
                              </>
                            )}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {without.length > 0 && !readOnly && (
              <label className="inbox-new">
                <span className="muted small">Napisz do podopiecznego</span>
                <select className="input" value="" onChange={(e) => e.target.value && setOpenId(e.target.value)}>
                  <option value="">Wybierz…</option>
                  {without.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <section className="inbox-detail">
            {open ? (
              <>
                <div className="inbox-detail-head">
                  <button className="btn btn-ghost btn-sm inbox-back" onClick={() => setOpenId(null)}>
                    <Icon name="chevL" size={14} /> Wszystkie rozmowy
                  </button>
                  <Avatar name={open.name} size={36} />
                  <b className="grow ellipsis">{open.name}</b>
                  <button className="btn btn-ghost btn-sm" onClick={() => openClient(open.id, 'Przegląd')}>
                    <span>
                      Karta<span className="hide-xs"> podopiecznego</span>
                    </span>
                  </button>
                </div>
                {!readOnly && (
                  <div className="inbox-tools">
                    {lastOfClient && (
                      <button type="button" className="chip-btn" onClick={() => setTool('later')}>
                        <Icon name="timer" size={14} /> {openLater ? (openLater.state === 'due' ? 'Przypomnij znów' : `Wróci ${dueLabel(openLater.at, new Date(now))}`) : 'Odpisz później'}
                      </button>
                    )}
                    <button type="button" className="chip-btn" onClick={() => setTool('talk')}>
                      <Icon name="clipboard" size={14} /> Do omówienia{talkCount ? ` (${talkCount})` : ''}
                    </button>
                  </div>
                )}
                {tool === 'later' && lastOfClient && <LaterSheet client={open} msg={lastOfClient} onClose={() => setTool(null)} />}
                {tool === 'talk' && <TrainerTalkSheet client={open} onClose={() => setTool(null)} />}
                <Chat key={open.id} client={open} focusMsg={focus.id === open.id ? focus.msg : undefined} side="coach" onOpenSession={(sessionId) => openModal({ kind: 'review', sessionId })} />
              </>
            ) : (
              <p className="empty">Wybierz rozmowę z listy.</p>
            )}
          </section>
        </div>
      ) : (
        <ReviewQueue items={queue} />
      )}
    </div>
  );
}

/* ---------- kolejka „Do przejrzenia” ---------- */

const KIND_TONE: Record<ReviewKind, Tone> = { pain: 'danger', wellness: 'warn', comment: 'neutral', video: 'neutral', report: 'neutral', food: 'warn', record: 'ok' };
const KIND_ICON: Record<ReviewKind, string> = { pain: 'alert', wellness: 'heart', comment: 'chat', video: 'cam', report: 'clipboard', food: 'flame', record: 'trophy' };

/** Rodzaje, które można zamknąć hurtem (bez odpowiedzi i bez skutków ubocznych). */
const BULK_KINDS: ReviewKind[] = ['record', 'food', 'wellness'];

function ReviewQueue({ items }: { items: ReviewItem[] }) {
  const { db, latestDb, apply, toast } = useStore();
  const { openClient, openModal } = useNav();
  const today = todayISO();
  const [pos, setPos] = useState(0);
  const [replyOpen, setReplyOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const i = items.length ? Math.min(pos, items.length - 1) : 0;
  const item = items[i];
  const goTo = (n: number) => {
    setPos(n);
    setReplyOpen(false);
    setText('');
  };
  const c = item ? db.clients.find((x) => x.id === item.clientId) : undefined;
  const ctx = useMemo(() => (c ? reviewContext(c, db.sessions, today) : null), [c, db.sessions, today]);

  if (!item || !c || !ctx) {
    return (
      <div className="card review-card review-empty">
        <Icon name="check" size={28} />
        <h3>Wszystko przejrzane</h3>
        <p className="muted">Nowe raporty, komentarze, nagrania i sygnały z ostatnich 7 dni pojawią się tutaj.</p>
      </div>
    );
  }

  const session = item.sessionId ? db.sessions.find((s) => s.id === item.sessionId) : undefined;
  const report: WeeklyReport | undefined = item.reportId ? (c.weeklyReports ?? []).find((r) => r.id === item.reportId) : undefined;
  const note = item.noteId ? (c.inbox ?? []).find((n) => n.id === item.noteId) : undefined;
  const first = c.name.split(' ')[0];

  /** Zmiany „przejrzane” dla tego elementu (klient + ewentualnie trening). */
  const reviewedClient = (base: Client): Client => {
    const now = new Date().toISOString();
    return {
      ...base,
      reviewed: withReviewed(base.reviewed, item.key),
      ...(item.kind === 'report' && report ? { weeklyReports: (base.weeklyReports ?? []).map((r) => (r.id === report.id ? { ...r, seenAt: r.seenAt ?? now } : r)) } : {}),
      ...(item.kind === 'comment' && note ? { inbox: (base.inbox ?? []).map((n) => (n.id === note.id ? { ...n, read: true } : n)) } : {}),
    };
  };
  const sessionChange = () => (item.kind === 'video' && session && !session.reviewedAt ? [put('sessions', { ...session, reviewedAt: new Date().toISOString() })] : []);

  const markReviewed = async () => {
    setBusy(true);
    const ok = await apply([put('clients', reviewedClient(c)), ...sessionChange()], 'Przejrzane.');
    setBusy(false);
    if (ok) {
      setReplyOpen(false);
      setText('');
    }
  };

  // podsumowanie rodzajów: skok do grupy, a drobne (rekordy, żywienie, samopoczucie) — jednym kliknięciem
  const kinds = [...items.reduce((m, x) => m.set(x.kind, (m.get(x.kind) ?? 0) + 1), new Map<ReviewKind, number>())];
  const markKind = async (k: ReviewKind) => {
    const of = items.filter((x) => x.kind === k);
    const changes = [...new Set(of.map((x) => x.clientId))].flatMap((cid) => {
      const base = db.clients.find((x) => x.id === cid);
      if (!base) return [];
      const reviewed = of.filter((x) => x.clientId === cid).reduce((r, x) => withReviewed(r, x.key), base.reviewed);
      return [put('clients', { ...base, reviewed })];
    });
    // do cofnięcia: poprzedni stan „przejrzane” każdej osoby
    const before = [...new Set(of.map((x) => x.clientId))].map((id) => ({ id, reviewed: db.clients.find((x) => x.id === id)?.reviewed }));
    setBusy(true);
    const ok = await apply(changes);
    setBusy(false);
    if (!ok) return;
    toast(`Przejrzane: ${REVIEW_LABEL[k].toLowerCase()} (${of.length}).`, {
      label: 'Cofnij',
      run: () =>
        void apply(
          before.flatMap((b) => {
            const cur = latestDb().clients.find((x) => x.id === b.id);
            return cur ? [put('clients', { ...cur, reviewed: b.reviewed })] : [];
          }),
          'Cofnięte. Elementy wróciły do przejrzenia.',
        ),
    });
    goTo(0);
  };

  const sendReply = async () => {
    const body = text.trim().slice(0, 2000);
    if (!body || busy) return;
    setBusy(true);
    let next = reviewedClient(c);
    let msg: string;
    if (item.kind === 'report' && report) {
      // odpowiedź na raport = komentarz trenera pod raportem
      next = { ...next, weeklyReports: (next.weeklyReports ?? []).map((r) => (r.id === report.id ? { ...r, coachNote: body } : r)) };
      msg = 'Komentarz zapisany.';
    } else {
      const ref = note?.ref ?? (session ? refFor(session) : undefined);
      const r: CoachReply = { id: uid(), at: new Date().toISOString(), text: body, ...(ref && Object.keys(ref).length ? { ref } : {}), ...(note ? { replyTo: note.id } : {}) };
      next = { ...next, replies: [...(next.replies ?? []), r].slice(-200) };
      msg = 'Wysłane.';
    }
    const ok = await apply([put('clients', next), ...sessionChange()], msg);
    setBusy(false);
    if (ok) {
      setReplyOpen(false);
      setText('');
    }
  };

  return (
    <div className="review">
      <div className="review-bar">
        <span className="review-count" aria-live="polite">
          <b>{i + 1}</b> z {items.length}
        </span>
        <span className="grow" />
        <button className="btn btn-ghost btn-sm review-nav" disabled={i === 0} onClick={() => goTo(i - 1)} aria-label="Poprzedni element">
          <Icon name="chevL" size={16} />
        </button>
        <button className="btn btn-ghost btn-sm review-nav" disabled={i >= items.length - 1} onClick={() => goTo(i + 1)} aria-label="Następny element">
          <Icon name="chevR" size={16} />
        </button>
      </div>
      {kinds.length > 1 && (
        <div className="review-kinds" role="group" aria-label="Rodzaje do przejrzenia">
          {kinds.map(([k, n]) => (
            <span key={k} className="review-kind">
              <button type="button" className={`chip-btn${item.kind === k ? ' active' : ''}`} onClick={() => goTo(items.findIndex((x) => x.kind === k))}>
                {REVIEW_LABEL[k]} · {n}
              </button>
              {BULK_KINDS.includes(k) && n > 1 && (
                <button type="button" className="link small" disabled={busy} onClick={() => void markKind(k)}>
                  przejrzane wszystkie
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      <article className="card review-card" key={item.key}>
        <div className="review-main">
        <header className="review-head">
          <Tag tone={KIND_TONE[item.kind]}>
            <Icon name={KIND_ICON[item.kind]} size={13} tone={item.kind === 'record' ? 'plum' : undefined} /> {REVIEW_LABEL[item.kind]}
          </Tag>
          <span className="muted small">{dayLabel(item.date, today)}</span>
        </header>
        <div className="review-who">
          <Avatar name={c.name} size={40} />
          <div className="grow">
            <button className="link review-name" onClick={() => openClient(c.id, item.kind === 'pain' || item.kind === 'wellness' ? 'Monitoring' : 'Przegląd')}>
              {c.name}
            </button>
            <div className="review-title">{item.title}</div>
          </div>
        </div>

        {report ? (
          <div className="review-report">
            <p className="muted small">Tydzień {weekLabel(report.week)}</p>
            <dl className="review-stats">
              {report.weight != null && <Stat label="Waga" value={`${String(report.weight).replace('.', ',')} kg`} />}
              {report.sleep != null && <Stat label="Sen" value={`${report.sleep}/5`} warn={report.sleep <= 2} />}
              {report.energy != null && <Stat label="Energia" value={`${report.energy}/5`} warn={report.energy <= 2} />}
              {report.stress != null && <Stat label="Spokój" value={`${report.stress}/5`} warn={report.stress <= 2} />}
              {report.adherence != null && <Stat label="Dieta i nawyki" value={`${report.adherence}/5`} warn={report.adherence <= 2} />}
              {report.steps != null && <Stat label="Kroki" value={report.steps.toLocaleString('pl-PL')} />}
            </dl>
            {report.answers?.length ? (
              <dl className="wr-answers small">
                {report.answers.map((x, i) => (
                  <div key={i}>
                    <dt className="muted">{x.q}</dt>
                    <dd className="pre">{x.a}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
            {report.comment && <blockquote className="review-quote">{report.comment}</blockquote>}
          </div>
        ) : (
          item.detail && <blockquote className="review-quote">{item.detail}</blockquote>
        )}

        {session && (
          <p className="small">
            <button className="link" onClick={() => openModal({ kind: 'review', sessionId: session.id, ...(note?.ref?.exIndex != null ? { exIndex: note.ref.exIndex } : {}) })}>
              {item.kind === 'video' ? 'Obejrzyj nagrania' : 'Zobacz trening'}
            </button>
            <span className="muted"> · {session.workoutName || 'Trening'}, {fmtDay(session.date)}</span>
          </p>
        )}

        {replyOpen && (
          <div className="review-reply">
            <textarea
              className="input"
              rows={3}
              autoFocus
              value={text}
              maxLength={2000}
              placeholder={item.kind === 'report' ? `Komentarz do raportu dla ${first}…` : `Odpowiedz: ${first}…`}
              onChange={(e) => setText(e.target.value)}
              aria-label="Treść odpowiedzi"
            />
            <div className="review-reply-actions">
              <button className="btn btn-ghost btn-sm" onClick={() => setReplyOpen(false)}>
                Anuluj
              </button>
              <button className="btn btn-primary btn-sm" disabled={!text.trim() || busy} onClick={() => void sendReply()}>
                Wyślij i oznacz
              </button>
            </div>
          </div>
        )}

        <div className="review-actions">
          <button className="btn btn-primary" disabled={busy} onClick={() => void markReviewed()}>
            <Icon name="check" size={16} /> Przejrzane
          </button>
          {!replyOpen && (
            <button className="btn btn-secondary" onClick={() => setReplyOpen(true)}>
              <Icon name="chat" size={16} /> Odpowiedz
            </button>
          )}
          <button className="btn btn-ghost" disabled={i >= items.length - 1} onClick={() => goTo(i + 1)}>
            Następny
          </button>
        </div>
        </div>
        <div className="review-charts">
          <figure>
            <figcaption className="muted small">Waga, 8 tygodni</figcaption>
            <LineChart series={[{ label: 'Waga', pts: ctx.weight }]} height={150} label={`Waga ${c.name}, 8 tygodni`} />
          </figure>
          <figure>
            <figcaption className="muted small">Sen i energia (1–5)</figcaption>
            <LineChart
              series={[
                { label: 'Sen', pts: ctx.sleep },
                { label: 'Energia', pts: ctx.energy, tone: 'muted' },
              ]}
              height={150}
              minY={1}
              label={`Sen i energia ${c.name}, 8 tygodni`}
            />
          </figure>
          <figure>
            <figcaption className="muted small">Objętość: serie robocze / tydzień</figcaption>
            <BarChart pts={ctx.volume} height={150} label={`Serie robocze ${c.name}, 8 tygodni`} />
          </figure>
        </div>

      </article>
    </div>
  );
}

function Stat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className={`review-stat${warn ? ' is-warn' : ''}`}>
      <dt className="muted small">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
