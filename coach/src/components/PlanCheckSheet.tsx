import { useState } from 'react';
import type { Plan } from '../domain';
import { checkLabel, checkPlan, planCheckOn, setPlanCheckOn } from '../lib/planCheck';
import { MUSCLES } from '../lib/progressMuscles';
import { Icon } from './ui';
import { Sheet } from './Sheet';
import { useStore } from '../data/store';
import { limitHits } from '../lib/healthLimits';

const fmt = (v: number) => String(Math.round(v * 10) / 10).replace('.', ',');

/**
 * „Sprawdź przed wysłaniem”: serie robocze na partię w tygodniu (paski) i lista uwag.
 * Nie blokuje: „Popraw” wraca do edycji, „Zapisz mimo to” zapisuje. Bez `onSave` — tylko podgląd.
 */
export function PlanCheckSheet({ plan, prev, onFix, onSave }: { plan: Plan; prev?: Plan | null; onFix: () => void; onSave?: () => void }) {
  const { db } = useStore();
  const r = checkPlan(plan, prev);
  // ograniczenia zdrowotne (199) na górze listy uwag
  const hits = limitHits(plan, db.trainer_notes.find((n) => n.clientId === plan.clientId)).map((h) => ({ kind: 'limit', text: `${h.limit.text}: w planie jest ${h.name} (${h.weeks.join(', ')}).` }));
  const issues = [...hits, ...r.issues];
  const weeks = r.weeks.filter((w) => w.total > 0);
  const [wi, setWi] = useState(() => Math.max(0, weeks.findIndex((w) => !w.lighter)));
  const w = weeks[wi] ?? weeks[0];
  const top = Math.max(12, ...MUSCLES.map((m) => w?.sets[m] ?? 0));
  return (
    <Sheet label="Sprawdź przed wysłaniem" onClose={onFix}>
      <div className="pc">
        <div className="between">
          <div>
            <span className="eyebrow">Sprawdź przed wysłaniem</span>
            <h3 className="pc-title">{plan.name}</h3>
          </div>
          <button type="button" className="icon-btn" aria-label="Zamknij" onClick={onFix}>
            <Icon name="x" />
          </button>
        </div>
        {r.empty ? (
          <p className="muted small">W planie nie ma ćwiczeń siłowych, więc nie ma serii do policzenia.</p>
        ) : (
          <>
            {weeks.length > 1 && (
              <div className="chips pc-weeks" role="tablist" aria-label="Tydzień">
                {weeks.map((x, i) => (
                  <button key={x.index} type="button" role="tab" aria-selected={i === wi} className={`chip ${i === wi ? 'active' : ''}`} onClick={() => setWi(i)}>
                    {x.name}
                    {x.lighter ? ' · lżejszy' : ''}
                  </button>
                ))}
              </div>
            )}
            <p className="muted small pc-sum">
              {w.name}: {w.total} serii roboczych. Na partię: ćwiczenie główne liczy się w całości, pomocnicze w połowie.
            </p>
            <ul className="pc-bars" aria-label={`Serie na partię, ${w.name}`}>
              {MUSCLES.map((m) => {
                const v = w.sets[m];
                return (
                  <li key={m} className={`pc-bar ${v === 0 ? 'is-zero' : v < 6 ? 'is-low' : ''}`}>
                    <span className="pc-bar-name">{checkLabel(m).replace(' (dwugłowe)', '').replace(' (czworogłowe)', '')}</span>
                    <span className="pc-bar-track" aria-hidden="true">
                      <i style={{ width: `${Math.min(100, (v / top) * 100)}%` }} />
                    </span>
                    <b className="pc-bar-val">{fmt(v)}</b>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        <div className="pc-issues">
          <span className="eyebrow">{issues.length ? `Uwagi (${issues.length})` : 'Uwagi'}</span>
          {issues.length === 0 ? (
            <p className="pc-ok small">
              <Icon name="check" size={16} /> Bez uwag. Objętość i rozkład wyglądają dobrze.
            </p>
          ) : (
            <ul className="pc-list">
              {issues.map((x, i) => (
                <li key={i} className={`pc-issue pc-${x.kind}`}>
                  <Icon name="alert" size={16} />
                  <span>{x.text}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="muted small">To tylko podpowiedź. Sprawdzanie wyłączysz w Ustawieniach (Plany).</p>
        </div>
        <div className={`pc-actions ${onSave ? '' : 'is-one'}`}>
          <button type="button" className="btn btn-secondary" onClick={onFix}>
            {onSave ? 'Popraw' : 'Zamknij'}
          </button>
          {onSave && (
            <button type="button" className="btn btn-primary" onClick={onSave}>
              {issues.length ? 'Zapisz mimo to' : 'Zapisz'}
            </button>
          )}
        </div>
      </div>
    </Sheet>
  );
}

/** Ustawienia → Plany: włącz / wyłącz sprawdzanie planu przed zapisem (na tym urządzeniu). */
export function PlanCheckSetting() {
  const [on, setOn] = useState(planCheckOn);
  return (
    <label className="check">
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => {
          setPlanCheckOn(e.target.checked);
          setOn(e.target.checked);
        }}
      />{' '}
      Sprawdzaj plan przed zapisem (serie na partię, skoki objętości, nogi dzień po dniu)
    </label>
  );
}
