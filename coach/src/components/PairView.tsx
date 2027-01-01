/**
 * 155. Dwa nagrania obok siebie. Oba filmy idą razem od ustawionego początku ruchu, jeden suwak przewija oba.
 * Bez dźwięku. Trener ustawia i wysyła, podopieczny ogląda to samo porównanie z rozmowy.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import '../styles/nagrania-techniki.css';
import type { CoachReply, TrainingSession } from '../domain';
import { put } from '../data/db';
import { clientById, sessionsOf } from '../data/ops';
import { useStore } from '../data/store';
import { fixDuration, seeker, videoBlobUrl } from '../data/videoBlob';
import { uid } from '../format';
import { clampStart, clipsOf, defaultPair, fmtSec, pairText, sendTo, sharedLength, type PairClip, type VideoPair } from '../lib/videoPair';
import { FullScreen } from './FullScreen';
import { Icon } from './ui';

const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' });

interface Side {
  v: HTMLVideoElement;
  seek: (t: number) => void;
}

function Clip({ clip, onReady }: { clip: PairClip; onReady: (s: Side | null, dur: number) => void }) {
  const [src, setSrc] = useState('');
  const [err, setErr] = useState('');
  const ref = useRef<HTMLVideoElement>(null);
  const cb = useRef(onReady);
  cb.current = onReady;
  useEffect(() => {
    const ctl = new AbortController();
    let url = '';
    setSrc('');
    setErr('');
    cb.current(null, 0);
    videoBlobUrl(clip.ref, ctl.signal)
      .then((u) => {
        url = u;
        if (ctl.signal.aborted) URL.revokeObjectURL(u);
        else setSrc(u);
      })
      .catch((e: Error) => !ctl.signal.aborted && setErr(e.message));
    return () => {
      ctl.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [clip.ref]);
  return (
    <div className="kadr-clip">
      {err ? <p className="kadr-msg">{err}</p> : !src && <p className="kadr-msg">Wczytuję…</p>}
      {src && (
        <video
          ref={ref}
          src={src}
          muted
          playsInline
          preload="auto"
          onLoadedMetadata={async () => {
            const v = ref.current!;
            const dur = await fixDuration(v);
            // iPhone pokazuje klatkę po przewinięciu dopiero, gdy film choć raz ruszył
            await v.play().then(() => v.pause()).catch(() => undefined);
            if (ref.current === v) cb.current({ v, seek: seeker(v) }, dur);
          }}
          onError={() => setErr('Tego pliku nie da się otworzyć na tym urządzeniu.')}
        />
      )}
    </div>
  );
}

function PairStage({ pair, onChange }: { pair: VideoPair; /** Brak: tylko oglądanie. */ onChange?: (p: VideoPair) => void }) {
  const side = useRef<{ a: Side | null; b: Side | null }>({ a: null, b: null });
  const [dur, setDur] = useState({ a: 0, b: 0 });
  const [t, setT] = useState(0);
  const [play, setPlay] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const len = sharedLength(dur.a, pair.a.start, dur.b, pair.b.start);
  const on = dur.a > 0 && dur.b > 0 && len > 0;
  const both = (x: number) => {
    side.current.a?.seek(pair.a.start + x);
    side.current.b?.seek(pair.b.start + x);
  };
  // zmiana początku albo filmu: oba wracają do tego samego miejsca
  useEffect(() => {
    if (!on) return;
    const x = Math.min(t, len);
    setT(x);
    both(x);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, pair.a.start, pair.b.start, len]);
  useEffect(() => {
    const { a, b } = side.current;
    if (!play || !on || !a || !b) return;
    let raf = 0;
    let off = false;
    const stop = () => {
      a.v.pause();
      b.v.pause();
    };
    void Promise.all([a.v.play(), b.v.play()]).catch(() => !off && setPlay(false));
    const tick = () => {
      const x = a.v.currentTime - pair.a.start;
      const drift = b.v.currentTime - pair.b.start - x;
      // telefony nie grają dwóch filmów idealnie równo: prawy dociąga się do lewego
      if (Math.abs(drift) > 0.12 && !b.v.seeking) b.v.currentTime = pair.b.start + x;
      if (x >= len - 0.03 || a.v.ended) {
        stop();
        setT(len);
        setPlay(false);
        return;
      }
      setT(Math.max(0, x));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      off = true;
      cancelAnimationFrame(raf);
      stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [play, on]);
  const toggle = () => {
    if (!play && t >= len - 0.05) {
      setT(0);
      both(0);
      // dopiero po przewinięciu obu: inaczej stary czas od razu kończyłby odtwarzanie
      const v = side.current.a?.v;
      if (v?.seeking) return v.addEventListener('seeked', () => setPlay(true), { once: true });
    }
    setPlay(!play);
  };
  const lineAt = (y: number) => {
    const r = box.current!.getBoundingClientRect();
    return Math.min(0.97, Math.max(0.03, (y - r.top) / r.height));
  };
  const lineName = /przysiad|wykrok|martw|hip|bułgar/i.test(pair.ex) ? 'linia kolan' : 'linia';
  const ready = (k: 'a' | 'b') => (s: Side | null, d: number) => {
    side.current[k] = s;
    setDur((x) => ({ ...x, [k]: d }));
    if (!s) setPlay(false);
  };
  return (
    <>
      <div className="kadr-pair" ref={box}>
        <Clip clip={pair.a} onReady={ready('a')} />
        <Clip clip={pair.b} onReady={ready('b')} />
        {pair.line != null && (
          <div
            className={`kadr-line ${onChange ? 'is-drag' : ''}`}
            style={{ top: `${pair.line * 100}%` }}
            role={onChange ? 'slider' : undefined}
            aria-label={onChange ? 'Wysokość linii' : undefined}
            aria-valuenow={onChange ? Math.round(pair.line * 100) : undefined}
            tabIndex={onChange ? 0 : undefined}
            onKeyDown={(e) => {
              const d = e.key === 'ArrowUp' ? -0.01 : e.key === 'ArrowDown' ? 0.01 : 0;
              if (!d || !onChange) return;
              e.preventDefault();
              onChange({ ...pair, line: Math.min(0.97, Math.max(0.03, pair.line! + d)) });
            }}
            onPointerDown={(e) => onChange && e.currentTarget.setPointerCapture(e.pointerId)}
            onPointerMove={(e) => onChange && e.currentTarget.hasPointerCapture(e.pointerId) && onChange({ ...pair, line: lineAt(e.clientY) })}
          >
            <span>{lineName}</span>
          </div>
        )}
      </div>
      <div className="kadr-caps">
        {[pair.a, pair.b].map((c, i) => (
          <p key={i}>
            <b>{day(c.date)}</b> <span className="muted small">{c.label}</span>
          </p>
        ))}
      </div>
      <div className="kadr-play">
        <button type="button" className="kadr-playbtn" disabled={!on} aria-label={play ? 'Zatrzymaj oba' : 'Odtwórz oba'} onClick={toggle}>
          <Icon name={play ? 'pause' : 'play'} size={22} />
        </button>
        <div>
          <input
            type="range"
            min={0}
            max={len || 1}
            step={0.02}
            value={Math.min(t, len || 1)}
            disabled={!on}
            aria-label="Przewiń oba filmy"
            style={{ '--p': `${len ? (t / len) * 100 : 0}%` } as React.CSSProperties}
            onChange={(e) => {
              const x = Number(e.target.value);
              setPlay(false);
              setT(x);
              both(x);
            }}
          />
          <div className="kadr-ends small muted">
            <span>start</span>
            <span>{fmtSec(t)}</span>
            <span>koniec</span>
          </div>
        </div>
      </div>
      {onChange &&
        (['a', 'b'] as const).map((k) => (
          <div key={k} className="kadr-shift">
            <span>Przesuń początek {k === 'a' ? 'lewego' : 'prawego'}</span>
            <button type="button" aria-label={`Początek ${k === 'a' ? 'lewego' : 'prawego'} wcześniej`} disabled={!on || pair[k].start <= 0} onClick={() => onChange({ ...pair, [k]: { ...pair[k], start: clampStart(pair[k].start - 0.1, dur[k]) } })}>
              −
            </button>
            <b>{fmtSec(pair[k].start)}</b>
            <button type="button" aria-label={`Początek ${k === 'a' ? 'lewego' : 'prawego'} później`} disabled={!on} onClick={() => onChange({ ...pair, [k]: { ...pair[k], start: clampStart(pair[k].start + 0.1, dur[k]) } })}>
              +
            </button>
          </div>
        ))}
    </>
  );
}

/** Podopieczny (i trener w rozmowie): gotowe porównanie, bez zmian. */
export function PairWatch({ pair, onClose }: { pair: VideoPair; onClose: () => void }) {
  return (
    <FullScreen label={`Porównanie nagrań: ${pair.ex}`} className="kadr-light" onClose={onClose}>
      <div className="kadr-body">
        <div className="between">
          <h2>{pair.ex}</h2>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Zamknij <Icon name="x" size={16} />
          </button>
        </div>
        <PairStage pair={pair} />
      </div>
    </FullScreen>
  );
}

/** Ile nagrań tego ćwiczenia da się porównać. */
export const canPair = (sessions: TrainingSession[], ex: string) => clipsOf(sessions, ex).length >= 2;

export function PairEditor({ clientId, ex, current, onClose }: { clientId: string; ex: string; /** Nagranie, od którego otwarto porównanie. */ current?: string; onClose: () => void }) {
  const { db, latestDb, apply } = useStore();
  const clips = useMemo(() => clipsOf(sessionsOf(db, clientId), ex), [db, clientId, ex]);
  const [pair, setPair] = useState<VideoPair | null>(() => {
    const d = defaultPair(clips, current);
    return d && { ex, a: d[0], b: d[1], line: 0.66 };
  });
  const [busy, setBusy] = useState(false);
  const client = clientById(db, clientId);
  if (!pair || !client) return null;
  const pick = (k: 'a' | 'b') => (
    <select className="input input-sm" aria-label={k === 'a' ? 'Film po lewej' : 'Film po prawej'} value={pair[k].ref} onChange={(e) => setPair({ ...pair, [k]: clips.find((c) => c.ref === e.target.value)! })}>
      {clips
        .filter((c) => c.ref !== pair[k === 'a' ? 'b' : 'a'].ref)
        .map((c) => (
          <option key={c.ref} value={c.ref}>
            {day(c.date)}, {c.label}
          </option>
        ))}
    </select>
  );
  const send = async () => {
    setBusy(true);
    const cur = clientById(latestDb(), clientId) ?? client;
    const r: CoachReply = { id: uid(), at: new Date().toISOString(), text: pairText(pair), compare: pair };
    const ok = await apply([put('clients', { ...cur, replies: [...(cur.replies ?? []), r].slice(-200) })], 'Wysłane. Porównanie jest w rozmowie.');
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <FullScreen label={`Porównanie nagrań: ${ex}`} className="kadr-light" onClose={onClose}>
      <div className="kadr-body">
        <div className="between">
          <h2>{ex}</h2>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Zamknij <Icon name="x" size={16} />
          </button>
        </div>
        {clips.length > 2 && (
          <div className="kadr-picks">
            {pick('a')}
            {pick('b')}
          </div>
        )}
        <PairStage pair={pair} onChange={setPair} />
        <div className="kadr-foot">
          <label className="kadr-check">
            <input type="checkbox" checked={pair.line != null} onChange={(e) => setPair({ ...pair, line: e.target.checked ? 0.66 : undefined })} /> Linia przez oba filmy
          </label>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void send()}>
            <Icon name="chat" size={18} /> {busy ? 'Wysyłam…' : sendTo(client.name.trim().split(/\s+/)[0])}
          </button>
        </div>
      </div>
    </FullScreen>
  );
}

/** Przycisk pod wiadomością w rozmowie. */
export function PairChip({ pair }: { pair: VideoPair }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn btn-secondary btn-sm kadr-chip" onClick={() => setOpen(true)}>
        <Icon name="play" size={14} /> Zobacz obok siebie
      </button>
      {open && <PairWatch pair={pair} onClose={() => setOpen(false)} />}
    </>
  );
}
