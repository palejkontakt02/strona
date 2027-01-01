import { MaterialsEditor } from '../../components/Materials';
import { StandingCard } from './StandingCard';
import { ReturnPlanCard } from './ReturnPlanCard';
import { nextAppointment } from '../../lib/moveAppt';
import { printReport } from '../../lib/print';
import { ClientInbox } from './Habits';
import { CoachReports } from '../../components/WeeklyReport';
import { CoachPhotos } from '../../components/ProgressPhotos';
import { Card, Dot, Empty, Icon, Kpi, Tag } from '../../components/ui';
import type { Client } from '../../domain';
import { lastSessionDate, plansOf, sessionsOf } from '../../data/ops';
import { useStore } from '../../data/store';
import { ago, fmtDate, fnum, plural, pln } from '../../format';
import { clientAlerts } from '../../lib/alerts';
import { healthWithLimits } from '../../lib/healthLimits';
import { notesFlags, requestPrivateNotesFocus, trainerNotesOf } from './Health';
import { PACKAGE_WARN_AT, packageStatus } from '../../lib/billing';
import { useState } from 'react';
import { CoopSummarySheet } from './CoopSummary';
import { addDays, todayISO } from '../../lib/dates';
import { loadVsBaseline } from '../../lib/load';
import { currentPlan, nextWorkout, skipAlerts } from '../../lib/plan';
import { useNav } from '../../nav';
import { APPT_STATUS } from '../CalendarView';
import { BILLING_LABEL } from '../../components/location';
import { StartChecklist } from '../../components/StartChecklist';
import { useCan } from '../../data/access';
import { First90Card } from './First90';
import { PauseButton, PauseCard } from './Pause';
import { AfterEndCard } from './Farewell';
import { AfterNotesCard } from './AfterNotes';


export function ClientOverview({ client }: { client: Client }) {
  const { db } = useStore();
  const { setClientTab, openModal } = useNav();
  // współpracownik: tylko karty z jego obszarów i bez akcji, które zapisuje trener
  const can = useCan();
  const staff = can.staff;
  const sees = (a: Parameters<typeof can.view>[0]) => can.view(a, client.id);
  const today = todayISO();
  const sessions = sessionsOf(db, client.id);
  const lb = loadVsBaseline(sessions, today);
  const alerts = clientAlerts(client, sessions, today, [...notesFlags(trainerNotesOf(db.trainer_notes, client.id), client.intake), ...skipAlerts(plansOf(db, client.id), today, sessions)]);
  const pk = packageStatus(client, sessions);
  const last4w = sessions.filter((s) => s.date > addDays(today, -28)).length;
  // najbliższa wizyta jeszcze przed nami (dzisiejsza, która już minęła, się nie liczy)
  const next = nextAppointment(db.appointments, client.id, today);
  const plan = currentPlan(plansOf(db, client.id));
  const nx = nextWorkout(plan, sessions);
  const unpaid = client.payments.filter((p) => p.status !== 'paid').reduce((a, p) => a + p.amount, 0);
  const [coop, setCoop] = useState(false);
  // koniec pakietu blisko: dobry moment na podsumowanie i propozycję kolejnego etapu
  const pkgEnding = !!pk && pk.left <= PACKAGE_WARN_AT && (client.billing === 'pakiet' || !client.billing) && client.status !== 'zakończony';

  return (
    <div className="ov-sections">
      {/* lista startowa nowej osoby (pierwsze 30 dni): konto, zgody, ankieta, zdjęcia, pomiary, plan, wizyta */}
      {!staff && <PauseCard client={client} />}
      {!staff && <AfterEndCard client={client} />}
      {!staff && <First90Card client={client} />}
      {!staff && <StartChecklist client={client} />}
      {(() => {
        const h = healthWithLimits(trainerNotesOf(db.trainer_notes, client.id));
        const txt = [h?.contraindications, h?.restrictions].filter(Boolean).join(' · ');
        return txt ? (
          <div className="coach-note" role="note">
            <span className="eyebrow">Unikać / ograniczenia</span>
            <p>{txt}</p>
          </div>
        ) : null;
      })()}
      {pkgEnding && pk && !staff && (
        <div className="coach-note pkg-end-hint" role="note">
          <p>
            <span className="eyebrow">Koniec pakietu blisko</span>
            <br />
            {pk.left > 0 ? `W pakiecie ${pk.left === 1 ? 'został 1 trening' : `zostały ${pk.left} treningi`}.` : 'Pakiet jest wykorzystany.'} Pokaż podopiecznemu postęp i zaproponuj kolejny etap.
          </p>
          {!staff && <button className="btn btn-primary btn-sm" onClick={() => setCoop(true)}>
            <Icon name="trophy" size={16} /> Podsumowanie współpracy
          </button>}
        </div>
      )}
      {sees('plans') && <div className="report-row">
        {!pkgEnding && !staff && (
          <button className="btn btn-ghost btn-sm" title="Było i jest: treningi, rekordy, pomiary. Do wysłania podopiecznemu." onClick={() => setCoop(true)}>
            <Icon name="trophy" size={16} /> Podsumowanie współpracy
          </button>
        )}
        <button
          className="btn btn-ghost btn-sm"
          title="Raport treningowy do druku / PDF, np. dla lekarza lub fizjoterapeuty"
          onClick={() => printReport(client, sessions, { plan: currentPlan(plansOf(db, client.id)) })}
        >
          <Icon name="print" size={16} /> Raport dla lekarza / fizjo
        </button>
        {!staff && <PauseButton client={client} />}
      </div>}
      <div className="kpi-grid kpi-strip">
        {sees('plans') && <Kpi label="Ostatni trening" value={ago(lastSessionDate(db, client.id))} sub={`${last4w} w ostatnich 4 tyg.`} />}
        {sees('plans') && <Kpi
          label="Obciążenie 7 dni"
          hint="Obciążenie = ocena trudności treningu (sRPE) × minuty, porównane z własną średnią z 4 poprzednich tygodni. To opis zmiany, nie prognoza kontuzji."
          value={`${fnum(lb.week, 0)} AU`}
          sub={lb.pct != null ? `${lb.pct >= 0 ? '+' : '−'}${Math.round(Math.abs(lb.pct) * 100)}% wobec średniej 4 tyg.` : 'zbieram dane (3 tygodnie)'}
          tone={lb.pct != null && lb.pct >= 0.5 ? 'warn' : undefined}
        />}
        {sees('payments') && <Kpi
          label={client.billing === 'pakiet' || (!client.billing && pk) ? 'Pakiet' : 'Rozliczenie'}
          value={pk && (client.billing === 'pakiet' || !client.billing) ? (pk.left < 0 ? `${-pk.left} ponad` : `zostało ${pk.left}`) : BILLING_LABEL[client.billing ?? 'brak']}
          sub={unpaid ? `do zapłaty ${pln(unpaid)}` : (client.billing === 'pakiet' || !client.billing) && !pk ? 'brak wykupionego pakietu' : 'wszystko opłacone'}
          tone={pk && pk.left <= 2 && client.billing === 'pakiet' ? 'warn' : unpaid ? 'warn' : undefined}
        />}
        {sees('calendar') && <Kpi
          label="Następna wizyta"
          value={next ? fmtDate(next.date) : '—'}
          sub={
            <>
              {next ? `${next.time} · ${APPT_STATUS[next.status].label}` : 'brak w kalendarzu'}{' '}
              {can.edit('calendar', client.id) && <button className="link small" onClick={() => openModal({ kind: 'appt', clientId: client.id })}>
                + zaplanuj
              </button>}
            </>
          }
        />}
      </div>

      <div className="two-col">
        <Card title={alerts.length ? `Sygnały (${alerts.length})` : 'Sygnały'} className={`ov-alerts ${alerts.some((a) => a.level === 'red') ? 'has-red' : ''}`}>
          {alerts.length === 0 ? (
            <Empty>Brak sygnałów ostrzegawczych.</Empty>
          ) : (
            <ul className="rows">
              {alerts.map((a, i) => (
                <li key={i} className="row">
                  <Dot tone={a.level === 'red' ? 'danger' : 'warn'} />
                  <span>{a.text}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {sees('plans') && <Card title="Następny trening z planu" action={<button className="btn btn-ghost btn-sm" onClick={() => setClientTab('Plan')}>Plan</button>}>
          {nx ? (
            <>
              <p className="lead">
                {nx.workout.name} <span className="muted">· {nx.week.name}</span>
              </p>
              <p className="muted small">
                {plan?.name} · jednostka {nx.index + 1} z {nx.total}
              </p>
              <ul className="plain small">
                {nx.workout.exercises.map((e) => (
                  <li key={e.id}>{e.name}</li>
                ))}
              </ul>
            </>
          ) : (
            <Empty>Brak planu treningowego.</Empty>
          )}
        </Card>}
      </div>

      {!staff && <ReturnPlanCard client={client} overview />}
      {sees('messages') && <ClientInbox client={client} />}

      <div className="two-col">
        {sees('calendar') && <Card title="Kontakt">
          <div className="stack-sm">
            {client.phone ? <a href={`tel:${client.phone.replace(/\s/g, '')}`}>{client.phone}</a> : <span className="muted">brak telefonu</span>}
            {client.email ? <a href={`mailto:${client.email}`}>{client.email}</a> : <span className="muted">brak e-maila</span>}
          </div>
        </Card>}

        {!staff && <StandingCard client={client} />}
        {!staff && <Card title="Notatki" action={<button className="btn btn-ghost btn-sm" onClick={() => (requestPrivateNotesFocus(client.id), setClientTab('Profil'))}>Edytuj</button>}>
          {(() => {
            const tn = trainerNotesOf(db.trainer_notes, client.id);
            const lastVisit = [...(tn.visits ?? [])].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))[0];
            return (
              <div className="notes-split">
                <section className="notes-part notes-mine" aria-label="Notatki tylko dla Ciebie">
                  <h5 className="notes-head">
                    <Icon name="lock" size={14} /> Tylko Ty
                  </h5>
                  {tn.notes || lastVisit ? (
                    <>
                      {tn.notes && <p className="small pre">{tn.notes}</p>}
                      {lastVisit && (
                        <p className="small">
                          <span className="muted">Wizyta {fmtDate(lastVisit.date)}:</span> {lastVisit.text.length > 160 ? `${lastVisit.text.slice(0, 160)}…` : lastVisit.text}
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="small muted">Brak prywatnych notatek.</p>
                  )}
                </section>
                <section className="notes-part notes-shared" aria-label="Notatki widoczne dla podopiecznego">
                  <h5 className="notes-head">
                    <Icon name="eye" size={14} /> Widzi podopieczny
                  </h5>
                  {client.notes || client.injuries ? (
                    <>
                      {client.injuries && <p className="small"><strong>Urazy:</strong> {client.injuries}</p>}
                      {client.notes && <p className="small pre">{client.notes}</p>}
                    </>
                  ) : (
                    <p className="small muted">Brak. Uzupełnij w Profilu.</p>
                  )}
                </section>
              </div>
            );
          })()}
        </Card>}
        {!staff && <AfterNotesCard client={client} />}
      </div>
      {sees('body') && <div className="two-col comms-cols">
        <Card
          title={
            <>
              Raporty tygodnia {(client.weeklyReports ?? []).some((r) => !r.seenAt) && <Tag tone="warn">{(client.weeklyReports ?? []).filter((r) => !r.seenAt).length} {plural((client.weeklyReports ?? []).filter((r) => !r.seenAt).length, 'nowy', 'nowe', 'nowych')}</Tag>}
            </>
          }
          className="wr-panel"
        >
          <CoachReports client={client} />
        </Card>
        <Card title="Zdjęcia sylwetki" className="pp-panel">
          <CoachPhotos client={client} />
        </Card>
      </div>}
      {!staff && <MaterialsEditor client={client} />}
      {coop && <CoopSummarySheet client={client} onClose={() => setCoop(false)} />}
    </div>
  );
}
