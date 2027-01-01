import { useState } from 'react';
import { Icon, Modal } from '../../components/ui';
import { put } from '../../data/db';
import { useStore } from '../../data/store';
import { useTrainerProfile } from '../../data/trainerProfile';
import type { Client } from '../../domain';
import { fmtDay, uid } from '../../format';
import { todayISO } from '../../lib/dates';
import { ackKey, ackText, activePin, makePin, PIN_MAX, pinParts, type PinSpan } from '../../lib/pin';
import { offerAnswer, offerDay, openOffers } from '../../lib/moveAnswer';
import { PKG_TALK, PKG_YES, pkgButtonsFor } from '../../lib/pkgReply';
import '../../styles/b5-podopieczny.css';

const READY = ['Czym zastąpić ćwiczenie?', 'Nie dam rady na najbliższym treningu', 'Coś mnie boli'];

/**
 * Nad rozmową z trenerem: przypięta informacja (62) i gotowe pytania, gdy rozmowa jest pusta (61). U trenera: przycisk „Przypnij informację”.
 */
export function ChatExtras({ client, side, asTrainer, empty, readOnly, onPick }: { client: Client; side: 'client' | 'coach'; asTrainer?: boolean; empty: boolean; readOnly?: boolean; onPick: (text: string) => void }) {
  const { sendClientNote, apply, ask } = useStore();
  const { profile } = useTrainerProfile();
  const today = todayISO();
  const pin = activePin(client, today);
  const coach = side === 'coach';
  const [edit, setEdit] = useState(false);
  const [busy, setBusy] = useState(false);
  const acked = (() => {
    if (!pin) return false;
    if ((client.inbox ?? []).some((n) => n.text === ackText(pin) && n.at >= pin.at)) return true;
    try {
      return !!localStorage.getItem(ackKey(client.id, pin));
    } catch {
      return false;
    }
  })();
  const [ackNow, setAckNow] = useState(false);
  const parts = pin ? pinParts(pin.text) : null;
  const first = (profile.name || 'trenera').split(' ')[0];
  return (
    <div className="b5-chat-extras">
      {pin && parts && (
        <aside className="b5-pin" aria-label="Przypięta informacja od trenera">
          <span className="b5-pin-head">
            <Icon name="clip" size={14} />
            <span className="eyebrow">Przypięte{pin.until ? ` · do ${fmtDay(pin.until)}` : ''}</span>
          </span>
          {parts.title && <b>{parts.title}</b>}
          <p>{parts.body}</p>
          {coach ? (
            !readOnly && (
              <span className="b5-pin-acts">
                <span className="muted small">{pin.ack ? (acked ? 'Potwierdzone: przeczytane' : 'Czeka na potwierdzenie') : 'Bez potwierdzenia'}</span>
                <button type="button" className="link small" onClick={() => setEdit(true)}>
                  Zmień
                </button>
                <button
                  type="button"
                  className="link small"
                  onClick={async () => {
                    if (await ask('Odpiąć tę informację? Zniknie z góry rozmowy u podopiecznego.', { confirm: 'Odepnij' })) {
                      const { pin: _drop, ...rest } = client;
                      void apply([put('clients', rest as Client)], 'Informacja odpięta.');
                    }
                  }}
                >
                  Odepnij
                </button>
              </span>
            )
          ) : pin.ack && !asTrainer ? (
            acked || ackNow ? (
              <span className="muted small">
                <Icon name="check" size={13} /> Potwierdzone
              </span>
            ) : (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  if (await sendClientNote(client.id, ackText(pin))) {
                    try {
                      localStorage.setItem(ackKey(client.id, pin), '1');
                    } catch {
                      /* zostanie wiadomość w rozmowie */
                    }
                    setAckNow(true);
                  }
                  setBusy(false);
                }}
              >
                Przeczytałem
              </button>
            )
          ) : null}
        </aside>
      )}
      {coach && !pin && !readOnly && (
        <button type="button" className="link small b5-pin-add" onClick={() => setEdit(true)}>
          <Icon name="clip" size={13} /> Przypnij informację na górze rozmowy
        </button>
      )}
      {!coach && !asTrainer && empty && (
        <div className="b5-chat-empty">
          <b>Napisz do {first}</b>
          <span className="muted small">Możesz zacząć od gotowego pytania. Dotknij, a potem dopisz szczegóły.</span>
          <span className="repeat-chips">
            {READY.map((q) => (
              <button key={q} type="button" className="chip-btn" onClick={() => onPick(q + ' ')}>
                {q}
              </button>
            ))}
          </span>
        </div>
      )}
      {edit && <PinModal client={client} onClose={() => setEdit(false)} />}
    </div>
  );
}

/**
 * Nad polem wiadomości podopiecznego: odpowiedź jednym dotknięciem na propozycję nowego terminu (38) i na
 * przypomnienie o pakiecie (41). Stoi przy polu, bo rozmowa otwiera się na końcu, a góra jest wtedy poza ekranem.
 */
export function QuickAnswers({ client }: { client: Client }) {
  const { db, sendClientNote } = useStore();
  const [busy, setBusy] = useState(false);
  const today = todayISO();
  const pkgId = pkgButtonsFor(client, today);
  const offers = openOffers(client, db.appointments, today);
  const say = async (text: string) => {
    if (busy) return;
    setBusy(true);
    await sendClientNote(client.id, text);
    setBusy(false);
  };
  if (!pkgId && !offers.length) return null;
  return (
    <div className="b5-chat-extras">
      {offers.map(({ id, move }) => (
        <div key={id} className="b5-pkg-reply" role="group" aria-label={`Nowy termin wizyty: ${offerDay(move.date)} ${move.time}`}>
          <span className="small">
            Wizyta {offerDay(move.fromDate)}, {move.fromTime}. Nowy termin: <b>{offerDay(move.date)}, {move.time}</b>
          </span>
          <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void say(offerAnswer(move, true))}>
            Pasuje
          </button>
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void say(offerAnswer(move, false))}>
            Nie pasuje
          </button>
        </div>
      ))}
      {pkgId && (
        <div className="b5-pkg-reply" role="group" aria-label="Odpowiedź na przypomnienie o pakiecie">
          <span className="small">Kończy się pakiet. Odpowiedz jednym dotknięciem:</span>
          <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void say(PKG_YES)}>
            Chcę kolejny pakiet
          </button>
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void say(PKG_TALK)}>
            Porozmawiajmy
          </button>
        </div>
      )}
    </div>
  );
}

function PinModal({ client, onClose }: { client: Client; onClose: () => void }) {
  const { apply, toast } = useStore();
  const today = todayISO();
  const cur = activePin(client, today);
  const [text, setText] = useState(cur?.text ?? '');
  const [span, setSpan] = useState<PinSpan>(cur?.until ? 'date' : 'open');
  const [until, setUntil] = useState(cur?.until ?? '');
  const [ack, setAck] = useState(!!cur?.ack);
  return (
    <Modal
      title="Przypnij informację"
      submitLabel="Przypnij"
      onClose={onClose}
      onSubmit={async () => {
        const p = makePin(text, span, today, uid(), { until: until || undefined, ack });
        if (!p) return toast(span === 'date' ? 'Wpisz treść i datę, do której informacja ma być przypięta.' : 'Wpisz treść informacji.');
        if (await apply([put('clients', { ...client, pin: p })], `Przypięte na górze rozmowy: ${client.name.split(' ')[0]}.`)) onClose();
      }}
    >
      <label className="field">
        <span>Treść (pierwsze zdanie będzie tytułem)</span>
        <textarea className="input" rows={4} maxLength={PIN_MAX} value={text} onChange={(e) => setText(e.target.value)} placeholder="Np. Nowy adres sali od 5 stycznia. Trenujemy na Mogilskiej 40, wejście od podwórza." required />
      </label>
      <p className="eyebrow">Jak długo przypięte</p>
      <div className="repeat-chips" role="group" aria-label="Jak długo przypięte">
        {([['open', 'do odpięcia'], ['week', '7 dni'], ['date', 'do daty']] as const).map(([k, l]) => (
          <button key={k} type="button" className={`chip-btn ${span === k ? 'active' : ''}`} aria-pressed={span === k} onClick={() => setSpan(k)}>
            {l}
          </button>
        ))}
      </div>
      {span === 'date' && (
        <label className="field">
          <span>Przypięte do</span>
          <input className="input" type="date" min={today} value={until} onChange={(e) => setUntil(e.target.value)} />
        </label>
      )}
      <label className="check">
        <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
        <span>Poproś o potwierdzenie „Przeczytałem”</span>
      </label>
      <p className="muted small">Jedna informacja naraz. Jest na górze rozmowy, dopóki jej nie odepniesz albo nie minie termin.</p>
    </Modal>
  );
}
