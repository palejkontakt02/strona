import { Card, Empty, Kpi } from '../components/ui';
import { allPayments, clientById, paymentLabel } from '../data/ops';
import { useStore } from '../data/store';
import { useCan } from '../data/access';
import { fmtDay, fmtLong, plural, pln } from '../format';
import { isOverdue } from '../lib/billing';
import { trainerUnread } from '../lib/comms';
import { addDays, todayISO } from '../lib/dates';
import { useNav } from '../nav';
import { ApptStatusTag } from './CalendarView';
import { LocationTag } from '../components/location';
import { openInbox } from './Inbox';

/**
 * Pulpit współpracownika. Osobny, krótki widok zamiast pulpitu trenera: pokazuje wyłącznie to,
 * na co pozwalają uprawnienia (kalendarz, płatności, wiadomości, treningi) i nie ma żadnej akcji,
 * którą zapisuje tylko trener (cele, zgłoszenia, opinie, prowadzenie treningu, odpowiedzi).
 */
export function StaffDashboard() {
  const { db } = useStore();
  const can = useCan();
  const { go, openModal, openClient } = useNav();
  const today = todayISO();
  const tomorrow = addDays(today, 1);

  const calClients = db.clients.filter((c) => can.view('calendar', c.id));
  const calIds = new Set(calClients.map((c) => c.id));
  const visits = (day: string) =>
    db.appointments.filter((a) => a.date === day && a.status !== 'cancel' && calIds.has(a.clientId)).sort((a, b) => a.time.localeCompare(b.time));
  const todayVisits = visits(today);
  const tomorrowVisits = visits(tomorrow);
  const showCal = can.sections.includes('Kalendarz');

  const payIds = new Set(db.clients.filter((c) => can.view('payments', c.id)).map((c) => c.id));
  const showPay = can.sections.includes('Płatności');
  const open = showPay ? allPayments(db).filter((p) => p.status !== 'paid' && payIds.has(p.client.id)) : [];
  const overdue = open.filter((p) => isOverdue(p, today));
  const debt = open.reduce((a, p) => a + p.amount, 0);

  const showMsgs = can.sections.includes('Wiadomości');
  const unread = showMsgs
    ? db.clients
        .filter((c) => can.view('messages', c.id))
        .map((c) => ({ c, n: trainerUnread(c) }))
        .filter((x) => x.n > 0)
    : [];
  const unreadTotal = unread.reduce((a, x) => a + x.n, 0);

  const planIds = new Set(db.clients.filter((c) => can.view('plans', c.id)).map((c) => c.id));
  const recent = db.sessions
    .filter((s) => planIds.has(s.clientId))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 6);

  const visitRows = (list: typeof todayVisits) => (
    <ul className="rows">
      {list.map((a) => (
        <li key={a.id} className="row">
          <span className="row-time">{a.time}</span>
          <span className="grow">
            <button type="button" className="link" onClick={() => openModal({ kind: 'appt', appt: a, quick: true })} aria-label={`${a.time} ${clientById(db, a.clientId)?.name ?? ''}: szczegóły wizyty`}>
              {clientById(db, a.clientId)?.name ?? 'Podopieczny'}
            </button>
            <div className="muted small">
              {a.kind && <span className="visit-kind-tag">{a.kind}</span>} <LocationTag id={a.locationId} short />
            </div>
          </span>
          {a.status !== 'planned' && <ApptStatusTag status={a.status} />}
        </li>
      ))}
    </ul>
  );

  const nothing = !showCal && !showPay && !showMsgs && recent.length === 0;

  return (
    <div className="page fade page-dash">
      <div className="page-head">
        <div>
          <h2>Pulpit</h2>
          <p className="muted first-cap">{fmtLong(today)}</p>
        </div>
      </div>

      <div className="dash-stack">
        <div className="kpi-grid kpi-strip">
          <Kpi label="Podopieczni" value={db.clients.length} sub="w Twoim zakresie" onClick={() => go('Klienci')} />
          {showCal && <Kpi label="Wizyty dziś" value={todayVisits.length} sub={`jutro: ${tomorrowVisits.length}`} onClick={() => go('Kalendarz')} />}
          {showPay && (
            <Kpi
              label="Do zapłaty"
              value={pln(debt)}
              sub={overdue.length ? `${overdue.length} ${plural(overdue.length, 'płatność', 'płatności', 'płatności')} po terminie` : 'nic po terminie'}
              tone={overdue.length ? 'danger' : undefined}
              onClick={() => go('Płatności')}
            />
          )}
          {showMsgs && <Kpi label="Nieprzeczytane" value={unreadTotal} sub="wiadomości od podopiecznych" onClick={() => go('Wiadomości')} />}
        </div>

        {nothing && (
          <Card title="Twój zakres">
            <Empty>Na pulpicie pojawiają się wizyty, płatności, wiadomości i treningi, jeśli trener dał Ci do nich dostęp. Karty podopiecznych ze swojego zakresu znajdziesz w zakładce Podopieczni.</Empty>
          </Card>
        )}

        {showCal && (
          <Card
            title="Dziś w kalendarzu"
            action={
              <button className="btn btn-ghost btn-sm" onClick={() => go('Kalendarz')}>
                Kalendarz
              </button>
            }
          >
            {todayVisits.length ? visitRows(todayVisits) : <Empty>Dziś nie ma wizyt.</Empty>}
            {tomorrowVisits.length > 0 && (
              <>
                <h5 className="dash-due-h">Jutro</h5>
                {visitRows(tomorrowVisits)}
              </>
            )}
          </Card>
        )}

        {showPay && (
          <Card
            title="Płatności do zapłaty"
            action={
              <button className="btn btn-ghost btn-sm" onClick={() => go('Płatności')}>
                Płatności
              </button>
            }
          >
            {open.length === 0 ? (
              <Empty>Wszystko opłacone.</Empty>
            ) : (
              <ul className="rows">
                {open.slice(0, 8).map((p) => (
                  <li key={p.id} className="row">
                    <span className="grow">
                      <button type="button" className="link" onClick={() => openClient(p.client.id, 'Płatności')}>
                        {p.client.name}
                      </button>
                      <div className={`small ${isOverdue(p, today) ? 'warn-text' : 'muted'}`}>
                        {paymentLabel(p)}
                        {p.dueDate ? ` · termin ${fmtDay(p.dueDate)}` : ''}
                      </div>
                    </span>
                    <b className="nowrap">{pln(p.amount)}</b>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}

        {showMsgs && unread.length > 0 && (
          <Card
            title="Nieprzeczytane wiadomości"
            action={
              <button className="btn btn-ghost btn-sm" onClick={() => go('Wiadomości')}>
                Wiadomości
              </button>
            }
          >
            <ul className="rows">
              {unread.slice(0, 8).map(({ c, n }) => (
                <li key={c.id} className="row">
                  <button type="button" className="link grow ellipsis" onClick={() => openInbox(go, { clientId: c.id })}>
                    {c.name}
                  </button>
                  <span className="nav-badge">{n}</span>
                </li>
              ))}
            </ul>
            <p className="muted small">Podgląd rozmów. Odpowiada trener.</p>
          </Card>
        )}

        {recent.length > 0 && (
          <Card title="Ostatnie treningi">
            <ul className="rows">
              {recent.map((s) => (
                <li key={s.id} className="row">
                  <button type="button" className="link grow ellipsis" onClick={() => openClient(s.clientId, 'Treningi')}>
                    {clientById(db, s.clientId)?.name ?? 'Podopieczny'}
                  </button>
                  <span className="muted small ellipsis">
                    {s.workoutName || 'Trening'} · {fmtDay(s.date)}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </div>
  );
}
