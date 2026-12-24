import { Icon } from './ui';
import { fmtDay } from '../format';
import type { ReturnPlan, StageView } from '../lib/returnToPlay';
import '../styles/rozgrzewki-powrot.css';

/** Pasek etapów planu powrotu (trener i podopieczny): zrobione, bieżący, kolejne. */
export function ReturnSteps({ plan }: { plan: ReturnPlan }) {
  return (
    <ol className="rtp-steps" aria-label="Etapy powrotu">
      {plan.stages.map((s, i) => {
        const state = plan.doneAt || i < plan.stage ? 'done' : i === plan.stage ? 'cur' : 'next';
        return (
          <li key={s.id} className={`rtp-step is-${state}`} aria-current={state === 'cur' ? 'step' : undefined}>
            <span className="rtp-dot" aria-hidden="true">
              {state === 'done' ? <Icon name="check" size={12} /> : i + 1}
            </span>
            <span className="rtp-step-name">{s.name}</span>
            {state === 'done' && s.from && s.to && <span className="rtp-step-date">{fmtDay(s.from)} – {fmtDay(s.to)}</span>}
          </li>
        );
      })}
    </ol>
  );
}

/** Kryteria przejścia bieżącego etapu: odhaczenie (trener: przycisk) i podgląd z danych. */
export function ReturnCriteria({ view, onToggle }: { view: StageView; onToggle?: (id: string) => void }) {
  return (
    <ul className="rtp-crit">
      {view.rows.map(({ c, auto, met }) => {
        const box = (
          <span className={`rtp-check ${met ? 'on' : ''}`} aria-hidden="true">
            {met && <Icon name="check" size={14} />}
          </span>
        );
        return (
          <li key={c.id} className={`rtp-crit-row ${met ? 'is-met' : ''}`}>
            {onToggle ? (
              <button type="button" className="rtp-crit-btn" aria-pressed={!!c.done} title={c.auto ? 'Odhacz ręcznie (np. sprawdzone na wizycie)' : 'Odhacz'} onClick={() => onToggle(c.id)}>
                {box}
              </button>
            ) : (
              box
            )}
            <div className="grow">
              <span className="rtp-crit-text">{c.text}</span>
              {auto && (
                <span className={`rtp-auto is-${auto.state}`}>
                  {auto.state === 'ok' ? 'Z danych: spełnione' : auto.state === 'no' ? 'Z danych: jeszcze nie' : 'Z danych: brak wpisów'} · {auto.text}
                </span>
              )}
              {c.done && c.auto && auto?.state !== 'ok' && <span className="rtp-auto is-ok">Odhaczone przez trenera</span>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
