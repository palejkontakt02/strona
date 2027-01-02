import type { CSSProperties } from 'react';
import { odoColumns } from '../../lib/odometer';

/** 223: nakładka na pole ciężaru, cyfry przewijają się na nową wartość. Pole pod spodem ma już nową liczbę. */
export function Odo({ from, to, style }: { from: string; to: string; style?: CSSProperties }) {
  const o = odoColumns(from, to);
  if (!o) return null;
  return (
    <span className="g7-odo" aria-hidden="true" style={style}>
      {o.columns.map((c, i) => (
        <span key={i} className="g7-odo-col">
          {/* szerokość kolumny = znak, który zostanie */}
          <span className="g7-odo-size">{c.strip[c.to].trim()}</span>
          <span className="g7-odo-tape" style={{ '--from': -c.from, '--to': -c.to } as CSSProperties}>
            {c.strip.map((d, j) => (
              <span key={j}>{d}</span>
            ))}
          </span>
        </span>
      ))}
    </span>
  );
}
