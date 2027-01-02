import type { ReactNode } from 'react';
import { Icon } from '../../components/ui';
import '../../styles/budowa7-g.css';

export interface StackRow {
  n: string;
  text: string;
  /** „może być rekord”. */
  hope?: boolean;
}

const Row = ({ r, done, fresh }: { r: StackRow; done?: boolean; fresh?: boolean }) => (
  <li className={`${done ? 'is-done' : ''} ${fresh ? 'is-fresh' : ''}`}>
    <b>{r.n}</b>
    <span className="g7-num">{r.text}</span>
    {done ? (
      <Icon name="check" size={18} />
    ) : r.hope ? (
      <span className="g7-hope">
        <Icon name="trophy" size={16} /> może być rekord
      </span>
    ) : null}
  </li>
);

/**
 * 225: na środku jedna seria. Zrobione są cienkimi wierszami u góry, następne szare pod spodem. `leaving`: seria właśnie
 * zaliczona (zapis już jest), jej karta wypełnia się i odjeżdża do wiersza; to sama nakładka.
 */
export function SetStack({ done, next, leaving, children }: { done: StackRow[]; next: StackRow[]; leaving?: { title: string; text: string }; children: ReactNode }) {
  return (
    <div className={`g7-stack ${leaving ? 'is-leaving' : ''}`}>
      {done.length > 0 && (
        <ol className="g7-rows" aria-label="Zrobione serie">
          {done.map((r, i) => (
            <Row key={i} r={r} done fresh={!!leaving && i === done.length - 1} />
          ))}
        </ol>
      )}
      <div className="g7-stage">
        {children}
        {leaving && (
          <div className="g7-leave" aria-hidden="true">
            <span className="g7-leave-fill" />
            <b>{leaving.title}</b>
            <span className="g7-num">{leaving.text}</span>
            <svg viewBox="0 0 24 24">
              <path pathLength="1" d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          </div>
        )}
      </div>
      {next.length > 0 && (
        <ol className="g7-rows is-next" aria-label="Następne serie">
          {next.map((r, i) => (
            <Row key={i} r={r} />
          ))}
        </ol>
      )}
    </div>
  );
}
