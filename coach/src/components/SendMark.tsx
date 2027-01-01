import { useState } from 'react';
import type { Where } from '../lib/queueView';
import { Sheet } from './Sheet';
import '../styles/kolejka.css';

/** Jeden kształt, trzy stany: puste kółko, kropka (jest w telefonie), kropka w domkniętym kółku (jest u trenera). */
export function SendMark({ where, size = 20 }: { where: Where; size?: number }) {
  return (
    <svg className={`sm-mark is-${where}`} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <circle className="sm-base" cx="12" cy="12" r="10" />
      <circle className="sm-ring" cx="12" cy="12" r="10" pathLength={1} />
      <circle className="sm-dot" cx="12" cy="12" r="4.6" />
    </svg>
  );
}

const ROWS: [Where, string, string][] = [
  ['empty', 'Jeszcze nie zapisane', 'puste kółko'],
  ['phone', 'Zapisane w telefonie', 'kropka, nic nie zginie'],
  ['sent', 'Wysłane do trenera', 'kropka w zamkniętym kółku'],
];

/** Znak z wyjaśnieniem: stuknięcie otwiera „Co znaczy znak”. */
export function SendMarkButton({ where, title, sub, compact }: { where: Where; title?: string; sub?: string; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const word = ROWS.find((r) => r[0] === where)![1];
  return (
    <>
      <button type="button" className={compact ? 'sm-btn' : 'sm-card'} aria-label={compact ? `${word}. Co znaczy znak` : undefined} title="Co znaczy znak" onClick={() => setOpen(true)}>
        <SendMark where={where} size={compact ? 22 : 36} />
        {!compact && (
          <span aria-live="polite">
            <b>{title ?? word}</b>
            {sub && <small>{sub}</small>}
          </span>
        )}
      </button>
      {open && (
        <Sheet label="Co znaczy znak" onClose={() => setOpen(false)}>
          <div className="sm-help">
            <h2>Co znaczy znak</h2>
            <ul>
              {ROWS.map(([w, t, d]) => (
                <li key={w}>
                  <SendMark where={w} size={72} />
                  <span>
                    <b>{t}</b>
                    <small>{d}</small>
                  </span>
                </li>
              ))}
            </ul>
            <p className="muted small">Serie trafiają do trenera razem, gdy zakończysz trening.</p>
            <button type="button" className="btn btn-primary btn-lg" onClick={() => setOpen(false)}>
              Rozumiem
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}
