import { useState } from 'react';
import { Icon } from '../components/ui';
import { addDays, weekStart } from '../lib/dates';
import { fmtDay } from '../format';

/** Pozycja dnia w planie podopiecznego (trening z planu, zadany przez trenera albo wizyta). */
export interface PlanDayItem {
  /** Wizyta innego rodzaju niż trening (masaż, konsultacja) — nie liczy się jako dzień treningowy. */
  other?: boolean;
  kind: 'plan' | 'extra' | 'visit';
  text: string;
  run?: boolean;
  planId?: string;
  workoutId?: string;
  /** Nazwy ćwiczeń z etykietami („A Przysiad”). */
  exercises?: string[];
  /** Krótki zapis serii każdego ćwiczenia („4×8 100 kg”), w tej samej kolejności co `exercises`. */
  exSets?: string[];
  /** Można przenieść na inny dzień (trening z głównego planu). */
  movable?: boolean;
  /** Odpuszczony („Nie dam rady”) — z powodem; można cofnąć. */
  skipped?: { reason?: string };
  /** Trening z tygodnia, który trener ustawił jako „Lżejszy tydzień”. */
  lighter?: boolean;
}

const DOW = ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd'];
const DOW_FULL = ['Poniedziałek', 'Wtorek', 'Środa', 'Czwartek', 'Piątek', 'Sobota', 'Niedziela'];

/** Zakładka „Plan”: pasek tygodnia, a pod nim trening wybranego dnia z listą ćwiczeń i akcjami. */
export function PlanWeek({
  planned,
  done,
  today,
  canStart,
  onStart,
  onCant,
  onUnskip,
  onAbsence,
}: {
  planned: Map<string, PlanDayItem[]>;
  done: Map<string, string[]>;
  today: string;
  /** Nie ma treningu w toku — można zacząć. */
  canStart: boolean;
  onStart: (it: PlanDayItem) => void;
  /** „Nie dam rady”: przenieś / odpuść / wypadam na dłużej. */
  onCant: (it: PlanDayItem, from: string) => void;
  onUnskip: (it: PlanDayItem) => void;
  onAbsence: () => void;
}) {
  const thisWeek = weekStart(today);
  const [week, setWeek] = useState(thisWeek);
  const [sel, setSel] = useState(today);
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const offset = Math.round((new Date(week).getTime() - new Date(thisWeek).getTime()) / (7 * 86400000));
  const items = planned.get(sel) ?? [];
  const lighterWeek = days.some((d) => (planned.get(d) ?? []).some((x) => x.lighter && !x.skipped));
  const doneNames = done.get(sel) ?? [];
  const goWeek = (w: string) => {
    setWeek(w);
    setSel(w === thisWeek ? today : w);
  };
  return (
    <section className="pw" aria-label="Plan tygodnia">
      <div className="pw-head">
        <b>{offset === 0 ? 'Ten tydzień' : offset === 1 ? 'Następny tydzień' : offset === -1 ? 'Poprzedni tydzień' : `${fmtDay(week)} – ${fmtDay(addDays(week, 6))}`}</b>
        <span className="pw-nav">
          <button type="button" className="btn btn-ghost btn-sm" aria-label="Poprzedni tydzień" disabled={offset <= -1} onClick={() => goWeek(addDays(week, -7))}>
            <Icon name="chevL" size={16} />
          </button>
          <button type="button" className="btn btn-ghost btn-sm" aria-label="Następny tydzień" disabled={offset >= 4} onClick={() => goWeek(addDays(week, 7))}>
            <Icon name="chevR" size={16} />
          </button>
        </span>
      </div>
      {lighterWeek && (
        <p className="pw-lighter-note small">
          <span className="tag tag-accent">Lżejszy tydzień</span> Trener zmniejszył serie albo ciężar, żeby ciało odpoczęło.
        </p>
      )}
      <div className="pw-strip" role="tablist" aria-label="Dni tygodnia">
        {days.map((d, i) => {
          const has = (planned.get(d) ?? []).some((x) => x.kind !== 'visit' && !x.skipped);
          const visit = (planned.get(d) ?? []).some((x) => x.kind === 'visit');
          const isDone = (done.get(d) ?? []).length > 0;
          return (
            <button
              key={d}
              type="button"
              role="tab"
              aria-selected={d === sel}
              aria-label={`${DOW_FULL[i]} ${fmtDay(d)}${isDone ? ', zrobione' : has ? ', trening' : visit ? ', wizyta' : ', wolne'}`}
              className={`pw-day ${d === sel ? 'is-sel' : ''} ${d === today ? 'is-today' : ''} ${isDone ? 'is-done' : has ? 'is-plan' : visit ? 'is-visit' : ''}`}
              onClick={() => setSel(d)}
            >
              <span className="pw-dow">{DOW[i]}</span>
              <span className="pw-num">{Number(d.slice(8))}</span>
              <span className="pw-dot" aria-hidden="true">
                {isDone ? <Icon name="check" size={12} /> : null}
              </span>
            </button>
          );
        })}
      </div>
      <div className="pw-body" role="tabpanel">
        <p className="pw-date muted small">
          {DOW_FULL[days.indexOf(sel)] ?? ''} {fmtDay(sel)}
          {sel === today ? ' · dziś' : ''}
        </p>
        {doneNames.map((n, i) => (
          <p key={`d${i}`} className="pw-done">
            <Icon name="check" size={16} /> Zrobione: {n}
          </p>
        ))}
        {items.map((it, i) =>
          it.kind === 'visit' ? (
            <p key={i} className="pw-visit">
              <Icon name="cal" size={16} tone="sky" /> {it.text}
            </p>
          ) : it.skipped ? (
            <div key={i} className="pw-card pw-skipped">
              <b className="pw-name">
                <Icon name="x" size={16} /> Odpuszczony: {it.text}
              </b>
              <span className="muted small">{it.skipped.reason ? `Powód: ${it.skipped.reason}. ` : ''}Nie jest zaległy. Trener wie.</span>
              <div className="pw-actions">
                <button type="button" className="btn btn-secondary" onClick={() => onUnskip(it)}>
                  Jednak zrobię
                </button>
              </div>
            </div>
          ) : (
            <div key={i} className="pw-card">
              <b className="pw-name">
                <Icon name={it.run ? 'run' : 'dumbbell'} size={16} /> {it.text}
                {it.lighter && <span className="tag tag-accent pw-lighter">Lżejszy tydzień</span>}
              </b>
              {it.exercises && it.exercises.length > 0 && (
                <ol className="pw-ex r5-ex">
                  {it.exercises.map((e, j) => (
                    <li key={j}>
                      <span className="r5-ex-ic" aria-hidden="true">
                        <Icon name={it.run ? 'run' : 'dumbbell'} size={22} />
                      </span>
                      <span className="r5-ex-body">
                        <span className="r5-ex-name">{e}</span>
                        {it.exSets?.[j] && it.exSets[j] !== '—' && <span className="pw-ex-sets">{it.exSets[j]}</span>}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
              <div className="pw-actions">
                {canStart && sel >= today && it.workoutId && (
                  <button type="button" className={`btn ${sel === today ? 'btn-primary' : 'btn-secondary'}`} onClick={() => onStart(it)}>
                    <Icon name="play" size={14} /> {sel === today ? 'Start' : 'Zrób dziś'}
                  </button>
                )}
                {it.movable && sel >= today && (
                  <button type="button" className="btn btn-secondary" onClick={() => onCant(it, sel)}>
                    Nie dam rady
                  </button>
                )}
              </div>
            </div>
          ),
        )}
        {items.length === 0 && doneNames.length === 0 && <p className="pw-rest muted">{sel < today ? 'Bez treningu.' : 'Wolne. Odpoczynek też jest częścią planu.'}</p>}
      </div>
      <button type="button" className="link small pw-away" onClick={onAbsence}>
        Wypadam z planu (urlop, choroba)
      </button>
    </section>
  );
}
