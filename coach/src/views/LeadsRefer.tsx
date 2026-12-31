import { useStore } from '../data/store';
import type { Lead } from '../lib/leads';
import { referralStats, referrerOf } from '../lib/referral';
import { plural } from '../format';
import { useNav } from '../nav';
import '../styles/b5-trener.css';

/** Przy zgłoszeniu z polecenia: kto polecił (rozpoznany po kodzie z linku podopiecznego). */
export function ReferredBy({ lead }: { lead: Lead }) {
  const { db } = useStore();
  const { openClient } = useNav();
  const by = lead.source === 'polecenie' ? referrerOf(lead, db.clients) : undefined;
  if (!by) return null;
  return (
    <p className="b5-refby small">
      Poleca:{' '}
      <button type="button" className="link" onClick={() => openClient(by.id, 'Przegląd')}>
        {by.name}
      </button>
    </p>
  );
}

/** Podsumowanie poleceń nad listą zainteresowanych. */
export function ReferralSummary({ leads }: { leads: Lead[] }) {
  const { db } = useStore();
  const s = referralStats(leads, db.clients);
  if (!s.total) return null;
  return (
    <p className="b5-refsum muted small">
      Z polecenia: {s.total} {plural(s.total, 'zgłoszenie', 'zgłoszenia', 'zgłoszeń')}, {s.started} {plural(s.started, 'osoba trenuje', 'osoby trenują', 'osób trenuje')}
      {s.top.length > 0 && `. Najczęściej poleca: ${s.top.slice(0, 3).map((t) => `${t.name} (${t.n})`).join(', ')}`}
    </p>
  );
}
