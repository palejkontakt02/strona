/** 203. „Dziś” w czasie przerwy: wielki dzień powrotu zamiast pustego planu. Nic tu nie liczy i nie zalicza treningów. */
import { useState } from 'react';
import { packageStatus } from '../lib/billing';
import { plansOf, sessionsOf } from '../data/ops';
import { useStore } from '../data/store';
import type { Client } from '../domain';
import { todayISO } from '../lib/dates';
import { dayMonth, onWeekday, type ClientPause } from '../lib/pause';
import { currentPlan } from '../lib/plan';
import '../styles/b7-f.css';

export function PauseScreen({ client, readOnly }: { client: Client & { pause: ClientPause }; readOnly?: boolean }) {
  const { db, ask, sendClientMessage } = useStore();
  const [busy, setBusy] = useState(false);
  const p = client.pause;
  const late = p.to < todayISO();
  const [num, month] = dayMonth(p.to).split(' ');
  const plan = currentPlan(plansOf(db, client.id));
  const pk = packageStatus(client, sessionsOf(db, client.id));
  const waits = plan && pk && pk.left > 0 ? 'Plan i pakiet czekają.' : plan ? 'Plan czeka.' : pk && pk.left > 0 ? 'Pakiet czeka.' : 'Czekamy na Ciebie.';
  const text = `Mogę wrócić wcześniej niż ${dayMonth(p.to)}. Kiedy zaczynamy?`;
  const sent = (client.inbox ?? []).some((n) => n.text === text && n.at > p.at);
  const ask1 = async () => {
    if (busy || readOnly || sent) return;
    if (!(await ask(`Wyślę trenerowi wiadomość: „${text}”`, { confirm: 'Wyślij', danger: false }))) return;
    setBusy(true);
    await sendClientMessage(client.id, text, {});
    setBusy(false);
  };
  return (
    <section className="pz-screen fade" aria-label="Przerwa w treningach">
      <p className="muted">Cześć, {client.name.split(' ')[0]}</p>
      <div>
        <h1>{late ? 'Mieliśmy wrócić' : p.to === todayISO() ? 'Wracamy dziś' : `Wracamy ${onWeekday(p.to)}`}</h1>
        <div className="pz-huge">
          {num}
          <br />
          {month}
        </div>
      </div>
      <div className="pz-foot">
        <p className="muted">
          {waits}
          {p.easy ? ' Jeśli masz ochotę się poruszać:' : ' Ruch w czasie przerwy ustal z trenerem.'}
        </p>
        {p.easy && (
          <ul>
            <li>
              <b>Spacer</b>
              <span className="muted">20 min</span>
            </li>
            <li>
              <b>Rozciąganie bioder</b>
              <span className="muted">6 min</span>
            </li>
          </ul>
        )}
        <button type="button" className="btn btn-secondary btn-lg btn-block" disabled={busy || readOnly || sent} onClick={() => void ask1()}>
          {sent ? 'Trener wie, że możesz wcześniej' : 'Mogę wrócić wcześniej'}
        </button>
      </div>
    </section>
  );
}
