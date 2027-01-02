import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../components/ui';
import { useDialog } from '../../components/useDialog';
import { HOLD_MS, secondTap, SECOND_TAP_MAX_MS, TAP_MAX_MS } from '../../lib/finishAsk';
import '../../styles/budowa7-g.css';
import { clock, useTick } from './motion';

/**
 * 235: przycisk do przytrzymania przez sekundę. Obwódka biegnie dookoła, puszczenie ją cofa. Kto nie może przytrzymać
 * (klawiatura, czytnik ekranu, drżąca ręka), dotyka dwa razy: pierwsze dotknięcie mówi, że potrzebne jest drugie.
 */
export function HoldButton({ label, onDone }: { label: string; onDone: () => void }) {
  const box = useRef<HTMLButtonElement>(null);
  const ring = useRef<SVGPathElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [state, setState] = useState<'idle' | 'hold' | 'armed' | 'done'>('idle');
  const at = useRef({ part: 0, dir: 0, last: 0, raf: 0, down: 0, armed: 0, press: false, fired: false });
  const finish = useCallback(() => {
    const a = at.current;
    if (a.fired) return;
    a.fired = true;
    setState('done');
    try {
      navigator.vibrate?.(40);
    } catch {
      // brak wibracji
    }
    window.setTimeout(onDone, 260);
  }, [onDone]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => setSize({ w: el.offsetWidth, h: el.offsetHeight });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    const a = at.current;
    return () => {
      ro.disconnect();
      cancelAnimationFrame(a.raf);
    };
  }, []);
  useEffect(() => {
    if (state !== 'armed') return;
    const t = window.setTimeout(() => setState((s) => (s === 'armed' ? 'idle' : s)), SECOND_TAP_MAX_MS);
    return () => window.clearTimeout(t);
  }, [state]);
  const loop = (now: number) => {
    const a = at.current;
    // cofanie trwa 250 ms, niezależnie od tego, jak daleko doszła obwódka
    a.part = Math.min(1, Math.max(0, a.part + ((now - a.last) / (a.dir > 0 ? HOLD_MS : 250)) * a.dir));
    a.last = now;
    if (ring.current) {
      ring.current.style.strokeDashoffset = String(1 - a.part);
      ring.current.style.opacity = a.part > 0 ? '1' : '0';
    }
    if (a.part >= 1 && a.dir > 0) return finish();
    if (a.part > 0 || a.dir > 0) a.raf = requestAnimationFrame(loop);
  };
  const move = (dir: 1 | -1) => {
    const a = at.current;
    if (a.fired) return;
    a.dir = dir;
    a.last = performance.now();
    cancelAnimationFrame(a.raf);
    a.raf = requestAnimationFrame(loop);
  };
  const down = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button > 0 || at.current.fired) return;
    at.current.down = performance.now();
    at.current.press = true;
    setState((s) => (s === 'armed' ? s : 'hold'));
    move(1);
  };
  const up = () => {
    if (!at.current.press) return;
    at.current.press = false;
    setState((s) => (s === 'hold' ? 'idle' : s));
    move(-1);
  };
  const tap = (fromKeys: boolean) => {
    const a = at.current;
    const now = performance.now();
    if (a.fired) return;
    // dłuższe, ale przerwane przytrzymanie tylko się cofa
    if (!fromKeys && now - a.down > TAP_MAX_MS) return;
    if (secondTap(a.armed, now)) return finish();
    a.armed = now;
    setState('armed');
  };
  const { w, h } = size;
  const r = Math.min(22, h / 2 - 3);
  const d = w ? `M${w / 2} 3H${w - 3 - r}A${r} ${r} 0 0 1 ${w - 3} ${3 + r}V${h - 3 - r}A${r} ${r} 0 0 1 ${w - 3 - r} ${h - 3}H${3 + r}A${r} ${r} 0 0 1 3 ${h - 3 - r}V${3 + r}A${r} ${r} 0 0 1 ${3 + r} 3H${w / 2}` : '';
  return (
    <>
      <button
        ref={box}
        type="button"
        className={`g7-hold is-${state}`}
        aria-describedby="g7-hold-how"
        onPointerDown={down}
        onPointerUp={up}
        onPointerLeave={up}
        onPointerCancel={up}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e: KeyboardEvent) => {
          // przytrzymany klawisz nie liczy się jako wiele naciśnięć
          if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
        }}
        onClick={(e) => tap(e.detail === 0)}
      >
        <svg viewBox={`0 0 ${w || 1} ${h || 1}`} aria-hidden="true">
          <path className="g7-hold-r" d={d} />
          <path ref={ring} className="g7-hold-p" pathLength="1" d={d} />
        </svg>
        <span className="g7-hold-in">
          {state === 'done' ? (
            <>
              <Icon name="check" size={18} /> Gotowe
            </>
          ) : state === 'hold' ? (
            'Trzymaj jeszcze'
          ) : state === 'armed' ? (
            'Dotknij drugi raz'
          ) : (
            label
          )}
        </span>
      </button>
      <span id="g7-hold-how" className="g7-sr">
        Przytrzymaj przez sekundę albo naciśnij dwa razy.
      </span>
      <span className="g7-sr" role="status">
        {state === 'armed' ? 'Naciśnij jeszcze raz, żeby zakończyć trening.' : state === 'done' ? 'Przechodzę do podsumowania.' : ''}
      </span>
    </>
  );
}

/** 235: koniec treningu przed czasem. Ile zrobione, co zostało, powrót i przycisk do przytrzymania. */
export function FinishHold({ left, where, startedAt, planned, onBack, onFinish }: { left: { done: number; total: number; text: string }; where: string; startedAt: number; /** Trening z planu: plan przejdzie dalej. */ planned: boolean; onBack: () => void; onFinish: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useDialog(ref, onBack, '.g7-fin-back');
  useTick(1000);
  const sec = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
  return createPortal(
    <div ref={ref} className="g7-full g7-fin" role="dialog" aria-modal="true" aria-label="Zakończyć trening?" tabIndex={-1}>
      <div className="g7-fin-top">
        <span>{where}</span>
        {/* trening zostawiony otwarty na wiele godzin: sam czas nic już nie mówi */}
        {sec < 4 * 3600 && <span>{clock(sec)}</span>}
      </div>
      <div className="g7-fin-mid">
        <div className="g7-fin-n">
          <b className="g7-num">{left.done}</b>
          <p>
            <b>z {left.total} serii</b>
            <span>{left.text}</span>
          </p>
        </div>
        <div className="g7-fin-bars" aria-hidden="true">
          {Array.from({ length: left.total }, (_, i) => (
            <i key={i} className={i < left.done ? 'is-done' : ''} />
          ))}
        </div>
        <p className="muted small">Niezrobione serie się nie zapiszą.{planned ? ' Trening z planu będzie zaliczony i plan przejdzie do następnego.' : ''}</p>
      </div>
      <div className="g7-fin-foot">
        <button type="button" className="btn btn-secondary btn-lg btn-block g7-fin-back" onClick={onBack}>
          Wracam do ćwiczeń
        </button>
        <HoldButton label="Przytrzymaj, żeby zakończyć" onDone={onFinish} />
      </div>
    </div>,
    document.body,
  );
}
