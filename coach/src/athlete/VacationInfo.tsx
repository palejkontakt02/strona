/**
 * 117 (strona podopiecznego). W czasie nieobecności: co trener ustalił z planem (wstrzymany czy biegnie dalej,
 * od czego zaczynasz po powrocie) i lekki trening na wyjazd, jeśli trener go dodał. Logika: lib/vacation.ts.
 */
import type { Absence, Client } from '../domain';
import { extraPlanOf, plansOf, sessionsOf } from '../data/ops';
import { useStore } from '../data/store';
import { travelFor, vacationCardText, vacationDecision } from '../lib/vacation';
import '../styles/r10-plany.css';

export function VacationInfo({ client, absence, canStart, onStart }: { client: Client; absence: Absence; canStart: boolean; onStart: (planId: string, workoutId: string) => void }) {
  const { db } = useStore();
  const plan = plansOf(db, client.id).find((p) => p.active && !p.extra && !p.parallel);
  const v = vacationDecision(plan, absence);
  const extra = extraPlanOf(db, client.id);
  const travel = travelFor(extra, absence.id, sessionsOf(db, client.id));
  const card = vacationCardText(v);
  const next = travel.find((t) => !t.done);
  if (!card && !travel.length) return null;
  return (
    <section className="acard r10-vacinfo" aria-label="Plan w czasie nieobecności">
      {card && (
        <>
          <span className="eyebrow">Ustalone z trenerem</span>
          <h3>{card.title}</h3>
          <p className="muted">{card.text}</p>
        </>
      )}
      {travel.length > 0 && (
        <div className="r10-travel">
          <span className="eyebrow">Na wyjazd, jeśli masz ochotę</span>
          {next ? (
            <>
              <p>
                <b>{next.workout.name}</b>{' '}
                <span className="muted small">
                  · {next.no} z {next.total} · {next.workout.exercises.length} ćwiczeń
                </span>
              </p>
              <p className="muted small">{next.workout.exercises.map((e) => e.name).join(', ')}</p>
              <div className="actions">
                <button type="button" className="btn btn-secondary" disabled={!canStart} onClick={() => extra && onStart(extra.id, next.workout.id)}>
                  Zacznij
                </button>
                <span className="muted small">Pominięcie nic nie psuje.</span>
              </div>
            </>
          ) : (
            <p className="muted">Wszystkie {travel.length} treningi z wyjazdu zrobione. Dobra robota.</p>
          )}
        </div>
      )}
    </section>
  );
}
