import { useRef, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../components/ui';
import { useDialog } from '../../components/useDialog';
import type { RecordStory } from '../../lib/recordStory';
import '../../styles/budowa7-g.css';
import { clock, useTick } from './motion';

const kg = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',');
const day = (iso?: string) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' }) : 'wcześniej dziś');

/** 227: rekord jak stempel. Stary wynik schodzi na stos, nowa liczba się wbija. Przerwa liczy się pod spodem. */
export function RecordStamp({ name, story, restEnd, onClose }: { name: string; story: RecordStory; restEnd?: number; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useDialog(ref, onClose, '.g7-rec-go');
  useTick(500, !!restEnd);
  const left = restEnd ? Math.max(0, Math.round((restEnd - Date.now()) / 1000)) : 0;
  const big = kg(story.value);
  const today = new Date().toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' });
  const e1 = story.kind === 'e1';
  return createPortal(
    <div ref={ref} className="g7-full g7-rec" role="dialog" aria-modal="true" aria-label={`Nowy rekord: ${name}, ${kg(story.load)} kg × ${story.reps}`} tabIndex={-1}>
      <div className="g7-rec-top">
        <span>{today.charAt(0).toLocaleUpperCase('pl') + today.slice(1)}</span>
        <button type="button" className="icon-btn" aria-label="Zamknij" onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      <div className="g7-rec-head">
        <h2>{name}</h2>
        <p>{e1 ? 'Twoje najlepsze szacowane maksimum' : 'Twój najlepszy wynik'}</p>
      </div>
      <div className="g7-rec-body">
        <b className="g7-num g7-rec-new" style={{ '--n': Math.max(2, big.replace(',', '').length + (big.includes(',') ? 0.5 : 0)) } as CSSProperties}>
          {big}
        </b>
        <svg className="g7-rec-line" viewBox="0 0 270 10" preserveAspectRatio="none" aria-hidden="true">
          <path pathLength="1" d="M3 6C70 3 190 3 267 5" />
        </svg>
        <div className="g7-rec-unit">
          <b>{e1 ? `kg, z serii ${kg(story.load)} kg × ${story.reps}` : `kg × ${story.reps}`}</b>
          {story.gain != null && story.gain > 0 && <span>+{kg(story.gain)} kg</span>}
        </div>
        {story.past.length > 0 && (
          <ol className="g7-rec-old" aria-label="Poprzednie najlepsze wyniki">
            {story.past.map((p, i) => (
              <li key={i} className={i ? '' : 'is-beat'}>
                <span className="g7-num">
                  {kg(p.value)}
                  {i === 0 && <i aria-hidden="true" />}
                </span>
                <span>{day(p.date)}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
      <div className="g7-rec-foot">
        {left > 0 && <p className="muted small">Przerwa już biegnie, zostało {clock(left)}</p>}
        <button type="button" className="btn btn-primary btn-lg btn-block g7-rec-go" onClick={onClose}>
          Dalej
        </button>
      </div>
    </div>,
    document.body,
  );
}
