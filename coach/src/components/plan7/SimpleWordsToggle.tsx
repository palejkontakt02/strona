import { put } from '../../data/db';
import { useStore } from '../../data/store';
import { useCan } from '../../data/access';
import type { Client } from '../../domain';
import { fmtDay } from '../../format';
import { todayISO } from '../../lib/dates';
import { firstName } from '../../lib/autoMessages';
import { uiPref } from '../../lib/uiPrefs';
import '../../styles/plan-b7.css';

/** „Bez trudnych słów”: trener włącza prosty opis tej osobie; zapis planu zostaje ten sam. */
export function SimpleWordsToggle({ client }: { client: Client }) {
  const { apply, latestDb } = useStore();
  const staff = useCan().staff;
  const s = client.simpleWords;
  const on = !!s?.on;
  if (staff) return null;
  const flip = () => {
    const now = latestDb().clients.find((c) => c.id === client.id);
    if (now) void apply([put('clients', { ...now, simpleWords: on ? { ...now.simpleWords, on: false } : { on: true, since: todayISO() } })], on ? 'Pełny zapis z RPE i tempem.' : 'Prosty opis włączony. Plan zostaje taki sam.');
  };
  return (
    <div className="p7 p7-simple">
      <div>
        <b id="p7-simple-l">{firstName(client)} widzi {on ? 'prosty opis' : 'pełny zapis'}</b>
        <span className="muted small">{on ? `bez skrótów${s?.since ? `, od ${fmtDay(s.since)}` : ''}${uiPref(client, 'fullWords') === '1' ? '. W aplikacji wybrano jednak pełny zapis' : ''}` : 'RPE i tempo liczbami. Dla początkujących włącz prosty opis'}</span>
      </div>
      <button type="button" role="switch" className={`push-switch ${on ? 'on' : ''}`} aria-checked={on} aria-label="Prosty opis treningu" onClick={flip}>
        <i />
      </button>
    </div>
  );
}
