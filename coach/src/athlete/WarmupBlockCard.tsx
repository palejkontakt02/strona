import { useState } from 'react';
import { Icon } from '../components/ui';
import { toggleWarm, type RunWarm } from '../lib/warmupLibrary';
import '../styles/rozgrzewki-powrot.css';

/**
 * Rozgrzewka z planu w odtwarzaczu: lekki blok na początku treningu z listą do odhaczenia.
 * Nie są to serie — nie liczą się do tonażu, serii roboczych ani rekordów. Po odhaczeniu wszystkiego zwija się do jednej linii.
 */
export function WarmupBlockCard({ warm, onChange }: { warm: RunWarm; onChange: (w: RunWarm) => void }) {
  const done = warm.items.filter((x) => x.done).length;
  const all = done === warm.items.length;
  const [open, setOpen] = useState(!all);
  // odhaczenie ostatniej pozycji zwija blok do jednej linii (wcześniej zwijał się dopiero po ponownym otwarciu treningu)
  const change = (w: RunWarm) => {
    onChange(w);
    if (w.items.every((x) => x.done)) setOpen(false);
  };
  if (all && !open)
    return (
      <button type="button" className="wub wub-done" onClick={() => setOpen(true)} aria-expanded={false}>
        <span className="wub-tick" aria-hidden="true">
          <Icon name="check" size={16} />
        </span>
        <span className="grow">
          Rozgrzewka zrobiona <span className="muted">· {warm.name}</span>
        </span>
        <span className="link small">Pokaż</span>
      </button>
    );
  return (
    <section className="wub" aria-label={`Rozgrzewka: ${warm.name}`}>
      <div className="wub-head">
        <div className="grow">
          <span className="eyebrow">Rozgrzewka</span>
          <h3>
            {warm.name}
            {warm.min ? <span className="muted wub-min"> · ok. {warm.min} min</span> : null}
          </h3>
        </div>
        <span className="wub-count" aria-label={`Zrobione ${done} z ${warm.items.length}`}>
          {done}/{warm.items.length}
        </span>
      </div>
      <ul className="wub-list">
        {warm.items.map((x, i) => (
          <li key={i}>
            <button type="button" className={`wub-item ${x.done ? 'on' : ''}`} aria-pressed={x.done} onClick={() => change(toggleWarm(warm, i))}>
              <span className="wub-check" aria-hidden="true">
                {x.done && <Icon name="check" size={14} />}
              </span>
              <span className="wub-name">{x.name}</span>
              {x.dose && <span className="wub-dose">{x.dose}</span>}
            </button>
          </li>
        ))}
      </ul>
      <div className="between wub-foot">
        <button type="button" className="link small" onClick={() => change(toggleWarm(warm, -1))}>
          {all ? 'Odznacz wszystko' : 'Odhacz wszystko'}
        </button>
        {all && (
          <button type="button" className="link small muted" onClick={() => setOpen(false)}>
            Zwiń
          </button>
        )}
      </div>
    </section>
  );
}
