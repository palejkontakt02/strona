import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../../components/ui';
import { Sheet } from '../../components/Sheet';
import { useStore } from '../../data/store';
import { useTrainerProfile } from '../../data/trainerProfile';
import type { Client } from '../../domain';
import { APP_URL } from '../../lib/onboarding';
import { useOwnApp } from '../ownApp';
import { encodeQr, qrSvgPath } from '../../lib/qr';
import { refCode, referredBy, refLink, refText, type ReferredPerson } from '../../lib/referral';
import '../../styles/b5-podopieczny.css';

/** „Poleć znajomego”: osobisty link z kodem, gotowy tekst, WhatsApp / SMS / kopiowanie i kod QR. */
export function ReferSheet({ client, onClose }: { client: Client; onClose: () => void }) {
  const { toast, myReferrals, leads } = useStore();
  const own = useOwnApp();
  const { profile } = useTrainerProfile();
  const [qr, setQr] = useState(false);
  const link = refLink(APP_URL, refCode(client));
  const text = refText((profile.name || '').split(' ')[0], link);
  const code = useMemo(() => {
    const q = encodeQr(link, { ecc: 'M' });
    return { path: qrSvgPath(q, 2), size: q.size + 4 };
  }, [link]);
  // „Twoje polecenia”: tylko imię i prosty stan (63)
  const [people, setPeople] = useState<ReferredPerson[] | null>(null);
  useEffect(() => {
    // trener w podglądzie: to samo z jego listy zainteresowanych (client_referrals odpowiada tylko podopiecznemu)
    if (!own) return setPeople(leads ? referredBy(leads, client) : null);
    let live = true;
    void myReferrals(client.id).then((x) => live && setPeople(x));
    return () => {
      live = false;
    };
  }, [myReferrals, client, own, leads]);
  const copy = async (t: string, msg: string) => {
    try {
      await navigator.clipboard.writeText(t);
      toast(msg);
    } catch {
      toast('Nie udało się skopiować. Przytrzymaj link i skopiuj ręcznie.');
    }
  };
  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ text });
        return;
      } catch {
        /* anulowane: zostają przyciski niżej */
      }
    } else void copy(text, 'Tekst z linkiem skopiowany.');
  };
  return (
    <Sheet label="Poleć znajomego" onClose={onClose}>
      <div className="between sheet-top">
        <h2>Poleć znajomego</h2>
        <button className="icon-btn" aria-label="Zamknij" onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      <p className="muted">Wyślij znajomemu swój link. Zostawi kontakt, a trener zobaczy, że przyszedł od Ciebie.</p>
      <div className="b5-refer-link">
        <span className="ellipsis">{link.replace(/^https?:\/\//, '')}</span>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void copy(link, 'Link skopiowany.')}>
          <Icon name="copy" size={14} /> Kopiuj
        </button>
      </div>
      <blockquote className="b5-refer-text">{text}</blockquote>
      <div className="b5-refer-acts">
        <a className="btn btn-primary" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">
          WhatsApp
        </a>
        <a className="btn btn-secondary" href={`sms:?&body=${encodeURIComponent(text)}`}>
          SMS
        </a>
        <button type="button" className="btn btn-secondary" onClick={() => void share()}>
          Inaczej
        </button>
      </div>
      <button type="button" className="link small" aria-expanded={qr} onClick={() => setQr(!qr)}>
        {qr ? 'Schowaj kod QR' : 'Pokaż kod QR (do zeskanowania z Twojego telefonu)'}
      </button>
      {qr && (
        <div className="b5-refer-qr">
          <svg viewBox={`0 0 ${code.size} ${code.size}`} role="img" aria-label="Kod QR z Twoim linkiem polecającym" shapeRendering="crispEdges">
            <rect width={code.size} height={code.size} fill="#fff" />
            <path d={code.path} fill="#000" />
          </svg>
        </div>
      )}
      {people && (
        <section aria-label="Twoje polecenia">
          <h3 className="eyebrow">Twoje polecenia</h3>
          {people.length === 0 ? (
            <p className="muted small">Nikt jeszcze nie zgłosił się z Twojego linku.</p>
          ) : (
            <ul className="rows">
              {people.map((p, i) => (
                <li key={i} className="row">
                  <b className="grow ellipsis">{p.name}</b>
                  <span className={`tag ${p.state === 'trenuje' ? 'tag-ok' : 'tag-muted'}`}>{p.state}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <p className="muted small">W linku jest tylko Twój kod polecenia, bez danych osobowych.</p>
    </Sheet>
  );
}
