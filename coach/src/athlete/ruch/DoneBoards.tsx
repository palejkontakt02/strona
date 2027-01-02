import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { SendMarkButton } from '../../components/SendMark';
import { Icon } from '../../components/ui';
import { sessionsOf } from '../../data/ops';
import { useStore } from '../../data/store';
import { newBadges } from '../../lib/badges';
import { todayISO } from '../../lib/dates';
import { muscleBoard, nextBoard, recordBoard, totalBoard } from '../../lib/doneBoards';
import { MUSCLE_LABEL } from '../../lib/progressMuscles';
import { whereIs } from '../../lib/queueView';
import type { DoneInfo } from '../WorkoutDone';
import '../../styles/budowa7-g.css';
import { BodyFigure } from './BodyFigure';
import { calm } from './motion';

interface Board {
  id: string;
  label: string;
  line: string;
  big?: string;
  word?: string;
  title: string;
  text?: string;
  figure?: ReactNode;
  dark?: boolean;
  center?: boolean;
  /** Kropka na kresce: rekord albo następny termin. */
  dot?: 'rec' | 'next';
}

const len = (v: string) => Math.max(2, v.replace(/[.,]/g, '').length + (/[.,]/.test(v) ? 0.5 : 0));

/**
 * 232: cztery plansze po zapisanym treningu, przez wszystkie biegnie jedna kreska. Pokazują się dopiero po zapisie;
 * da się je pominąć, a szczegóły, komentarz i grafika zostają na ekranie obok.
 */
export function DoneBoards({ info, onDone, onDetails }: { info: DoneInfo; onDone: () => void; onDetails: () => void }) {
  const { db, unsent, rejected } = useStore();
  const box = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const sessions = sessionsOf(db, info.clientId);
  const client = db.clients.find((c) => c.id === info.clientId);
  const badge = useMemo(() => newBadges(sessions, info.sessionId, todayISO(), client?.absences)[0], [sessions, info.sessionId, client?.absences]);
  const boards = useMemo(() => {
    const t = totalBoard({ ...info.stats, km: info.km, duration: info.duration, diff: info.diff, date: info.date });
    const rec = recordBoard(info.records);
    const m = info.session ? muscleBoard(info.session) : null;
    const nx = nextBoard(info.next, todayISO());
    const better = info.better?.items[0];
    const list: Board[] = [{ id: 'total', label: 'Razem', line: 'M20 330H276', big: t.big, title: t.unit, text: [t.text, badge ? `Nowa odznaka: ${badge.title}` : ''].filter(Boolean).join('. ') }];
    if (rec) list.push({ id: 'rec', label: 'Rekord', line: 'M0 330H20C80 330 80 100 138 100C196 100 196 330 256 330H276', big: rec.big, title: rec.title, text: rec.text, center: true, dot: 'rec' });
    else if (better) list.push({ id: 'better', label: 'Lepiej niż ostatnio', line: 'M0 330H276', title: better.name, word: better.text, text: info.better!.items.length > 1 ? `Poszło lepiej w ${info.better!.items.length} ćwiczeniach` : undefined });
    if (m) list.push({ id: 'muscles', label: 'Partie', line: 'M0 330H276', title: m.title, text: m.text, figure: <BodyFigure on={m.on} legs={m.legs} label={`Zaznaczone: ${m.on.map((x) => MUSCLE_LABEL[x]).join(', ')}`} /> });
    list.push(nx ? { id: 'next', label: 'Co dalej', line: 'M0 330H234', word: nx.word, big: nx.big || undefined, title: nx.title, dark: true, dot: 'next' } : { id: 'next', label: 'Co dalej', line: 'M0 330H256', title: 'Odpocznij', text: 'W planie nie ma jeszcze kolejnego treningu.', dark: true });
    return list;
  }, [info, badge]);
  const last = boards.length - 1;
  const wide = () => !!strip.current && strip.current.scrollWidth <= strip.current.clientWidth + 2;
  const go = (i: number) => {
    const el = strip.current;
    const n = Math.min(last, Math.max(0, i));
    if (!el) return;
    setAt(n);
    el.scrollTo({ left: n * el.clientWidth, behavior: calm() ? 'auto' : 'smooth' });
  };
  useEffect(() => {
    box.current?.focus({ preventScroll: true });
    const root = document.documentElement;
    const was = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => void (root.style.overflow = was);
  }, []);
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight') go(at + 1);
    else if (e.key === 'ArrowLeft') go(at - 1);
    // Escape z otwartego okna („Co znaczy znak”) zamyka tylko to okno
    else if (e.key === 'Escape' && !document.querySelector('.sheet')) onDetails();
    else return;
    e.preventDefault();
  };
  const where = whereIs(`sessions:${info.sessionId}`, unsent, rejected);
  return createPortal(
    <div ref={box} className="g7-full g7-bds" role="region" aria-label="Po treningu" tabIndex={-1} onKeyDown={keys}>
      <div className="g7-bds-top">
        <SendMarkButton where={where} compact />
        <span className="g7-bds-name">{info.name}</span>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onDetails}>
          Pomiń
        </button>
      </div>
      <div
        ref={strip}
        className="g7-bds-strip"
        style={{ '--count': boards.length } as CSSProperties}
        onScroll={(e) => {
          const el = e.currentTarget;
          const i = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
          if (i !== at && !wide()) setAt(Math.min(last, i));
        }}
      >
        {boards.map((b, i) => (
          <section key={b.id} className={`g7-bd ${b.dark ? 'is-dark' : ''} ${b.center ? 'is-center' : ''} ${i <= at ? 'is-on' : ''}`} style={{ '--i': i } as CSSProperties} aria-label={`${i + 1} z ${boards.length}: ${b.label}`}>
            <b className="g7-bd-label">{b.label}</b>
            {b.figure && <div className="g7-bd-fig">{b.figure}</div>}
            <div className="g7-bd-n">
              {b.word && <span className={b.big ? 'g7-bd-word' : 'g7-num g7-bd-wordbig'}>{b.word}</span>}
              {b.big && (
                <span className="g7-num" style={{ '--n': len(b.big) } as CSSProperties}>
                  {b.big}
                </span>
              )}
            </div>
            <div className="g7-bd-line" aria-hidden="true">
              <div>
                <svg viewBox="0 0 276 470" preserveAspectRatio="none">
                  <path d={b.line} />
                </svg>
                {b.dot && <i className={`is-${b.dot}`} />}
              </div>
            </div>
            <div className="g7-bd-u">
              <h2>{b.title}</h2>
              {b.text && <p>{b.text}</p>}
              {i === last && (
                <div className="g7-bd-acts">
                  <button type="button" className="btn btn-lg btn-block g7-bd-go" onClick={onDone}>
                    Gotowe
                  </button>
                  <button type="button" className="link small" onClick={onDetails}>
                    Szczegóły, komentarz i grafika
                  </button>
                </div>
              )}
            </div>
          </section>
        ))}
      </div>
      <div className="g7-bds-nav">
        <button type="button" className="icon-btn" aria-label="Poprzednia plansza" disabled={at === 0} onClick={() => go(at - 1)}>
          <Icon name="chevL" />
        </button>
        <span className="g7-bds-dots" aria-hidden="true">
          {boards.map((b, i) => (
            <i key={b.id} className={i === at ? 'is-on' : ''} />
          ))}
        </span>
        <span className="g7-sr" role="status">{`Plansza ${at + 1} z ${boards.length}: ${boards[at].label}`}</span>
        <button type="button" className="icon-btn" aria-label="Następna plansza" disabled={at === last} onClick={() => go(at + 1)}>
          <Icon name="chevR" />
        </button>
      </div>
    </div>,
    document.body,
  );
}
