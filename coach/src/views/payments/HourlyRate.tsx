/**
 * Płatności → Liczby → „Stawka”: realna stawka za godzinę (przychód ÷ czas pracy) wobec stawki z cennika,
 * podział czasu i stawka według miejsca. Tylko odczyt płatności. Logika: lib/hourlyRate.ts.
 */
import { Card } from '../../components/ui';
import type { CSSProperties } from 'react';
import { useStore } from '../../data/store';
import { useTrainerProfile } from '../../data/trainerProfile';
import { useNav } from '../../nav';
import { plural, pln } from '../../format';
import { todayISO } from '../../lib/dates';
import type { BizPeriod } from '../../lib/bizStats';
import { fmtHours, hourlyRate, type TimeSplit } from '../../lib/hourlyRate';

const PARTS: { key: keyof TimeSplit; label: string; hint: string }[] = [
  { key: 'visits', label: 'Wizyty', hint: 'odbyte, nieobecności i odwołane z opłatą' },
  { key: 'travel', label: 'Dojazdy', hint: 'między różnymi miejscami w ciągu dnia' },
  { key: 'cancelled', label: 'Odwołane', hint: 'bez opłaty, zarezerwowany czas' },
  { key: 'gaps', label: 'Przerwy', hint: 'między wizytami, krótsze niż godzina' },
];

const zlh = (v: number | null) => (v == null ? '—' : `${Math.round(v).toLocaleString('pl-PL')} zł/h`);

export function HourlyRateCard({ kind }: { kind: BizPeriod }) {
  const { db } = useStore();
  const { profile } = useTrainerProfile();
  const { openModal } = useNav();
  const day = todayISO();
  const r = hourlyRate(
    { clients: db.clients, appointments: db.appointments, locations: db.locations, travel: profile.travel, listPrice: profile.prices?.single, defaultDuration: profile.defaultDuration },
    kind,
    day,
  );
  const max = Math.max(1, r.totalMin);
  const diff = r.real != null && r.list != null ? r.real - r.list : null;
  const noTravel = db.locations.length > 1 && !profile.travel;

  return (
    <Card title="Stawka" className="hr-card">
      {r.totalMin === 0 ? (
        <p className="muted small">Brak odbytych wizyt w kalendarzu w tym okresie. Stawka pojawi się, gdy oznaczysz wizyty jako odbyte.</p>
      ) : (
        <>
          <div className="hr-top">
            <div className="hr-main">
              <span className="eyebrow">Naprawdę</span>
              <b className="hr-num tnum">{zlh(r.real)}</b>
              <span className="muted small">
                {pln(r.revenue)} ÷ {fmtHours(r.totalMin)}
              </span>
            </div>
            <div className="hr-list">
              <span className="muted small">W cenniku</span>
              <b className="tnum">{zlh(r.list)}</b>
              <span className="muted small">
                {r.perVisit != null ? `${pln(Math.round(r.perVisit))} za wizytę ${r.avgVisitMin} min${r.listSource === 'profile' ? ' (z profilu)' : ''}` : 'brak wpłat za wizyty'}
              </span>
            </div>
          </div>
          {diff != null && Math.abs(diff) >= 1 && (
            <p className="small hr-diff">
              {diff < 0 ? (
                <>
                  Realnie zarabiasz <b>{Math.round(-diff)} zł mniej</b> na godzinę niż w cenniku: dojazdy, odwołania i przerwy też są Twoim czasem.
                </>
              ) : (
                <>
                  Realnie zarabiasz <b>{Math.round(diff)} zł więcej</b> na godzinę niż w cenniku (np. abonamenty i treningi w parze).
                </>
              )}
            </p>
          )}

          <p className="eyebrow hr-sub">Na co idzie czas · {fmtHours(r.totalMin)}</p>
          <ul className="pay-rep-list hr-split">
            {PARTS.map((p) => (
              <li key={p.key}>
                <span className="pay-rep-row">
                  <span className="grow">
                    {p.label} <span className="muted small">{p.hint}</span>
                  </span>
                  <strong className="tnum">{fmtHours(r.split[p.key])}</strong>
                </span>
                <span className={`pay-rep-bar hr-bar-${p.key}`} aria-hidden="true">
                  <span style={{ width: `${r.split[p.key] ? Math.max(2, (r.split[p.key] / max) * 100) : 0}%` }} />
                </span>
              </li>
            ))}
          </ul>
          <p className="muted small">
            {/* te same liczby co kafelek „odbyte wizyty” wyżej: każda osoba osobno */}
            {r.counts.done} {plural(r.counts.done, 'odbyta wizyta', 'odbyte wizyty', 'odbytych wizyt')}
            {r.counts.absent ? `, ${r.counts.absent} ${plural(r.counts.absent, 'nieobecność lub późne odwołanie', 'nieobecności lub późne odwołania', 'nieobecności lub późnych odwołań')}` : ''}
            {r.counts.cancelled ? ` i ${r.counts.cancelled} ${plural(r.counts.cancelled, 'odwołana', 'odwołane', 'odwołanych')}` : ''} w {r.days} {plural(r.days, 'dzień', 'dni', 'dni')} pracy.
          </p>

          {r.byLocation.length > 1 && (
            <>
              <p className="eyebrow hr-sub">Według miejsca</p>
              <ul className="rows hr-locs">
                {r.byLocation.map((l) => (
                  <li key={l.id || 'none'} className="row">
                    <span className="loc-dot" style={l.hue != null ? ({ '--lhue': l.hue } as CSSProperties) : undefined} />
                    <span className="grow">
                      <strong>{l.name}</strong>
                      <span className="muted small">
                        {' '}
                        · {l.revenue > 0 ? `${pln(Math.round(l.revenue))} · ` : ''}{fmtHours(l.minutes)}
                      </span>
                    </span>
                    {l.revenue > 0 ? <b className="tnum">{zlh(l.rate)}</b> : <span className="muted small">brak wpłat</span>}
                  </li>
                ))}
              </ul>
            </>
          )}
          <p className="muted small hr-foot">
            Przychód jak w kafelku „Przychód w okresie”; przy kilku miejscach wpłata podopiecznego dzieli się na miejsca jego wizyt.{' '}
            {noTravel ? 'Czasy dojazdu między miejscami nie są ustawione (liczą się jako 0). ' : ''}
            <button type="button" className="link small" onClick={() => openModal({ kind: 'locations' })}>
              {noTravel ? 'Ustaw dojazdy' : 'Dojazdy między miejscami'}
            </button>
          </p>
        </>
      )}
    </Card>
  );
}
