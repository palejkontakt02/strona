import { useState } from 'react';
import { Sheet } from '../../components/Sheet';
import { Icon } from '../../components/ui';
import { screenUrl } from '../../data/classLive';
import { uid } from '../../format';
import { firstName } from '../../lib/groups';
import {
  GUEST_HEALTH, LEAVE_REASONS, active, addGuest, freeStation, inList, joinLate, joinText, leave, phonesOn, roundInfo, roundsOf, setTab, setsOf, shiftNow, stationsAt, timeline,
  type LiveState, type MemberTicks,
} from '../../lib/groupLive';
import { stationAt } from '../../lib/classTimer';
import { SheetTop, Toggle, Who, type Up } from './bits';

const hhmm = (ms: number) => new Date(ms).toLocaleTimeString('pl-PL', { hour: 'numeric', minute: '2-digit' });

/* ---------- gość bez konta: szybkie dodanie (94) ---------- */

export function GuestSheet({ s, up, onClose }: { s: LiveState; up: Up; onClose: () => void }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [health, setHealth] = useState<string>('brak');
  const [own, setOwn] = useState('');
  const [consent, setConsent] = useState(false);
  const live = s.phase === 'live';
  return (
    <Sheet label="Dodaj gościa" onClose={onClose}>
      <SheetTop title="Dodaj gościa" sub="Bez konta. Ćwiczy z grupą jak każdy, a po zajęciach możesz go zaprosić na tydzień próbny." onClose={onClose} />
      <label className="gl-field">
        <span>Imię</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={60} />
      </label>
      <label className="gl-field">
        <span>Telefon (do zaproszenia, nieobowiązkowy)</span>
        <input className="input" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} />
      </label>
      <span className="gl-field">
        <span>Uwagi zdrowotne</span>
      </span>
      <div className="chips gl-chips">
        {GUEST_HEALTH.map((h) => (
          <button key={h} type="button" className={`chip ${health === h ? 'active' : ''}`} onClick={() => setHealth(h)}>
            {h}
          </button>
        ))}
        <button type="button" className={`chip ${health === 'inne' ? 'active' : ''}`} onClick={() => setHealth('inne')} aria-label="Inna uwaga zdrowotna">
          + inne
        </button>
      </div>
      {health === 'inne' && <input className="input" value={own} onChange={(e) => setOwn(e.target.value)} placeholder="np. nadgarstek, astma" maxLength={120} />}
      <label className="gl-consent">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>Gość potwierdził, że ćwiczy na własną odpowiedzialność i zgadza się na zapis wyników.</span>
      </label>
      <button
        type="button"
        className="btn btn-primary btn-block btn-lg"
        disabled={!name.trim() || !consent}
        onClick={() => {
          up((x) => addGuest(x, { name, phone, health: health === 'inne' ? own : health, consent }, `guest-${uid()}`, Date.now(), roundInfo(x, Date.now()).round));
          onClose();
        }}
      >
        {live ? 'Dodaj do zajęć' : 'Dodaj do listy'}
      </button>
    </Sheet>
  );
}

/* ---------- spóźniony dołącza, ktoś wychodzi wcześniej (91) ---------- */

export function PeopleSheet({ s, up, now, wide, onGuest, onClose }: { s: LiveState; up: Up; now: number; wide: boolean; onGuest: () => void; onClose: () => void }) {
  const [join, setJoin] = useState<string | null>(null);
  const [out, setOut] = useState<string | null>(null);
  const tl = timeline(s, now);
  if (join) return <JoinSheet s={s} up={up} now={now} pid={join} onClose={() => setJoin(null)} />;
  if (out) return <LeaveSheet s={s} up={up} now={now} pid={out} onClose={() => setOut(null)} />;
  const waiting = s.people.filter((p) => p.mark !== 'in' || p.leftAt);
  return (
    <Sheet label="Osoby na zajęciach" onClose={onClose}>
      <SheetTop title="Osoby" sub={`na sali teraz: ${active(s).length}`} onClose={onClose} />
      {waiting.length > 0 && (
        <>
          <span className="gl-cap">Czekają na dołączenie</span>
          <ul className="rows">
            {waiting.map((p, i) => (
              <li key={p.id} className="row gl-prow">
                <Who name={p.name} i={i} />
                <b className="grow">{firstName(p.name)}</b>
                <span className={`gl-mini ${p.mark === 'late' ? 'warn' : ''}`}>{p.leftAt ? `wyjście ${hhmm(p.leftAt)}` : p.mark === 'late' ? 'spóźni się' : 'nie ma'}</span>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setJoin(p.id)}>
                  {p.leftAt ? 'Wraca' : 'Dołącz'}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <span className="gl-cap">Na sali</span>
      <ul className="rows">
        {active(s).map((p, i) => (
          <li key={p.id} className="row gl-prow">
            <Who name={p.name} i={i} />
            <span className="grow">
              <b>{firstName(p.name)}</b>
              {p.guest && <span className="gl-mini">gość</span>}
              {p.joinedAt && <span className="small muted"> · od {hhmm(p.joinedAt)}</span>}
            </span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOut(p.id)}>
              Wychodzi
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="btn btn-ghost btn-block" onClick={onGuest}>
        + Dodaj gościa
      </button>
      {(wide || true) && s.startedAt && (
        <div className="gl-tl">
          <span className="gl-cap">Kto był kiedy</span>
          <div className="gl-tl-axis small muted">
            <span>{hhmm(tl.t0)}</span>
            <span>{hhmm(tl.t1)}</span>
          </div>
          {tl.rows.map((r) => (
            <div key={r.id} className="gl-tl-row">
              <b className="ellipsis">{r.name}</b>
              <span className="gl-tl-bar">
                {r.from != null && r.to != null && <i className={r.left ? 'left' : ''} style={{ left: `${r.from * 100}%`, width: `${Math.max(1, (r.to - r.from) * 100)}%` }} />}
                <em style={{ left: `${tl.now * 100}%` }} />
              </span>
              <span className="small muted">{r.text}</span>
            </div>
          ))}
        </div>
      )}
    </Sheet>
  );
}

function JoinSheet({ s, up, now, pid, onClose }: { s: LiveState; up: Up; now: number; pid: string; onClose: () => void }) {
  const p = s.people.find((x) => x.id === pid)!;
  const { round, rounds } = roundInfo(s, now);
  const [from, setFrom] = useState<'now' | 'next'>(round < rounds ? 'next' : 'now');
  const shift = shiftNow(s, now);
  const n = Math.max(1, s.stations.length);
  const free = stationAt(freeStation(s, shift), shift, n);
  const [st, setSt] = useState<number | null>(null);
  const [other, setOther] = useState(false);
  const stations = stationsAt(s, shift);
  const onList = inList(s);
  const circuit = !onList && s.timer.mode === 'circuit' && s.stations.length > 0;
  const fromRound = from === 'now' ? round : Math.min(rounds, round + 1);
  const first = firstName(p.name);
  return (
    <Sheet label={`${first} dołącza`} onClose={onClose}>
      <div className="between gl-sheet-top">
        <span className="gl-cellwho">
          <Who name={p.name} />
          <b>{first} dołącza</b>
        </span>
        <span className="small muted num">{hhmm(now)}</span>
      </div>
      <span className="gl-field">
        <span>Zaczyna od</span>
      </span>
      <div className="chips gl-chips">
        <button type="button" className={`chip ${from === 'now' ? 'active' : ''}`} onClick={() => setFrom('now')}>
          {onList ? 'tej serii' : 'tej rundy'} ({round})
        </button>
        {round < rounds && (
          <button type="button" className={`chip ${from === 'next' ? 'active' : ''}`} onClick={() => setFrom('next')}>
            {onList ? 'serii' : 'rundy'} {round + 1}
          </button>
        )}
      </div>
      {circuit && (
        <>
          <span className="gl-field">
            <span>Stacja</span>
          </span>
          <div className="chips gl-chips">
            {!other ? (
              <>
                <button type="button" className={`chip ${st == null ? 'active' : ''}`} onClick={() => setSt(null)}>
                  {free + 1} · {stations[free]?.name} ({stations[free]?.people.length ? 'najmniej osób' : 'wolne miejsce'})
                </button>
                <button type="button" className="chip" onClick={() => setOther(true)}>
                  inna
                </button>
              </>
            ) : (
              stations.map((x, i) => (
                <button key={x.exId} type="button" className={`chip ${(st ?? free) === i ? 'active' : ''}`} onClick={() => setSt(i)}>
                  {x.n} · {x.name}
                </button>
              ))
            )}
          </div>
        </>
      )}
      <div className="gl-hint">
        <span className="small muted">Co się zapisze</span>
        <p>{joinText(fromRound, rounds, onList)}</p>
      </div>
      <button
        type="button"
        className="btn btn-primary btn-block btn-lg"
        onClick={() => {
          up((x) => joinLate(x, pid, { fromRound, ...(st != null ? { station: st } : {}) }, Date.now()));
          onClose();
        }}
      >
        Dołącz: {first}
      </button>
    </Sheet>
  );
}

function LeaveSheet({ s, up, now, pid, onClose }: { s: LiveState; up: Up; now: number; pid: string; onClose: () => void }) {
  const p = s.people.find((x) => x.id === pid)!;
  const [why, setWhy] = useState<string>(LEAVE_REASONS[0]);
  const { rounds } = roundInfo(s, now);
  const first = firstName(p.name);
  const sets = setsOf(s, pid);
  return (
    <Sheet label={`${first} wychodzi`} onClose={onClose}>
      <div className="between gl-sheet-top">
        <span className="gl-cellwho">
          <Who name={p.name} />
          <b>{first} wychodzi</b>
        </span>
        <span className="small muted num">{hhmm(now)}</span>
      </div>
      <div className="gl-hint">
        <span className="small muted">Co się zapisze</span>
        <p>
          <b>
            {inList(s) ? '' : `${roundsOf(s, pid)} z ${rounds + (s.base ?? 0)} rund · `}{sets} {sets === 1 ? 'seria' : sets > 1 && sets < 5 ? 'serie' : 'serii'}
          </b>
        </p>
        <p className="small muted">Obecność zaliczona. Reszta zajęć nie liczy się jako pominięta.</p>
      </div>
      <span className="gl-field">
        <span>Powód (opcjonalnie)</span>
      </span>
      <div className="chips gl-chips">
        {LEAVE_REASONS.map((r) => (
          <button key={r} type="button" className={`chip ${why === r ? 'active' : ''}`} onClick={() => setWhy(r)}>
            {r}
          </button>
        ))}
      </div>
      <p className="small muted">Pozostałe osoby zostają na swoich stacjach. Rozstawienie poprawisz przyciskiem „Przesuń osobę”.</p>
      <button
        type="button"
        className="btn btn-primary btn-block btn-lg"
        onClick={() => {
          up((x) => leave(x, pid, why, Date.now()));
          onClose();
        }}
      >
        Zapisz i wypuść: {first}
      </button>
    </Sheet>
  );
}

/* ---------- ekran sali (83), telefony uczestników (90) i samodzielne odhaczanie (87) ---------- */

export function ConnSheet({ s, up, now, ticks, synced, error, onCode, onClose }: { s: LiveState; up: Up; now: number; ticks: Record<string, MemberTicks>; synced: boolean; error: string; onCode: () => Promise<void>; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const phones = phonesOn(s, ticks, now).length;
  const scr = s.screen;
  return (
    <Sheet label="Ekran sali i telefony" onClose={onClose}>
      <SheetTop title="Ekran na sali" sub={`Na telewizorze albo laptopie otwórz ${screenUrl().replace(/^https?:\/\//, '')} i wpisz kod.`} onClose={onClose} />
      {error && <p className="auth-error small">{error}</p>}
      {scr ? (
        <>
          <div className="gl-code">
            <b className="num">{scr.code}</b>
            <span className="small muted">kod ważny do końca zajęć</span>
          </div>
          <div className="gl-set">
            <Toggle label="Stoper i runda" on disabled onChange={() => undefined} />
            <Toggle label="Kto na której stacji" on={scr.stations} onChange={(v) => up((x) => (x.screen ? { ...x, screen: { ...x.screen, stations: v } } : x))} />
            <Toggle label="Tabela wyników" hint="ostatni test z zakładki „Wyniki”" on={scr.table} onChange={(v) => up((x) => (x.screen ? { ...x, screen: { ...x.screen, table: v } } : x))} />
          </div>
          <p className="small muted">Na ekranie są tylko imiona. Ciężary, nazwiska i uwagi zdrowotne zostają u Ciebie.</p>
        </>
      ) : (
        <button
          type="button"
          className="btn btn-primary btn-block btn-lg"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void onCode().finally(() => setBusy(false));
          }}
        >
          <Icon name="link" size={16} /> Pokaż kod dla ekranu sali
        </button>
      )}
      <h3 className="gl-h3">Telefony uczestników</h3>
      <div className="gl-set">
        <Toggle label="Stoper i własna stacja w aplikacji" hint="Każdy widzi tylko swoje ćwiczenie i swój ciężar." on={s.share} onChange={(v) => up((x) => ({ ...x, share: v, ...(v ? {} : { self: false }) }))} />
        <Toggle label="Uczestnicy odhaczają sami" hint="Tylko na tych zajęciach. Dochodzi zakładka „Tablica”." on={s.self} onChange={(v) => up((x) => (v ? { ...setTab(x, 'board'), self: true, share: true } : { ...x, self: false, tab: x.tab === 'board' ? (inList(x) ? 'list' : 'stations') : x.tab }))} />
      </div>
      <p className="small muted">
        {!synced ? 'Połączenie nie jest jeszcze aktywne.' : `Połączone telefony: ${phones} z ${active(s).filter((p) => !p.guest).length}.`} Uczestnik otwiera swoją aplikację i widzi kartę „Zajęcia trwają”.
      </p>
    </Sheet>
  );
}
