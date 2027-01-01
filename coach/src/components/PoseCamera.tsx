/**
 * 198. Zdjęcie w tej samej pozie. Aparat z poprzednim zdjęciem pod spodem (albo jego obrysem), odliczanie 10 sekund,
 * potem „Dopasuj kadr”: oba zdjęcia obok siebie, przybliżenie i przesunięcie zapisane już w nowym pliku.
 * Gdy aparatu nie ma albo brak zgody, działa zwykły wybór pliku. Zdjęcie jest analizowane tylko na telefonie.
 */
import { useEffect, useRef, useState } from 'react';
import '../styles/nagrania-techniki.css';
import { loadPose, poseOfImage } from '../athlete/poseEngine';
import type { ProgressPhoto } from '../domain';
import { fileProblem, fileUrl, isImage } from '../data/files';
import { useStore } from '../data/store';
import { fmtDay } from '../format';
import { todayISO } from '../lib/dates';
import { bodyOf, canShift, COUNTDOWN, cropRect, outlinePath, standHint, ZOOM_MAX, type Body } from '../lib/samePose';
import { FullScreen } from './FullScreen';
import { Icon } from './ui';

const ASSIST = 'fitowa-photo-outline';
const wantsAssist = () => {
  try {
    return localStorage.getItem(ASSIST) === '1';
  } catch {
    return false;
  }
};
const toBlob = (c: HTMLCanvasElement, q: number) => new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', q));

/** Obraz na płótnie (z obrotem z aparatu). Rzuca, gdy przeglądarka nie otwiera tego formatu. */
async function canvasOf(src: Blob): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(src);
  try {
    const im = new Image();
    im.src = url;
    await im.decode();
    const k = Math.min(1, 2400 / Math.max(im.naturalWidth, im.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(im.naturalWidth * k);
    c.height = Math.round(im.naturalHeight * k);
    c.getContext('2d')!.drawImage(im, 0, 0, c.width, c.height);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}
function cut(src: HTMLCanvasElement, zoom: number, shift: number, maxW: number): HTMLCanvasElement {
  const r = cropRect(src.width, src.height, zoom, shift);
  const c = document.createElement('canvas');
  c.width = Math.round(Math.min(maxW, r.w));
  c.height = Math.round((c.width * 4) / 3);
  c.getContext('2d')!.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height);
  return c;
}

interface Prev {
  url: string;
  canvas: HTMLCanvasElement;
  path?: string;
  body?: Body | null;
}
interface Shot {
  url: string;
  canvas: HTMLCanvasElement;
}

export function PoseCamera({ pose, prev, onDone, onClose }: { pose: ProgressPhoto['pose']; prev?: ProgressPhoto; onDone: (f: File) => void; onClose: () => void }) {
  const { toast } = useStore();
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [state, setState] = useState<'starting' | 'ready' | 'error'>('starting');
  const [err, setErr] = useState('');
  const [old, setOld] = useState<Prev | null>(null);
  const [assist, setAssist] = useState(wantsAssist);
  const [assistState, setAssistState] = useState<'' | 'load' | 'on' | 'fail'>('');
  const [hint, setHint] = useState('');
  const [left, setLeft] = useState<number | null>(null);
  const [shot, setShot] = useState<Shot | null>(null);
  const urls = useRef<string[]>([]);
  const keep = (b: Blob) => {
    const u = URL.createObjectURL(b);
    urls.current.push(u);
    return u;
  };
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  // poprzednie zdjęcie jako blob: można je narysować i przeanalizować na telefonie
  useEffect(() => {
    if (!prev) return;
    let live = true;
    void (async () => {
      const r = await fetch(await fileUrl(prev.ref));
      if (!r.ok) return;
      const canvas = cut(await canvasOf(await r.blob()), 1, 0, 720);
      const b = await toBlob(canvas, 0.85);
      if (live && b) setOld({ url: keep(b), canvas });
    })().catch(() => undefined); // brak starego zdjęcia nie blokuje nowego
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prev?.ref]);

  const shooting = !shot;
  useEffect(() => {
    if (!shooting) return;
    let off = false;
    let mine: MediaStream | null = null;
    setState('starting');
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false })
      .then((s) => {
        mine = s;
        if (off) return s.getTracks().forEach((t) => t.stop());
        stream.current = s;
        if (video.current) {
          video.current.srcObject = s;
          void video.current.play().catch(() => undefined);
        }
        setState('ready');
      })
      .catch((e: Error) => {
        if (off) return;
        setErr(e.name === 'NotAllowedError' ? 'Brak zgody na aparat. Wybierz zdjęcie z telefonu albo zezwól na aparat w ustawieniach przeglądarki.' : 'Nie udało się włączyć aparatu. Wybierz zdjęcie z telefonu.');
        setState('error');
      });
    return () => {
      off = true;
      mine?.getTracks().forEach((t) => t.stop());
    };
  }, [facing, shooting]);

  // obrys i podpowiedź odległości: dopiero na życzenie, bo silnik trzeba raz pobrać
  useEffect(() => {
    if (!assist || !old || old.path != null) return;
    let live = true;
    setAssistState('load');
    poseOfImage(old.canvas)
      .then(({ pts, mask }) => {
        if (!live) return;
        const path = mask ? outlinePath(mask.data, mask.w, mask.h) : '';
        setOld((o) => o && { ...o, path, body: bodyOf(pts) });
        setAssistState(path ? 'on' : 'fail');
      })
      .catch(() => live && setAssistState('fail'));
    return () => {
      live = false;
    };
  }, [assist, old]);
  const body = old?.body;
  useEffect(() => {
    if (!body || state !== 'ready' || !shooting) return;
    let off = false;
    let timer = 0;
    void loadPose()
      .then((eng) => {
        const tick = () => {
          const v = video.current;
          if (off || !v) return;
          if (v.videoWidth) setHint(standHint(body, bodyOf(eng.detect(v, performance.now()), v.videoWidth, v.videoHeight, cropRect(v.videoWidth, v.videoHeight))).text);
          timer = window.setTimeout(tick, 500);
        };
        if (!off) tick();
      })
      .catch(() => undefined);
    return () => {
      off = true;
      window.clearTimeout(timer);
      setHint('');
    };
  }, [body, state, shooting]);

  const snap = async () => {
    const v = video.current;
    if (!v?.videoWidth) return toast('Aparat jeszcze się włącza. Spróbuj za chwilę.');
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d')!.drawImage(v, 0, 0);
    const b = await toBlob(c, 0.92);
    if (b) setShot({ url: keep(b), canvas: c });
  };
  useEffect(() => {
    if (left == null) return;
    if (left <= 0) {
      setLeft(null);
      void snap();
      return;
    }
    const id = window.setTimeout(() => setLeft(left - 1), 1000);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left]);

  const pick = async (f?: File) => {
    if (!f) return;
    const bad = fileProblem(f) ?? (isImage(f.type, f.name) ? null : 'Dodaj zdjęcie (JPG, PNG, HEIC).');
    if (bad) return toast(bad);
    setLeft(null);
    try {
      const canvas = await canvasOf(f);
      setShot({ url: keep(f), canvas });
    } catch {
      onDone(f); // np. HEIC poza Safari: bez dopasowania, oryginał idzie tak jak dotąd
    }
  };
  const name = pose[0].toUpperCase() + pose.slice(1);
  if (shot) return <Match pose={pose} old={old} oldDate={prev?.date} shot={shot} onBack={() => setShot(null)} onDone={onDone} onClose={onClose} />;
  const mirror = facing === 'user' ? 'is-mirror' : '';
  return (
    <FullScreen label={`Zdjęcie: ${pose}`} onClose={onClose}>
      <div className="kadr-top">
        <b>{name}</b>
        <button type="button" className="kadr-link" aria-label="Zamknij aparat" onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      <div className="kadr-cam-stage">
        <div className={mirror}>
          <video ref={video} muted playsInline autoPlay />
          {old && (old.path ? (
            <svg viewBox="0 0 75 100" preserveAspectRatio="none" aria-hidden="true">
              <path d={old.path} />
            </svg>
          ) : (
            <img src={old.url} alt="" />
          ))}
        </div>
        {left != null && (
          <span key={left} className="kadr-count" role="timer" aria-live="assertive">
            {left}
          </span>
        )}
        {state !== 'ready' && <p className="kadr-msg">{state === 'error' ? err : 'Włączam aparat…'}</p>}
      </div>
      <div className="kadr-cam-foot">
        <p role="status">{hint || (state === 'error' ? '' : left != null ? 'Ustaw się tak jak na poprzednim zdjęciu.' : old ? `Oprzyj telefon i ustaw się w ${old.path ? 'obrysie' : 'poprzednim zdjęciu'}.` : `Oprzyj telefon. Po naciśnięciu masz ${COUNTDOWN} sekund.`)}</p>
        {state === 'error' ? (
          <label className="kadr-pick">
            Wybierz zdjęcie
            <input type="file" accept="image/*" aria-label={`Wybierz zdjęcie: ${pose}`} onChange={(e) => void pick(e.target.files?.[0])} />
          </label>
        ) : (
          <div className="kadr-cam-row">
            <label className="kadr-link" style={{ position: 'relative' }}>
              Z galerii
              <input type="file" accept="image/*" style={{ position: 'absolute', inset: 0, opacity: 0 }} aria-label={`Wybierz zdjęcie: ${pose}`} onChange={(e) => void pick(e.target.files?.[0])} />
            </label>
            <button type="button" className={`kadr-shutter ${left != null ? 'is-on' : ''}`} disabled={state !== 'ready'} aria-label={left != null ? 'Przerwij odliczanie' : `Zrób zdjęcie za ${COUNTDOWN} sekund`} onClick={() => setLeft(left != null ? null : COUNTDOWN)}>
              <i />
            </button>
            <button type="button" className="kadr-link" disabled={left != null} onClick={() => setFacing(facing === 'user' ? 'environment' : 'user')}>
              {facing === 'user' ? 'Tylny' : 'Przedni'}
            </button>
          </div>
        )}
        {old && state === 'ready' && assistState !== 'on' && (
          <button
            type="button"
            className="kadr-link small"
            disabled={assistState === 'load'}
            onClick={() => {
              try {
                localStorage.setItem(ASSIST, '1');
              } catch {
                // bez pamięci przeglądarki: tylko teraz
              }
              setAssist(false);
              requestAnimationFrame(() => setAssist(true));
            }}
          >
            {assistState === 'load' ? 'Przygotowuję obrys…' : assistState === 'fail' ? 'Obrys się nie udał. Spróbuj jeszcze raz' : 'Pokaż obrys i odległość (raz pobierze ok. 20 MB)'}
          </button>
        )}
      </div>
    </FullScreen>
  );
}

function Match({ pose, old, oldDate, shot, onBack, onDone, onClose }: { pose: string; old: Prev | null; oldDate?: string; shot: Shot; onBack: () => void; onDone: (f: File) => void; onClose: () => void }) {
  const { toast } = useStore();
  const [zoom, setZoom] = useState(1);
  const [shift, setShift] = useState(0);
  const [live, setLive] = useState(false);
  const [busy, setBusy] = useState(false);
  const { width: W, height: H } = shot.canvas;
  const r = cropRect(W, H, zoom, shift);
  const lines = old?.body ? [old.body.shoulders, old.body.hips] : [0.25, 0.52];
  const save = async () => {
    setBusy(true);
    const b = await toBlob(cut(shot.canvas, zoom, shift, 1500), 0.88);
    setBusy(false);
    if (!b) return toast('Nie udało się przygotować zdjęcia. Spróbuj jeszcze raz.');
    onDone(new File([b], `${pose}.jpg`, { type: 'image/jpeg' }));
  };
  const pct = (v: number) => `${v * 100}%`;
  return (
    <FullScreen label="Dopasuj kadr" className="kadr-light" onClose={onClose}>
      <div className="kadr-body" style={{ maxWidth: 560 }}>
        <div className="between">
          <button type="button" className="kadr-link" onClick={onBack}>
            <Icon name="chevL" size={18} /> Jeszcze raz
          </button>
          <span className="muted">{pose}</span>
        </div>
        <h2>Dopasuj kadr</h2>
        <div className={`kadr-match ${live ? 'is-live' : ''}`} style={old ? undefined : { gridTemplateColumns: '1fr', maxWidth: 320, width: '100%', alignSelf: 'center' }}>
          {old && (
            <div>
              <img src={old.url} alt={`Poprzednie zdjęcie: ${pose}`} />
              {oldDate && <span>{fmtDay(oldDate)}</span>}
            </div>
          )}
          <div>
            <img
              src={shot.url}
              alt={`Nowe zdjęcie: ${pose}`}
              style={{ inset: 'auto', maxWidth: 'none', width: pct(W / r.w), height: pct(H / r.h), left: pct(-r.x / r.w), top: pct(-r.y / r.h), transition: live ? 'none' : undefined }}
            />
            <span>{fmtDay(todayISO())}</span>
          </div>
          {old && lines.map((y, i) => <i key={i} style={{ top: pct(y) }} />)}
        </div>
        <div className="kadr-sliders" onPointerDown={() => setLive(true)} onPointerUp={() => setLive(false)}>
          <label>
            Przybliż
            <input type="range" min={1} max={ZOOM_MAX} step={0.01} value={zoom} style={{ '--p': `${((zoom - 1) / (ZOOM_MAX - 1)) * 100}%` } as React.CSSProperties} onChange={(e) => setZoom(Number(e.target.value))} />
          </label>
          <label>
            Góra i dół
            <input type="range" min={-1} max={1} step={0.02} value={shift} disabled={!canShift(W, H, zoom)} style={{ '--p': `${(shift + 1) * 50}%` } as React.CSSProperties} onChange={(e) => setShift(Number(e.target.value))} />
          </label>
        </div>
        {!canShift(W, H, zoom) && <p className="muted small">Najpierw trochę przybliż, wtedy da się przesunąć.</p>}
        <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={() => void save()}>
          Gotowe
        </button>
      </div>
    </FullScreen>
  );
}
