import { useMemo, useState } from 'react';
import { Sheet } from './Sheet';
import { platesText } from '../lib/strength';
import { warmupSteps } from '../lib/warmup';

const fmt = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',');

/**
 * Kalkulator rozgrzewki (odtwarzacz treningu): serie rozgrzewkowe do ciężaru pierwszej serii roboczej, z talerzami
 * na stronę. Odhaczanie tylko w widoku (stan lokalny): nic nie trafia do zapisu treningu.
 */
export function WarmupSheet({ kg, title, onClose }: { kg: number; title?: string; onClose: () => void }) {
  const steps = useMemo(() => warmupSteps(kg), [kg]);
  const [done, setDone] = useState<Set<number>>(() => new Set());
  const toggle = (i: number) =>
    setDone((d) => {
      const n = new Set(d);
      if (n.has(i)) n.delete(i);
      else n.add(i);
      return n;
    });
  return (
    <Sheet label="Rozgrzewka" onClose={onClose}>
      <div className="warmcalc">
        <h2>
          Rozgrzewka{title ? <span className="muted small"> · {title}</span> : null}
        </h2>
        <p className="muted small">Do pierwszej serii roboczej: {fmt(kg)} kg. Gryf 20 kg. Te serie nie liczą się do zapisu treningu.</p>
        <ul className="warmcalc-list">
          {steps.map((s, i) => (
            <li key={s.kg}>
              <label className={`warmcalc-row ${done.has(i) ? 'is-done' : ''}`}>
                <input type="checkbox" checked={done.has(i)} onChange={() => toggle(i)} aria-label={`Seria rozgrzewki ${i + 1}: ${fmt(s.kg)} kg × ${s.reps}`} />
                <span className="warmcalc-main">
                  <b className="warmcalc-kg">
                    {fmt(s.kg)} kg × {s.reps}
                  </b>
                  <span className="muted small">{s.pct ? `${Math.round(s.pct * 100)}% · ${platesText(s.perSide)}` : 'pusty gryf'}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        <button type="button" className="btn btn-primary btn-block" onClick={onClose}>
          Zacznij serie robocze
        </button>
      </div>
    </Sheet>
  );
}
