import { useEffect, useRef, useState, type ReactNode } from 'react';
import { beep } from '../../athlete/ModeTimer';
import { Icon } from '../../components/ui';
import type { SharedState } from '../../lib/classTimer';
import { mmss, type LiveState } from '../../lib/groupLive';

/** Zmiana stanu zajęć: zawsze z poprzedniego stanu (zegar i odhaczenia przychodzą z kilku miejsc naraz). */
export type Up = (f: (s: LiveState) => LiveState) => void;

/** Bieżący czas odświeżany co `ms` (gdy `on`). */
export function useNow(on = true, ms = 250): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(t);
  }, [on, ms]);
  return now;
}

/** Szeroki ekran (tablet poziomo, komputer): układ z makiet „tablet”. */
export function useWide(min = 900): boolean {
  const q = `(min-width: ${min}px)`;
  const [wide, setWide] = useState(() => typeof matchMedia === 'function' && matchMedia(q).matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const m = matchMedia(q);
    const on = () => setWide(m.matches);
    on();
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [q]);
  return wide;
}

/** Sygnał na zmianę odcinka, odliczanie 3, 2, 1 i sygnał końca. */
export function useTimerSignals(st: SharedState, running: boolean, o: { sound: boolean; countdown: boolean }) {
  const last = useRef<{ step: number; done: boolean; sec: number }>({ step: st.step, done: st.done, sec: -1 });
  useEffect(() => {
    const l = last.current;
    if (!running && !st.done) {
      last.current = { step: st.step, done: st.done, sec: -1 };
      return;
    }
    if (st.done && !l.done) {
      if (o.sound) beep(520, 0.7);
    } else if (!st.done && st.step !== l.step) {
      if (o.sound) beep(st.kind === 'rest' ? 520 : 880, 0.3);
    } else if (!st.done && o.sound && o.countdown && st.left <= 3 && st.left > 0 && st.left !== l.sec) beep(660, 0.06);
    last.current = { step: st.step, done: st.done, sec: st.left };
  }, [st.step, st.done, st.left, st.kind, running, o.sound, o.countdown]);
}

/** Duży stoper: nagłówek odcinka, cyfry, pasek odcinka, co będzie potem. */
export function TimerFace({ st, running, started, dark, extra, segments }: { st: SharedState; running: boolean; started: boolean; dark?: boolean; extra?: ReactNode; /** Pasek rund zamiast paska odcinka. */ segments?: boolean }) {
  const title = st.done ? 'Koniec' : !started ? 'Gotowi' : !running && !st.waiting ? 'Pauza' : st.title;
  return (
    <div className={`gl-face ${dark ? 'dark' : ''} ${st.kind === 'rest' && !st.done ? 'rest' : ''}`} role="timer" aria-live="off">
      <span className="gl-face-label">
        {title}
        {!st.done && st.rounds > 1 ? ` · runda ${st.round} z ${st.rounds}` : ''}
      </span>
      <b className="gl-digits num">{st.done ? 'koniec' : mmss(st.left)}</b>
      {segments && st.rounds > 1 && st.rounds <= 12 ? (
        <span className="gl-segs" aria-hidden="true">
          {Array.from({ length: st.rounds }, (_, i) => (
            <i key={i} className={i + 1 < st.round || st.done ? 'done' : i + 1 === st.round ? 'now' : ''} />
          ))}
        </span>
      ) : (
        <span className="gl-bar" aria-hidden="true">
          <i style={{ width: `${Math.round((st.done ? 1 : st.frac) * 100)}%` }} />
        </span>
      )}
      {!st.done && st.next && <span className="gl-face-next">{st.next}</span>}
      {extra}
    </div>
  );
}

/** Znaczek uwagi przy osobie albo ćwiczeniu: bursztynowy z karty, czerwony przy bólu zgłoszonym dziś. */
export function Flag({ kind, title }: { kind: 'pain' | 'card' | null; title?: string }) {
  if (!kind) return null;
  return (
    <span className={`gl-flag ${kind}`} role="img" aria-label={title ?? (kind === 'pain' ? 'ból zgłoszony dziś' : 'uwaga zdrowotna z karty')} title={title}>
      !
    </span>
  );
}

/** Kółko z inicjałami (pełne / puste na zmianę, jak w makietach). */
export function Who({ name, i = 0, size = 28 }: { name: string; i?: number; size?: number }) {
  const parts = name.trim().split(/\s+/);
  const ini = ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? parts[0]?.[1] ?? '')).toUpperCase();
  return (
    <span className={`gl-who ${i % 2 ? 'hollow' : ''}`} style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }} aria-hidden="true">
      {ini}
    </span>
  );
}

/** Przełącznik „wł. / wył.” w wierszu ustawień. */
export function Toggle({ label, hint, on, onChange, disabled }: { label: string; hint?: string; on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button type="button" className="gl-toggle" role="switch" aria-checked={on} onClick={() => onChange(!on)} disabled={disabled}>
      <span className="grow">
        <span>{label}</span>
        {hint && <span className="small muted gl-toggle-hint">{hint}</span>}
      </span>
      <span className={`gl-pill ${on ? 'on' : ''}`}>{on ? 'wł.' : 'wył.'}</span>
    </button>
  );
}

/** Liczba z przyciskami minus i plus. */
export function Stepper({ label, value, set, min, max, step = 1, unit = '', disabled }: { label: string; value: number; set: (v: number) => void; min: number; max: number; step?: number; unit?: string; disabled?: boolean }) {
  const cl = (v: number) => Math.min(max, Math.max(min, v));
  return (
    <div className="gl-step">
      <span>{label}</span>
      <span className="gl-step-ctl">
        <button type="button" aria-label={`${label}: mniej`} disabled={disabled || value <= min} onClick={() => set(cl(value - step))}>
          <Icon name="minus" size={16} />
        </button>
        <b className="num">
          {value}
          {unit}
        </b>
        <button type="button" aria-label={`${label}: więcej`} disabled={disabled || value >= max} onClick={() => set(cl(value + step))}>
          <Icon name="plus" size={16} />
        </button>
      </span>
    </div>
  );
}

/** Nagłówek arkusza: tytuł i zamknięcie. */
export function SheetTop({ title, sub, onClose }: { title: ReactNode; sub?: ReactNode; onClose: () => void }) {
  return (
    <div className="between sheet-top gl-sheet-top">
      <div>
        <h2>{title}</h2>
        {sub && <p className="small muted">{sub}</p>}
      </div>
      <button type="button" className="icon-btn" aria-label="Zamknij" onClick={onClose}>
        <Icon name="x" />
      </button>
    </div>
  );
}
