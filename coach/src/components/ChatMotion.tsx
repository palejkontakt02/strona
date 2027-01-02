/** 244. Rozmowa, w której widać, co się dzieje: stan pod wiadomością, reakcja na dymku, menu po przytrzymaniu. */
import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../data/store';
import { REACTS, reactOf, STATE_TEXT, type MsgState } from '../lib/chatState';
import { editLeft } from '../lib/chatOps';
import type { ChatMsg } from '../lib/comms';
import { EDIT_LEFT_TEXT, Ring, useNow, type MenuItem } from './ChatLater';
import { useDialog } from './useDialog';
import { Icon } from './ui';
import '../styles/rozmowa-ruch.css';

const reduced = () => typeof matchMedia !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Nowa wiadomość płynie z pola na swoje miejsce. Zapis już trwa, ruch niczego nie wstrzymuje. */
export function flyFrom(log: HTMLElement | null, id: string, field: DOMRect | null) {
  const el = [...(log?.querySelectorAll<HTMLElement>('[data-msg]') ?? [])].find((x) => x.dataset.msg === id)?.querySelector<HTMLElement>('.chat-bubble');
  if (!el || !field || reduced() || !el.animate) return;
  const b = el.getBoundingClientRect();
  el.animate(
    [
      { transform: `translate(${Math.min(0, field.left - b.left)}px, ${field.top - b.top}px)`, opacity: 0.35 },
      { opacity: 1, offset: 0.35 },
      { transform: 'none', opacity: 1 },
    ],
    { duration: 420, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
  );
}

export function MsgStateLine({ state }: { state: MsgState }) {
  const { toast } = useStore();
  return (
    <p className={`msg-state is-${state}`} role="status">
      <span key={state}>
        {state === 'sent' && <Icon name="check" size={13} />}
        {state === 'waiting' && <Icon name="timer" size={13} />}
        {state === 'failed' && <Icon name="alert" size={13} />}
        {state === 'failed' ? (
          <button type="button" className="link" onClick={() => toast('Otwórz „Niewysłane” u góry ekranu głównego i ponów.')}>
            {STATE_TEXT[state]}
          </button>
        ) : (
          STATE_TEXT[state]
        )}
      </span>
    </p>
  );
}

/** Reakcja przypięta do dymku. */
export function ReactBadge({ value, label, onClick }: { value: string; label: string; onClick?: (e: React.MouseEvent) => void }) {
  const r = reactOf(value);
  const ic = <Icon name={r.icon} size={14} />;
  return onClick ? (
    <button type="button" className="msg-react" aria-label={`${label}: ${r.name}. Zmień`} onClick={onClick} key={value}>
      {ic}
    </button>
  ) : (
    <span className="msg-react" role="img" aria-label={`${label}: ${r.name}`} key={value}>
      {ic}
    </span>
  );
}

/** Przytrzymana wiadomość zostaje na swoim miejscu, reszta ciemnieje; nad nią reakcje, pod nią czynności. */
export function MsgHold({ m, mine, anchor, items, onReact, onClose }: { m: ChatMsg; mine: boolean; anchor: DOMRect | null; items: MenuItem[]; onReact?: (v: string) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const bub = useRef<HTMLDivElement>(null);
  useDialog(box, onClose);
  const left = editLeft(m, useNow(10_000));
  const [top, setTop] = useState<number | null>(null);
  const n = items.length;
  useLayoutEffect(() => {
    const b = box.current;
    if (!b || !bub.current) return;
    const want = (anchor?.top ?? innerHeight / 3) - bub.current.offsetTop;
    setTop(Math.max(12, Math.min(want, innerHeight - b.scrollHeight - 16)));
  }, [anchor, n]);
  const side = anchor ? (mine ? { right: Math.max(12, document.documentElement.clientWidth - anchor.right) } : { left: Math.max(12, anchor.left) }) : { left: 16 };
  return createPortal(
    <div className="mh" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className={`mh-box ${mine ? 'me' : ''}`} role="dialog" aria-modal="true" aria-label="Wiadomość" tabIndex={-1} style={{ ...side, top: top ?? 12, visibility: top == null ? 'hidden' : undefined }}>
        {onReact && (
          <div className="mh-pill" role="group" aria-label="Reakcja na wiadomość">
            {REACTS.map((r) => (
              <button key={r.value} type="button" aria-label={`Reakcja: ${r.name}`} aria-pressed={m.react === r.value} className={m.react === r.value ? 'on' : ''} onClick={() => (onReact(r.value), onClose())}>
                <Icon name={r.icon} size={20} />
              </button>
            ))}
          </div>
        )}
        <div className={`chat-row ${mine ? 'me' : 'them'}`} ref={bub}>
          <div className="chat-bubble mh-bub" style={anchor ? { minWidth: Math.min(anchor.width, 336), minHeight: Math.min(anchor.height, 160) } : undefined}>
            <p className="pre">{m.text.length > 220 ? `${m.text.slice(0, 219)}…` : m.text}</p>
          </div>
        </div>
        <ul className="mh-menu">
          {items
            .filter((x) => x.ring == null || left > 0)
            .map((x) => (
              <li key={x.key}>
                <button type="button" className={`msgm-row${x.ring != null ? ' is-edit' : ''}${x.danger ? ' danger' : ''}`} onClick={x.run}>
                  <span>
                    {x.label}
                    {(x.ring != null || x.hint) && <small>{x.ring != null ? EDIT_LEFT_TEXT(left) : x.hint}</small>}
                  </span>
                  {x.ring != null ? <Ring left={left} /> : <Icon name={x.icon ?? 'chevR'} size={18} />}
                </button>
              </li>
            ))}
        </ul>
      </div>
    </div>,
    document.body,
  );
}
