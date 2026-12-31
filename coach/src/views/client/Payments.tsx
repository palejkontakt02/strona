import { useCan } from '../../data/access';
import { PayConfirmModal } from '../../components/MoneyExtras';
import { useTrash } from '../../components/Trash';
import { useState } from 'react';
import { Card, Empty, IconBtn, Tag } from '../../components/ui';
import type { Client, Payment } from '../../domain';
import { put } from '../../data/db';
import { paymentLabel, sessionsOf, setPaymentStatus } from '../../data/ops';
import { markPaid, PAID_QUICK } from '../../data/payActions';
import { PAY_METHOD_LABEL } from '../../lib/paymentsReport';
import { MenuButton } from '../../components/MenuButton';
import { useStore } from '../../data/store';
import { fmtDate, plural, pln } from '../../format';
import { isOverdue, overPackage, packageStatus } from '../../lib/billing';
import { todayISO } from '../../lib/dates';
import { useNav } from '../../nav';
import { clubSessions } from '../../lib/club';
import { AddPaymentButton, DueCell, ReminderModal, RemindButton } from '../payments/PayParts';

/** Sztanga z talerzami: każdy talerz = jedna sesja z ostatniego pakietu; pełne = pozostałe. */
export function Barbell({ left, size }: { left: number; size: number }) {
  const n = Math.max(size, 1);
  const plates = Array.from({ length: n }, (_, i) => i < Math.max(0, Math.min(left, n)));
  const half = Math.ceil(n / 2);
  const side = (arr: boolean[]) =>
    arr.map((full, i) => <rect key={i} className={full ? 'plate' : 'plate plate-empty'} x={0} y={0} width={10} height={44 - Math.min(i, 4) * 3} rx={2} />);
  const left_ = plates.slice(0, half);
  const right_ = plates.slice(half);
  return (
    <svg className="barbell" viewBox="0 0 300 60" role="img" aria-label={`Zostało ${left} z ${size}`}>
      <rect x={10} y={27} width={280} height={6} rx={3} className="bar-shaft" />
      <rect x={58} y={20} width={6} height={20} rx={1} className="bar-shaft" />
      <rect x={236} y={20} width={6} height={20} rx={1} className="bar-shaft" />
      {side(left_).map((r, i) => (
        <g key={'l' + i} transform={`translate(${46 - i * 12}, ${8 + Math.min(i, 4) * 1.5})`}>
          {r}
        </g>
      ))}
      {side(right_).map((r, i) => (
        <g key={'r' + i} transform={`translate(${244 + i * 12}, ${8 + Math.min(i, 4) * 1.5})`}>
          {r}
        </g>
      ))}
    </svg>
  );
}

export function ClientPayments({ client }: { client: Client }) {
  const { db, apply, ask, toast } = useStore();
  const trash = useTrash();
  const { openModal } = useNav();
  // współpracownik: bez edycji płatności sama lista; przypomnienia (wiadomości) wysyła tylko trener
  const access = useCan();
  const payEdit = access.edit('payments', client.id);
  const [remind, setRemind] = useState<{ clientId: string; paymentId: string } | null>(null);
  const [confirm, setConfirm] = useState<Payment | null>(null);
  const today = todayISO();
  const pk = packageStatus(client, sessionsOf(db, client.id));
  const pays = [...client.payments].sort((a, b) => b.date.localeCompare(a.date));
  const unpaid = pays.filter((p) => p.status !== 'paid').reduce((a, p) => a + p.amount, 0);

  return (
    <>
      <div className="toolbar">
        <h3>Płatności</h3>
        {payEdit && <div className="actions">
          <AddPaymentButton clientId={client.id} />
        </div>}
      </div>

      {client.billing === 'klub' && !access.staff && (() => {
        const club = db.locations.find((l) => l.id === client.locationId);
        const n = club ? clubSessions(sessionsOf(db, client.id), club.id, today.slice(0, 7)).length : 0;
        return (
          <Card className="club-note">
            <p>
              <strong>Rozliczany przez klub{club ? `: ${club.name}` : ''}.</strong> Podopieczny płaci klubowi, a klub wypłaca Ci{' '}
              {club?.clubRate ? `${pln(club.clubRate)} za trening` : 'stawkę za trening'}.
            </p>
            <p className="muted small">
              {club ? `W tym miesiącu: ${n} ${plural(n, 'trening', 'treningi', 'treningów')} = ${pln(n * (club.clubRate ?? 0))} od klubu.` : 'Wybierz klub w Profilu (Miejsce treningów).'} Rozliczenia z klubem: Płatności, zakładka Od klubów.
            </p>
          </Card>
        );
      })()}

      <div className="two-col">
        {pk && (
          <Card title="Pakiet">
            <Barbell left={pk.left} size={Math.max(pk.size || 10, pk.left)} />
            <p className="lead center">
              {pk.left < 0 ? (
                <span className="text-danger">{overPackage(-pk.left)}</span>
              ) : (
                <>
                  Zostało <strong>{pk.left}</strong> z {pk.total} wykupionych
                </>
              )}
            </p>
            <p className="muted small center">Wykorzystano {pk.used} · ostatni pakiet: {pk.size} {plural(pk.size, 'sesja', 'sesje', 'sesji')}</p>
          </Card>
        )}
        <Card title="Podsumowanie">
          <div className="rows">
            <div className="row">
              <span className="grow muted">Do zapłaty</span>
              <strong className={unpaid ? 'text-warn' : ''}>{pln(unpaid)}</strong>
            </div>
            <div className="row">
              <span className="grow muted">Wpłacono łącznie</span>
              <strong>{pln(pays.filter((p) => p.status === 'paid').reduce((a, p) => a + p.amount, 0))}</strong>
            </div>
            <div className="row">
              <span className="grow muted">Stawki</span>
              <span className="small">
                {[client.singleRate && `sesja ${pln(client.singleRate)}`, client.subRate && `abonament ${pln(client.subRate)}`, client.pkgPrice && `pakiet ${client.pkgSize ?? ''} ${plural(client.pkgSize ?? 0, 'sesja', 'sesje', 'sesji')} za ${pln(client.pkgPrice)}`].filter(Boolean).join(' · ') || '—'}
              </span>
            </div>
          </div>
        </Card>
      </div>

      {pays.length === 0 ? (
        <Empty>Brak płatności.</Empty>
      ) : (
        <div className="card table-wrap">
          <table className="table table-cards">
            <thead>
              <tr>
                <th>Wystawiono</th>
                <th>Opis</th>
                <th className="num">Kwota</th>
                <th>Termin</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {pays.map((p) => (
                <tr key={p.id}>
                  <td className="nowrap">{fmtDate(p.date)}</td>
                  <td>{paymentLabel(p)}</td>
                  <td className="num">{pln(p.amount)}</td>
                  <td className="nowrap">
                    <DueCell p={p} />
                  </td>
                  <td>{p.status === 'paid' ? <Tag tone="ok">Opłacone</Tag> : isOverdue(p, today) ? <Tag tone="danger">Zaległe</Tag> : <Tag>Do zapłaty</Tag>}</td>
                  <td className="actions">{payEdit && <>
                    {p.status === 'paid' ? (
                      <MenuButton label={`Więcej: ${paymentLabel(p)}`} className="icon-btn" items={[{ icon: 'mail', text: 'Potwierdzenie wpłaty', run: () => setConfirm(p) }, { icon: 'repeat', text: 'Cofnij opłacenie', run: () => void apply([setPaymentStatus(client, p.id, false, today)], 'Cofnięto. Znowu do zapłaty.') }]} />
                    ) : (
                      <MenuButton
                        label={`Oznacz opłacone: ${paymentLabel(p)}`}
                        className="btn btn-secondary btn-sm"
                        items={PAID_QUICK.map((m) => ({ icon: 'check', text: PAY_METHOD_LABEL[m], hint: m === 'gotówka' ? 'bez zwolnienia z kasy' : undefined, run: () => void markPaid({ apply, toast }, client, p.id, today, m) }))}
                      >
                        Opłacone ▾
                      </MenuButton>
                    )}
                    {!access.staff && <RemindButton client={client} p={p} onOpen={setRemind} />}
                    <IconBtn icon="edit" label="Edytuj płatność" onClick={() => openModal({ kind: 'payment', clientId: client.id, type: p.type, payment: p })} />
                    <IconBtn
                      icon="trash"
                      label="Usuń płatność"
                      danger
                      onClick={async () => {
                        if (await ask('Usunąć tę płatność? Trafi do Kosza na 30 dni.')) await trash({ kind: 'payment', title: `${p.status === 'paid' ? 'Wpłata' : 'Płatność'} ${p.amount} zł`, sub: `${client.name}, ${fmtDate(p.date)}` }, [put('clients', { ...client, payments: client.payments.filter((x) => x.id !== p.id) })], 'Płatność przeniesiona do Kosza.', [{ clientId: client.id, payment: p }]);
                      }}
                    />
                  </>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {remind && <ReminderModal {...remind} onClose={() => setRemind(null)} />}
      {confirm && <PayConfirmModal client={client} payment={confirm} trainer onClose={() => setConfirm(null)} />}
    </>
  );
}
