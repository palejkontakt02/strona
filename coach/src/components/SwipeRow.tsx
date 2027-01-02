import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

export interface SwipeAction {
  label: string;
  /** Wygląd przycisku: neutralny, główny albo ostrzegawczy (czerwony). */
  tone?: 'neutral' | 'primary' | 'danger';
  run: () => void;
}

/** Tylko jeden wiersz naraz ma odsłonięte akcje (inny wiersz albo stuknięcie obok zamyka poprzedni). */
const CLOSE_EVENT = 'fitowa-swipe-close';

/**
 * Wiersz z akcjami odsłanianymi przesunięciem w lewo (jak w Poczcie na iPhonie). Działa na dotyk i rysik;
 * pionowe przewijanie listy zostaje bez zmian. Akcje są też zwykłymi przyciskami (dostępne z klawiatury,
 * gdy wiersz jest otwarty), a te same czynności są w oknie wizyty. Wygląd: styles/features.css.
 */
export function SwipeRow({ actions, children, label = 'Akcje wiersza', className = '', style }: { actions: SwipeAction[]; children: ReactNode; label?: string; className?: string; style?: CSSProperties }) {
  const front = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLDivElement>(null);
  const id = useRef(Math.random().toString(36).slice(2));
  const [x, setX] = useState(0);
  const [open, setOpen] = useState(false);
  const [drag, setDrag] = useState(false);
  const st = useRef({ sx: 0, sy: 0, base: 0, lock: '' as '' | 'x' | 'y', moved: false, w: 0 });

  const close = useCallback(() => {
    setOpen(false);
    setX(0);
  }, []);

  // inny wiersz się otworzył / stuknięcie poza wierszem → zamknij
  useEffect(() => {
    const onClose = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== id.current) close();
    };
    window.addEventListener(CLOSE_EVENT, onClose);
    return () => window.removeEventListener(CLOSE_EVENT, onClose);
  }, [close]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!(e.target instanceof Node) || !front.current?.parentElement?.contains(e.target)) close();
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open, close]);

  const onDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse') return;
    st.current = { sx: e.clientX, sy: e.clientY, base: open ? -(back.current?.offsetWidth ?? 0) : 0, lock: '', moved: false, w: back.current?.offsetWidth ?? 0 };
  };
  const onMove = (e: React.PointerEvent) => {
    const s = st.current;
    if (e.pointerType === 'mouse' || !s.w) return;
    const dx = e.clientX - s.sx;
    const dy = e.clientY - s.sy;
    if (!s.lock) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      s.lock = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
      if (s.lock === 'x') {
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        setDrag(true);
        window.dispatchEvent(new CustomEvent(CLOSE_EVENT, { detail: id.current }));
      }
    }
    if (s.lock !== 'x') return;
    s.moved = true;
    // z oporem poza zakresem (jak w iOS)
    const raw = s.base + dx;
    const v = raw > 0 ? raw * 0.2 : raw < -s.w ? -s.w + (raw + s.w) * 0.25 : raw;
    setX(v);
  };
  const onUp = () => {
    const s = st.current;
    setDrag(false);
    if (s.lock !== 'x') return;
    const shouldOpen = x < -s.w * 0.4;
    setOpen(shouldOpen);
    setX(shouldOpen ? -s.w : 0);
    if (shouldOpen) navigator.vibrate?.(8);
  };

  return (
    <li className={`swipe-item ${open ? 'is-open' : ''} ${drag ? 'is-drag' : ''} ${className}`} style={style}>
      <div className="swipe-actions" ref={back} role="group" aria-label={label} aria-hidden={!open}>
        {actions.map((a) => (
          <button
            key={a.label}
            type="button"
            className={`swipe-btn swipe-${a.tone ?? 'neutral'}`}
            tabIndex={open ? 0 : -1}
            onClick={() => {
              close();
              a.run();
            }}
          >
            {a.label}
          </button>
        ))}
      </div>
      <div
        className="swipe-front"
        ref={front}
        style={{ transform: x ? `translate3d(${x}px,0,0)` : undefined }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        // po przesunięciu stuknięcie nie otwiera wizyty
        onClickCapture={(e) => {
          if (st.current.moved) {
            e.stopPropagation();
            e.preventDefault();
            st.current.moved = false;
          } else if (open) {
            e.stopPropagation();
            e.preventDefault();
            close();
          }
        }}
      >
        {children}
      </div>
    </li>
  );
}
