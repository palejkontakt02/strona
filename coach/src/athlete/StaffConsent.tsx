import { useCallback, useEffect, useState } from 'react';
import { Icon } from '../components/ui';
import { useStore } from '../data/store';
import { decideRequest, loadMyRequests, onStaffChange, type StaffRequest } from '../data/staff';
import { AREA_LABEL } from '../lib/staffPerms';
import { useOwnApp } from './ownApp';

// nieznany obszar (nowszy wpis w bazie niż wersja aplikacji) nie wywraca ekranu
const areas = (r: StaffRequest) => (Array.isArray(r.areas) ? r.areas : []).map((a) => (AREA_LABEL[a] ?? String(a)).toLowerCase()).join(', ');

/**
 * Prośby specjalistów (fizjoterapeuta, dietetyk) o wgląd w dane podopiecznego. Decyduje tylko sam podopieczny
 * (client_staff_decide, sekcja 49): zgoda na oczekującą prośbę, odmowa albo cofnięcie zgody w każdej chwili.
 * `pendingOnly` — na ekranie Dziś tylko nowe prośby; w Ustawieniach wszystkie.
 */
export function StaffConsentCard({ clientId, pendingOnly }: { clientId: string; pendingOnly?: boolean }) {
  // trener w podglądzie: baza nie oddaje mu tych próśb i nie pozwala za nikogo decydować
  if (useOwnApp()) return <OwnStaffConsent clientId={clientId} pendingOnly={pendingOnly} />;
  return pendingOnly ? null : <p className="muted small">Prośby specjalistów o wgląd w dane widzi i rozpatruje tylko podopieczny, na swoim telefonie.</p>;
}

function OwnStaffConsent({ clientId, pendingOnly }: { clientId: string; pendingOnly?: boolean }) {
  const { toast, ask } = useStore();
  const [list, setList] = useState<StaffRequest[] | null>(null);
  const [busy, setBusy] = useState('');
  const refresh = useCallback(() => {
    void loadMyRequests(clientId).then(setList, () => setList(null));
  }, [clientId]);
  useEffect(() => {
    refresh();
    return onStaffChange(refresh);
  }, [refresh]);
  const shown = (list ?? []).filter((r) => (pendingOnly ? r.status === 'oczekuje' : r.status === 'oczekuje' || r.status === 'zgoda'));
  if (!shown.length) {
    if (pendingOnly || !list) return null;
    return <p className="muted small">Nikt poza trenerem nie ma wglądu w Twoje dane.</p>;
  }
  const decide = async (r: StaffRequest, accept: boolean) => {
    if (!accept && r.status === 'zgoda' && !(await ask(`Cofnąć zgodę dla: ${r.name}? Od razu przestanie widzieć Twoje dane.`, { confirm: 'Cofnij zgodę' }))) return;
    setBusy(r.staffId);
    try {
      const st = await decideRequest(r.staffId, clientId, accept);
      toast(st === 'zgoda' ? `${r.name} widzi teraz: ${areas(r)}.` : st === 'cofnieta' ? 'Zgoda cofnięta.' : 'Odmówiono.');
      refresh();
    } catch (e) {
      toast((e as Error).message || 'Nie udało się zapisać.');
    } finally {
      setBusy('');
    }
  };
  return (
    <div className="stack-sm staff-consent">
      {shown.map((r) => (
        <section key={r.staffId} className={`acard staff-consent-card ${r.status === 'oczekuje' ? 'pending' : ''}`}>
          <span className="eyebrow">{r.status === 'oczekuje' ? 'Prośba o dostęp' : 'Masz zgodę'}</span>
          <div className="row-inline staff-consent-who">
            <span className="staff-consent-ico" aria-hidden>
              <Icon name="heart" size={18} />
            </span>
            <div className="grow">
              <b>{r.name}</b>
              {r.specialty && <div className="muted small">{r.specialty}, współpracuje z Twoim trenerem</div>}
            </div>
          </div>
          <p className="small">
            {r.status === 'oczekuje' ? 'Chce widzieć: ' : 'Widzi: '}
            <b>{areas(r)}</b>. Tylko podgląd, bez zmian w Twoich danych. Może zostawić trenerowi notatkę.
          </p>
          {r.paused && <p className="muted small">Dostęp jest teraz wstrzymany przez trenera.</p>}
          <div className="row-inline">
            {r.status === 'oczekuje' ? (
              <>
                <button type="button" className="btn btn-primary btn-sm" disabled={busy === r.staffId} onClick={() => void decide(r, true)}>
                  Zgadzam się
                </button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy === r.staffId} onClick={() => void decide(r, false)}>
                  Nie teraz
                </button>
              </>
            ) : (
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy === r.staffId} onClick={() => void decide(r, false)}>
                Cofnij zgodę
              </button>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}
