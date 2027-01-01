/**
 * 156. Rysowanie po stop-klatce. Trener zatrzymuje film, rysuje linię, strzałkę, kąt albo odręcznie, dopisuje jedno
 * zdanie. Gotowy obrazek trafia do prywatnego folderu podopiecznego i jest widoczny przy tej serii (SetLog.coachNote).
 */
import { useEffect, useRef, useState } from 'react';
import '../styles/nagrania-techniki.css';
import type { TrainingSession } from '../domain';
import { put } from '../data/db';
import { deleteClientFile, saveClientFile } from '../data/files';
import { clientById } from '../data/ops';
import { useStore } from '../data/store';
import { fixDuration, seeker, videoBlobUrl } from '../data/videoBlob';
import { clock, drawShapes, isDone, TOOLS, type Pt2, type Shape, type Tool } from '../lib/drawing';
import { MAX_SET_NOTE, withSetComment, workNo } from '../lib/setComments';
import { FullScreen } from './FullScreen';
import { Icon } from './ui';

const ICON: Record<Tool, string> = {
  line: 'M5 19L19 5',
  arrow: 'M4 12h15M13 6l6 6-6 6',
  angle: 'M19 19H5L15 5M9.5 19a6 6 0 0 0-1.8-4',
  free: 'M4 20l1-5L15.5 4.5l4 4L9 19z',
};
const MAX_SIDE = 1280;
const ink = () => getComputedStyle(document.documentElement).getPropertyValue('--neo-o').trim() || '#ff5a1f';

export function FrameDraw({ session, exIndex, setIndex, video, at, onClose }: { session: TrainingSession; exIndex: number; setIndex: number; video: string; /** Sekunda, na której film był zatrzymany. */ at: number; onClose: () => void }) {
  const { db, apply, latestDb, toast, ask } = useStore();
  const client = clientById(db, session.clientId);
  const set = session.exercises[exIndex]?.setsLog?.[setIndex];
  const no = workNo(session.exercises[exIndex]?.setsLog ?? [], setIndex);
  const vid = useRef<HTMLVideoElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const seek = useRef<((t: number) => void) | null>(null);
  const [src, setSrc] = useState('');
  const [err, setErr] = useState('');
  const [size, setSize] = useState<{ w: number; h: number; dur: number } | null>(null);
  const [t, setT] = useState(at);
  const [tool, setTool] = useState<Tool>('arrow');
  const [shapes, setShapes] = useState<Shape[]>([]);
  const [draft, setDraft] = useState<Shape | null>(null);
  const [text, setText] = useState(set?.coachNote?.text ?? '');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const ctl = new AbortController();
    let url = '';
    videoBlobUrl(video, ctl.signal)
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
  }, [video]);

  const ready = async () => {
    const v = vid.current;
    if (!v || size) return;
    const dur = await fixDuration(v);
    // iPhone rysuje klatkę na płótnie dopiero po pierwszym odtworzeniu
    await v.play().then(() => v.pause()).catch(() => undefined);
    seek.current = seeker(v);
    const t0 = Math.min(at, Math.max(0, dur - 0.05));
    seek.current(t0);
    setT(t0);
    setSize({ w: v.videoWidth, h: v.videoHeight, dur });
  };
  const go = (d: number) => {
    if (!size) return;
    const n = Math.min(size.dur - 0.03, Math.max(0, t + d));
    setT(n);
    seek.current?.(n);
  };

  useEffect(() => {
    const c = cv.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx || !size) return;
    ctx.clearRect(0, 0, c.width, c.height);
    drawShapes(ctx, c.width, c.height, draft ? [...shapes, draft] : shapes, ink());
  }, [shapes, draft, size]);

  const pt = (e: React.PointerEvent): Pt2 => {
    const r = cv.current!.getBoundingClientRect();
    const cl = (v: number) => Math.min(1, Math.max(0, v));
    return [cl((e.clientX - r.left) / r.width), cl((e.clientY - r.top) / r.height)];
  };
  const down = (e: React.PointerEvent) => {
    if (!size || busy) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = pt(e);
    // kąt: pierwsze pociągnięcie to jedno ramię, drugie dotknięcie kończy drugie
    if (tool === 'angle' && draft?.tool === 'angle' && draft.pts.length === 2) setDraft({ tool, pts: [...draft.pts, p] });
    else setDraft({ tool, pts: [p, p] });
  };
  const move = (e: React.PointerEvent) => {
    if (!draft || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const p = pt(e);
    setDraft({ ...draft, pts: draft.tool === 'free' ? [...draft.pts, p] : [...draft.pts.slice(0, -1), p] });
  };
  const up = () => {
    if (!draft) return;
    if (draft.tool === 'angle' && draft.pts.length === 2) {
      const [a, b] = draft.pts;
      return Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.02 ? undefined : setDraft(null);
    }
    if (isDone(draft)) setShapes([...shapes, draft]);
    setDraft(null);
  };

  const send = async () => {
    const v = vid.current;
    if (!v || !size || !client) return;
    setBusy(true);
    try {
      const k = Math.min(1, MAX_SIDE / Math.max(size.w, size.h));
      const c = document.createElement('canvas');
      c.width = Math.round(size.w * k);
      c.height = Math.round(size.h * k);
      const ctx = c.getContext('2d')!;
      ctx.drawImage(v, 0, 0, c.width, c.height);
      drawShapes(ctx, c.width, c.height, shapes, ink());
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.86));
      if (!blob) throw new Error('canvas');
      const { ref } = await saveClientFile(new File([blob], 'klatka.jpg', { type: 'image/jpeg' }), session.clientId);
      const fresh = latestDb().sessions.find((x) => x.id === session.id);
      const old = fresh?.exercises[exIndex]?.setsLog?.[setIndex];
      // trening zmieniony w międzyczasie (inna kolejność serii): obrazek nie może trafić do cudzej serii
      if (!fresh || old?.video !== video) {
        void deleteClientFile(ref);
        toast('Ten trening zmienił się w międzyczasie. Otwórz nagranie jeszcze raz.');
        return setBusy(false);
      }
      if (await apply([put('sessions', withSetComment(fresh, exIndex, setIndex, text, new Date().toISOString(), ref))], 'Wysłane. Obrazek jest przy tej serii.')) {
        if (old.coachNote?.img) void deleteClientFile(old.coachNote.img);
        return onClose();
      }
      void deleteClientFile(ref);
    } catch (e) {
      const m = (e as Error).message;
      toast(m === 'BUCKET' ? 'Magazyn plików nie jest włączony w Supabase.' : m === 'PREVIEW' ? 'To tylko podgląd. Nic się nie zapisuje.' : 'Nie udało się zapisać obrazka. Sprawdź połączenie.');
    }
    setBusy(false);
  };
  const close = async () => {
    if (!shapes.length || (await ask('Wyjść bez wysyłania rysunku?', { confirm: 'Wyjdź' }))) onClose();
  };
  const first = client?.name.trim().split(/\s+/)[0] ?? '';
  return (
    <FullScreen label="Rysowanie po stop-klatce" className="kadr-draw" onClose={() => void close()}>
      <div className="kadr-top">
        <button type="button" className="kadr-link" onClick={() => void close()}>
          <Icon name="chevL" size={18} /> {no == null ? 'Rozgrzewka' : `Seria ${no}`}, {first}
        </button>
        <button type="button" className="kadr-link" disabled={!shapes.length && !draft} onClick={() => (draft ? setDraft(null) : setShapes(shapes.slice(0, -1)))}>
          Cofnij
        </button>
      </div>
      <div className="kadr-stage">
        {err ? (
          <p className="kadr-msg">{err}</p>
        ) : (
          <>
            {!size && <p className="kadr-msg">Wczytuję nagranie…</p>}
            <div className="kadr-fit" style={size ? { aspectRatio: `${size.w} / ${size.h}`, '--r': size.w / size.h } as React.CSSProperties : undefined}>
              {src && <video ref={vid} src={src} muted playsInline preload="auto" onLoadedMetadata={() => void ready()} onError={() => setErr('Tego pliku nie da się otworzyć na tym urządzeniu.')} />}
              {size && <canvas ref={cv} width={Math.min(size.w, 1080)} height={Math.round((Math.min(size.w, 1080) * size.h) / size.w)} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDraft(null)} aria-label="Klatka do rysowania" />}
            </div>
          </>
        )}
        {size && (
          <div className="kadr-time">
            <button type="button" aria-label="Klatkę wstecz" onClick={() => go(-0.1)}>
              <Icon name="chevL" size={16} />
            </button>
            <b>{clock(t)}</b>
            <button type="button" aria-label="Klatkę dalej" onClick={() => go(0.1)}>
              <Icon name="chevR" size={16} />
            </button>
          </div>
        )}
      </div>
      <div className="kadr-tools" role="radiogroup" aria-label="Narzędzie">
        {TOOLS.map(([k, label]) => (
          <button key={k} type="button" role="radio" aria-checked={tool === k} className={tool === k ? 'on' : ''} onClick={() => (setTool(k), setDraft(null))}>
            <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={ICON[k]} />
            </svg>
            {label}
          </button>
        ))}
      </div>
      {tool === 'angle' && <p className="kadr-hint">{draft?.pts.length === 2 ? 'Teraz dotknij końca drugiego ramienia.' : 'Pociągnij pierwsze ramię do wierzchołka. Kąt jest przybliżony, bo film jest płaski.'}</p>}
      <form
        className="kadr-send"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <textarea rows={2} maxLength={MAX_SET_NOTE} value={text} placeholder="Jedno zdanie, np. kolano na zewnątrz, nad stopę." aria-label="Zdanie do serii" onChange={(e) => setText(e.target.value)} />
        <button type="submit" disabled={busy || !size || !text.trim()}>
          {busy ? 'Wysyłam…' : 'Wyślij'}
        </button>
      </form>
    </FullScreen>
  );
}
