import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { beep } from './ModeTimer';
import { liveMe, livePollMs, liveTick, onLiveChange, type LiveRead } from '../data/classLive';
import type { Client } from '../domain';
import { useOwnApp } from './ownApp';
import type { Clock } from '../lib/classTimer';
import { clockPos } from '../lib/classTimer';
import { mineNow, mmss } from '../lib/groupLive';
import '../styles/grupa-live.css';

/**
 * Uczestnik w trakcie zajęć grupowych (90, 87): wspólny stoper, własna stacja i własna dawka.
 * „Zrobione” jest tylko wtedy, gdy trener włączył samodzielne odhaczanie na tych zajęciach.
 * Nie widzi ciężarów ani uwag innych osób: baza oddaje mu wyłącznie jego wiersz (class_live_me).
 */
export function ClassLiveCard({ client }: { client: Client }) {
  // u trenera (podgląd) bez pytania bazy: class_live_me odpowiada tylko samemu podopiecznemu, a stoper trener ma u siebie
  return useOwnApp() ? <OwnClassLive client={client} /> : null;
}

function OwnClassLive({ client }: { client: Client }) {
  const [got, setGot] = useState<(LiveRead & { at: number }) | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [local, setLocal] = useState<{ done: string[]; off?: string[]; help?: boolean; hard?: boolean }>({ done: [] });
  const [sound, setSound] = useState(false);
  const [note, setNote] = useState('');
  const last = useRef({ step: -1, done: false });

  const load = useCallback(async () => {
    if (document.visibilityState !== 'visible') return;
    try {
      const r = await liveMe(client.id);
      setGot(r && !r.pub.ended ? { ...r, at: Date.now() - r.age } : null);
    } catch {
      // brak sieci: zostaje ostatni znany stan, stoper liczy dalej lokalnie
    }
  }, [client.id]);
  useEffect(() => {
    void load();
    const i = window.setInterval(() => void load(), got ? livePollMs() : 30000);
    const off = onLiveChange(() => void load());
    const vis = () => void load();
    document.addEventListener('visibilitychange', vis);
    return () => {
      window.clearInterval(i);
      off();
      document.removeEventListener('visibilitychange', vis);
    };
  }, [load, !!got]);
  useEffect(() => {
    if (!got) return;
    const i = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(i);
  }, [!!got]);

  const view = useMemo(() => {
    if (!got) return null;
    const c: Clock = { pos: got.pub.clock.pos, at: got.at, on: got.pub.clock.on, ...(got.pub.clock.hold != null ? { hold: got.pub.clock.hold } : {}) };
    const off = (k: string) => !local.off?.includes(k);
    return mineNow(got.pub, { ...got.mine, done: got.mine.done.filter(off) }, clockPos(c, now), [...Object.keys(got.ticks.done ?? {}).filter(off), ...local.done]);
  }, [got, now, local.done, local.off]);

  // sygnał zmiany odcinka (po włączeniu dźwięku dotknięciem: przeglądarka inaczej go nie odtworzy)
  useEffect(() => {
    if (!view || !got) return;
    const l = last.current;
    const list = got.pub.mode === 'list';
    if (sound && got.pub.sound && got.pub.clock.on && !list && l.step >= 0 && (view.st.step !== l.step || (view.st.done && !l.done))) beep(view.st.kind === 'rest' ? 520 : 880, 0.3);
    last.current = { step: view.st.step, done: view.st.done };
  }, [view?.st.step, view?.st.done, sound, got]);

  if (!got || !view) return null;
  const { pub, mine } = got;
  const list = pub.mode === 'list';
  const st = view.st;
  const started = pub.clock.on || pub.clock.pos > 0;
  const rest = list && pub.list?.rest != null ? Math.max(0, Math.ceil(pub.list.rest - (now - got.at) / 1000)) : 0;
  const help = local.help ?? !!got.ticks.help;
  const hard = local.hard ?? !!got.ticks.hard;
  const send = async (patch: Parameters<typeof liveTick>[2], undo: () => void) => {
    setNote('');
    const ok = await liveTick(client.id, got.classId, patch).catch(() => false);
    if (!ok) {
      undo();
      setNote('Nie udało się wysłać. Sprawdź internet albo powiedz trenerowi.');
    }
  };
  const tick = () => {
    if (!view.key) return;
    const key = view.key;
    const on = !view.done;
    const flip = (to: boolean) => setLocal((x) => ({ ...x, done: to ? [...x.done.filter((k) => k !== key), key] : x.done.filter((k) => k !== key), off: to ? (x.off ?? []).filter((k) => k !== key) : [...(x.off ?? []), key] }));
    flip(on);
    void send({ key, on }, () => flip(!on));
  };
  const waits = mine.fromRound != null && mine.fromRound > view.round;
  return (
    <section className="card gl-me" aria-label="Zajęcia grupowe trwają">
      <div className="between">
        <b>Zajęcia trwają · {pub.name}</b>
        <span className="gl-pill">
          {list ? 'seria' : 'runda'} {view.round} z {view.rounds}
        </span>
      </div>
      {list ? (
        <div className={`gl-me-face ${rest ? 'rest' : ''}`} role="timer" aria-live="off">
          <span className="gl-face-label">{rest ? 'Wspólna przerwa' : 'Teraz ćwiczymy'}</span>
          {rest > 0 && <b className="gl-digits num">{mmss(rest)}</b>}
        </div>
      ) : (
        <div className={`gl-me-face ${st.kind === 'rest' && !st.done ? 'rest' : ''}`} role="timer" aria-live="off">
          <span className="gl-face-label">{st.done ? 'Koniec' : !started ? 'Gotowi' : !pub.clock.on && !st.waiting ? 'Pauza' : st.title}</span>
          <b className="gl-digits num">{st.done ? 'koniec' : mmss(st.left)}</b>
          <span className="gl-bar" aria-hidden="true">
            <i style={{ width: `${Math.round((st.done ? 1 : st.frac) * 100)}%` }} />
          </span>
        </div>
      )}
      {mine.left ? (
        <p className="muted">Trener zapisał Twoje wyjście z zajęć. To, co było zrobione, jest w historii.</p>
      ) : waits ? (
        <p className="muted">Dołączasz od {list ? 'serii' : 'rundy'} {mine.fromRound}. Do tego czasu rozgrzej się spokojnie.</p>
      ) : view.ex ? (
        <div className="gl-me-now">
          <span className="small muted">{view.station ? `Twoja stacja: ${view.station}` : 'Twoje ćwiczenie'}</span>
          <b>{view.ex.name}</b>
          <span>{view.ex.skip ? 'to ćwiczenie dziś pomijasz' : view.ex.dose}</span>
          {!list && view.next && view.next.id !== view.ex.id && !st.done && <span className="small muted">Potem: {view.next.name}</span>}
        </div>
      ) : (
        <p className="muted">Trener nie przypisał Ci teraz ćwiczenia. Patrz na stoper.</p>
      )}
      {got.self && view.ex && !view.ex.skip && !mine.left && !waits && (
        <button type="button" className={`btn btn-lg btn-block ${view.done ? 'btn-secondary is-on' : 'btn-primary'}`} disabled={!view.canTick && !view.done} onClick={tick}>
          {view.done ? 'Zrobione. Dotknij, żeby cofnąć' : 'Zrobione'}
        </button>
      )}
      {!mine.left && (
        <div className="gl-actions">
          <button
            type="button"
            className={`btn btn-secondary grow ${hard ? 'is-on' : ''}`}
            aria-pressed={hard}
            onClick={() => {
              setLocal((x) => ({ ...x, hard: !hard }));
              void send({ hard: !hard }, () => setLocal((x) => ({ ...x, hard })));
            }}
          >
            {hard ? 'Zgłoszone: za ciężko' : 'Za ciężko'}
          </button>
          <button
            type="button"
            className={`btn btn-secondary grow ${help ? 'is-on' : ''}`}
            aria-pressed={help}
            onClick={() => {
              setLocal((x) => ({ ...x, help: !help }));
              void send({ help: !help }, () => setLocal((x) => ({ ...x, help })));
            }}
          >
            {help ? 'Trener wie, że prosisz' : 'Poproś trenera'}
          </button>
        </div>
      )}
      {note && <p className="auth-error small">{note}</p>}
      <div className="between">
        <span className="small muted">Widzisz tylko swoje ćwiczenia. Trzymaj ekran włączony.</span>
        {pub.sound && !list && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              if (!sound) beep(880, 0.15);
              setSound(!sound);
            }}
          >
            {sound ? 'Dźwięk: wł.' : 'Włącz dźwięk'}
          </button>
        )}
      </div>
    </section>
  );
}
