import { useEffect, useState } from 'react';
import type { Client } from '../domain';
import { put, type Db } from '../data/db';
import { accountKnown, refreshAccounts, useAccounts, type AccountsState } from '../data/accounts';
import { plansOf, sessionsOf } from '../data/ops';
import { useStore } from '../data/store';
import { todayISO } from '../lib/dates';
import { startProgress, startSteps, startVisible, type StartStep } from '../lib/onboardingChecklist';
import { useNav } from '../nav';
import { trainerNotesOf } from '../views/client/Health';
import { openInbox } from '../views/Inbox';
import { InviteModal, takePendingInvite } from './Onboarding';
import { Avatar, Icon } from './ui';

/** Kroki startu jednej osoby z danych w aplikacji (wspólne: karta podopiecznego i Pulpit). */
export function stepsFor(db: Db, client: Client, accounts: AccountsState) {
  const h = trainerNotesOf(db.trainer_notes, client.id).health;
  const sessions = sessionsOf(db, client.id).length;
  const steps = startSteps({
    client,
    account: accountKnown(client, accounts),
    healthDone: !!(h?.updated || (h?.parq && Object.keys(h.parq).length)),
    plans: plansOf(db, client.id).length,
    appointments: db.appointments.filter((a) => a.clientId === client.id && a.status !== 'cancel').length,
    sessions,
  });
  return { steps, sessions };
}

/** Karta „Start: 3 z 9” na Przeglądzie nowej osoby (pierwsze 30 dni). Logika: lib/onboardingChecklist.ts. */
export function StartChecklist({ client }: { client: Client }) {
  const { db, cloud, apply } = useStore();
  const { setClientTab, openModal, go } = useNav();
  const accounts = useAccounts(cloud);
  const [invite, setInvite] = useState(false);
  // po dodaniu nowej osoby od razu okno zaproszenia
  useEffect(() => {
    if (takePendingInvite(client.id)) setInvite(true);
  }, [client.id]);
  const { steps, sessions } = stepsFor(db, client, accounts);
  const modal = invite && <InviteModal clientId={client.id} onClose={() => setInvite(false)} />;
  if (!startVisible(client, steps, todayISO(), sessions)) return modal || null;
  const { done, total } = startProgress(steps);
  const nextId = steps.find((s) => !s.done)?.id;
  const scrollTo = (id: string) => window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 150);

  const run = (s: StartStep) => {
    switch (s.id) {
      case 'contact':
        setClientTab('Profil');
        return scrollTo('client-data');
      case 'billing':
        return openModal({ kind: 'payment', clientId: client.id, type: client.billing === 'abonament' ? 'abonament' : client.billing === 'pojedyncza' ? 'pojedyncza' : 'pakiet' });
      case 'account':
        if (cloud) void refreshAccounts();
        return setInvite(true);
      case 'rodo':
        return setClientTab('Profil');
      case 'intake':
        setClientTab('Profil');
        return scrollTo('client-health');
      case 'photos':
        return openInbox(go, { clientId: client.id });
      case 'measure':
        return openModal({ kind: 'measurement', clientId: client.id });
      case 'plan':
        return setClientTab('Plan');
      case 'visit':
        return openModal({ kind: 'appt', clientId: client.id });
    }
  };

  return (
    <section className="card onb start-card" aria-label="Lista startowa">
      <div className="onb-head">
        <div>
          <p className="eyebrow">Nowa osoba</p>
          <h4>
            Start: {done} z {total}
          </h4>
          <p className="muted small">Kroki odhaczają się same, gdy coś pojawi się w danych.</p>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void apply([put('clients', { ...client, onboardingHidden: true })], 'Ukryto listę startową.')}>
          Ukryj
        </button>
      </div>
      <div className="onb-bar" aria-hidden="true">
        <i style={{ width: `${(done / total) * 100}%` }} />
      </div>
      <ol className="onb-steps">
        {steps.map((s, i) => (
          <li key={s.id} className={`onb-step ${s.done ? 'is-done' : ''} ${s.id === nextId ? 'is-next' : ''}`}>
            <span className="onb-mark" aria-hidden="true">
              {s.done ? <Icon name="check" size={16} /> : i + 1}
            </span>
            <div className="onb-text">
              <strong>{s.label}</strong>
              <span className="muted small">{s.note}</span>
            </div>
            {s.done ? (
              <span className="onb-sr">zrobione</span>
            ) : (
              <button type="button" className={`btn btn-sm ${s.id === nextId ? 'btn-primary' : 'btn-secondary'}`} onClick={() => run(s)}>
                {s.action}
              </button>
            )}
          </li>
        ))}
      </ol>
      {modal}
    </section>
  );
}

/** Pulpit: „Nowe osoby z niedokończonym startem” (skrót do karty). */
export function StartPendingCard() {
  const { db, cloud } = useStore();
  const { openClient } = useNav();
  const accounts = useAccounts(cloud);
  const today = todayISO();
  const people = db.clients
    .filter((c) => c.status === 'aktywny' && !c.onboardingHidden)
    .map((c) => ({ c, ...stepsFor(db, c, accounts) }))
    .filter((x) => startVisible(x.c, x.steps, today, x.sessions))
    .map((x) => ({ c: x.c, p: startProgress(x.steps), next: x.steps.find((s) => !s.done) }));
  if (!people.length) return null;
  return (
    <section className="card start-pending" aria-label="Nowe osoby z niedokończonym startem">
      <div className="card-head">
        <h4>Nowe osoby z niedokończonym startem</h4>
        <span className="muted small">{people.length}</span>
      </div>
      <ul className="start-pending-list">
        {people.map(({ c, p, next }) => (
          <li key={c.id}>
            <button type="button" className="start-pending-row" onClick={() => openClient(c.id, 'Przegląd')}>
              <Avatar name={c.name} size={32} />
              <span className="grow">
                <b>{c.name}</b>
                <span className="muted small"> · Start: {p.done} z {p.total}{next ? ` · dalej: ${next.label}` : ''}</span>
              </span>
              <span className="start-pending-bar" aria-hidden="true">
                <i style={{ width: `${(p.done / p.total) * 100}%` }} />
              </span>
              <Icon name="chevR" size={14} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
