/**
 * „Twoje cele na miesiąc”: karta z paskami (pulpit — mała i zwijana, Płatności → Liczby — pełna)
 * i arkusz do ustawienia celów. Zapis w profilu trenera (monthGoals), logika: lib/monthGoals.ts.
 */
import { useState } from 'react';
import { Field, Icon } from '../components/ui';
import { Sheet } from '../components/Sheet';
import { useStore } from '../data/store';
import { useTrainerProfile } from '../data/trainerProfile';
import { pln } from '../format';
import { todayISO } from '../lib/dates';
import { num } from '../lib/parse';
import { GOAL_KEYS, GOAL_LABEL, daysLeftText, goalsDraft, goalsProgress, goalsTitle, monthValues, normalizeGoals, type GoalKey, type MonthGoals } from '../lib/monthGoals';

const FOLD_KEY = 'fitowa-goals-open';
const fmtVal = (k: GoalKey, v: number) => (k === 'revenue' ? pln(v) : v.toLocaleString('pl-PL'));
const MONTH_ACC = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];

function useGoals() {
  const { db } = useStore();
  const { profile, save, loaded } = useTrainerProfile();
  const today = todayISO();
  const input = { clients: db.clients, sessions: db.sessions, appointments: db.appointments, locations: db.locations, trainerNotes: db.trainer_notes };
  return { profile, save, loaded, today, input, progress: goalsProgress(input, profile.monthGoals, today) };
}

/** Karta celów. `compact` — pulpit: nagłówek zwija i rozwija paski (stan zapamiętany na urządzeniu). */
export function MonthGoalsCard({ compact = false }: { compact?: boolean }) {
  const { progress, today, loaded } = useGoals();
  const [edit, setEdit] = useState(false);
  const [open, setOpenRaw] = useState(() => {
    try {
      return localStorage.getItem(FOLD_KEY) !== '0';
    } catch {
      return true;
    }
  });
  const setOpen = (v: boolean) => {
    setOpenRaw(v);
    try {
      localStorage.setItem(FOLD_KEY, v ? '1' : '0');
    } catch {
      // brak pamięci przeglądarki
    }
  };
  if (!loaded) return null;
  const month = today.slice(0, 7);
  const sheet = edit && <GoalsSheet onClose={() => setEdit(false)} />;

  if (!progress)
    return (
      <section className={`card mg-card mg-empty ${compact ? 'mg-compact' : ''}`}>
        <div className="mg-empty-row">
          <span className="grow">
            <h4 className="mg-title">{goalsTitle(month)}</h4>
            <span className="muted small">nie ustawione</span>
          </span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEdit(true)}>
            Ustaw cele
          </button>
        </div>
        {!compact && <p className="muted small">Przychód, wizyty, nowi podopieczni i prośby o opinię. Paski pokażą, ile zostało do celu.</p>}
        {sheet}
      </section>
    );

  const isOpen = !compact || open;
  const head = (
    <>
      <h4 className="mg-title">{progress.title}</h4>
      <span className="muted small mg-days">{daysLeftText(progress.daysLeft)}</span>
      <span className="dash-fold-badge">
        {progress.doneCount}/{progress.items.length}
      </span>
    </>
  );
  return (
    <section className={`card mg-card ${compact ? 'mg-compact' : ''} ${isOpen ? 'is-open' : ''}`}>
      {compact ? (
        <button type="button" className="mg-head" aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
          {head}
          <span className="dash-fold-chev" aria-hidden>
            <Icon name="chevD" size={16} />
          </span>
        </button>
      ) : (
        <div className="mg-head">
          {head}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEdit(true)}>
            Zmień
          </button>
        </div>
      )}
      {isOpen && (
        <>
          <ul className="mg-list">
            {progress.items.map((it) => (
              <li key={it.key} className={it.done ? 'is-done' : ''}>
                <span className="mg-row">
                  <span className="grow">{it.label}</span>
                  <span className="small tnum">
                    <b>{fmtVal(it.key, it.value)}</b>
                    <span className="muted"> / {fmtVal(it.key, it.target)}</span>
                  </span>
                </span>
                <span className="mg-bar" role="progressbar" aria-label={it.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={it.pct}>
                  <i style={{ width: `${Math.max(it.value > 0 ? 2 : 0, it.pct)}%` }} />
                  {!it.done && progress.elapsedPct > 0 && progress.elapsedPct < 100 && <em style={{ left: `${progress.elapsedPct}%` }} title="Tyle miesiąca już minęło" />}
                </span>
                {!compact && <span className="muted small mg-left">
                  {it.done ? 'Cel osiągnięty' : `Brakuje ${fmtVal(it.key, Math.max(0, Math.round((it.target - it.value) * 100) / 100))}`}
                </span>}
              </li>
            ))}
          </ul>
          {compact ? (
            <button type="button" className="link small mg-edit" onClick={() => setEdit(true)}>
              Zmień cele
            </button>
          ) : (
            <p className="muted small">Kreska na pasku: tyle miesiąca już minęło. Prośby o opinię liczą się, gdy wyślesz je z karty „Dobry moment na opinię”.</p>
          )}
        </>
      )}
      {sheet}
    </section>
  );
}

/** Arkusz: cele na bieżący miesiąc (puste pole = bez tego celu). */
export function GoalsSheet({ onClose }: { onClose: () => void }) {
  const { toast } = useStore();
  const { profile, save, today, input } = useGoals();
  const month = today.slice(0, 7);
  const base = goalsDraft(profile.monthGoals, month);
  const [d, setD] = useState<Record<GoalKey, string>>(() => Object.fromEntries(GOAL_KEYS.map((k) => [k, base[k] != null ? String(base[k]).replace('.', ',') : ''])) as Record<GoalKey, string>);
  const [busy, setBusy] = useState(false);
  const now = monthValues(input, today);
  const fromPrev = profile.monthGoals && profile.monthGoals.month !== month;

  const submit = async () => {
    setBusy(true);
    const next: MonthGoals = { month };
    for (const k of GOAL_KEYS) {
      const v = num(d[k]);
      if (v != null && v > 0) next[k] = v;
    }
    const ok = await save({ ...profile, monthGoals: normalizeGoals(next) });
    setBusy(false);
    if (ok) {
      toast('Cele zapisane.');
      onClose();
    } else toast('Nie udało się zapisać celów.');
  };

  return (
    <Sheet label="Cele na miesiąc" onClose={onClose}>
      <h2>Cele na {MONTH_ACC[Number(month.slice(5, 7)) - 1]}</h2>
      <p className="muted small">
        {fromPrev ? 'Podpowiedź z poprzedniego miesiąca. ' : ''}Puste pole oznacza brak celu. Cele widzisz na pulpicie i w Płatnościach (Liczby).
      </p>
      <div className="form-grid mg-form">
        {GOAL_KEYS.map((k) => (
          <Field key={k} label={k === 'revenue' ? `${GOAL_LABEL[k]} (zł)` : GOAL_LABEL[k]} hint={`Teraz: ${fmtVal(k, now[k])}`}>
            <input className="input" inputMode={k === 'revenue' ? 'decimal' : 'numeric'} value={d[k]} placeholder="bez celu" onChange={(e) => setD((x) => ({ ...x, [k]: e.target.value }))} />
          </Field>
        ))}
      </div>
      <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={() => void submit()}>
        {busy ? 'Zapisuję…' : 'Zapisz cele'}
      </button>
      <button type="button" className="btn btn-ghost btn-block" onClick={onClose}>
        Anuluj
      </button>
    </Sheet>
  );
}
