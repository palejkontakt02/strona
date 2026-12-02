import { useEffect, useState } from 'react';
import type { Plan } from '../domain';
import { put } from '../data/db';
import { useStore } from '../data/store';
import { dropPending, syncNow, useSheetClients, useSheetPending, useSheetStatus } from '../data/sheetSyncEngine';
import { connectGoogle, disconnectGoogle, googleConfig, readPlanTabs, sheetUrl } from '../lib/gsheets';
import { normalizeLayout } from '../lib/sheetLayouts';
import { PlanImport } from './PlanImport';
import { Card, Icon } from './ui';

const when = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' }) : '');

/** Ustawienia: połączenie z Arkuszami Google (arkusz Fitowa każdego podopiecznego, synchronizowany sam). */
export function GoogleSheetsSettings() {
  const { cloud, ask, toast, db } = useStore();
  const st = useSheetStatus();
  const perClient = useSheetClients();
  const pend = useSheetPending();
  const [busy, setBusy] = useState(false);
  const [cfg, setCfg] = useState<{ connected: boolean; email: string | null; error?: string } | null>(null);
  useEffect(() => {
    if (!cloud) return;
    googleConfig()
      .then((c) => setCfg({ connected: c.connected, email: c.email }))
      .catch((e) => setCfg({ connected: false, email: null, error: e instanceof Error ? e.message : String(e) }));
  }, [cloud, st.connected]);
  if (!cloud) return null;
  const connected = cfg?.connected ?? st.connected;
  return (
    <div className="gs-settings">
      <p className="muted small">
        Każdy aktywny podopieczny z planem dostaje na Twoim Dysku Google arkusz Fitowa (plan, wykonanie i Monitoring). Zmiana planu albo nowy trening w aplikacji trafia do arkusza sama, a zmiany wpisane przez Ciebie w arkuszu
        wracają do planu: dopisane i zmienione ćwiczenia w treningach przed podopiecznym od razu, usunięcia i zmiany w treningach, które już były, po Twoim zatwierdzeniu na pulpicie. Arkusze widzisz tylko Ty.
      </p>
      {cfg?.error && <p className="small warn-text">{cfg.error}</p>}
      {connected ? (
        <>
          <p className="small">
            <Icon name="check" size={14} /> Połączone{cfg?.email ? ` z kontem ${cfg.email}` : ''}.{' '}
            {st.state === 'checking' ? 'Synchronizuję…' : st.state === 'error' ? <span className="warn-text">{st.message}</span> : st.last ? `Ostatnio ${when(st.last)}.` : ''}
          </p>
          {db.clients.some((c) => c.sheet) && (
            <ul className="small gs-clients">
              {db.clients
                .filter((c) => c.sheet)
                .map((c) => {
                  const x = perClient[c.id];
                  const waiting = pend.filter((p) => p.clientId === c.id).length;
                  return (
                    <li key={c.id}>
                      <a href={sheetUrl(c.sheet!.id)} target="_blank" rel="noopener noreferrer">
                        {c.name}
                      </a>
                      {': '}
                      {x?.error ? <span className="warn-text">{x.error}</span> : x?.pushed ? `wysłano ${when(x.pushed)}` : x?.at ? `sprawdzono ${when(x.at)}, bez zmian` : 'czeka na pierwsze sprawdzenie'}
                      {waiting > 0 && <span className="warn-text"> · {waiting} do zatwierdzenia na pulpicie</span>}
                    </li>
                  );
                })}
            </ul>
          )}
          <div className="actions">
            <button type="button" className="btn btn-secondary btn-sm" disabled={st.state === 'checking'} onClick={() => syncNow()}>
              Synchronizuj teraz
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={busy}
              onClick={async () => {
                if (!(await ask('Odłączyć konto Google? Arkusze zostają na Twoim Dysku, ale przestaną się aktualizować.', { confirm: 'Odłącz', danger: false }))) return;
                setBusy(true);
                try {
                  await disconnectGoogle();
                  setCfg({ connected: false, email: null });
                  syncNow();
                  toast('Konto Google odłączone.');
                } catch (e) {
                  toast(e instanceof Error ? e.message : 'Nie udało się odłączyć.');
                } finally {
                  setBusy(false);
                }
              }}
            >
              Odłącz konto Google
            </button>
          </div>
        </>
      ) : (
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={busy || !!cfg?.error}
          onClick={async () => {
            setBusy(true);
            try {
              const email = await connectGoogle();
              setCfg({ connected: true, email });
              toast('Połączono z Google. Tworzę arkusze podopiecznych…');
              syncNow();
            } catch (e) {
              toast(e instanceof Error ? e.message : 'Nie udało się połączyć z Google.');
            } finally {
              setBusy(false);
            }
          }}
        >
          Połącz z Arkuszami Google
        </button>
      )}
    </div>
  );
}

/** Pulpit: zmiany z arkusza, które czekają na zatwierdzenie (usunięcia, treningi, które już były). */
export function SheetPendingCard() {
  const { db, apply, toast } = useStore();
  const list = useSheetPending();
  const [open, setOpen] = useState<{ plan: Plan; rows: string[][] } | null>(null);
  const [busy, setBusy] = useState('');
  const items = list
    .map((p) => ({ p, client: db.clients.find((c) => c.id === p.clientId), plan: db.plans.find((x) => x.id === p.planId) }))
    .filter((x): x is typeof x & { client: NonNullable<typeof x.client>; plan: Plan } => !!x.client?.sheet && !!x.plan);
  if (!items.length && !open) return null;
  return (
    <Card title={`Arkusze Google: do zatwierdzenia (${items.length})`} className="span-2 dash-gs">
      <ul className="rows">
        {items.map(({ p, client, plan }) => (
          <li key={`${p.clientId}:${p.planId}`} className="row row-top">
            <div className="grow">
              <b>{client.name}</b> <span className="muted small">· {plan.name}</span>
              <ul className="small gs-lines">
                {p.lines.slice(0, 4).map((l) => (
                  <li key={l}>{l}</li>
                ))}
                {p.lines.length > 4 && <li className="muted">i jeszcze {p.lines.length - 4}</li>}
              </ul>
            </div>
            <span className="row-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={!!busy}
                onClick={async () => {
                  setBusy(p.planId);
                  try {
                    const raw = p.rows ?? (await readPlanTabs(client.sheet!))[plan.id] ?? [];
                    setOpen({ plan, rows: normalizeLayout([{ name: plan.name, rows: raw }])?.rows ?? raw });
                  } catch (e) {
                    toast(e instanceof Error ? e.message : 'Nie udało się odczytać arkusza.');
                  } finally {
                    setBusy('');
                  }
                }}
              >
                {busy === p.planId ? 'Czytam arkusz…' : 'Przejrzyj'}
              </button>
              <a className="btn btn-ghost btn-sm" href={sheetUrl(client.sheet!.id)} target="_blank" rel="noopener noreferrer">
                Arkusz
              </a>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                title="Zostaw plan jak jest. Arkusz przy następnej synchronizacji wróci do planu z aplikacji."
                onClick={() => {
                  dropPending(p.clientId, p.planId);
                  syncNow();
                }}
              >
                Odrzuć
              </button>
            </span>
          </li>
        ))}
      </ul>
      {open && (
        <PlanImport
          clientId={open.plan.clientId}
          active={open.plan.active}
          target={open.plan}
          align
          initialRows={open.rows}
          source={`Arkusz Google „${open.plan.name}”`}
          onClose={() => setOpen(null)}
          onDone={(np) => {
            const pl = open.plan;
            setOpen(null);
            void apply([put('plans', np)], `Zatwierdzono zmiany z arkusza: ${pl.name}.`).then((ok) => {
              if (!ok) return;
              dropPending(pl.clientId, pl.id);
              syncNow();
            });
          }}
        />
      )}
    </Card>
  );
}
