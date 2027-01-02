import { PairChip } from './PairView';
import { AnnQuick, AnnTag, useAnnouncements } from './ChatAnnouncements';
import { MoveApptBar } from './MoveAppt';
import { ChatExtras, QuickAnswers } from '../athlete/b5/ChatExtras';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Client, CoachReply, MsgMedia, MsgRef, TrainingSession } from '../domain';
import { put } from '../data/db';
import { chatMediaUrl, deleteChatMedia, saveChatMedia } from '../data/chatMedia';
import { pushStatus } from '../data/push';
import { useStore } from '../data/store';
import { fmtDay, uid } from '../format';
import { todayISO } from '../lib/dates';
import { athleteUnread, byDay, chatThread, dayLabel, trainerUnread, type ChatMsg } from '../lib/comms';
import { fmtClock, mediaLabel, refText, splitLinks, splitStamps, videoOf } from '../lib/chat';
import { SessionSheet } from '../athlete/History';
import { Sheet } from './Sheet';
import { fitVideoFile, ShrinkSheet } from './SetVideo';
import { canRecordInApp, VideoRecorder } from './VideoRecorder';
import { canRecordVoice, useVoiceRecorder, VoicePlayer, type VoiceClip } from './VoiceNote';
import { Icon } from './ui';
import { URGENT_PER_WEEK, urgentLeft, urgentNote } from '../lib/urgent';
import { useCan } from '../data/access';
import { useOwnApp } from '../athlete/ownApp';
import { editLeft } from '../lib/chatOps';
import { useScheduled } from '../data/scheduled';
import { copyText, EditedNote, EditedText, LaterSheet, ScheduledBubbles, ScheduleSheet, TaskSheet, talkText, useNow, type MenuItem } from './ChatLater';
import { TrainerTalkSheet } from './TalkList';
import { useLongPress } from './useLongPress';
import { flyFrom, MsgHold, MsgStateLine, ReactBadge } from './ChatMotion';
import { msgState } from '../lib/chatState';
import { addVisitNote } from '../lib/visitNote';

/* ---------- „przeczytane” po stronie podopiecznego (na tym urządzeniu) ---------- */

const SEEN_KEY = (id: string) => `fitowa-chat-seen:${id}`;
const SEEN_EVT = 'fitowa-chat-seen';

function readSeen(clientId: string): string {
  try {
    return localStorage.getItem(SEEN_KEY(clientId)) ?? '';
  } catch {
    return '';
  }
}

function markSeen(clientId: string, at: string) {
  try {
    if (at <= readSeen(clientId)) return;
    localStorage.setItem(SEEN_KEY(clientId), at);
  } catch {
    return;
  }
  window.dispatchEvent(new Event(SEEN_EVT));
}

/** Liczba nowych odpowiedzi trenera dla podopiecznego (odświeża się po otwarciu rozmowy). */
export function useAthleteUnread(client: Client): number {
  const [seen, setSeen] = useState(() => readSeen(client.id));
  useEffect(() => {
    const on = () => setSeen(readSeen(client.id));
    window.addEventListener(SEEN_EVT, on);
    window.addEventListener('storage', on);
    return () => {
      window.removeEventListener(SEEN_EVT, on);
      window.removeEventListener('storage', on);
    };
  }, [client.id]);
  return athleteUnread(client, seen);
}

const time = (at: string) => (at ? new Date(at).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' }) : '');

/* ---------- załączniki ---------- */

/** Adres pliku z magazynu (link podpisany albo blob z IndexedDB). */
export function useMediaUrl(m: MsgMedia | undefined): { src: string | null; err: string } {
  const [src, setSrc] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const ref = m?.ref;
  useEffect(() => {
    if (!m || !ref) return;
    let url = '';
    let live = true;
    setSrc(null);
    setErr('');
    chatMediaUrl(m)
      .then((u) => {
        url = u;
        if (live) setSrc(u);
      })
      .catch((e: Error) => live && setErr(e.message));
    return () => {
      live = false;
      if (url.startsWith('blob:')) URL.revokeObjectURL(url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref]);
  return { src, err };
}

/** Załącznik w dymku: zdjęcie (dotknij — pełny ekran), wideo z odtwarzaczem, wiadomość głosowa. */
export function MediaItem({ m, videoRef }: { m: MsgMedia; videoRef?: (el: HTMLVideoElement | null) => void }) {
  const { src, err } = useMediaUrl(m);
  const [big, setBig] = useState(false);
  if (err) return <p className="chat-media-err small">{mediaLabel(m.kind)}: nie da się wczytać ({err})</p>;
  if (m.kind === 'audio') return <VoicePlayer src={src} dur={m.dur} />;
  if (!src) return <div className={`chat-media chat-media-${m.kind} loading`} aria-label={`Wczytywanie: ${mediaLabel(m.kind).toLowerCase()}`} />;
  if (m.kind === 'video')
    return (
      <div className="chat-media chat-media-video">
        <video ref={videoRef} src={src} controls playsInline preload="metadata" />
      </div>
    );
  if (m.kind === 'file')
    return (
      <a className="chat-ref chat-file" href={src} target="_blank" rel="noopener noreferrer" aria-label={`Otwórz plik PDF: ${m.name ?? 'bez nazwy'}`}>
        <Icon name="clip" size={14} /> <span>{m.name ?? 'Plik PDF'}</span>
      </a>
    );
  return (
    <>
      <button type="button" className="chat-media chat-media-image" aria-label="Powiększ zdjęcie" onClick={() => setBig(true)}>
        <img src={src} alt="Zdjęcie w rozmowie" loading="lazy" />
      </button>
      {big && (
        <Sheet label="Zdjęcie" onClose={() => setBig(false)}>
          <div className="between">
            <h3>Zdjęcie</h3>
            <button className="icon-btn" aria-label="Zamknij" onClick={() => setBig(false)}>
              <Icon name="x" />
            </button>
          </div>
          <img className="chat-photo-big" src={src} alt="Zdjęcie w rozmowie" />
        </Sheet>
      )}
    </>
  );
}

/** Tekst wiadomości; w odpowiedzi na nagranie znaczniki „0:07” są przyciskami przewijającymi wideo. */
export function MsgText({ text, onSeek }: { text: string; onSeek?: (t: number) => void }) {
  return (
    <p className="pre">
      {splitLinks(text).map((l, i) =>
        l.href ? (
          <a key={i} className="chat-link" href={l.href} target="_blank" rel="noopener noreferrer nofollow">
            {l.text}
          </a>
        ) : !onSeek ? (
          <span key={i}>{l.text}</span>
        ) : (
          splitStamps(l.text).map((p, j) =>
            't' in p ? (
              <button key={`${i}-${j}`} type="button" className="chat-stamp" onClick={() => onSeek(p.t)} aria-label={`Przewiń nagranie do ${p.text}`}>
                {p.text}
              </button>
            ) : (
              <span key={`${i}-${j}`}>{p.text}</span>
            ),
          )
        ),
      )}
    </p>
  );
}

/** „Do: Trening 1 · Przysiad, 25 paź” — kontekst wiadomości. */
export function RefTag({ r, onOpen }: { r: MsgRef; onOpen?: () => void }) {
  const body = (
    <>
      <Icon name="dumbbell" size={14} /> <span>Do: {refText(r)}</span>
    </>
  );
  return onOpen ? (
    <button type="button" className="chat-ref" onClick={onOpen} title="Otwórz trening">
      {body}
    </button>
  ) : (
    <span className="chat-ref">{body}</span>
  );
}

/* ---------- załącznik w przygotowaniu (przed wysłaniem) ---------- */

export interface Draft {
  kind: MsgMedia['kind'];
  blob: Blob;
  url: string;
  dur?: number;
  /** Nazwa pliku (PDF). */
  name?: string;
}

/** Wybór zdjęcia / filmu / nagrania wideo do wiadomości (+ przekodowanie za dużego filmu). */
export function useAttach(onPick: (d: Draft) => void) {
  const { ask } = useStore();
  const photo = useRef<HTMLInputElement>(null);
  const video = useRef<HTMLInputElement>(null);
  const [menu, setMenu] = useState(false);
  const [recording, setRecording] = useState(false);
  const [shrink, setShrink] = useState<number | null>(null);
  const pickVideo = async (f: File | undefined) => {
    if (video.current) video.current.value = '';
    if (!f) return;
    try {
      const file = await fitVideoFile(f, setShrink);
      const url = URL.createObjectURL(file);
      // długość do opisu (bez czekania, gdy przeglądarka nie poda)
      const dur = await new Promise<number | undefined>((res) => {
        const v = document.createElement('video');
        v.preload = 'metadata';
        v.onloadedmetadata = () => res(Number.isFinite(v.duration) ? v.duration : undefined);
        v.onerror = () => res(undefined);
        setTimeout(() => res(undefined), 3000);
        v.src = url;
      });
      onPick({ kind: 'video', blob: file, url, dur });
    } catch (e) {
      await ask((e as Error).message, { confirm: 'Rozumiem', danger: false });
    }
  };
  const ui = (
    <>
      <input ref={photo} type="file" accept="image/*" hidden onChange={(e) => {
        const f = e.target.files?.[0];
        if (f) onPick({ kind: 'image', blob: f, url: URL.createObjectURL(f) });
        e.target.value = '';
      }} />
      <input ref={video} type="file" accept="video/*,video/quicktime,video/mp4,.mov,.mp4,.m4v" hidden onChange={(e) => void pickVideo(e.target.files?.[0])} />
      {menu && (
        <Sheet label="Dodaj załącznik" onClose={() => setMenu(false)}>
          <div className="between">
            <h3>Dodaj do wiadomości</h3>
            <button className="icon-btn" aria-label="Zamknij" onClick={() => setMenu(false)}>
              <Icon name="x" />
            </button>
          </div>
          <div className="attach-menu">
            <button className="btn btn-secondary btn-block" onClick={() => (setMenu(false), photo.current?.click())}>
              <Icon name="image" /> Zdjęcie
            </button>
            {canRecordInApp() && (
              <button className="btn btn-secondary btn-block" onClick={() => (setMenu(false), setRecording(true))}>
                <Icon name="cam" /> Nagraj wideo
              </button>
            )}
            <button className="btn btn-secondary btn-block" onClick={() => (setMenu(false), video.current?.click())}>
              <Icon name="play" /> Film z galerii
            </button>
          </div>
        </Sheet>
      )}
      {recording && (
        <VideoRecorder
          title="Nagranie do rozmowy"
          onClose={() => setRecording(false)}
          onDone={(f) => {
            setRecording(false);
            void pickVideo(f);
          }}
        />
      )}
      {shrink != null && <ShrinkSheet progress={shrink} />}
    </>
  );
  return { open: () => setMenu(true), recordVideo: () => (canRecordInApp() ? setRecording(true) : video.current?.click()), pickVideo: () => video.current?.click(), ui };
}

/** Podgląd załącznika przed wysłaniem. */
export function DraftPreview({ d, onRemove }: { d: Draft; onRemove: () => void }) {
  return (
    <div className="chat-draft">
      {d.kind === 'image' ? <img src={d.url} alt="Zdjęcie do wysłania" /> : d.kind === 'video' ? <video src={d.url} playsInline muted preload="metadata" /> : d.kind === 'file' ? <Icon name="clip" size={16} /> : <VoicePlayer src={d.url} dur={d.dur} />}
      <span className="small muted grow">{d.kind === 'audio' ? '' : `${mediaLabel(d.kind)}${d.dur ? ` · ${fmtClock(d.dur)}` : ''}`}</span>
      <button type="button" className="icon-btn" aria-label="Usuń załącznik" onClick={onRemove}>
        <Icon name="trash" size={16} />
      </button>
    </div>
  );
}

/* ---------- wysyłka (wspólna: rozmowa i komentarz do treningu) ---------- */

/** Wysyła wiadomość: jako trener (odpowiedź w `replies`) albo jako podopieczny (funkcja w bazie + e-mail). */
export function useSendMessage(client: Client, asCoach: boolean) {
  const { latestDb, apply, toast, sendClientMessage } = useStore();
  // wysyłka załącznika trwa: zapis na aktualnej karcie, żeby nie nadpisać wiadomości, które przyszły w międzyczasie
  return async (text: string, opts: { draft?: Draft | null; ref?: MsgRef; replyTo?: string; okMessage?: string; /** Trener: dodatkowe pola klienta zapisane razem z wiadomością (np. reviewAskedAt). */ patch?: Partial<Client>; /** Podopieczny: oznaczona jako pilna (lib/urgent.ts). */ urgent?: boolean } = {}): Promise<boolean> => {
    let body = text.trim().slice(0, 2000);
    let media: MsgMedia[] | undefined;
    if (opts.draft) {
      try {
        media = [await saveChatMedia(opts.draft.blob, opts.draft.kind, client.id, opts.draft.dur, { name: opts.draft.name })];
      } catch (e) {
        toast(`Nie udało się wysłać załącznika (${(e as Error).message}).`);
        return false;
      }
    }
    if (!body && !media) return false;
    const textAuto = !body;
    if (!body) body = mediaLabel(media![0].kind);
    const ref = opts.ref && Object.keys(opts.ref).length ? opts.ref : undefined;
    if (asCoach) {
      const r: CoachReply = { id: uid(), at: new Date().toISOString(), text: body, ...(ref ? { ref } : {}), ...(media ? { media } : {}), ...(textAuto ? { textAuto } : {}), ...(opts.replyTo ? { replyTo: opts.replyTo } : {}) };
      const cur = latestDb().clients.find((c) => c.id === client.id) ?? client;
      const seen = new Set((client.inbox ?? []).map((n) => n.id));
      const inbox = (cur.inbox ?? []).map((n) => (seen.has(n.id) ? { ...n, read: true } : n));
      return apply([put('clients', { ...cur, ...(opts.patch ?? {}), inbox, replies: [...(cur.replies ?? []), r].slice(-200) })], opts.okMessage ?? 'Wysłane.');
    }
    // pilna: najwyżej 3 na tydzień; po limicie zwykła wiadomość z dopiskiem (to samo sprawdza baza)
    const u = urgentNote(client, body, !!opts.urgent);
    if (u.over) toast('Limit 3 pilnych wiadomości na tydzień wykorzystany. Wysyłam jako zwykłą.');
    return sendClientMessage(client.id, u.text, { ...(ref ? { ref, sessionId: ref.sessionId } : {}), ...(media ? { media } : {}), ...(textAuto && !u.over ? { textAuto } : {}), ...(u.urgent ? { urgent: true } : {}) });
  };
}

/* ---------- rozmowa ---------- */

/**
 * Rozmowa podopieczny ↔ trener (dymki, dni, nowe wiadomości, pole na dole, zdjęcia / wideo / głos).
 * - `side="client"` — aplikacja podopiecznego (wiadomość idzie przez `sendClientMessage`, z e-mailem do trenera);
 *   `asTrainer` — podgląd trybu podopiecznego: widok podopiecznego, ale piszesz jako trener.
 * - `side="coach"` — panel trenera: odpowiedź zapisuje się w `replies`, wiadomości podopiecznego oznacza jako przeczytane.
 * - `full` — rozmowa na całą wysokość (zakładka „Trener”): przewija się strona, pole wpisywania przyklejone na dole.
 */
export function Chat({ client, side, asTrainer, onOpenSession, full, focusMsg }: { /** Przewiń do tej wiadomości i podświetl ją (z „Obiecane”). */ focusMsg?: string; client: Client; side: 'client' | 'coach'; asTrainer?: boolean; onOpenSession?: (sessionId: string, exIndex?: number) => void; full?: boolean }) {
  const { db, latestDb, apply, ask, toast, cloud, chatOp, unsent, waiting, rejected } = useStore();
  // wiadomości podopiecznego czekają w kolejce wywołań, której `unsent` nie obejmuje
  const queued = useMemo(() => new Set([...unsent, ...waiting.map((w) => w.key)]), [unsent, waiting]);
  // współpracownik: wiadomości tylko do podglądu (sekcja 49) — bez pola odpowiedzi
  const readOnly = useCan().staff;
  const [text, setText] = useState('');
  // trener: czy podopieczny ma włączone powiadomienia na telefonie (null — nie wiadomo)
  const [push, setPush] = useState<boolean | null>(null);
  useEffect(() => {
    if (side !== 'coach' || !cloud) return;
    let live = true;
    void pushStatus().then((m) => live && setPush(m ? m.has(client.id) : null));
    return () => {
      live = false;
    };
  }, [side, cloud, client.id]);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [reply, setReply] = useState<ChatMsg | null>(null);
  // podopieczny: „Pilne” (ból, odwołanie dziś) — trener widzi na górze skrzynki
  const [urgent, setUrgent] = useState(false);
  const [shown, setShown] = useState<TrainingSession | null>(null);
  // runda 7: poprawianie wysłanej, menu wiadomości, wysyłka później (ChatLater.tsx)
  const [editing, setEditing] = useState<ChatMsg | null>(null);
  const [menuAt, setMenuAt] = useState<{ m: ChatMsg; at: DOMRect | null } | null>(null);
  /** Przytrzymany dymek (albo przycisk „…” przy nim): menu otwiera się w miejscu wiadomości. */
  const setMenu = (m: ChatMsg | null, el?: Element | null) => setMenuAt(m && { m, at: el?.closest('.chat-row')?.querySelector('.chat-bubble')?.getBoundingClientRect() ?? null });
  const menu = menuAt?.m ?? null;
  const [extra, setExtra] = useState<{ kind: 'later' | 'task' | 'talk'; m: ChatMsg } | null>(null);
  const [scheduling, setScheduling] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const videos = useRef(new Map<string, HTMLVideoElement>());
  const today = todayISO();
  const first = client.name.split(' ')[0];
  const coachView = side === 'coach';
  const writeAsCoach = coachView || !!asTrainer;
  const ownApp = useOwnApp();
  // własne narzędzia trenera w jego panelu; podopieczny tylko w swojej aplikacji (nie w podglądzie trenera)
  const coachTools = coachView && !readOnly;
  const canEdit = coachTools || (!coachView && !asTrainer && !readOnly && ownApp);
  const sched = useScheduled(client.id, coachTools);
  const thread = chatThread(client);
  const unreadCoach = trainerUnread(client);
  const send = useSendMessage(client, writeAsCoach);
  // ogłoszenia grupy: znacznik „przeczytane” i szybkie odpowiedzi (tylko aplikacja podopiecznego)
  const ann = useAnnouncements(client, thread, !coachView && !asTrainer && !readOnly);
  // znacznik „Nowe” liczony przy otwarciu (nie znika, gdy rozmowa oznaczy się jako przeczytana)
  const [since] = useState(() => readSeen(client.id));
  const firstNew = coachView
    ? thread.find((m) => m.from === 'client' && !m.read)?.id
    : !asTrainer
      ? (() => {
          const lastMine = thread.filter((m) => m.from === 'client').reduce((a, m) => (m.at > a ? m.at : a), '');
          const s = since > lastMine ? since : lastMine;
          return thread.find((m) => m.from === 'coach' && m.at > s)?.id;
        })()
      : undefined;
  // stan pod ostatnią wiadomością, gdy jest moja: wysłana, czeka w telefonie, przeczytana (lib/chatState.ts)
  const lastMsg = thread[thread.length - 1];

  const setDraftSafe = (d: Draft | null) =>
    setDraft((cur) => {
      if (cur && cur.url !== d?.url) URL.revokeObjectURL(cur.url);
      return d;
    });
  useEffect(() => () => void (draft && URL.revokeObjectURL(draft.url)), []); // eslint-disable-line react-hooks/exhaustive-deps
  const attach = useAttach((d) => setDraftSafe(d));
  const voice = useVoiceRecorder(
    (c: VoiceClip) => setDraftSafe({ kind: 'audio', blob: c.blob, url: c.url, dur: c.dur }),
    (m) => toast(m),
  );

  // przewiń do najnowszej: w oknie rozmowy, a na całej wysokości — stronę
  const last = thread[thread.length - 1]?.id;
  useLayoutEffect(() => {
    if (full) endRef.current?.scrollIntoView?.({ block: 'end' });
    else {
      const el = logRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    }
  }, [last, full, sched.list.length]);

  // moja nowa wiadomość płynie z pola na swoje miejsce
  const field = useRef<DOMRect | null>(null);
  useLayoutEffect(() => {
    if (field.current && last) flyFrom(logRef.current, last, field.current);
    field.current = null;
  }, [last]);

  // z „Obiecane”: dokładnie ta wiadomość, na chwilę podświetlona
  useEffect(() => {
    const el = focusMsg ? [...(logRef.current?.querySelectorAll<HTMLElement>('[data-msg]') ?? [])].find((x) => x.dataset.msg === focusMsg) : undefined;
    if (!el) return;
    el.scrollIntoView?.({ block: 'center' });
    el.classList.add('msg-hit');
    const t = window.setTimeout(() => el.classList.remove('msg-hit'), 2600);
    return () => window.clearTimeout(t);
  }, [focusMsg]);

  // na całej wysokości: zdjęcia i filmy wczytują się po przewinięciu — gdy czytający jest przy końcu, trzymamy koniec
  useEffect(() => {
    if (!full) return;
    const end = endRef.current;
    const log = logRef.current;
    if (!end || !log) return;
    let pinned = true;
    const onScroll = () => {
      pinned = end.getBoundingClientRect().top - window.innerHeight < 260;
    };
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => pinned && end.scrollIntoView?.({ block: 'end' })) : null;
    ro?.observe(log);
    return () => {
      window.removeEventListener('scroll', onScroll, { capture: true });
      ro?.disconnect();
    };
  }, [full]);

  // podopieczny: rozmowa na ekranie = odpowiedzi przeczytane
  const lastAt = thread[thread.length - 1]?.at ?? '';
  useEffect(() => {
    if (coachView || asTrainer || !lastAt) return;
    const el = endRef.current ?? logRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return markSeen(client.id, lastAt);
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && markSeen(client.id, lastAt), { threshold: 0.1 });
    io.observe(el);
    return () => io.disconnect();
  }, [client.id, lastAt, coachView, asTrainer]);

  // pole rośnie z tekstem (do ok. 5 linii, dalej przewija się w środku)
  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(140, el.scrollHeight + 2)}px`;
  }, [text, full, voice.state]);

  const readAll = () => (client.inbox ?? []).map((n) => ({ ...n, read: true }));
  const submit = async () => {
    if (busy || (!text.trim() && !draft)) return;
    if (editing) {
      if (!editLeft(editing)) {
        toast('Minęło 15 minut. Tej wiadomości nie da się już poprawić.');
        return;
      }
      const t = text.trim().slice(0, 2000);
      if (t !== editing.text) {
        setBusy(true);
        const done = await chatOp({ t: 'edit', clientId: client.id, by: coachView ? 'trainer' : 'client', id: editing.id, text: t, at: new Date().toISOString() }, `Poprawka wiadomości: ${t.slice(0, 40)}`);
        setBusy(false);
        if (!done) return;
      }
      setEditing(null);
      setText('');
      return;
    }
    setBusy(true);
    if (!draft) field.current = areaRef.current?.getBoundingClientRect() ?? null;
    const replyVideo = reply && videoOf(reply) ? reply.id : undefined;
    const ok = await send(text, {
      draft,
      ref: reply?.ref,
      replyTo: writeAsCoach && reply ? (replyVideo ?? reply.id) : undefined,
      okMessage: coachView ? 'Wysłane.' : undefined,
      urgent: !writeAsCoach && urgent,
    });
    if (ok) {
      ann.onSent(text);
      setText('');
      setUrgent(false);
      setDraftSafe(null);
      setReply(null);
    }
    field.current = null;
    setBusy(false);
  };
  /** Reakcja trenera na wiadomość podopiecznego: drugie dotknięcie tej samej ją zdejmuje; wiadomość liczy się jako przeczytana. */
  const react = (m: ChatMsg, emoji: string) =>
    void apply([put('clients', { ...client, inbox: (client.inbox ?? []).map((n) => (n.id === m.id ? { ...n, read: true, react: n.react === emoji ? undefined : emoji } : n)) })]);
  const remove = async (m: ChatMsg) => {
    if (!(await ask('Usunąć tę wiadomość z rozmowy?', { confirm: 'Usuń' }))) return;
    const fromCoach = m.from === 'coach';
    // wiadomość podopiecznego tylko ukrywamy (baza nie pozwala trenerowi nadpisać jego wiadomości)
    const ok = await apply(
      [put('clients', fromCoach ? { ...client, replies: (client.replies ?? []).filter((r) => r.id !== m.id) } : { ...client, inbox: (client.inbox ?? []).map((n) => (n.id === m.id ? { ...n, hidden: true, read: true } : n)) })],
      'Wiadomość usunięta.',
    );
    if (ok && fromCoach) m.media?.forEach((x) => void deleteChatMedia(x));
  };
  /** „Dodaj do notatek”: prywatna notatka w karcie (jak „Notatka” pod „+”). */
  const toNotes = async (m: ChatMsg) => {
    setMenu(null);
    const n = addVisitNote(latestDb(), client.id, `${m.from === 'client' ? first : 'Ja'}: ${m.text}`, uid(), today);
    if (await apply([put('trainer_notes', n.item)])) toast('Dodane do notatek z wizyt w karcie.', { label: 'Cofnij', run: () => void apply([put('trainer_notes', n.undo(latestDb()))], 'Notatka usunięta.') });
  };
  const startEdit = (m: ChatMsg) => {
    setMenu(null);
    setReply(null);
    setDraftSafe(null);
    setEditing(m);
    setText(m.text);
    requestAnimationFrame(() => areaRef.current?.focus());
  };
  /** Co można zrobić z wiadomością (długie przytrzymanie albo przycisk „…”). */
  const menuItems = (m: ChatMsg): MenuItem[] => {
    const own = mine(m.from);
    const open = (kind: 'later' | 'task' | 'talk') => () => (setMenu(null), setExtra({ kind, m }));
    // odpowiedź z cytatem zapisuje się tylko u trenera (i przy treningu); w innym razie samo pole
    const answer = () => {
      setMenu(null);
      if (writeAsCoach || m.ref) setReply(m);
      requestAnimationFrame(() => areaRef.current?.focus());
    };
    return [
      ...(!own && !readOnly ? [{ key: 'reply', label: 'Odpowiedz', icon: 'chat', run: answer }] : []),
      ...(canEdit && own && editLeft(m) > 0 ? [{ key: 'edit', label: 'Popraw tekst', ring: 1, run: () => startEdit(m) }] : []),
      ...(coachTools && !own ? [{ key: 'later', label: 'Odpisz później', hint: 'wróci na górę skrzynki', icon: 'timer', run: open('later') }] : []),
      ...(coachTools ? [{ key: 'task', label: 'Zrób z tego zadanie', hint: 'trafi do „Obiecane” na Pulpicie', icon: 'check', run: open('task') }] : []),
      ...(coachTools ? [{ key: 'note', label: 'Dodaj do notatek', icon: 'edit', run: () => void toNotes(m) }] : []),
      ...(coachTools ? [{ key: 'talk', label: 'Omów na treningu', icon: 'clipboard', run: open('talk') }] : []),
      ...(m.textAuto ? [] : [{ key: 'copy', label: 'Kopiuj', icon: 'copy', run: () => (setMenu(null), void copyText(m.text).then((ok) => toast(ok ? 'Skopiowane.' : 'Ta przeglądarka nie pozwala kopiować.'))) }]),
      ...(coachTools ? [{ key: 'del', label: 'Usuń', icon: 'trash', danger: true, run: () => (setMenu(null), void remove(m)) }] : []),
    ];
  };
  const openSession = (id: string, exIndex?: number) => {
    if (onOpenSession) return onOpenSession(id, exIndex);
    const s = db.sessions.find((x) => x.id === id);
    if (s) setShown(s);
  };
  const seek = (msgId: string, t: number) => {
    const v = videos.current.get(msgId);
    if (!v) return;
    v.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    v.currentTime = t;
    void v.play().catch(() => undefined);
  };
  const insertTime = () => {
    const v = reply && videos.current.get(reply.id);
    if (!v) return;
    const stamp = `${fmtClock(v.currentTime)} `;
    setText((t) => (t && !t.endsWith('\n') ? `${t}\n${stamp}` : `${t}${stamp}`));
    areaRef.current?.focus();
  };
  const mine = (from: 'client' | 'coach') => (coachView ? from === 'coach' : from === 'client');
  const who = (from: 'client' | 'coach') => (from === 'coach' ? (coachView || asTrainer ? 'Ty (trener)' : 'Trener') : coachView || asTrainer ? first : 'Ty');
  const byId = new Map(thread.map((m) => [m.id, m]));

  const recording = voice.state !== 'idle';
  // przytrzymanie „Wyślij” = „Wyślij jutro rano”
  const sendHold = useLongPress(coachTools && !editing && !!text.trim() && !draft ? () => setScheduling(true) : undefined, { self: true });
  const placeholder = coachView ? `Odpowiedz ${first}…` : asTrainer ? 'Twoja wiadomość (jako trener)…' : 'Twoja wiadomość…';

  return (
    <div className={`chat ${coachView ? 'chat-coach' : 'chat-athlete'}${full ? ' chat-full' : ''}`}>
      {coachView && !readOnly && unreadCoach > 0 && (
        <div className="chat-bar">
          <button className="btn btn-ghost btn-sm" onClick={() => void apply([put('clients', { ...client, inbox: readAll() })])}>
            Oznacz przeczytane
          </button>
        </div>
      )}
      {coachView && !readOnly && (
        <MoveApptBar
          client={client}
          onReply={(t) => {
            setText(t);
            requestAnimationFrame(() => areaRef.current?.focus());
          }}
        />
      )}
      <ChatExtras
        client={client}
        side={side}
        asTrainer={asTrainer}
        empty={thread.length === 0}
        readOnly={readOnly}
        onPick={(t) => {
          setText(t);
          requestAnimationFrame(() => areaRef.current?.focus());
        }}
      />
      <div className="chat-log" ref={logRef} role="log" aria-label={coachView ? `Rozmowa z ${first}` : 'Rozmowa z trenerem'} tabIndex={0}>
        {thread.length === 0 ? (
          <p className="chat-empty muted small">
            {coachView ? `Brak wiadomości. ${first} zobaczy je w swojej aplikacji.` : asTrainer ? `Podgląd: piszesz jako trener. ${first} zobaczy wiadomość w swojej aplikacji.` : 'Jak się czujesz, co bolało, pytanie o ćwiczenie. Trener dostanie też e-mail. Możesz dołączyć zdjęcie, film albo głosówkę.'}
          </p>
        ) : (
          byDay(thread).map((g) => (
            <div key={g.day} className="chat-group" role="list">
              <div className="chat-day" role="separator">
                <span>{dayLabel(g.day, today)}</span>
              </div>
              {g.msgs.map((m) => {
                const s = m.sessionId ? db.sessions.find((x) => x.id === m.sessionId) : undefined;
                const refSession = m.ref?.sessionId ? db.sessions.find((x) => x.id === m.ref!.sessionId) : undefined;
                const target = m.replyTo ? byId.get(m.replyTo) : undefined;
                const seekable = target && videoOf(target) ? (t: number) => seek(target.id, t) : undefined;
                const canReply = !mine(m.from) && (!!m.ref || !!videoOf(m));
                return (
                  <div key={m.id} role="listitem" className="chat-row-wrap" data-msg={m.id}>
                    {m.id === firstNew && (
                      <div className="chat-new" role="separator">
                        <span>Nowe</span>
                      </div>
                    )}
                    <div className={`chat-row ${mine(m.from) ? 'me' : 'them'} ${m.from === 'client' && !m.read && coachView ? 'unread' : ''} ${m.react ? 'has-react' : ''}`}>
                      <Bubble media={!!m.media?.length} onHold={readOnly ? undefined : (el) => setMenu(m, el)}>
                        <span className="sr-only">{who(m.from)}: </span>
                        {m.urgent && <span className="chat-urgent">Pilne</span>}
                        {m.group && <AnnTag group={m.group} />}
                        {m.ref && <RefTag r={m.ref} onOpen={refSession ? () => openSession(refSession.id, m.ref?.exIndex) : undefined} />}
                        {target && !m.ref && <span className="chat-ref">Odpowiedź na: {target.textAuto ? mediaLabel(target.media?.[0]?.kind ?? 'image').toLowerCase() : `„${target.text.slice(0, 40)}${target.text.length > 40 ? '…' : ''}”`}</span>}
                        {m.media?.map((x, i) => (
                          <MediaItem key={i} m={x} videoRef={x.kind === 'video' ? (el) => (el ? videos.current.set(m.id, el) : videos.current.delete(m.id)) : undefined} />
                        ))}
                        {!m.textAuto && (m.editedAt && !seekable && !/https?:/.test(m.text) ? <EditedText m={m} render={(t) => <MsgText text={t} />} /> : <MsgText text={m.text} onSeek={seekable} />)}
                        {m.compare && <PairChip pair={m.compare} />}
                        {m.sessionId && !m.ref && (
                          <button type="button" className="chat-chip" disabled={!s} onClick={() => openSession(m.sessionId!)} title={s ? `Otwórz: ${s.workoutName || 'trening'}` : 'Trening został usunięty'}>
                            <Icon name="play" size={12} /> {s ? `Trening ${fmtDay(s.date)}` : 'Trening (usunięty)'}
                          </button>
                        )}
                        <time className="chat-time" dateTime={m.at}>
                          {coachView && m.auto && <span className="chat-auto" title="Wysłana automatycznie (reguła z Ustawień)">automatyczna · </span>}
                          {time(m.at)}
                        </time>
                        {m.react && <ReactBadge value={m.react} label={writeAsCoach ? 'Twoja reakcja' : 'Trener zareagował'} onClick={writeAsCoach && !readOnly ? (e) => setMenu(m, e.currentTarget) : undefined} />}
                      </Bubble>
                      {canReply && !readOnly && (
                        <button type="button" className="chat-act" aria-label="Odpowiedz na tę wiadomość" title={videoOf(m) && writeAsCoach ? 'Odpowiedz. Możesz wstawić czas z nagrania' : 'Odpowiedz'} onClick={() => (setReply(m), areaRef.current?.focus())}>
                          <Icon name="chat" size={14} />
                        </button>
                      )}
                      {coachTools ? (
                        <button type="button" className="chat-act chat-more" aria-label="Więcej: wiadomość" title="Popraw, zadanie, usuń i inne" aria-haspopup="dialog" onClick={(e) => setMenu(m, e.currentTarget)}>
                          <Icon name="more" size={16} />
                        </button>
                      ) : (
                        canEdit && mine(m.from) && <EditBtn m={m} onClick={() => startEdit(m)} />
                      )}
                    </div>
                    <EditedNote m={m} mine={mine(m.from)} />
                    {lastMsg?.id === m.id && m.from === (writeAsCoach ? 'coach' : 'client') && !readOnly && <MsgStateLine state={msgState(m, writeAsCoach ? 'coach' : 'client', client.id, { busy: busy && !editing, unsent: queued, rejected })} />}
                  </div>
                );
              })}
            </div>
          ))
        )}
        {coachTools && (
          <ScheduledBubbles
            client={client}
            sched={sched}
            onBack={(t) => {
              setText((cur) => (cur.trim() && !editing ? `${cur}\n${t}` : t));
              setEditing(null);
            }}
          />
        )}
      </div>
      {!coachView && !asTrainer && !readOnly && <QuickAnswers client={client} />}
      {ann.open && !busy && !text.trim() && !draft && (
        <AnnQuick
          busy={busy}
          onSend={(q) => {
            setBusy(true);
            void send(q).then((ok) => (ok && ann.onSent(q, true), setBusy(false)));
          }}
          onAsk={() => (setText('Mam pytanie: '), areaRef.current?.focus())}
        />
      )}
      {readOnly ? (
        <p className="muted small chat-readonly">Podgląd rozmowy. Odpowiada trener.</p>
      ) : (
      <form
        className={`chat-compose chat-compose2${full ? ' sticky' : ''}`}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {editing && (
          <EditBar
            m={editing}
            onCancel={() => {
              setEditing(null);
              setText('');
            }}
          />
        )}
        {reply && (
          <div className="chat-replying">
            <span className="grow small">
              {reply.ref ? <>Odpowiedź do: {refText(reply.ref)}</> : <>Odpowiedź na: {reply.textAuto ? mediaLabel(reply.media?.[0]?.kind ?? 'image').toLowerCase() : `„${reply.text.slice(0, 40)}”`}</>}
            </span>
            {writeAsCoach && videoOf(reply) && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={insertTime} title="Wstaw aktualny czas nagrania">
                <Icon name="timer" size={14} /> Wstaw czas
              </button>
            )}
            <button type="button" className="icon-btn" aria-label="Anuluj odpowiedź" onClick={() => setReply(null)}>
              <Icon name="x" size={16} />
            </button>
          </div>
        )}
        {coachView && push === false && (
          <p className="chat-push-off small muted">
            <Icon name="alert" size={14} /> {first} nie ma włączonych powiadomień i zobaczy wiadomość dopiero po otwarciu aplikacji. Poproś o włączenie w Ustawieniach („Powiadomienia na tym telefonie”).
          </p>
        )}
        {draft && <DraftPreview d={draft} onRemove={() => setDraftSafe(null)} />}
        {!writeAsCoach && !recording && !editing && (
          <UrgentToggle on={urgent} left={urgentLeft(client)} onChange={setUrgent} />
        )}
        {recording ? (
          <div className="chat-recbar" role="status" aria-live="polite">
            <span className="rec-dot" aria-hidden="true" />
            <span className="grow">{voice.state === 'starting' ? 'Włączam mikrofon…' : `Nagrywanie ${fmtClock(voice.secs)}`}</span>
            <button type="button" className="btn btn-ghost" onClick={voice.cancel}>
              Anuluj
            </button>
            <button type="button" className="btn btn-primary" onClick={voice.stop} aria-label="Zakończ nagrywanie">
              <Icon name="stop" size={16} /> Stop
            </button>
          </div>
        ) : (
          <div className={`chat-compose-row${coachView ? ' chat-compose-stack' : ''}`}>
            <button type="button" className="chat-tool chat-clip" aria-label="Dodaj zdjęcie lub film" title="Zdjęcie lub film" onClick={attach.open} disabled={busy || !!editing}>
              <Icon name="clip" size={20} />
            </button>
            <textarea
              ref={areaRef}
              className="input chat-input"
              rows={full ? 1 : 2}
              maxLength={2000}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  void submit();
                }
              }}
              placeholder={draft ? 'Dodaj opis (opcjonalnie)…' : placeholder}
              aria-label={coachView ? 'Odpowiedź dla podopiecznego' : asTrainer ? 'Wiadomość od trenera' : 'Wiadomość do trenera'}
            />
            {!text.trim() && !draft && canRecordVoice() && (
              <button type="button" className="chat-tool chat-mic" aria-label="Nagraj wiadomość głosową" title="Naciśnij, aby nagrać (albo przytrzymaj)" {...voice.pressProps}>
                <Icon name="mic" size={20} />
              </button>
            )}
            {coachTools && !editing && !!text.trim() && !draft && (
              <button type="button" className="chat-tool chat-when" aria-label="Wyślij później" title="Wyślij później, np. jutro rano" disabled={busy} onClick={() => setScheduling(true)}>
                <Icon name="timer" size={20} />
              </button>
            )}
            <button type="submit" className="btn btn-primary chat-send" disabled={(!text.trim() && !draft) || busy} {...sendHold}>
              {busy ? (editing ? 'Zapisuję…' : 'Wysyłam…') : editing ? 'Zapisz' : coachView ? 'Wyślij odpowiedź' : 'Wyślij'}
            </button>
          </div>
        )}
      </form>
      )}
      {full && <div ref={endRef} className="chat-end" aria-hidden="true" />}
      {attach.ui}
      {menu && <MsgHold m={menu} anchor={menuAt!.at} mine={mine(menu.from)} items={menuItems(menu)} onReact={writeAsCoach && !readOnly && menu.from === 'client' ? (v) => react(menu, v) : undefined} onClose={() => setMenu(null)} />}
      {extra?.kind === 'later' && <LaterSheet client={client} msg={extra.m} onClose={() => setExtra(null)} />}
      {extra?.kind === 'task' && <TaskSheet client={client} msg={extra.m} onClose={() => setExtra(null)} />}
      {extra?.kind === 'talk' && <TrainerTalkSheet client={client} initial={talkText(extra.m)} onClose={() => setExtra(null)} />}
      {scheduling && (
        <ScheduleSheet
          client={client}
          sched={sched}
          text={text}
          replyTo={reply?.id}
          onClose={() => setScheduling(false)}
          onDone={() => {
            setScheduling(false);
            setText('');
            setReply(null);
          }}
        />
      )}
      {shown && <SessionSheet plain s={shown} onClose={() => setShown(null)} />}
    </div>
  );
}

/** Dymek; przytrzymanie otwiera menu wiadomości. */
function Bubble({ media, onHold, children }: { media: boolean; onHold?: (el: Element | null) => void; children: ReactNode }) {
  const el = useRef<HTMLDivElement>(null);
  const hold = useLongPress(onHold && (() => onHold(el.current)));
  return (
    <div ref={el} className={`chat-bubble${media ? ' has-media' : ''}${onHold ? ' can-hold' : ''}`} {...hold}>
      {children}
    </div>
  );
}

/** Podopieczny: „Popraw” przy własnej wiadomości, dopóki trwa 15 minut. */
function EditBtn({ m, onClick }: { m: ChatMsg; onClick: () => void }) {
  const fresh = editLeft(m) > 0;
  useNow(15_000, fresh);
  return fresh ? (
    <button type="button" className="chat-act" aria-label="Popraw tę wiadomość" title="Popraw tekst (15 minut od wysłania)" onClick={onClick}>
      <Icon name="edit" size={14} />
    </button>
  ) : null;
}

function EditBar({ m, onCancel }: { m: ChatMsg; onCancel: () => void }) {
  const left = editLeft(m, useNow(5_000));
  return (
    <div className="chat-replying">
      <span className="grow small">{left ? `Poprawiasz wiadomość. Zostało ${left} min.` : 'Minęło 15 minut. Tej wiadomości nie da się już poprawić.'}</span>
      <button type="button" className="icon-btn" aria-label="Anuluj poprawkę" onClick={onCancel}>
        <Icon name="x" size={16} />
      </button>
    </div>
  );
}

/** Podopieczny: przełącznik „Pilne” nad polem wiadomości (limit z lib/urgent.ts). */
function UrgentToggle({ on, left, onChange }: { on: boolean; left: number; onChange: (v: boolean) => void }) {
  return (
    <div className="chat-urgent-row">
      <button type="button" className={`chat-urgent-btn${on ? ' on' : ''}`} aria-pressed={on} onClick={() => onChange(!on)}>
        <span className="chat-urgent-dot" aria-hidden="true" />
        Pilne
      </button>
      <span className="small muted">
        {on
          ? left > 0
            ? 'Trener zobaczy ją na górze listy i dostanie powiadomienie.'
            : `Limit ${URGENT_PER_WEEK} pilnych na tydzień wykorzystany. Pójdzie jako zwykła.`
          : 'Ból, odwołanie wizyty dziś'}
      </span>
    </div>
  );
}

/** Pomocnicze: dymek w krótkim wątku (np. komentarze treningu). */
export function MiniThread({ client, msgs, coachView, children }: { client: Client; msgs: ChatMsg[]; coachView: boolean; children?: ReactNode }) {
  const videos = useRef(new Map<string, HTMLVideoElement>());
  const byId = new Map(msgs.map((m) => [m.id, m]));
  const first = client.name.split(' ')[0];
  const mine = (from: 'client' | 'coach') => (coachView ? from === 'coach' : from === 'client');
  return (
    <div className="chat chat-mini">
      <div className="chat-log" role="log" aria-label="Komentarze do treningu">
        {msgs.map((m) => {
          const target = m.replyTo ? byId.get(m.replyTo) : undefined;
          const seek = target && videoOf(target) ? (t: number) => {
            const v = videos.current.get(target.id);
            if (!v) return;
            v.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
            v.currentTime = t;
            void v.play().catch(() => undefined);
          } : undefined;
          return (
            <div key={m.id} className={`chat-row ${mine(m.from) ? 'me' : 'them'}`}>
              <div className="chat-bubble">
                <span className="chat-who small">{m.from === 'coach' ? (coachView ? 'Ty' : 'Trener') : coachView ? first : 'Ty'}{m.ref?.exName ? ` · ${m.ref.exName}` : ''}</span>
                {m.media?.map((x, i) => (
                  <MediaItem key={i} m={x} videoRef={x.kind === 'video' ? (el) => (el ? videos.current.set(m.id, el) : videos.current.delete(m.id)) : undefined} />
                ))}
                {!m.textAuto && <MsgText text={m.text} onSeek={seek} />}
                <time className="chat-time" dateTime={m.at}>
                  {m.at ? new Date(m.at).toLocaleString('pl-PL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}
                </time>
              </div>
            </div>
          );
        })}
      </div>
      {children}
    </div>
  );
}
