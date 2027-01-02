/**
 * 236. Osoba na liście podopiecznych: krótkie przesunięcie w lewo odsłania trzy czynności, długie od razu otwiera
 * rozmowę. Działa na dotyk i rysik; te same czynności są pod przyciskiem „…” (ClientActionsSheet) i z klawiatury.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { genitive } from '../lib/farewell';
import { fromEdge, gestureAxis, rowX, stopFor } from '../lib/personSwipe';
import { Avatar, Icon } from './ui';
import '../styles/osoba-gest.css';

const CLOSE_EVENT = 'fitowa-swipe-close';
const ACTS_W = 198;

export function PersonSwipe({ name, off, onWrite, onTrain, onNote, onMore, children }: { name: string; /** Bez gestu i przycisku (zaznaczanie kilku osób, współpracownik). */ off?: boolean; onWrite: () => void; onTrain: () => void; onNote: () => void; onMore: () => void; children: ReactNode }) {
  const box = useRef<HTMLLIElement>(null);
  const id = useRef(Math.random().toString(36).slice(2));
  const st = useRef({ sx: 0, sy: 0, base: 0, axis: 'y' as '' | 'x' | 'y', moved: false, w: 0 });
  const [x, setX] = useState(0);
  const [open, setOpen] = useState(false);
  const [drag, setDrag] = useState(false);
  const first = name.split(' ')[0];
  const to = genitive(first);

  const close = useCallback(() => {
    setOpen(false);
    setX(0);
  }, []);
  useEffect(() => {
    if (off) close();
  }, [off, close]);
  useEffect(() => {
    const other = (e: Event) => (e as CustomEvent<string>).detail !== id.current && close();
    window.addEventListener(CLOSE_EVENT, other);
    return () => window.removeEventListener(CLOSE_EVENT, other);
  }, [close]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !(e.target instanceof Node && box.current?.contains(e.target)) && close();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open, close]);

  if (off) return <li>{children}</li>;

  const armed = drag && stopFor(x, st.current.w, ACTS_W) === 'write';
  const down = (e: React.PointerEvent) => {
    const s = st.current;
    s.moved = false;
    s.axis = e.pointerType === 'mouse' || fromEdge(e.clientX, window.innerWidth) ? 'y' : '';
    s.sx = e.clientX;
    s.sy = e.clientY;
    s.base = open ? -ACTS_W : 0;
    s.w = box.current?.offsetWidth ?? 0;
  };
  const move = (e: React.PointerEvent) => {
    const s = st.current;
    if (s.axis === 'y' || !s.w) return;
    const dx = e.clientX - s.sx;
    if (!s.axis) {
      s.axis = gestureAxis(dx, e.clientY - s.sy);
      if (s.axis !== 'x') return;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      s.moved = true;
      setDrag(true);
      window.dispatchEvent(new CustomEvent(CLOSE_EVENT, { detail: id.current }));
    }
    const next = rowX(s.base + dx, s.w);
    if (stopFor(next, s.w, ACTS_W) === 'write' && !armed) navigator.vibrate?.(8);
    setX(next);
  };
  const end = (cancelled: boolean) => {
    const s = st.current;
    if (s.axis !== 'x') return;
    s.axis = 'y';
    setDrag(false);
    const stop = cancelled ? 'closed' : stopFor(x, s.w, ACTS_W);
    setOpen(stop === 'open');
    setX(stop === 'open' ? -ACTS_W : 0);
    if (stop === 'write') onWrite();
  };
  const act = (fn: () => void) => () => {
    close();
    fn();
  };
  const button = (icon: string, text: string, run: () => void, main = false) => (
    <button type="button" className={main ? 'is-main' : ''} tabIndex={open ? 0 : -1} onClick={act(run)}>
      <i aria-hidden="true">
        <Icon name={icon} size={18} />
      </i>
      {text}
    </button>
  );

  return (
    <li ref={box} className={`ps ${open ? 'is-open' : ''} ${drag ? 'is-drag' : ''} ${armed ? 'is-armed' : ''}`}>
      <div className="ps-acts" role="group" aria-label={`Czynności: ${name}`} aria-hidden={!open}>
        {button('chat', 'Napisz', onWrite, true)}
        {button('play', 'Trening', onTrain)}
        {button('edit', 'Notatka', onNote)}
      </div>
      <div className="ps-take" aria-hidden="true">
        <Icon name="chat" size={20} />
        <span>
          <b>Puść, żeby napisać</b>
          <small>{to ? `do ${to}` : name}</small>
        </span>
      </div>
      <div
        className="ps-front"
        style={x ? { transform: `translate3d(${x}px,0,0)` } : undefined}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={() => end(false)}
        onPointerCancel={() => end(true)}
        onClickCapture={(e) => {
          // po przesunięciu stuknięcie nie otwiera karty; przy odsłoniętych czynnościach tylko zamyka
          if (!st.current.moved && !open) return;
          e.stopPropagation();
          e.preventDefault();
          if (!st.current.moved) close();
          st.current.moved = false;
        }}
      >
        {children}
        <button type="button" className="ps-more" aria-label={`Szybkie akcje: ${name}`} aria-haspopup="dialog" onClick={onMore}>
          <Icon name="more" size={18} />
        </button>
      </div>
      <div className="ps-pin" aria-hidden="true">
        <Avatar name={name} size={34} />
        <b>{first}</b>
      </div>
    </li>
  );
}
