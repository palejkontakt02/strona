import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useDialog } from '../../components/useDialog';
import '../../styles/budowa7-g.css';
import { calm, clock, useTick } from './motion';

/**
 * 226: przerwa na cały ekran. Ciemne tło opada razem z czasem, więc z podłogi widać, ile zostało.
 * Czas liczy odtwarzacz (koniec przerwy, sygnały); tu jest sam obraz i przyciski.
 */
export function RestScreen({ rest, where, then, children, onMore, onStart, onDetails }: { rest: { end: number; total: number }; /** „seria 4 z 5”. */ where: string; /** „potem przysiad, 85 kg × 5”. */ then: string; /** Ostatnia seria: cofnięcie, ocena, znak wysłania. */ children?: ReactNode; onMore: () => void; onStart: () => void; /** Widok z resztą opcji (nawigacja, zasada dokładania). */ onDetails: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const fill = useRef<HTMLDivElement>(null);
  useDialog(ref, onDetails, '.g7-rest-go');
  useTick(250);
  const ms = Math.max(0, rest.end - Date.now());
  const left = Math.round(ms / 1000);
  const still = calm();
  const part = (v: number) => `translateY(${Math.min(100, Math.max(0, 100 - (v / (rest.total * 1000)) * 100))}%)`;
  useEffect(() => {
    if (calm() || !fill.current) return;
    const now = Math.max(0, rest.end - Date.now());
    const a = fill.current.animate([{ transform: part(now) }, { transform: 'translateY(100%)' }], { duration: Math.max(1, now), fill: 'forwards' });
    return () => a.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rest.end, rest.total]);
  return createPortal(
    <div ref={ref} className="g7-full g7-rest" role="dialog" aria-modal="true" aria-label="Przerwa" tabIndex={-1}>
      <div ref={fill} className="g7-rest-fill" aria-hidden="true" style={still ? ({ transform: part(ms) } as CSSProperties) : undefined} />
      <div className="g7-rest-top g7-inv">
        <span>Przerwa</span>
        <span>{where}</span>
      </div>
      <div className="g7-rest-mid g7-inv">
        <b className="g7-num" role="timer" aria-label={`Przerwa: ${clock(left)}`}>
          {clock(left)}
        </b>
        <p>potem {then}</p>
      </div>
      <div className="g7-rest-foot">
        {children}
        <div className="g7-two">
          <button type="button" className="btn g7-rest-btn" onClick={onMore}>
            +15 s
          </button>
          <button type="button" className="btn g7-rest-btn g7-rest-go" onClick={onStart}>
            Zaczynam
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
