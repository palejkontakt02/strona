import type { Client } from '../domain';
import { Avatar, Icon } from '../components/ui';
import { dayLabel, msgDay } from '../lib/comms';
import { todayISO } from '../lib/dates';
import { telHref, urgentInbox } from '../lib/urgent';
import { useStore } from '../data/store';
import { useNav } from '../nav';
import { openInbox } from './Inbox';

const when = (at: string, today: string) => {
  const d = msgDay(at);
  const t = new Date(at).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  return d === today ? t : `${dayLabel(d, today)}, ${t}`;
};

/** Skrzynka trenera: nieprzeczytane pilne wiadomości na samej górze (różowa ramka, telefon, odpowiedź). */
export function UrgentList({ clients, onReply }: { clients: Client[]; onReply: (clientId: string) => void }) {
  const items = urgentInbox(clients);
  if (!items.length) return null;
  const today = todayISO();
  return (
    <section className="urgent-list" aria-label="Pilne wiadomości">
      <p className="eyebrow urgent-eyebrow">Pilne · {items.length}</p>
      {items.map(({ client, note }) => {
        const tel = telHref(client.phone);
        return (
          <article key={note.id} className="card urgent-card">
            <div className="urgent-head">
              <span className="urgent-dot" aria-hidden="true" />
              <Avatar name={client.name} size={36} />
              <span className="grow">
                <b>{client.name}</b>
                <span className="muted small"> · {when(note.at, today)}</span>
              </span>
            </div>
            <p className="urgent-text">{note.text}</p>
            <div className="urgent-actions">
              {tel ? (
                <a className="btn btn-secondary btn-sm" href={tel}>
                  <Icon name="phone" size={14} /> Zadzwoń
                </a>
              ) : (
                <span className="muted small">Brak numeru telefonu w profilu</span>
              )}
              <button type="button" className="btn btn-primary btn-sm" onClick={() => onReply(client.id)}>
                <Icon name="chat" size={14} /> Odpowiedz
              </button>
            </div>
          </article>
        );
      })}
    </section>
  );
}

/** Pulpit: licznik pilnych wiadomości (tylko gdy są) — przejście do Wiadomości, gdzie są na górze. */
export function UrgentDashCard() {
  const { db } = useStore();
  const { go } = useNav();
  const items = urgentInbox(db.clients);
  if (!items.length) return null;
  const who = [...new Set(items.map((x) => x.client.name.split(' ')[0]))];
  return (
    <button type="button" className="card urgent-dash" onClick={() => openInbox(go)}>
      <span className="urgent-dot" aria-hidden="true" />
      <span className="grow">
        <b>Pilne wiadomości: {items.length}</b>
        <span className="muted small"> · {who.slice(0, 3).join(', ')}{who.length > 3 ? ` i ${who.length - 3} więcej` : ''}</span>
        <span className="urgent-dash-text small ellipsis">{items[0].note.text}</span>
      </span>
      <span className="muted small nowrap">Otwórz ›</span>
    </button>
  );
}
