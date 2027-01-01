import { useEffect, useRef, useState } from 'react';
import { useDialog } from '../components/useDialog';
import { Icon } from '../components/ui';
import { TEMPO_PHASES, TIMER_MODES, amrapAt, clampInt, emomAt, tabataAt, tempoAt, timerToResume, timerTotal, type TimerMode, type TimerRun, type TimerState } from '../lib/modeTimer';
import { fmtClock } from '../lib/pairView';
import { useWakeLock } from './playerDevice';
import '../styles/prowadzenie.css';

const KEY = 'fitowa-mode-timer';
const RUN_KEY = 'fitowa-mode-timer-run';

interface Cfg {
  emom: { every: number; rounds: number };
  amrap: { minutes: number };
  tabata: { work: number; rest: number; rounds: number };
  tempo: { phases: [number, number, number, number]; reps: number };
  sound: boolean;
}
const DEFAULTS: Cfg = { emom: { every: 60, rounds: 10 }, amrap: { minutes: 10 }, tabata: { work: 20, rest: 10, rounds: 8 }, tempo: { phases: [3, 1, 1, 0], reps: 8 }, sound: true };

function loadCfg(): Cfg {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null') as Partial<Cfg> | null;
    return v ? { ...DEFAULTS, ...v, emom: { ...DEFAULTS.emom, ...v.emom }, amrap: { ...DEFAULTS.amrap, ...v.amrap }, tabata: { ...DEFAULTS.tabata, ...v.tabata }, tempo: { ...DEFAULTS.tempo, ...v.tempo } } : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}

/** Stoper sprzed odświeżenia albo zamknięcia okna (bez tempa: to kilka sekund przy jednej serii). */
function loadTimer(cfg: Cfg): TimerRun | null {
  try {
    return timerToResume(JSON.parse(localStorage.getItem(RUN_KEY) || 'null') as Partial<TimerRun> | null, (m) => timerTotal(m, cfg), Date.now());
  } catch {
    return null;
  }
}

let ctx: AudioContext | null = null;
export function beep(freq: number, dur: number) {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx ??= new AC();
    if (ctx.state === 'suspended') void ctx.resume();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.25, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + dur);
  } catch {
    /* bez dźwięku */
  }
}
const buzz = (p: number | number[]) => {
  try {
    navigator.vibrate?.(p);
  } catch {
    /* bez wibracji */
  }
};

/**
 * Stoper trybów (EMOM, AMRAP, tabata, tempo) otwierany z prowadzenia treningu: duże cyfry czytelne z dwóch metrów,
 * sygnał i wibracja na zmianę rundy. Ustawienia zostają na urządzeniu.
 */
export function ModeTimer({ what, tempo, reps, onClose }: { /** Podpis pod cyframi: ćwiczenie, którego dotyczy. */ what?: string; /** Tempo z planu bieżącego ćwiczenia. */ tempo?: [number, number, number, number] | null; reps?: number; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useDialog(ref, onClose);
  const [cfg, setCfg] = useState<Cfg>(() => {
    const c = loadCfg();
    return tempo ? { ...c, tempo: { phases: tempo, reps: reps && reps > 0 ? clampInt(reps, 1, 50) : c.tempo.reps } } : c;
  });
  const [saved] = useState(() => loadTimer(cfg));
  const [mode, setMode] = useState<TimerMode>(() => saved?.mode ?? (tempo ? 'tempo' : 'emom'));
  // czas liczony od startu; pauza zapamiętuje, ile już upłynęło
  const [run, setRun] = useState<{ t0: number; base: number; on: boolean }>(saved ? { t0: saved.t0, base: saved.base, on: saved.on } : { t0: 0, base: 0, on: false });
  const [rounds, setRounds] = useState(saved?.rounds ?? 0);
  const [, tick] = useState(0);
  useWakeLock(run.on);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(cfg));
    } catch {
      /* bez zapamiętania */
    }
  }, [cfg]);
  useEffect(() => {
    try {
      if (mode !== 'tempo' && (run.on || run.base > 0)) localStorage.setItem(RUN_KEY, JSON.stringify({ mode, ...run, rounds, at: Date.now() } satisfies TimerRun));
      else localStorage.removeItem(RUN_KEY);
    } catch {
      /* bez zapamiętania */
    }
  }, [mode, run, rounds]);
  useEffect(() => {
    if (!run.on) return;
    const t = window.setInterval(() => tick((x) => x + 1), 100);
    return () => window.clearInterval(t);
  }, [run.on]);

  const elapsed = run.base + (run.on ? (Date.now() - run.t0) / 1000 : 0);
  const started = run.on || run.base > 0;
  const st: TimerState & { phase?: number; rep?: number } =
    mode === 'emom' ? emomAt(elapsed, cfg.emom) : mode === 'amrap' ? amrapAt(elapsed, cfg.amrap, rounds) : mode === 'tabata' ? tabataAt(elapsed, cfg.tabata) : tempoAt(elapsed, cfg.tempo);
  const total = timerTotal(mode, cfg);

  // sygnał na zmianę odcinka i na koniec
  const last = useRef<{ step: number; done: boolean }>({ step: 0, done: false });
  useEffect(() => {
    if (!started) {
      last.current = { step: st.step, done: false };
      return;
    }
    if (st.done && !last.current.done) {
      last.current = { step: st.step, done: true };
      if (cfg.sound) beep(520, 0.7);
      buzz([300, 120, 300]);
      setRun((r) => ({ t0: 0, base: r.base + (r.on ? (Date.now() - r.t0) / 1000 : 0), on: false }));
      return;
    }
    if (!st.done && st.step !== last.current.step) {
      last.current = { step: st.step, done: false };
      if (cfg.sound) beep(mode === 'tempo' ? (st.phase === 2 ? 880 : 620) : st.kind === 'rest' ? 520 : 880, mode === 'tempo' ? 0.12 : 0.3);
      if (mode !== 'tempo') buzz(st.kind === 'rest' ? 150 : [200, 80, 200]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.step, st.done, started]);
  // ostatnie 3 sekundy odcinka: krótkie tyknięcia (bez tempa)
  const lastSec = useRef(-1);
  useEffect(() => {
    if (!run.on || mode === 'tempo' || st.done) return;
    if (st.left <= 3 && st.left > 0 && lastSec.current !== st.left) {
      lastSec.current = st.left;
      if (cfg.sound) beep(660, 0.06);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.left, run.on]);

  const reset = () => {
    setRun({ t0: 0, base: 0, on: false });
    setRounds(0);
    last.current = { step: 0, done: false };
  };
  const toggle = () => {
    if (st.done) {
      reset();
      return;
    }
    if (cfg.sound && !started) beep(880, 0.2);
    setRun((r) => (r.on ? { t0: 0, base: r.base + (Date.now() - r.t0) / 1000, on: false } : { t0: Date.now(), base: r.base, on: true }));
  };
  const num = (label: string, value: number, set: (v: number) => void, min: number, max: number, step = 1, unit = '') => (
    <label className="mt-num">
      <span>{label}</span>
      <span className="mt-num-ctl">
        <button type="button" aria-label={`${label}: mniej`} disabled={started || value <= min} onClick={() => set(clampInt(value - step, min, max))}>
          <Icon name="minus" size={16} />
        </button>
        <b className="num">
          {value}
          {unit}
        </b>
        <button type="button" aria-label={`${label}: więcej`} disabled={started || value >= max} onClick={() => set(clampInt(value + step, min, max))}>
          <Icon name="plus" size={16} />
        </button>
      </span>
    </label>
  );

  return (
    <div className="mt-bg">
      <div ref={ref} className={`mt mt-${st.kind} ${st.done ? 'is-done' : ''}`} role="dialog" aria-modal="true" aria-label="Stoper trybów" tabIndex={-1}>
        <div className="mt-top">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            <Icon name="chevL" size={16} /> Trening
          </button>
          <b>Stoper</b>
          <button type="button" className="btn btn-ghost btn-sm" role="switch" aria-checked={cfg.sound} onClick={() => setCfg({ ...cfg, sound: !cfg.sound })}>
            dźwięk {cfg.sound ? 'wł.' : 'wył.'}
          </button>
        </div>
        <div className="seg mt-modes" role="tablist" aria-label="Tryb stopera">
          {TIMER_MODES.map(([m, label]) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              className={mode === m ? 'active' : ''}
              onClick={() => {
                if (m === mode) return;
                reset();
                setMode(m);
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="mt-face" role="timer" aria-live="off">
          <span className="mt-label">{mode === 'tempo' && !st.done ? TEMPO_PHASES[st.phase ?? 0] : st.label}</span>
          <b className="mt-digits num">{st.done ? 'koniec' : mode === 'tempo' ? st.left : fmtClock(st.left)}</b>
          {mode === 'tempo' && <span className="mt-label">{st.label}</span>}
          {mode === 'emom' && <span className="mt-hint">w każdej {cfg.emom.every === 60 ? 'minucie' : 'rundzie'}</span>}
          {what && <span className="mt-what">{what}</span>}
          <span className="mt-bar" aria-hidden="true">
            <i style={{ width: `${total ? Math.min(100, (elapsed / total) * 100) : 0}%` }} />
          </span>
        </div>

        {mode === 'tempo' && (
          <div className="mt-phases" aria-hidden="true">
            {(['w dół', 'pauza', 'w górę', 'góra'] as const).map((l, i) => (
              <span key={l} className={`mt-ph ${!st.done && started && st.phase === i ? 'on' : ''} ${cfg.tempo.phases[i] === 0 ? 'zero' : ''}`}>
                <b className="num">{cfg.tempo.phases[i]}</b>
                {l}
              </span>
            ))}
          </div>
        )}
        {mode === 'amrap' && (
          <button type="button" className="btn btn-secondary btn-lg btn-block" disabled={!run.on} onClick={() => setRounds((r) => r + 1)}>
            + runda (teraz {rounds})
          </button>
        )}

        <div className="mt-cfg">
          {mode === 'emom' && (
            <>
              {num('Co ile', cfg.emom.every, (v) => setCfg({ ...cfg, emom: { ...cfg.emom, every: v } }), 15, 600, 15, ' s')}
              {num('Rundy', cfg.emom.rounds, (v) => setCfg({ ...cfg, emom: { ...cfg.emom, rounds: v } }), 1, 60)}
            </>
          )}
          {mode === 'amrap' && num('Czas', cfg.amrap.minutes, (v) => setCfg({ ...cfg, amrap: { minutes: v } }), 1, 60, 1, ' min')}
          {mode === 'tabata' && (
            <>
              {num('Praca', cfg.tabata.work, (v) => setCfg({ ...cfg, tabata: { ...cfg.tabata, work: v } }), 5, 120, 5, ' s')}
              {num('Przerwa', cfg.tabata.rest, (v) => setCfg({ ...cfg, tabata: { ...cfg.tabata, rest: v } }), 0, 120, 5, ' s')}
              {num('Rundy', cfg.tabata.rounds, (v) => setCfg({ ...cfg, tabata: { ...cfg.tabata, rounds: v } }), 1, 30)}
            </>
          )}
          {mode === 'tempo' && (
            <>
              {(['W dół', 'Pauza', 'W górę', 'Góra'] as const).map((l, i) =>
                <span key={l}>{num(l, cfg.tempo.phases[i], (v) => setCfg({ ...cfg, tempo: { ...cfg.tempo, phases: cfg.tempo.phases.map((x, j) => (j === i ? v : x)) as [number, number, number, number] } }), 0, 10, 1, ' s')}</span>,
              )}
              {num('Powt.', cfg.tempo.reps, (v) => setCfg({ ...cfg, tempo: { ...cfg.tempo, reps: v } }), 1, 30)}
            </>
          )}
        </div>

        <div className="mt-actions">
          <button type="button" className="btn btn-secondary btn-lg" onClick={started ? reset : onClose}>
            {started ? 'Zakończ' : 'Zamknij'}
          </button>
          <button type="button" className="btn btn-primary btn-lg" onClick={toggle}>
            {st.done ? 'Od nowa' : run.on ? 'Pauza' : started ? 'Wznów' : 'Start'}
          </button>
        </div>
      </div>
    </div>
  );
}
