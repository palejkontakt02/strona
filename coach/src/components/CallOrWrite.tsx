import type { Client } from '../domain';
import { useNav } from '../nav';
import { openInbox } from '../views/Inbox';
import { Icon } from './ui';

/** Telefon do osoby (link tel:), a bez numeru rozmowa w aplikacji. Nic nie wysyła samo. */
export function CallOrWrite({ client, label, className = 'btn btn-primary' }: { client: Client; label: string; className?: string }) {
  const { go } = useNav();
  const tel = (client.phone ?? '').replace(/[^\d+]/g, '');
  if (tel)
    return (
      <a className={className} href={`tel:${tel}`}>
        <Icon name="phone" size={18} /> {label}
      </a>
    );
  return (
    <button type="button" className={className} title="Brak numeru telefonu na karcie" onClick={() => openInbox(go, { clientId: client.id })}>
      <Icon name="chat" size={18} /> Napisz
    </button>
  );
}
