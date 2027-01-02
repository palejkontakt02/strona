import { useEffect, useRef, useState } from 'react';
import { weekStart } from '../lib/dates';
import { RING_LEN, ringLabel, ringSegments, ringText, seenDone } from '../lib/weekRing';
import type { StripDay } from '../lib/athleteToday';
import { fmtLong } from '../format';
import { useOwnApp } from './ownApp';
import '../styles/tydzien-pierscien.css';

const KEY = 'fitowa-week-ring:';
const read = (id: string, monday: string) => {
  try {
    return seenDone(localStorage.getItem(KEY + id), monday);
  } catch {
    return null;
  }
};

/**
 * 224. Pierścień tygodnia. Odcinek z nowego treningu dorysowuje się raz, gdy pierścień jest na ekranie;
 * potem telefon pamięta, że był już pokazany.
 */
export function WeekRing({ clientId, today, goal, done, strip, next }: { clientId: string; today: string; goal: number; done: number; strip: StripDay[]; /** Następny trening (pokazany po zamknięciu tygodnia). */ next?: { date: string; name: string } | null }) {
  const own = useOwnApp();
  const monday = weekStart(today);
  const box = useRef<HTMLDivElement>(null);
  const [from, setFrom] = useState<number | null>(() => (own ? read(clientId, monday) : null));
  const [play, setPlay] = useState(false);
  const fresh = from != null && from < done;
  useEffect(() => {
    if (!own) return;
    const save = () => {
      try {
        localStorage.setItem(KEY + clientId, `${monday}|${done}`);
      } catch {
        // bez pamięci telefonu: pierścień od razu w stanie końcowym
      }
    };
    if (!fresh || !box.current || typeof IntersectionObserver === 'undefined') {
      if (from !== done) setFrom(done);
      save();
      return;
    }
    const io = new IntersectionObserver(
      (es) => {
        if (!es.some((e) => e.isIntersecting)) return;
        io.disconnect();
        setPlay(true);
        save();
      },
      { threshold: 0.6 },
    );
    io.observe(box.current);
    return () => io.disconnect();
  }, [own, fresh, from, done, clientId, monday]);

  const closed = done >= goal;
  // do chwili, gdy pierścień wejdzie na ekran, czeka w stanie sprzed treningu
  const wait = fresh && !play;
  const segs = ringSegments(goal, wait ? (from ?? 0) : done);
  const first = fresh ? Math.min(from ?? 0, goal) : goal;
  const shown = wait ? (from ?? 0) : done;
  return (
    <div className={`tr224 ${play ? 'is-play' : ''} ${closed && !wait ? 'is-closed' : ''}`} ref={box}>
      <div className="tr224-ring" role="img" aria-label={ringLabel(goal, done)}>
        <svg viewBox="0 0 260 260" aria-hidden="true">
          <circle className="tr224-track" cx="130" cy="130" r="108" />
          {segs.map((s, i) => {
            const p = { cx: 130, cy: 130, r: 108, pathLength: RING_LEN, strokeDasharray: `${s.dash} ${RING_LEN - s.dash}`, transform: `rotate(${s.rotate} 130 130)` };
            return (
              <g key={i}>
                {(!s.done || (play && i >= first)) && <circle className="tr224-miss" {...p} />}
                {s.done && <circle className={`tr224-arc ${play && i >= first ? 'is-new' : ''}`} style={{ ['--dash' as string]: s.dash, ['--d' as string]: i - first }} {...p} />}
              </g>
            );
          })}
          {closed && !wait && <circle className="tr224-full" cx="130" cy="130" r="108" />}
        </svg>
        <div className="tr224-mid" aria-hidden="true">
          <span className="tr224-num">
            <span className="tr224-roll" key={play ? 'p' : 's'}>
              <span>
                {play && <i>{from}</i>}
                <i>{shown}</i>
              </span>
            </span>
            <small>z {goal}</small>
          </span>
          <span className="tr224-sub">{ringText(goal, shown)}</span>
        </div>
      </div>
      <ol className="tr224-days">
        {strip.map((d) => (
          <li key={d.date} className={`${d.state} ${d.today ? 'is-today' : ''}`} aria-label={`${fmtLong(d.date)}: ${d.state === 'done' ? 'trening zrobiony' : d.state === 'planned' ? 'zaplanowany' : 'odpoczynek'}${d.today ? ' (dziś)' : ''}`}>
            <span aria-hidden="true">{d.label}</span>
          </li>
        ))}
      </ol>
      {closed && !wait && next && (
        <p className="tr224-next">
          <i aria-hidden="true" />
          <span>
            <b className="first-cap">{fmtLong(next.date)}</b>
            <span>następny trening: {next.name}</span>
          </span>
        </p>
      )}
    </div>
  );
}
