import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react';

const INSIDE = 'a, button, video, audio, input, textarea';

/** Przytrzymanie (0,45 s) palcem albo myszką. Krótkie dotknięcie i przewijanie działają jak zwykle. */
export function useLongPress(onHold: (() => void) | undefined, opts: { self?: boolean } = {}) {
  const timer = useRef(0);
  const start = useRef<[number, number] | null>(null);
  const held = useRef(false);
  const stop = () => {
    window.clearTimeout(timer.current);
    start.current = null;
  };
  useEffect(() => stop, []);
  if (!onHold) return {};
  return {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      held.current = false;
      if (e.button !== 0) return;
      if (!opts.self && (e.target as Element).closest(INSIDE)) return;
      start.current = [e.clientX, e.clientY];
      timer.current = window.setTimeout(() => {
        held.current = true;
        start.current = null;
        onHold();
      }, 450);
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const s = start.current;
      if (s && Math.hypot(e.clientX - s[0], e.clientY - s[1]) > 10) stop();
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    onPointerLeave: stop,
    // puszczenie palca po przytrzymaniu nie jest zwykłym stuknięciem
    onClickCapture: (e: MouseEvent<HTMLElement>) => {
      if (!held.current) return;
      held.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
    onContextMenu: (e: MouseEvent<HTMLElement>) => {
      if (held.current || start.current) e.preventDefault();
    },
  };
}
