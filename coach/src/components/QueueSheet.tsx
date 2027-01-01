import { useState } from 'react';
import { changeLabel, type Rejected } from '../data/callQueue';
import { useStore } from '../data/store';
import { fmtBytes } from '../lib/offlineFilms';
import { callItem, changeItem, clock, reasonText, sinceText } from '../lib/queueView';
import { todayISO } from '../lib/dates';
import { Sheet } from './Sheet';
import { Icon } from './ui';
import '../styles/kolejka.css';

function download(list: Rejected[]) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(list, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `fitowa-niewyslane-${todayISO()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** „Co czeka w telefonie”: u góry to, co jest tylko tutaj, na dole to, co już doszło. Nic nie znika bez zgody. */
export function QueueSheet({ online, trainer, onClose }: { online: boolean; trainer?: boolean; onClose: () => void }) {
  const { waiting, rejected, sentLog, sendPending, retryRejected, dropRejected, ask } = useStore();
  const [busy, setBusy] = useState<string | null>(null);
  const here = waiting.length + rejected.length;
  const run = async (key: string, f: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(key);
    try {
      await f();
    } finally {
      setBusy(null);
    }
  };
  return (
    <Sheet label="Co czeka w telefonie" onClose={onClose}>
      <div className="qs">
        <section className="qs-here" aria-label="Tylko w tym telefonie">
          <div className="qs-head">
            <span>
              tylko w tym
              <br />
              telefonie
            </span>
            <b key={here} className="qs-n">
              {here}
            </b>
          </div>
          <ul>
            {rejected.map((r) => {
              const it = r.change ? changeItem(r.change) : r.call ? callItem(r.call) : { icon: 'clipboard', label: r.label };
              return (
                <li key={r.id} className="qs-bad">
                  <div className="qs-row">
                    <Icon name={it.icon} size={18} />
                    <span>{it.label}</span>
                    <small>{fmtBytes(new Blob([JSON.stringify(r.change ?? r.call ?? null)]).size)}</small>
                  </div>
                  <p>{reasonText(r.error)}</p>
                  <div className="qs-acts">
                    <button type="button" className="qs-btn is-main" disabled={!!busy} onClick={() => void run(r.id, () => retryRejected(r.id))}>
                      {busy === r.id ? 'Wysyłam' : 'Ponów'}
                    </button>
                    <button type="button" className="qs-btn" onClick={() => download([r])}>
                      Pobierz
                    </button>
                    <button
                      type="button"
                      className="qs-btn"
                      onClick={async () => {
                        if (await ask(`Usunąć „${r.change ? changeLabel(r.change) : r.label}”? Nie da się tego odzyskać, chyba że wcześniej pobierzesz.`, { confirm: 'Usuń' })) dropRejected(r.id);
                      }}
                    >
                      Usuń
                    </button>
                  </div>
                </li>
              );
            })}
            {waiting.map((w) => (
              <li key={w.key} className="qs-row">
                <Icon name={w.icon} size={18} />
                <span>{w.label}</span>
                <small>{sinceText(w.at)}</small>
              </li>
            ))}
            {here === 0 && <li className="qs-none">Nic nie czeka.</li>}
          </ul>
        </section>
        <section className="qs-there" aria-label={trainer ? 'Wysłane' : 'U trenera'}>
          <div className="qs-head">
            <span>{trainer ? 'wysłane' : 'u trenera'}</span>
            <b key={sentLog.length} className={`qs-n ${sentLog.length ? '' : 'is-zero'}`}>
              {sentLog.length}
            </b>
          </div>
          <ul>
            {sentLog.map((s) => (
              <li key={s.key} className="qs-row qs-in">
                <Icon name={s.icon} size={18} />
                <span>{s.label}</span>
                <small>{clock(s.sentAt)}</small>
              </li>
            ))}
          </ul>
        </section>
        {waiting.length > 0 ? (
          <>
            <button type="button" className="btn btn-primary btn-lg" disabled={!!busy || !online} onClick={() => void run('all', sendPending)}>
              <Icon name="up" size={18} /> {busy === 'all' ? 'Wysyłam' : 'Wyślij teraz'}
            </button>
            <p className="qs-hint">{online ? 'Zostaw aplikację otwartą do końca wysyłania' : 'Brak internetu. Wyślę, gdy wróci połączenie i otworzysz aplikację'}</p>
          </>
        ) : (
          <p className="qs-hint">{rejected.length ? 'Bez Twojej zgody nic nie zniknie' : 'Wszystko wysłane'}</p>
        )}
        {rejected.length > 1 && (
          <button type="button" className="btn btn-ghost" onClick={() => download(rejected)}>
            Pobierz wszystkie nieprzyjęte
          </button>
        )}
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Zamknij
        </button>
      </div>
    </Sheet>
  );
}
