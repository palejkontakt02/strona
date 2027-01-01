import { useState } from 'react';
import { Sheet } from '../components/Sheet';
import { SheetHead, useNow } from '../components/ChatLater';
import { Icon } from '../components/ui';
import { useStore } from '../data/store';
import type { BadDayPlan, Client } from '../domain';
import { ACTION_LEN, BAD_DAY_ACTIONS, badDayNow, badDaySentence, planHasDays, sinceWords } from '../lib/chatOps';
import { useOwnApp } from './ownApp';
import '../styles/rozmowa.css';

/* „Plan na gorszy dzień” (194): własne słowa, które wracają tylko wtedy, gdy trening nadal czeka. */

const shown = (t: string) => t.replace(/^0/, '');

/** Całe podkreślone „19:00” otwiera wybór godziny (sama ikonka zegara jest ukryta). */
function openPicker(el: HTMLInputElement) {
  try {
    el.showPicker?.();
  } catch {
    /* starsza przeglądarka: wpisanie z klawiatury */
  }
}

/** Wejście w ustawieniach, w grupie „Plan”. */
export function BadDayEntry({ client }: { client: Client }) {
  const own = useOwnApp();
  const [open, setOpen] = useState(false);
  if (!own) return null;
  return (
    <>
      <button type="button" className="btn btn-secondary btn-block ath-set-row" onClick={() => setOpen(true)}>
        <Icon name="heart" size={18} /> Mój plan na gorszy dzień{client.badDay ? `: ${shown(client.badDay.time)}` : ''}
      </button>
      {open && <BadDaySheet client={client} onClose={() => setOpen(false)} />}
    </>
  );
}

export function BadDaySheet({ client, onClose }: { client: Client; onClose: () => void }) {
  const { db, chatOp, toast, cloud } = useStore();
  const dated = planHasDays(db.plans.filter((p) => p.clientId === client.id));
  const cur = client.badDay;
  const [time, setTime] = useState(cur?.time ?? '19:00');
  const [kind, setKind] = useState<BadDayPlan['kind']>(cur?.kind ?? 'two');
  const [own, setOwn] = useState(cur?.kind === 'own' ? cur.action : '');
  const [busy, setBusy] = useState(false);
  const action = kind === 'own' ? own.replace(/\s+/g, ' ').trim() : BAD_DAY_ACTIONS.find((a) => a.kind === kind)!.text;
  const okTime = /^\d{2}:\d{2}$/.test(time) && time >= '06:00' && time <= '21:55';
  const save = async (plan: BadDayPlan | null) => {
    setBusy(true);
    const ok = await chatOp({ t: 'badDay', clientId: client.id, plan }, 'Plan na gorszy dzień');
    setBusy(false);
    if (!ok) return;
    toast(plan ? 'Umowa zapisana.' : 'Plan na gorszy dzień usunięty.');
    onClose();
  };
  return (
    <Sheet label="Mój plan na gorszy dzień" onClose={onClose}>
      <SheetHead title="Mój plan na gorszy dzień" onClose={onClose} />
      <p className="bad-sen">
        Jeśli do{' '}
        <label className="bad-time">
          <u>{okTime ? shown(time) : time || '…'}</u>
          <input type="time" aria-label="Godzina" onClick={(e) => openPicker(e.currentTarget)} min="06:00" max="21:55" step={300} value={time} onChange={(e) => setTime(e.target.value)} />
        </label>{' '}
        nie zacznę treningu, to zrobię <u key={action}>{action || '…'}</u> i na tym koniec.
      </p>
      {!okTime && (
        <p className="small warn-text" role="alert">
          Wybierz godzinę od 6:00 do 21:55.
        </p>
      )}
      <p className="muted small">Inni kończą to tak</p>
      <div className="sch-chips" role="group" aria-label="Co zrobię">
        {BAD_DAY_ACTIONS.map((a) => (
          <button key={a.kind} type="button" className={`chip-btn${kind === a.kind ? ' active' : ''}`} aria-pressed={kind === a.kind} onClick={() => setKind(a.kind)}>
            {a.text}
          </button>
        ))}
        <button type="button" className={`chip-btn${kind === 'own' ? ' active' : ''}`} aria-pressed={kind === 'own'} onClick={() => setKind('own')}>
          własne słowa
        </button>
      </div>
      {kind === 'own' && (
        <label className="field">
          <span className="small">Zrobię…</span>
          <input className="input" maxLength={ACTION_LEN} value={own} onChange={(e) => setOwn(e.target.value)} placeholder="np. 10 minut rozciągania" />
        </label>
      )}
      <button type="button" className="btn btn-primary btn-lg btn-block" disabled={busy || !action || !okTime} onClick={() => void save({ time, action, kind, at: new Date().toISOString() })}>
        {busy ? 'Zapisuję…' : 'Umowa ze sobą'}
      </button>
      {cur && (
        <button type="button" className="btn btn-ghost btn-block" disabled={busy} onClick={() => void save(null)}>
          Usuń plan
        </button>
      )}
      {!dated && <p className="small warn-text">Twój plan nie ma jeszcze ustawionych dni treningów, więc nie wiadomo, kiedy trening czeka. Przypomnienie zacznie działać, gdy trener je wpisze.</p>}
      <p className="muted small">
        {cloud
          ? 'Przypomnimy Ci Twoje słowa najwyżej raz dziennie i tylko wtedy, gdy trening z planu nadal czeka. Potrzebne są włączone powiadomienia. Gdy trwa Twoja cisza nocna, zobaczysz je tylko tutaj, na ekranie Dziś.'
          : 'Wersja próbna nie wysyła powiadomień. O tej godzinie Twoje słowa pokażą się na ekranie Dziś, jeśli trening z planu nadal czeka.'}
      </p>
    </Sheet>
  );
}

/** Na Dziś po ustalonej godzinie, gdy trening nadal czeka. Samo znika po treningu. */
export function BadDayCard({ client, waiting, min }: { client: Client; waiting: boolean; /** Szacowany czas dwóch pierwszych ćwiczeń. */ min?: number | null }) {
  const now = useNow(30_000, !!client.badDay);
  const p = client.badDay;
  if (!p || !badDayNow(p, waiting, new Date(now))) return null;
  return (
    <section className="bad-card" aria-label="Twój plan na gorszy dzień">
      <b>„{badDaySentence(p)}”</b>
      <span>
        Twoje słowa {sinceWords(p.at, new Date(now))}.{p.kind === 'two' && min ? ` Ok. ${min} min.` : ''}
      </span>
    </section>
  );
}
