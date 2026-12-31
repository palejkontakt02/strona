import { useState } from 'react';
import { Sheet } from '../../components/Sheet';
import { PhotoImg } from '../../components/ProgressPhotos';
import { useSendMessage } from '../../components/Chat';
import { Icon } from '../../components/ui';
import type { Client } from '../../domain';
import { sessionsOf } from '../../data/ops';
import { useStore } from '../../data/store';
import { fmtDate, fmtDay, plural } from '../../format';
import { todayISO } from '../../lib/dates';
import { COOP_PERIOD_LABEL, coopSummary, coopSummaryText, periodFrom, type CoopPeriod } from '../../lib/coopSummary';

const PERIODS: CoopPeriod[] = ['start', '3m', 'pkg'];
const n1 = (v: number) => (Math.round(v * 10) / 10).toLocaleString('pl-PL');

function Delta({ a, b, unit, lowerBetter }: { a: number; b: number; unit: string; lowerBetter?: boolean }) {
  const d = Math.round((b - a) * 10) / 10;
  if (d === 0) return <span className="muted small">bez zmian</span>;
  const good = lowerBetter ? d < 0 : d > 0;
  return (
    <span className={`small tnum ${good ? 'ok-text' : 'muted'}`}>
      {d > 0 ? '+' : '−'}
      {n1(Math.abs(d))} {unit}
    </span>
  );
}

/** Arkusz „Podsumowanie współpracy”: było → jest, propozycja kolejnego etapu, wysyłka na czat albo kopia tekstu. */
export function CoopSummarySheet({ client, onClose }: { client: Client; onClose: () => void }) {
  const { db, toast } = useStore();
  const send = useSendMessage(client, true);
  const today = todayISO();
  const sessions = sessionsOf(db, client.id);
  const [period, setPeriod] = useState<CoopPeriod>('start');
  const [proposal, setProposal] = useState('');
  const [busy, setBusy] = useState(false);
  const from = periodFrom(period, client, sessions, today);
  const s = from ? coopSummary(client, sessions, from, today) : null;
  const first = client.name.split(' ')[0];
  const text = s ? coopSummaryText(first, s, proposal) : '';

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast('Skopiowano tekst podsumowania.');
    } catch {
      toast('Nie udało się skopiować. Zaznacz tekst ręcznie.');
    }
  };
  const sendIt = async () => {
    if (!s || busy) return;
    setBusy(true);
    const ok = await send(text, { okMessage: `Wysłano podsumowanie: ${first}.` });
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Sheet label="Podsumowanie współpracy" onClose={onClose}>
      <div className="between">
        <h3>Podsumowanie współpracy</h3>
        <button className="icon-btn" aria-label="Zamknij" onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      <div className="seg seg-sm coop-periods" role="radiogroup" aria-label="Okres">
        {PERIODS.map((p) => (
          <button key={p} type="button" role="radio" aria-checked={period === p} className={period === p ? 'active' : ''} onClick={() => setPeriod(p)}>
            {COOP_PERIOD_LABEL[p]}
          </button>
        ))}
      </div>
      {!s ? (
        <p className="muted small">{period === 'pkg' ? 'Brak kupionego pakietu. Wybierz inny okres.' : 'Brak daty początku współpracy. Uzupełnij ją w Profilu.'}</p>
      ) : (
        <div className="coop-body">
          <p className="muted small">
            {fmtDate(s.from)} do {fmtDate(s.to)} · {s.weeks} {plural(s.weeks, 'tydzień', 'tygodnie', 'tygodni')}
          </p>

          <section className="coop-sec">
            <span className="eyebrow">Treningi</span>
            <p className="coop-big">
              <strong className="tnum">{s.sessions}</strong> <span className="muted small">średnio {n1(s.perWeek)} w tygodniu</span>
            </p>
          </section>

          <section className="coop-sec">
            <span className="eyebrow">Rekordy (szacowany maks. na 1 powt.)</span>
            {s.lifts.length ? (
              <ul className="coop-rows">
                {s.lifts.map((l) => (
                  <li key={l.name}>
                    <span className="grow">{l.name}</span>
                    <span className="tnum">
                      {n1(l.firstE1)} → <strong>{n1(l.bestE1)}</strong> kg
                    </span>
                    <Delta a={l.firstE1} b={l.bestE1} unit="kg" />
                    {l.firstLoad != null && l.bestLoad != null && l.bestLoad !== l.firstLoad && (
                      <span className="muted small coop-sub">
                        najcięższa seria {n1(l.firstLoad)} → {n1(l.bestLoad)} kg
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted small">Za mało zapisanych serii siłowych w tym okresie.</p>
            )}
          </section>

          <section className="coop-sec">
            <span className="eyebrow">Pomiary</span>
            {s.measures.length ? (
              <ul className="coop-rows">
                {s.measures.map((m) => (
                  <li key={m.key}>
                    <span className="grow">{m.label}</span>
                    <span className="tnum">
                      {n1(m.first)} → <strong>{n1(m.last)}</strong> {m.unit}
                    </span>
                    <Delta a={m.first} b={m.last} unit={m.unit} lowerBetter={m.key === 'waist' || m.key === 'bf'} />
                    <span className="muted small coop-sub">
                      {fmtDay(m.firstDate)} → {fmtDay(m.lastDate)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted small">Brak co najmniej dwóch pomiarów w tym okresie.</p>
            )}
          </section>

          {s.photos && (
            <section className="coop-sec">
              <span className="eyebrow">Sylwetka ({s.photos.pose})</span>
              <div className="pp-side coop-photos">
                <figure>
                  <PhotoImg photo={s.photos.first} alt={`${s.photos.pose}, ${fmtDate(s.photos.first.date)}`} />
                  <figcaption>{fmtDay(s.photos.first.date)}</figcaption>
                </figure>
                <figure>
                  <PhotoImg photo={s.photos.last} alt={`${s.photos.pose}, ${fmtDate(s.photos.last.date)}`} />
                  <figcaption>{fmtDay(s.photos.last.date)}</figcaption>
                </figure>
              </div>
              <p className="muted small">Zdjęcia nie trafiają do wiadomości, podopieczny ma je u siebie.</p>
            </section>
          )}

          <label className="field coop-sec">
            <span>Propozycja kolejnego etapu</span>
            <textarea className="input" rows={2} maxLength={600} value={proposal} onChange={(e) => setProposal(e.target.value)} placeholder="Np. Etap 2: siła, 12 tygodni, 2 treningi w tygodniu" />
          </label>

          <details className="coop-preview">
            <summary className="small">Podgląd wiadomości</summary>
            <pre className="small pre">{text}</pre>
          </details>

          <div className="coop-actions">
            <button type="button" className="btn btn-ghost" onClick={() => void copy()}>
              <Icon name="copy" size={16} /> Kopiuj tekst
            </button>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void sendIt()}>
              <Icon name="chat" size={16} /> {busy ? 'Wysyłam…' : 'Wyślij podopiecznemu'}
            </button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
