import { ReturnCriteria, ReturnSteps } from '../components/ReturnSteps';
import { Icon } from '../components/ui';
import type { Client } from '../domain';
import { sessionsOf } from '../data/ops';
import { useStore } from '../data/store';
import { fmtDay } from '../format';
import { addDays, todayISO } from '../lib/dates';
import { stageView } from '../lib/returnToPlay';

/** „Twój powrót: etap 2 z 4” na ekranie Dziś — etap, cel i kryteria przejścia (tylko do odczytu; etap zmienia trener). */
export function ReturnCard({ client }: { client: Client }) {
  const { db } = useStore();
  const plan = client.returnPlan;
  const today = todayISO();
  if (!plan || !plan.stages.length) return null;
  // zakończony: gratulacje jeszcze przez tydzień
  if (plan.doneAt && plan.doneAt < addDays(today, -7)) return null;
  const where = plan.area ? `${plan.area}${plan.side ? ` ${plan.side}` : ''}` : '';
  if (plan.doneAt)
    return (
      <section className="acard rtp-ath is-done" aria-label="Twój powrót">
        <span className="eyebrow">Powrót po kontuzji</span>
        <h3>
          <Icon name="trophy" size={18} tone="plum" /> Powrót zakończony
        </h3>
        <p className="muted small">
          {plan.injury}
          {where ? ` · ${where}` : ''}: wszystkie etapy zaliczone {fmtDay(plan.doneAt)}.
        </p>
        <ReturnSteps plan={plan} />
      </section>
    );
  const view = stageView(plan, plan.stage, { sessions: sessionsOf(db, client.id), tests: client.tests, today });
  return (
    <section className="acard rtp-ath" aria-label="Twój powrót">
      <span className="eyebrow">Powrót po kontuzji</span>
      <h3>
        Twój powrót: etap {plan.stage + 1} z {plan.stages.length}
      </h3>
      <p className="muted small">
        {plan.injury}
        {where ? ` · ${where}` : ''}
      </p>
      <ReturnSteps plan={plan} />
      <div>
        <h4 className="rtp-sub">
          {view.stage.name} <span className="muted">· {view.days}. dzień etapu</span>
        </h4>
        {view.stage.goal && <p className="rtp-goal">{view.stage.goal}</p>}
      </div>
      {view.total > 0 && (
        <>
          <h4 className="rtp-sub">
            Żeby przejść dalej <span className="muted">· {view.met} z {view.total}</span>
          </h4>
          <ReturnCriteria view={view} />
        </>
      )}
      <p className="muted small">Ból zaznaczaj po każdym treningu, wtedy postęp liczy się sam. Na kolejny etap przenosi Cię trener.</p>
    </section>
  );
}
