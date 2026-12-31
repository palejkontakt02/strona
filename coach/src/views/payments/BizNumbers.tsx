import { useState } from 'react';
import { Card, Kpi, Seg } from '../../components/ui';
import { useStore } from '../../data/store';
import { fmtDate, plural, pln } from '../../format';
import { todayISO } from '../../lib/dates';
import { HourlyRateCard } from './HourlyRate';
import { MonthGoalsCard } from '../MonthGoals';
import { BIZ_PERIOD_LABEL, bizStats, type BizPeriod, type SourceBar } from '../../lib/bizStats';

const PERIODS = ['Miesiąc', 'Kwartał', 'Rok'] as const;
const KIND: Record<(typeof PERIODS)[number], BizPeriod> = { Miesiąc: 'month', Kwartał: 'quarter', Rok: 'year' };
const PREV: Record<BizPeriod, string> = { month: 'poprzedni miesiąc', quarter: 'poprzedni kwartał', year: 'poprzedni rok' };
const n1 = (v: number) => v.toLocaleString('pl-PL', { maximumFractionDigits: 1 });
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
const people = (n: number) => `${n} ${plural(n, 'osoba', 'osoby', 'osób')}`;

function Bars({ list }: { list: SourceBar[] }) {
  const max = Math.max(1, ...list.map((b) => b.count));
  return (
    <ul className="pay-rep-list">
      {list.map((b) => (
        <li key={b.key}>
          <span className="pay-rep-row">
            <span className="grow">{b.label}</span>
            <strong className="tnum">{b.count}</strong>
          </span>
          <span className="pay-rep-bar" aria-hidden="true">
            <span style={{ width: `${Math.max(2, (b.count / max) * 100)}%` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Płatności → Liczby: podopieczni, retencja, odejścia, przychód, treningi i skąd przychodzą. */
export function BizNumbers() {
  const { db } = useStore();
  const today = todayISO();
  const [p, setP] = useState<(typeof PERIODS)[number]>('Miesiąc');
  const kind = KIND[p];
  const s = bizStats({ clients: db.clients, sessions: db.sessions, appointments: db.appointments, locations: db.locations, trainerNotes: db.trainer_notes }, kind, today);
  const rev = s.revenue;
  const revSub =
    rev.prev || rev.total
      ? `${rev.diff >= 0 ? '+' : '−'}${pln(Math.abs(rev.diff))}${rev.pct != null ? ` (${rev.pct >= 0 ? '+' : '−'}${n1(Math.abs(rev.pct))}%)` : ''} wobec: ${PREV[kind]}`
      : 'brak wpłat';
  const anySource = s.sources.all.length > 0;

  return (
    <div className="biz-numbers">
      <div className="biz-head">
        <Seg options={PERIODS} value={p} onChange={setP} label="Okres" />
        <span className="muted small">
          {BIZ_PERIOD_LABEL[kind]}: {fmtDate(s.range.from)} do {fmtDate(s.asOf)}
        </span>
      </div>

      <div className="kpi-grid kpi-strip">
        <Kpi label="Aktywni podopieczni" value={s.active.now} sub={`${signed(s.active.diff)} od początku okresu (było ${s.active.atStart})`} />
        <Kpi label="Przychód w okresie" value={pln(rev.total)} sub={revSub} hint="Suma wpłat oznaczonych jako opłacone (według daty wpłaty), razem z wypłatami od klubów." />
        <Kpi
          label="Zostają dłużej niż 6 mies."
          value={s.retention6.pct != null ? `${s.retention6.pct}%` : '—'}
          sub={s.retention6.eligible ? `${s.retention6.stayed} z ${s.retention6.eligible} (zaczęli ponad 6 mies. temu)` : 'nikt nie zaczął ponad 6 mies. temu'}
        />
        <Kpi
          label="Zakończyli współpracę"
          value={s.ended.count}
          sub={s.ended.topReason ? `najczęściej: ${s.ended.topReason.reason} (${s.ended.topReason.count})` : s.ended.count ? 'powód nie zapisany' : 'nikt w tym okresie'}
          hint={s.ended.estimated ? `Dla ${people(s.ended.estimated)} bez zapisanej daty zakończenia liczy się data ostatniego treningu.` : undefined}
        />
        <Kpi label="Średni czas współpracy" value={s.avgMonths != null ? `${n1(s.avgMonths)} mies.` : '—'} sub="wszyscy z datą początku" />
        <Kpi label="Treningi w okresie" value={s.sessions.count} sub={`${PREV[kind]}: ${s.sessions.prev} · odbyte wizyty: ${s.visits}`} />
      </div>

      <HourlyRateCard kind={kind} />
      <MonthGoalsCard />

      <Card title="Skąd przychodzą" className="biz-sources">
        {!anySource ? (
          <p className="muted small">
            Brak danych. Uzupełnij pole „Skąd przyszedł” w karcie podopiecznego (zakładka Profil), a tu pojawią się paski.
          </p>
        ) : (
          <>
            <p className="small">
              Nowi w tym okresie: <strong>{s.newClients}</strong>
              {s.newClients > 0 && s.sources.periodUnknown > 0 ? <span className="muted"> (bez informacji: {s.sources.periodUnknown})</span> : null}
            </p>
            {s.sources.period.length > 0 ? <Bars list={s.sources.period} /> : <p className="muted small">Brak nowych z zapisanym źródłem w tym okresie.</p>}
            <p className="small biz-note">
              Wszyscy podopieczni
              {s.sources.allUnknown > 0 ? <span className="muted"> (bez informacji: {s.sources.allUnknown})</span> : null}
            </p>
            <Bars list={s.sources.all} />
          </>
        )}
      </Card>
      <p className="muted small biz-note">Liczby są liczone z Twoich danych: statusów, dat początku współpracy, treningów i wpłat. Nic tu nie zmienia płatności.</p>
    </div>
  );
}
