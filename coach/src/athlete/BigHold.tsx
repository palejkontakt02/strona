import { useEffect, useRef, useState } from 'react';
import { useDialog } from '../components/useDialog';
import { halfDue } from '../lib/playerFocus';
import '../styles/player-focus.css';

export interface BigHoldState {
  end: number;
  total: number;
  /** „Plank · seria 2 z 3”. */
  what?: string;
  /** `pre` — odliczanie startu; na stronę: lewa → zmiana → prawa. */
  side?: 'pre' | 'L' | 'switch' | 'P';
  /** Po odliczaniu startu: ile sekund trwa seria (do napisu „potem 1:00 trzymania”). */
  mainSec?: number;
  /** Wynik tej serii poprzednim razem, np. „0:50”. */
  last?: string;
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/**
 * Duży stoper serii na czas (cały ekran, widoczny z podłogi): 3 sekundy na ustawienie się, pierścień z czasem,
 * sygnał w połowie i na koniec. Sam nie zmienia serii: koniec fazy zgłasza przez `onEnd`, sygnały przez `signal`.
 */
export function BigHold({ hold, onEnd, onCancel, onStop, signal }: { hold: BigHoldState; onEnd: () => void; onCancel: () => void; /** Zatrzymanie przed czasem: ile sekund minęło. */ onStop?: (elapsed: number) => void; signal: (kind: 'tick' | 'half') => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useDialog(ref, onCancel);
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 200);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, Math.ceil((hold.end - Date.now()) / 1000));
  const pre = hold.side === 'pre';
  const sw = hold.side === 'switch';
  const fired = useRef(0);
  const half = useRef(0);
  const lastTick = useRef(-1);
  useEffect(() => {
    if (left > 0 || fired.current === hold.end) return;
    fired.current = hold.end;
    onEnd();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left, hold.end]);
  // odliczanie startu i zmiany strony: krótki sygnał co sekundę
  useEffect(() => {
    if (!(pre || sw) || left <= 0 || lastTick.current === left) return;
    lastTick.current = left;
    signal('tick');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left, pre, sw]);
  const pastHalf = !pre && !sw && halfDue(hold.total, left);
  useEffect(() => {
    if (!pastHalf || half.current === hold.end) return;
    half.current = hold.end;
    signal('half');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pastHalf, hold.end]);
  const pct = Math.min(100, Math.max(0, 100 - ((hold.end - Date.now()) / 1000 / hold.total) * 100));
  const r = 46;
  const c = 2 * Math.PI * r;
  const head = pre ? 'Ustaw się' : sw ? 'Zmiana strony' : hold.side === 'L' ? 'Lewa strona' : hold.side === 'P' ? 'Prawa strona' : 'Trzymaj';
  return (
    <div ref={ref} className={`bighold ${pre ? 'is-pre' : ''} ${sw ? 'is-switch' : ''}`} role="dialog" aria-modal="true" aria-label={`Stoper: ${hold.what ?? 'seria na czas'}`} tabIndex={-1}>
      <div className="bh-top">
        <span className="bh-what">{hold.what}</span>
      </div>
      <div className="bh-main" role="timer" aria-live="off">
        <p className="bh-head">{head}</p>
        <div className="bh-clock">
          <svg className="bh-ring" viewBox="0 0 100 100" aria-hidden="true">
            <circle className="bh-track" cx="50" cy="50" r={r} />
            <circle className="bh-arc" cx="50" cy="50" r={r} strokeDasharray={c} strokeDashoffset={c * (pct / 100)} transform="rotate(-90 50 50)" />
          </svg>
          <b className="bh-time">{pre || sw ? left : clock(left)}</b>
        </div>
        {pre ? (
          <p className="bh-sub">Start za {left} s{hold.mainSec ? `, potem ${clock(hold.mainSec)} trzymania` : ''}</p>
        ) : sw ? (
          <p className="bh-sub">Zmień stronę, druga rusza sama</p>
        ) : (
          <p className="bh-sub">
            zostało z {clock(hold.total)}
            {hold.last ? ` · ostatnio ${hold.last}` : ''}
          </p>
        )}
        <p className="bh-note" aria-live="polite">
          {pastHalf ? 'Połowa za Tobą' : '\u00a0'}
        </p>
      </div>
      <div className="bh-actions">
        <button type="button" className="btn btn-ghost btn-lg" onClick={onCancel}>
          Anuluj
        </button>
        {!pre && !sw && onStop && (
          <button type="button" className="btn btn-secondary btn-lg" onClick={() => onStop(Math.max(0, hold.total - left))}>
            Koniec teraz
          </button>
        )}
      </div>
    </div>
  );
}
