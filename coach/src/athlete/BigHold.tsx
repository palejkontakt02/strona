import { useEffect, useRef, useState } from 'react';
import { useDialog } from '../components/useDialog';
import { halfDue } from '../lib/playerFocus';
import '../styles/budowa7-g.css';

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
 * Duży stoper serii na czas (cały ekran, widoczny z podłogi): 3, 2, 1 na całą wysokość, potem ciemny ekran z czasem,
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
  const head = sw ? 'Zmiana strony' : hold.side === 'L' ? 'Lewa strona' : hold.side === 'P' ? 'Prawa strona' : 'Trzymaj';
  // „Plank · seria 2 z 3” → nazwa po lewej, seria po prawej
  const [name, ...rest] = (hold.what ?? '').split(' · ');
  const from = Math.max(1, Math.round(hold.total));
  const now = Math.max(1, left);
  return (
    <div ref={ref} className="g7-big" role="dialog" aria-modal="true" aria-label={`Stoper: ${hold.what ?? 'seria na czas'}`} tabIndex={-1}>
      {pre || sw ? (
        <>
          {/* 247: cyfry przewijają się jak taśma na całą wysokość; szare to poprzednia i następna */}
          <div className="g7-tape" aria-hidden="true" style={{ transform: `translateY(calc(var(--step) * ${-(from - now)}))` }}>
            {Array.from({ length: from }, (_, i) => (
              <b key={`${hold.side}${i}`} className={`g7-num ${from - i === now ? 'is-now' : ''}`} style={{ transform: `translateY(calc(var(--step) * ${i}))` }}>
                {from - i}
              </b>
            ))}
          </div>
          <div className="g7-big-top">
            <span>{name}</span>
            <button type="button" className="g7-big-x" onClick={onCancel}>
              Anuluj
            </button>
          </div>
          <div className="g7-big-foot">
            <span>{pre ? 'Ustaw się' : 'Zmiana strony'}</span>
            <span>{pre ? (hold.mainSec ? `potem ${clock(hold.mainSec)}` : '') : 'druga rusza sama'}</span>
          </div>
          <p className="g7-sr" role="status">
            {pre ? `Ustaw się. Start za ${from} s${hold.mainSec ? `, potem ${clock(hold.mainSec)}` : ''}.` : 'Zmień stronę, druga rusza sama.'}
          </p>
        </>
      ) : (
        <div className="g7-go" key={hold.side ?? 'go'}>
          <div className="g7-go-top">
            <span>{name}</span>
            <span>{rest.join(' · ')}</span>
          </div>
          <div className="g7-go-mid">
            <b className="g7-num" role="timer" aria-live="off">
              {clock(left)}
            </b>
            <div className="g7-go-row">
              <b>{head}</b>
              <span>{hold.last ? `ostatnio ${hold.last}` : `z ${clock(hold.total)}`}</span>
            </div>
            <p className="g7-go-note" aria-live="polite">
              {pastHalf ? 'Połowa za Tobą' : '\u00a0'}
            </p>
          </div>
          <div className="g7-go-foot">
            <button type="button" className="btn btn-lg" onClick={onCancel}>
              Anuluj
            </button>
            {onStop && (
              <button type="button" className="btn btn-lg" onClick={() => onStop(Math.max(0, hold.total - left))}>
                Koniec teraz
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
