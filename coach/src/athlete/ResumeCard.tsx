import { useStore } from '../data/store';
import { Icon } from '../components/ui';
import { fmtDay } from '../format';
import { todayISO } from '../lib/dates';
import { agoText, resumePoint } from '../lib/playerFocus';
import type { Run } from '../lib/run';
import '../styles/player-focus.css';

/**
 * Karta przerwanego treningu na ekranie Dziś: od którego ćwiczenia i której serii się wraca,
 * ile już zapisane, oraz trzy wyjścia: dokończ, zapisz to, co zrobione, zacznij od nowa.
 */
export function ResumeCard({ clientId, run, onResume, onSaveDone, onRestart, onDiscard }: { clientId: string; run: Run; onResume: () => void; /** Otwiera podsumowanie z zaliczonymi seriami. */ onSaveDone: () => void; /** Ten sam trening od pierwszej serii. */ onRestart?: () => void; onDiscard: () => void }) {
  const { ask } = useStore();
  const rp = resumePoint(run);
  const done = run.ex.reduce((a, e) => a + e.sets.filter((s) => s.done && !s.warmup).length, 0);
  const total = run.ex.reduce((a, e) => a + e.sets.filter((s) => !s.warmup).length, 0);
  const anyDone = run.ex.some((e) => e.sets.some((s) => s.done));
  let touched = run.startedAt;
  try {
    touched = Number(localStorage.getItem(`fitowa-run-touch:${clientId}`)) || run.startedAt;
  } catch {
    // bez zapamiętanego czasu
  }
  const started = `${run.date !== todayISO() ? `${fmtDay(run.date)}, ` : ''}${new Date(run.startedAt).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}`;
  return (
    <div className="resume">
      <p className="resume-meta">
        <span className="resume-state">przerwany {agoText(Date.now() - touched)}</span>
        {rp ? `${rp.exDone} z ${rp.exTotal} ćwiczeń` : 'wszystkie serie zrobione'} · rozpoczęty {started}
      </p>
      {rp ? (
        <div className="resume-point">
          <span className="resume-k">wracasz do</span>
          <b className="resume-name">{rp.name}</b>
          <span className="resume-set">
            ćwiczenie {rp.exNo}
            {rp.setNo != null ? ` · seria ${rp.setNo} z ${rp.setTotal}` : ' · rozgrzewka'}
            {rp.target ? ` · ${rp.target}` : ''}
          </span>
        </div>
      ) : (
        <div className="resume-point">
          <span className="resume-k">zostało</span>
          <b className="resume-name">Podsumowanie i zapis</b>
        </div>
      )}
      <div className="resume-actions">
        <button type="button" className="btn btn-primary btn-lg btn-block" onClick={rp ? onResume : onSaveDone}>
          <Icon name="play" /> {rp ? `Dokończ od ćwiczenia ${rp.exNo}` : 'Zapisz trening'}
        </button>
        <div className="resume-row">
          {rp && anyDone && (
            <button type="button" className="btn btn-secondary" onClick={onSaveDone}>
              Zapisz zrobione
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost"
            onClick={async () => {
              if (onRestart) {
                if (!anyDone || (await ask('Zacząć ten trening od nowa? Zaliczone serie i nagrania z tej próby nie zostaną zapisane.', { confirm: 'Zacznij od nowa' }))) onRestart();
              } else if (await ask('Porzucić rozpoczęty trening? Wpisane serie nie zostaną zapisane.', { confirm: 'Porzuć' })) onDiscard();
            }}
          >
            {onRestart ? 'Zacznij od nowa' : 'Porzuć'}
          </button>
          {onRestart && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={async () => {
                if (await ask('Porzucić rozpoczęty trening? Wpisane serie nie zostaną zapisane.', { confirm: 'Porzuć' })) onDiscard();
              }}
            >
              Porzuć
            </button>
          )}
        </div>
      </div>
      <p className="muted small resume-foot">
        Zapisane serie: {done} z {total}. Nic nie przepadło.
      </p>
    </div>
  );
}
