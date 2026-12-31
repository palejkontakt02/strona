import { useState } from 'react';
import { Icon } from '../components/ui';
import { useSendMessage } from '../components/Chat';
import type { Client, ISODate } from '../domain';
import { sessionsOf } from '../data/ops';
import { useStore } from '../data/store';
import { useTrainerProfile } from '../data/trainerProfile';
import { todayISO } from '../lib/dates';
import { loadSnoozed, reviewAsksSent, reviewCandidate, reviewMessage, SNOOZE_KEY, snoozeClient, type ReviewCandidate } from '../lib/reviewAsk';
import { useNav } from '../nav';

/* Pulpit: „Dobry moment na opinię” — jedna osoba naraz, gotowa wiadomość z linkiem do opinii Google. */

/** Kandydat do prośby o opinię (albo null) + „Później” zapamiętane na tym urządzeniu. */
export function useReviewAsk(): { cand: ReviewCandidate | null; snooze(id: string): void } {
  const { db } = useStore();
  const today = todayISO();
  const [snoozed, setSnoozed] = useState<Record<string, ISODate>>(loadSnoozed);
  const cand = reviewCandidate(db.clients, (id) => sessionsOf(db, id), today, snoozed);
  const snooze = (id: string) => {
    const next = snoozeClient(snoozed, id, today);
    try {
      localStorage.setItem(SNOOZE_KEY, JSON.stringify(next));
    } catch {
      /* brak miejsca: odłożenie tylko do odświeżenia */
    }
    setSnoozed(next);
  };
  return { cand, snooze };
}

/** Treść karty (grupa w „Wymaga uwagi” na komputerze, osobna karta na telefonie). */
export function ReviewAskBody({ cand, onLater }: { cand: ReviewCandidate; onLater(): void }) {
  const { profile } = useTrainerProfile();
  const { openModal } = useNav();
  const link = profile.googleReviewLink;
  return (
    <div className="review-ask">
      <div className="review-ask-who">
        <strong>{cand.client.name}</strong>
        <span className="muted small"> · {cand.label}</span>
      </div>
      {link ? (
        <ReviewAskSend client={cand.client} text={reviewMessage(cand, link)} onLater={onLater} />
      ) : (
        <>
          <p className="small muted">Dodaj w Mój profil link do opinii Google, a przygotuję gotową wiadomość z prośbą.</p>
          <div className="review-ask-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={onLater}>
              Później
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => openModal({ kind: 'trainerProfile' })}>
              Uzupełnij link w Mój profil
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function ReviewAskSend({ client, text, onLater }: { client: Client; text: string; onLater(): void }) {
  const send = useSendMessage(client, true);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (busy) return;
    setBusy(true);
    await send(text, { okMessage: `Wysłano prośbę o opinię do: ${client.name.split(' ')[0]}.`, patch: { reviewAskedAt: new Date().toISOString() } });
    setBusy(false);
  };
  return (
    <>
      <p className="review-ask-msg small">{text}</p>
      <div className="review-ask-actions">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onLater} disabled={busy}>
          Później
        </button>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => void go()} disabled={busy}>
          <Icon name="up" size={15} /> {busy ? 'Wysyłam…' : 'Wyślij prośbę'}
        </button>
      </div>
    </>
  );
}

/** Ustawienia → Mój profil: ile próśb o opinię poszło w ostatnich 3 miesiącach. */
export function ReviewAskStat() {
  const { db } = useStore();
  const n = reviewAsksSent(db.clients, todayISO());
  return (
    <span className="muted small">
      Prośby o opinię wysłane w ostatnich 3 miesiącach: <b className="tnum">{n}</b>. Pulpit podpowie dobry moment (rekord, pół roku współpracy, koniec pakietu).
    </span>
  );
}
