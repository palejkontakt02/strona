import { useEffect, useRef, useState } from 'react';
import { Icon } from '../components/ui';
import { useDialog } from '../components/useDialog';
import { plural } from '../format';
import { initRep, REP_KINDS, repHint, repKindByName, repMetric, stepRep, type Pt, type RepKind, type RepState } from '../lib/repCounter';
import { barReps, barSet, blendPatch, cutPatch, dropLimit, fmtVel, LOST_ERR, matchPatch, PLATE_DEFAULT_CM, pxPerMeter, toGray, type BarRep, type Patch, type Sample } from '../lib/barSpeed';
import { BONES, loadPose, simMode, type PoseEngine } from './poseEngine';
import '../styles/kamera.css';

type Mode = 'reps' | 'speed';
type Xy = { x: number; y: number };

/** Szerokość obrazu roboczego do śledzenia talerza (piksele) — mniejszy obraz, szybsze dopasowanie. */
const WORK_W = 240;

interface Track {
  patch: Patch;
  pos: Xy;
  /** Piksele obrazu roboczego na metr. */
  ppm: number;
  diam: number;
  samples: Sample[];
  bad: number;
  t0: number;
}

/** Przekształcenie „cover”: obraz wideo wypełnia płótno (przycięte brzegi). */
function cover(vw: number, vh: number, cw: number, ch: number) {
  const s = Math.max(cw / vw, ch / vh);
  return { s, ox: (cw - vw * s) / 2, oy: (ch - vh * s) / 2 };
}

/**
 * Kamera przy ćwiczeniu (odtwarzacz podopiecznego): licznik powtórzeń z wykrywania sylwetki
 * albo prędkość sztangi ze śledzenia talerza (beta). Obraz zostaje na telefonie, nic nie jest nagrywane.
 */
export function CameraCoach({
  exName,
  hasLoad,
  vbtDrop,
  setLabel,
  onClose,
  onFinish,
}: {
  exName: string;
  /** Ćwiczenie z ciężarem: dostępny tryb prędkości sztangi. */
  hasLoad: boolean;
  /** Próg spadku prędkości od trenera (%). */
  vbtDrop?: number;
  /** „seria 2” — do czego trafią powtórzenia. */
  setLabel: string;
  onClose: () => void;
  onFinish: (r: { reps: number; vel?: number }) => void;
}) {
  const [mode, setMode] = useState<Mode>('reps');
  const [kind, setKind] = useState<RepKind>(() => repKindByName(exName) ?? 'squat');
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [status, setStatus] = useState<'camera' | 'model' | 'ready' | 'error'>('camera');
  const [err, setErr] = useState('');
  const [rep, setRep] = useState<RepState>(() => initRep(kind));
  const [visible, setVisible] = useState(true);
  const [fix, setFix] = useState(0);
  // prędkość
  const [plateCm, setPlateCm] = useState(PLATE_DEFAULT_CM);
  const [taps, setTaps] = useState<Xy[]>([]);
  const [tracking, setTracking] = useState(false);
  const [lost, setLost] = useState(false);
  const [bars, setBars] = useState<BarRep[]>([]);

  const rootRef = useRef<HTMLDivElement>(null);
  // Escape i systemowy „Wstecz” zamykają kamerę (strumień zatrzymuje się przy zamknięciu), fokus zostaje w środku
  useDialog(rootRef, onClose);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const workRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<PoseEngine | null>(null);
  const repRef = useRef(rep);
  const trackRef = useRef<Track | null>(null);
  const statusRef = useRef(status);
  statusRef.current = status;
  const live = useRef({ mode, kind, facing });
  live.current = { mode, kind, facing };
  const sim = simMode();
  const limit = dropLimit(vbtDrop);

  // kamera
  useEffect(() => {
    let stream: MediaStream | null = null;
    let stop = false;
    setStatus('camera');
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error(), { name: 'NoApi' });
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
        // zamknięte w międzyczasie albo błąd (np. model się nie pobrał): kamera nie zostaje włączona
        if (stop || statusRef.current === 'error') return stream.getTracks().forEach((t) => t.stop());
        const v = videoRef.current!;
        v.srcObject = stream;
        await v.play().catch(() => undefined);
        setStatus((s) => (s === 'camera' ? (engineRef.current || live.current.mode === 'speed' ? 'ready' : 'model') : s));
      } catch (e) {
        const n = (e as { name?: string }).name;
        setErr(
          n === 'NotAllowedError' || n === 'SecurityError'
            ? 'Brak zgody na kamerę. Zezwól na kamerę dla tej strony w ustawieniach przeglądarki i spróbuj ponownie.'
            : n === 'NotFoundError' || n === 'OverconstrainedError'
              ? 'Nie znaleziono kamery w tym urządzeniu.'
              : n === 'NoApi'
                ? 'Ta przeglądarka nie daje dostępu do kamery.'
                : 'Nie udało się włączyć kamery. Zamknij inne aplikacje, które jej używają, i spróbuj ponownie.',
        );
        setStatus('error');
      }
    })();
    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [facing]);

  // ekran nie gaśnie w trakcie serii
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } };
    nav.wakeLock?.request('screen').then((l) => (lock = l)).catch(() => undefined);
    return () => void lock?.release().catch(() => undefined);
  }, []);

  // wykrywanie sylwetki (tylko licznik powtórzeń)
  useEffect(() => {
    if (mode !== 'reps' || engineRef.current) return;
    let off = false;
    setStatus((s) => (s === 'ready' ? 'model' : s));
    loadPose()
      .then((e) => {
        if (off) return;
        engineRef.current = e;
        setStatus((s) => (s === 'error' ? s : videoRef.current?.srcObject ? 'ready' : s));
      })
      .catch(() => {
        if (off) return;
        setErr('Nie udało się wczytać wykrywania sylwetki. Sprawdź internet (model pobiera się raz, ok. 6 MB) i spróbuj ponownie.');
        setStatus('error');
      });
    return () => {
      off = true;
    };
  }, [mode]);

  useEffect(() => {
    if (status === 'model' && (engineRef.current || mode === 'speed') && videoRef.current?.srcObject) setStatus('ready');
  }, [status, mode]);

  // błąd (np. model się nie pobrał): kamera nie zostaje włączona pod komunikatem
  useEffect(() => {
    if (status !== 'error') return;
    const v = videoRef.current;
    const st = v?.srcObject as MediaStream | null | undefined;
    st?.getTracks().forEach((t) => t.stop());
    if (v) v.srcObject = null;
  }, [status]);

  // nowy rodzaj ruchu = liczenie od zera
  useEffect(() => {
    repRef.current = initRep(kind);
    setRep(repRef.current);
    setFix(0);
  }, [kind]);

  // pętla klatek: obraz, sylwetka albo talerz
  useEffect(() => {
    let raf = 0;
    let shownVisible = true;
    let shownPhase = repRef.current.phase;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const v = videoRef.current;
      const c = canvasRef.current;
      if (!v || !c || v.readyState < 2 || !v.videoWidth) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const cw = Math.round(c.clientWidth * dpr);
      const ch = Math.round(c.clientHeight * dpr);
      if (c.width !== cw || c.height !== ch) (c.width = cw), (c.height = ch);
      const ctx = c.getContext('2d');
      if (!ctx) return;
      const vw = v.videoWidth;
      const vh = v.videoHeight;
      const { s, ox, oy } = cover(vw, vh, cw, ch);
      const mirror = live.current.facing === 'user';
      ctx.save();
      if (mirror) ctx.setTransform(-1, 0, 0, 1, cw, 0);
      ctx.drawImage(v, ox, oy, vw * s, vh * s);
      const toC = (x: number, y: number) => ({ x: ox + x * s, y: oy + y * s }); // piksele wideo → płótno

      if (live.current.mode === 'reps') {
        const lm = engineRef.current?.detect(v, now) ?? null;
        const aspect = sim ? 1 : vw / vh;
        const m = lm ? repMetric(live.current.kind, lm, aspect) : null;
        const { state, event } = stepRep(repRef.current, m);
        repRef.current = state;
        if (event) {
          setRep(state);
          navigator.vibrate?.(event === 'rep' ? 40 : [30, 60, 30]);
        } else if (state.phase !== shownPhase) setRep(state);
        shownPhase = state.phase;
        if ((m != null) !== shownVisible) setVisible((shownVisible = m != null));
        // tryb pokazowy: sylwetka w kwadracie na środku płótna (bez zniekształcenia przez proporcje obrazu)
        if (lm) drawSkeleton(ctx, lm, sim ? (p) => ({ x: (mirror ? 1 - p.x : p.x) * cw, y: (p.y - 0.5) * cw + ch * 0.42 }) : (p) => toC(p.x * vw, p.y * vh), dpr);
      } else {
        const t = trackRef.current;
        if (t) trackFrame(v, t, now);
        drawPlate(ctx, t, taps, toC, vw / WORK_W, dpr);
      }
      ctx.restore();
    };

    const trackFrame = (v: HTMLVideoElement, t: Track, now: number) => {
      const k = WORK_W / v.videoWidth;
      const wh = Math.round(v.videoHeight * k);
      const g = grab(v, WORK_W, wh);
      if (!g) return;
      let pos: Xy;
      if (sim) {
        // tryb pokazowy: sztuczny ruch sztangi (przysiad, każde powtórzenie trochę wolniej)
        const tt = (now - t.t0) / 1000;
        const cyc = Math.floor(tt / 2.6);
        const ph = (tt % 2.6) / 2.6;
        const up = 0.42 + cyc * 0.05;
        const f = ph < 0.4 ? 1 - ph / 0.4 : ph < 0.45 ? 0 : Math.min(1, (ph - 0.45) / up);
        pos = { x: t.pos.x, y: t.samples.length ? t.samples[0].y + (1 - f) * 0.5 * t.ppm : t.pos.y };
        if (!t.samples.length) t.samples.push({ t: tt, y: t.pos.y });
      } else {
        const r = matchPatch(g, WORK_W, wh, t.patch, t.pos.x, t.pos.y, Math.max(12, Math.min(40, Math.round(t.diam * 0.5))));
        if (r.err > LOST_ERR) {
          t.bad++;
          if (t.bad > 12) setLost(true);
          return;
        }
        t.bad = 0;
        pos = r;
        t.patch = blendPatch(t.patch, cutPatch(g, WORK_W, wh, r.x, r.y, t.patch.r), 0.1);
      }
      t.pos = pos;
      t.samples.push({ t: (now - t.t0) / 1000, y: pos.y });
      if (t.samples.length > 30 * 120) t.samples.shift();
      if (t.samples.length % 3 === 0) {
        const reps = barReps(t.samples, t.ppm);
        setBars((b) => (b.length !== reps.length || (reps.length && b[b.length - 1]?.mcv !== reps[reps.length - 1].mcv) ? reps : b));
      }
    };

    const grab = (v: HTMLVideoElement, w: number, h: number) => {
      const wc = workRef.current ?? (workRef.current = document.createElement('canvas'));
      if (wc.width !== w || wc.height !== h) (wc.width = w), (wc.height = h);
      const wx = wc.getContext('2d', { willReadFrequently: true });
      if (!wx) return null;
      wx.drawImage(v, 0, 0, w, h);
      return toGray(wx.getImageData(0, 0, w, h).data, w, h);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taps, sim]);

  /** Dotknięcie podglądu (tryb prędkości): górna, potem dolna krawędź talerza. */
  const onTap = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    if (mode !== 'speed' || tracking) return;
    const v = videoRef.current;
    const c = canvasRef.current;
    if (!v || !c || !v.videoWidth) return;
    const rect = c.getBoundingClientRect();
    const dpr = c.width / rect.width;
    const { s, ox, oy } = cover(v.videoWidth, v.videoHeight, c.width, c.height);
    let cx = (ev.clientX - rect.left) * dpr;
    if (facing === 'user') cx = c.width - cx;
    const p = { x: (cx - ox) / s, y: ((ev.clientY - rect.top) * dpr - oy) / s };
    const next = taps.length >= 2 ? [p] : [...taps, p];
    setTaps(next);
    if (next.length === 2) startTrack(next[0], next[1]);
  };

  const startTrack = (a: Xy, b: Xy) => {
    const v = videoRef.current!;
    const k = WORK_W / v.videoWidth;
    const wh = Math.round(v.videoHeight * k);
    const aw = { x: a.x * k, y: a.y * k };
    const bw = { x: b.x * k, y: b.y * k };
    const ppm = pxPerMeter(aw, bw, plateCm);
    if (!ppm) {
      setTaps([]);
      setErr('Za mały talerz na obrazie. Podejdź z telefonem bliżej albo dotknij dokładniej krawędzi.');
      return;
    }
    const diam = Math.hypot(aw.x - bw.x, aw.y - bw.y);
    const center = { x: (aw.x + bw.x) / 2, y: (aw.y + bw.y) / 2 };
    const wc = workRef.current ?? (workRef.current = document.createElement('canvas'));
    wc.width = WORK_W;
    wc.height = wh;
    const wx = wc.getContext('2d', { willReadFrequently: true })!;
    wx.drawImage(v, 0, 0, WORK_W, wh);
    const g = toGray(wx.getImageData(0, 0, WORK_W, wh).data, WORK_W, wh);
    const patch = cutPatch(g, WORK_W, wh, center.x, center.y, Math.max(8, Math.min(28, Math.round(diam * 0.35))));
    if (!patch) {
      setTaps([]);
      setErr('Talerz jest za blisko krawędzi obrazu. Ustaw telefon tak, żeby był bliżej środka.');
      return;
    }
    setErr('');
    setLost(false);
    setBars([]);
    trackRef.current = { patch, pos: center, ppm, diam, samples: [], bad: 0, t0: performance.now() };
    setTracking(true);
  };

  const resetSpeed = () => {
    trackRef.current = null;
    setTracking(false);
    setTaps([]);
    setBars([]);
    setLost(false);
    setFix(0);
  };

  const switchMode = (m: Mode) => {
    if (m === mode) return;
    resetSpeed();
    repRef.current = initRep(kind);
    setRep(repRef.current);
    setMode(m);
  };

  const finish = () => {
    if (mode === 'reps') return onFinish({ reps: Math.max(0, rep.reps + fix) });
    const t = trackRef.current;
    const reps = t ? barReps(t.samples, t.ppm, { final: true }) : bars;
    const set = barSet(reps.map((r) => r.mcv), limit);
    onFinish({ reps: Math.max(0, reps.length + fix), ...(set.avg != null ? { vel: set.avg } : {}) });
  };

  const set = barSet(bars.map((b) => b.mcv), limit);
  const count = Math.max(0, (mode === 'reps' ? rep.reps : bars.length) + fix);
  const hint =
    status === 'camera' ? 'Włączam kamerę…'
    : status === 'model' ? 'Wczytuję wykrywanie sylwetki. Za pierwszym razem pobiera się ok. 6 MB.'
    : mode === 'reps' ? repHint(rep, visible)
    : !tracking ? (taps.length === 0 ? 'Ustaw telefon z boku. Dotknij górnej krawędzi talerza.' : 'Teraz dotknij dolnej krawędzi talerza.')
    : lost ? 'Zgubiłem talerz. Dotknij go ponownie (górna, potem dolna krawędź).'
    : bars.length ? `Kończ serię przy spadku ${limit}% od pierwszego powtórzenia.` : 'Śledzę talerz. Zacznij serię.';

  return (
    <div ref={rootRef} className="camc" role="dialog" aria-modal="true" aria-label={`Kamera: ${exName}`} tabIndex={-1}>
      <video ref={videoRef} className="camc-video" playsInline muted aria-hidden />
      <canvas ref={canvasRef} className={`camc-canvas ${mode === 'speed' && !tracking ? 'is-tap' : ''}`} onPointerDown={onTap} aria-label={mode === 'speed' && !tracking ? 'Podgląd kamery: dotknij krawędzi talerza' : 'Podgląd kamery'} />

      <div className="camc-top">
        <button type="button" className="camc-ic" aria-label="Zamknij kamerę" onClick={onClose}>
          <Icon name="x" size={20} />
        </button>
        <div className="camc-title">
          <span className="eyebrow">{mode === 'reps' ? 'Licznik powtórzeń' : 'Prędkość sztangi'}{mode === 'speed' && <span className="camc-beta">beta</span>}</span>
          <b>{exName}</b>
        </div>
        <button type="button" className="camc-ic" aria-label="Przełącz kamerę (przód / tył)" onClick={() => (resetSpeed(), setFacing((f) => (f === 'user' ? 'environment' : 'user')))}>
          <Icon name="repeat" size={20} />
        </button>
      </div>

      <div className="camc-opts">
        {hasLoad && (
          <div className="camc-seg" role="group" aria-label="Tryb kamery">
            <button type="button" aria-pressed={mode === 'reps'} onClick={() => switchMode('reps')}>Powtórzenia</button>
            <button type="button" aria-pressed={mode === 'speed'} onClick={() => switchMode('speed')}>Prędkość</button>
          </div>
        )}
        {mode === 'reps' && (
          <div className="camc-chips" role="group" aria-label="Rodzaj ruchu">
            {REP_KINDS.map((r) => (
              <button key={r.kind} type="button" aria-pressed={kind === r.kind} title={r.hint} onClick={() => setKind(r.kind)}>
                {r.label}
              </button>
            ))}
          </div>
        )}
        {mode === 'speed' && !tracking && (
          <label className="camc-plate">
            Średnica talerza
            <input inputMode="numeric" value={String(plateCm)} onChange={(e) => setPlateCm(Math.max(0, Math.min(60, Number(e.target.value.replace(/\D/g, '')) || 0)))} aria-label="Średnica talerza (cm)" />
            cm
          </label>
        )}
      </div>

      <div className="camc-panel">
        {status === 'error' ? (
          <div className="camc-err" role="alert">
            <p>{err}</p>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Wpiszę ręcznie
            </button>
          </div>
        ) : (
          <>
            {mode === 'speed' && tracking && bars.length > 0 && <VelBars bars={bars} drops={set.drops} limit={limit} />}
            <div className="camc-count">
              <button type="button" className="camc-fix" aria-label="Popraw liczbę: o jedno mniej" onClick={() => setFix((f) => (count > 0 ? f - 1 : f))}>
                <Icon name="minus" size={20} />
              </button>
              <div className="camc-num" aria-live="polite" aria-atomic="true">
                <b>{count}</b>
                <span>{mode === 'speed' && set.last != null ? `ostatnie ${fmtVel(set.last)}` : plural(count, 'powtórzenie', 'powtórzenia', 'powtórzeń')}</span>
              </div>
              <button type="button" className="camc-fix" aria-label="Popraw liczbę: o jedno więcej" onClick={() => setFix((f) => f + 1)}>
                <Icon name="plus" size={20} />
              </button>
            </div>
            {mode === 'reps' && rep.shallow > 0 && <p className="camc-shallow">Płytkie, nieliczone: {rep.shallow}</p>}
            {mode === 'speed' && set.stop ? (
              <p className="camc-stop" role="status">
                Spadek prędkości {set.drop}%. Czas kończyć serię.
              </p>
            ) : (
              <p className={`camc-hint ${mode === 'reps' && rep.last === 'shallow' ? 'is-warn' : ''}`} role="status">
                {err && mode === 'speed' ? err : hint}
              </p>
            )}
            {fix !== 0 && <p className="camc-fixed">Poprawione ręcznie o {fix > 0 ? `+${fix}` : fix}</p>}
            <div className="camc-actions">
              {mode === 'speed' && tracking && (
                <button type="button" className="btn btn-ghost camc-ghost" onClick={resetSpeed}>
                  Wskaż talerz od nowa
                </button>
              )}
              <button type="button" className="btn btn-primary camc-done" onClick={finish} disabled={status !== 'ready'}>
                Koniec serii: wpisz {count} do {setLabel}
              </button>
            </div>
            <p className="camc-priv">
              <Icon name="lock" size={13} /> Obraz zostaje na telefonie, nic nie jest nagrywane.
            </p>
          </>
        )}
      </div>
    </div>
  );
}

function drawSkeleton(ctx: CanvasRenderingContext2D, lm: Pt[], at: (p: Pt) => Xy, dpr: number) {
  ctx.lineWidth = 4 * dpr;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  for (const [a, b] of BONES) {
    const p = lm[a];
    const q = lm[b];
    if (!p || !q || (p.visibility ?? 1) < 0.5 || (q.visibility ?? 1) < 0.5) continue;
    const A = at(p);
    const B = at(q);
    ctx.beginPath();
    ctx.moveTo(A.x, A.y);
    ctx.lineTo(B.x, B.y);
    ctx.stroke();
  }
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.lineWidth = 2 * dpr;
  for (const i of [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) {
    const p = lm[i];
    if (!p || (p.visibility ?? 1) < 0.5) continue;
    const A = at(p);
    ctx.beginPath();
    ctx.arc(A.x, A.y, 6 * dpr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

function drawPlate(ctx: CanvasRenderingContext2D, t: Track | null, taps: Xy[], toC: (x: number, y: number) => Xy, workToVideo: number, dpr: number) {
  ctx.lineWidth = 3 * dpr;
  if (!t) {
    ctx.fillStyle = '#fff';
    for (const p of taps) {
      const c = toC(p.x, p.y);
      ctx.beginPath();
      ctx.arc(c.x, c.y, 9 * dpr, 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }
  // ślad drogi sztangi i talerz
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.beginPath();
  const tail = t.samples.slice(-90);
  tail.forEach((s, i) => {
    const c = toC(t.pos.x * workToVideo, s.y * workToVideo);
    if (i) ctx.lineTo(c.x, c.y);
    else ctx.moveTo(c.x, c.y);
  });
  ctx.stroke();
  const c = toC(t.pos.x * workToVideo, t.pos.y * workToVideo);
  const edge = toC((t.pos.x + t.diam / 2) * workToVideo, t.pos.y * workToVideo);
  const rad = Math.abs(edge.x - c.x);
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 6 * dpr;
  ctx.beginPath();
  ctx.arc(c.x, c.y, rad, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 3 * dpr;
  ctx.beginPath();
  ctx.arc(c.x, c.y, rad, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(c.x, c.y, 5 * dpr, 0, Math.PI * 2);
  ctx.fill();
}

/** Słupki prędkości serii: wysokość = prędkość, kolor ostrzegawczy po przekroczeniu progu spadku. */
function VelBars({ bars, drops, limit }: { bars: BarRep[]; drops: number[]; limit: number }) {
  const max = Math.max(...bars.map((b) => b.mcv), 0.01);
  return (
    <div className="camc-bars" role="img" aria-label={`Prędkość powtórzeń: ${bars.map((b) => fmtVel(b.mcv)).join(', ')}`}>
      {bars.slice(-12).map((b, i, arr) => {
        const n = bars.length - arr.length + i;
        const over = drops[n] >= limit;
        return (
          <div key={n} className={`camc-bar ${over ? 'is-over' : ''}`}>
            <span className="camc-bar-v">{b.mcv.toFixed(2).replace('.', ',')}</span>
            <span className="camc-bar-c" style={{ height: `${Math.max(8, (b.mcv / max) * 100)}%` }} />
            <span className="camc-bar-n">{n === 0 ? '1.' : `−${drops[n]}%`}</span>
          </div>
        );
      })}
    </div>
  );
}
