/**
 * Pulpit trenera, jedna karta „Postępy”: ostrzeżenia o przeciążeniu (75: nagły skok objętości wobec średniej
 * z 4 tygodni, z gotową propozycją lżejszego tygodnia) i wejście do panelu „Jak komu idzie” (146: wszyscy
 * podopieczni w jednej tabeli z jednym sygnałem i następnym krokiem). Liczenie: lib/overload.ts, lib/progressTrend.ts.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Client } from '../domain';
import { useSendMessage } from '../components/Chat';
import { LighterWeekModal } from '../components/LighterWeek';
import { Avatar, Card, Modal } from '../components/ui';
import { useCan } from '../data/access';
import { put } from '../data/db';
import { plansOf, sessionsOf } from '../data/ops';
import { useStore } from '../data/store';
import { fmtDay, plural } from '../format';
import { addDays, todayISO } from '../lib/dates';
import { mainLiftRow, sinceMonth } from '../lib/liftAnswer';
import { weekIndexAt, type LighterMode } from '../lib/lighterWeek';
import { currentPlan } from '../lib/plan';
import { lighterEstimate, overload, OVERLOAD_DEFAULT, OVERLOAD_STEPS, overloadKey, type Overload } from '../lib/overload';
import { signedPl, type RangeKey } from '../lib/progressBase';
import { PEOPLE_SORTS, peopleRow, ROW_ACTION_LABEL, SIGNAL_LABEL, sortPeople, type PeopleRow, type PeopleSort, type RowAction } from '../lib/progressTrend';
import { withReviewed } from '../lib/reviewQueue';
import { useNav } from '../nav';
import { RangePick, Spark } from '../athlete/progress/parts';
import { progressDataOf } from '../athlete/progress/useProgress';
import '../styles/postep-trener.css';
import '../styles/wykres-odpowiedz.css';

const TH_KEY = 'fitowa-overload-threshold';
const nf0 = (v: number) => Math.round(v).toLocaleString('pl-PL');
const pctText = (v: number | null) => (v == null ? 'brak' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v * 100))}%`);
const firstName = (c: Client) => c.name.trim().split(/\s+/)[0];

function loadThreshold(): number {
  try {
    const v = Number(localStorage.getItem(TH_KEY));
    return OVERLOAD_STEPS.includes(v as (typeof OVERLOAD_STEPS)[number]) ? v : OVERLOAD_DEFAULT;
  } catch {
    return OVERLOAD_DEFAULT;
  }
}

export function ProgressDashCard() {
  const { db } = useStore();
  const { openClient } = useNav();
  const readOnly = useCan().staff;
  const today = todayISO();
  const [threshold, setThresholdState] = useState(loadThreshold);
  const [board, setBoard] = useState(false);
  const clients = useMemo(() => db.clients.filter((c) => c.status === 'aktywny'), [db.clients]);
  const warns = useMemo(
    () =>
      clients
        .map((c) => ({ client: c, o: overload(sessionsOf(db, c.id), today, threshold) }))
        .filter((x): x is { client: Client; o: Overload } => !!x.o && !(x.client.reviewed ?? []).includes(overloadKey(x.o.week)))
        .sort((a, b) => b.o.pct - a.o.pct),
    [clients, db, today, threshold],
  );
  const rows = useMemo(() => clients.map((c) => ({ client: c, name: c.name, row: peopleRow(progressDataOf(db, c), today, '8w') })), [clients, db, today]);
  const count = (s: PeopleRow['signal']) => rows.filter((r) => r.row.signal === s).length;
  const setThreshold = (v: number) => {
    setThresholdState(v);
    try {
      localStorage.setItem(TH_KEY, String(v));
    } catch {
      // bez pamięci przeglądarki: próg do końca wizyty
    }
  };
  if (!clients.length) return null;
  return (
    <Card
      title="Postępy"
      className="span-2 pb-card"
      action={
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setBoard(true)}>
          Jak komu idzie
        </button>
      }
    >
      <div className="pb-counts">
        <span>
          <b>{count('back')}</b> cofa się
        </span>
        <span>
          <b>{count('flat')}</b> stoi
        </span>
        <span>
          <b>{count('forward')}</b> idzie do przodu
        </span>
        {count('nodata') > 0 && (
          <span className="muted">
            <b>{count('nodata')}</b> za mało danych
          </span>
        )}
      </div>
      <LiftList clients={clients} onOpen={(id) => openClient(id, 'Monitoring')} />
      {warns.map(({ client, o }) => (
        <OverloadWarn key={client.id} client={client} o={o} readOnly={readOnly} />
      ))}
      <p className="muted small pb-foot">
        {warns.length ? 'Ostrzeżenie pojawia się, gdy tydzień przekracza średnią z 4 poprzednich o ponad' : 'Bez skoków obciążenia. Ostrzeżenie pojawi się, gdy tydzień przekroczy średnią z 4 poprzednich o ponad'}{' '}
        <select className="input input-sm pb-th" value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} aria-label="Próg ostrzeżenia o przeciążeniu">
          {OVERLOAD_STEPS.map((s) => (
            <option key={s} value={s}>
              {Math.round(s * 100)}%
            </option>
          ))}
        </select>
      </p>
      {board && <BoardModal onClose={() => setBoard(false)} />}
    </Card>
  );
}

/* ---------- 233: siła wszystkich w jednej liście, każda linia kończy się odpowiedzią ---------- */

function LiftList({ clients, onOpen }: { clients: Client[]; onOpen: (id: string) => void }) {
  const { db } = useStore();
  const today = todayISO();
  const from = addDays(today, -70);
  const [all, setAll] = useState(false);
  const rows = useMemo(
    () =>
      clients
        .flatMap((client) => {
          const row = mainLiftRow(sessionsOf(db, client.id), from, today);
          return row ? [{ client, row }] : [];
        })
        .sort((a, b) => b.row.diff / b.row.first.load - a.row.diff / a.row.first.load),
    [clients, db, from, today],
  );
  // linie rysują się jedna po drugiej, gdy lista jest na ekranie
  const box = useRef<HTMLDivElement>(null);
  const [go, setGo] = useState(false);
  const any = rows.length > 0;
  useEffect(() => {
    const el = box.current;
    if (!el || go) return;
    if (typeof IntersectionObserver === 'undefined') return setGo(true);
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && (setGo(true), io.disconnect()), { threshold: 0.25 });
    io.observe(el);
    return () => io.disconnect();
  }, [go, any]);
  if (!any) return null;
  const LIMIT = 4;
  return (
    <div className={`ll ${go ? 'is-go' : ''}`} ref={box}>
      <div className="ll-head">
        <h4>Siła {sinceMonth(from)}</h4>
        <span className="mp-pill">główne ćwiczenie</span>
      </div>
      <ul>
        {(all ? rows : rows.slice(0, LIMIT)).map(({ client, row }, i) => (
          <li key={client.id} style={{ ['--d' as string]: Math.min(i, 8) }}>
            <button type="button" onClick={() => onOpen(client.id)} aria-label={`${client.name}, ${row.name}: ${row.load}, ${row.text}`}>
              <Avatar name={client.name} size={34} />
              <span className="ll-name">
                <b>{client.name}</b>
                <small>{row.name}</small>
              </span>
              <LiftLine pts={row.pts.map((p) => p.load)} record={row.record} />
              <span className="ll-val">
                <b>{row.load}</b>
                <small>{row.text}</small>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {rows.length > LIMIT && (
        <button type="button" className="btn btn-ghost btn-sm" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Pokaż mniej' : `Pokaż wszystkich (${rows.length})`}
        </button>
      )}
    </div>
  );
}

function LiftLine({ pts, record }: { pts: number[]; record: boolean }) {
  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const X = (i: number) => 4 + (i * 210) / (pts.length - 1);
  const Y = (v: number) => (max === min ? 20 : 34 - ((v - min) / (max - min)) * 27);
  return (
    <svg className={`ll-line ${record ? 'is-record' : ''}`} viewBox="0 0 220 40" aria-hidden="true">
      <polyline pathLength={1} points={pts.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ')} />
      <circle cx={X(pts.length - 1)} cy={Y(pts[pts.length - 1])} r={4} />
    </svg>
  );
}

/* ---------- 75: ostrzeżenie o przeciążeniu ---------- */

const MODES: [LighterMode, string][] = [
  ['sets', 'mniej serii'],
  ['load', '−15% ciężaru'],
  ['both', 'jedno i drugie'],
];

function OverloadWarn({ client, o, readOnly }: { client: Client; o: Overload; readOnly: boolean }) {
  const { db, apply } = useStore();
  const { openClient } = useNav();
  const [mode, setMode] = useState<LighterMode>('sets');
  const [lighter, setLighter] = useState(false);
  const [write, setWrite] = useState(false);
  const max = Math.max(...o.bars.map((b) => b.y), o.avg);
  const lessSets = Math.max(1, Math.round(o.sets * 0.6));
  const unit = o.unit === 'kg' ? 'kg' : 'pkt';
  // plan realizowany po terminie nie ma tygodnia z tą datą: wtedy lżejszy jest najbliższy tydzień planu
  const plan = currentPlan(plansOf(db, client.id));
  const byDate = !!plan && weekIndexAt(plan, o.lighterFrom) != null;
  const leave = () => void apply([put('clients', { ...client, reviewed: withReviewed(client.reviewed, overloadKey(o.week)) })], 'Plan zostaje bez zmian. Karta wróci przy kolejnym skoku.');
  return (
    <div className="pb-warn">
      <div className="pb-warn-chart">
        <div className="pb-warn-head">
          <button type="button" className="pb-person" onClick={() => openClient(client.id, 'Monitoring')}>
            <Avatar name={client.name} size={28} />
            <b>{client.name}</b>
          </button>
          <span className="mp-pill">skok {pctText(o.pct)}</span>
        </div>
        <span className="muted small">{o.unit === 'kg' ? 'Łączny ciężar w tygodniu (kg)' : 'Obciążenie tygodnia (wysiłek × minuty)'}</span>
        <div className="pb-bars" role="img" aria-label={`Ostatnie 5 tygodni: ${o.bars.map((b) => nf0(b.y)).join(', ')} ${unit}. Średnia z 4 tygodni: ${nf0(o.avg)} ${unit}.`}>
          <span className="pb-avg" style={{ bottom: `${20 + (o.avg / max) * 0.78 * 168}px` }}>
            <i>
              średnia z 4 tygodni: {nf0(o.avg)}
            </i>
          </span>
          {o.bars.map((b, i) => (
            <span key={b.x} className="pb-bar">
              <span className={`pb-bar-fill ${i === o.bars.length - 1 ? 'is-hot' : ''}`} style={{ height: `${Math.max(4, (b.y / max) * 78)}%` }}>
                <b>{nf0(b.y)}</b>
              </span>
              <small>{fmtDay(b.x)}</small>
            </span>
          ))}
        </div>
        <p className="muted small">{o.reason}</p>
      </div>
      <div className="pb-warn-fix mp">
        <b>{byDate ? `Propozycja: lżejszy tydzień od ${new Date(`${o.lighterFrom}T12:00:00`).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' })}` : 'Propozycja: lżejszy najbliższy tydzień planu'}</b>
        <div className="mp-kvs">
          <div className="mp-kv">
            <span>Serie robocze</span>
            <b>{mode === 'load' ? 'bez zmian' : o.sets > 0 ? `−40% · ${o.sets} → ${lessSets}` : '−40%'}</b>
          </div>
          <div className="mp-kv">
            <span>Ciężary</span>
            <b>{mode === 'sets' ? 'bez zmian' : '−15%'}</b>
          </div>
          <div className="mp-kv">
            <span>Szacowana objętość</span>
            <b>
              ok. {nf0(lighterEstimate(o.avg, mode))} {unit}
            </b>
          </div>
        </div>
        <div className="chips" role="group" aria-label="Jak lżej">
          {MODES.map(([k, l]) => (
            <button key={k} type="button" className={`chip ${mode === k ? 'active' : ''}`} aria-pressed={mode === k} onClick={() => setMode(k)}>
              {l}
            </button>
          ))}
        </div>
        {!readOnly && (
          <>
            <button type="button" className="btn btn-primary btn-block" onClick={() => setLighter(true)}>
              Ustaw lżejszy tydzień
            </button>
            <div className="mp-two pb-two">
              <button type="button" className="btn btn-secondary" onClick={() => setWrite(true)}>
                Napisz do: {firstName(client)}
              </button>
              <button type="button" className="btn btn-secondary" onClick={leave}>
                Zostaw plan
              </button>
            </div>
          </>
        )}
      </div>
      {lighter && <LighterWeekModal clientIds={[client.id]} onClose={() => setLighter(false)} initial={byDate ? { pick: 'date', date: o.lighterFrom, mode } : { pick: 'current', mode }} />}
      {write && <WriteModal client={client} onClose={() => setWrite(false)} text={`Cześć ${firstName(client)}, w ostatnim tygodniu wyszło dużo więcej pracy niż zwykle (${pctText(o.pct)} wobec średniej). Jak się czujesz? Proponuję lżejszy kolejny tydzień.`} />}
    </div>
  );
}

function WriteModal({ client, text, onClose }: { client: Client; text: string; onClose: () => void }) {
  const send = useSendMessage(client, true);
  const [body, setBody] = useState(text);
  return (
    <Modal
      title={`Wiadomość: ${client.name}`}
      onClose={onClose}
      submitLabel="Wyślij"
      onSubmit={async () => {
        if (!body.trim()) return false;
        if (!(await send(body, { okMessage: 'Wiadomość wysłana.' }))) return false;
        onClose();
        return true;
      }}
    >
      <label className="field">
        <span>Treść</span>
        <textarea className="input" rows={5} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} />
      </label>
    </Modal>
  );
}

/* ---------- 146: jak komu idzie ---------- */

const BOARD_RANGES: RangeKey[] = ['4w', '8w', '3m'];

function BoardModal({ onClose }: { onClose: () => void }) {
  const { db } = useStore();
  const { openClient } = useNav();
  const today = todayISO();
  const [range, setRange] = useState<RangeKey>('8w');
  const [sort, setSort] = useState<PeopleSort>('react');
  const [all, setAll] = useState(false);
  const [write, setWrite] = useState<Client | null>(null);
  const clients = useMemo(() => db.clients.filter((c) => c.status === 'aktywny').sort((a, b) => a.name.localeCompare(b.name, 'pl')), [db.clients]);
  const rows = useMemo(() => clients.map((c) => ({ client: c, name: c.name, row: peopleRow(progressDataOf(db, c), today, range) })), [clients, db, today, range]);
  const sorted = useMemo(() => sortPeople(rows, sort), [rows, sort]);
  const LIMIT = 8;
  const shown = all ? sorted : sorted.slice(0, LIMIT);
  const count = (s: PeopleRow['signal']) => rows.filter((r) => r.row.signal === s).length;
  const act = (c: Client, a: RowAction) => {
    if (a === 'write') return setWrite(c);
    if (a === 'call' && c.phone) {
      window.location.href = `tel:${c.phone.replace(/\s+/g, '')}`;
      return;
    }
    onClose();
    openClient(c.id, a === 'plan' ? 'Plan' : a === 'food' ? 'Nawyki i żywienie' : a === 'call' ? 'Profil' : 'Monitoring');
  };
  return (
    <>
    <Modal title="Jak komu idzie" onClose={onClose} wide>
      <div className="pb-board mp">
        <p className="muted small">
          {new Date(`${today}T12:00:00`).toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' })} · {clients.length} {plural(clients.length, 'osoba', 'osoby', 'osób')}
        </p>
        <RangePick keys={BOARD_RANGES} value={range} onChange={setRange} />
        <div className="pb-counts pb-counts-big">
          <span className="pb-c-back">
            <b>{count('back')}</b> cofa się
          </span>
          <span className="pb-c-flat">
            <b>{count('flat')}</b> stoi
          </span>
          <span className="pb-c-fwd">
            <b>{count('forward')}</b> idzie do przodu
          </span>
        </div>
        <div className="chips" role="group" aria-label="Sortowanie">
          {PEOPLE_SORTS.map(([k, l]) => (
            <button key={k} type="button" className={`chip ${sort === k ? 'active' : ''}`} aria-pressed={sort === k} onClick={() => setSort(k)}>
              {l}
            </button>
          ))}
        </div>
        <div className="pb-table" role="table" aria-label="Postępy podopiecznych">
          <div className="pb-row pb-head" role="row">
            <span role="columnheader">Osoba</span>
            <span role="columnheader">Siła</span>
            <span role="columnheader">Masa</span>
            <span role="columnheader">Frekw.</span>
            <span role="columnheader">Sygnał</span>
            <span role="columnheader" className="sr-only">
              Następny krok
            </span>
          </div>
          {shown.map(({ client, row }) => (
            <div key={client.id} className="pb-row" role="row">
              <span role="cell" className="pb-who">
                <Avatar name={client.name} size={30} />
                <button type="button" className="pb-name" onClick={() => (onClose(), openClient(client.id, 'Monitoring'))}>
                  {client.name}
                </button>
              </span>
              <span role="cell" className="pb-num" data-l="Siła">
                <b className={row.strengthPct == null ? 'mp-c-muted' : row.strengthPct > 0.005 ? 'mp-c-ok' : row.strengthPct < -0.005 ? 'mp-c-bad' : ''}>{pctText(row.strengthPct)}</b>
                <Spark pts={row.spark} w={44} h={18} tone="muted" />
              </span>
              <span role="cell" className="pb-num" data-l="Masa">
                <b className={`mp-c-${row.weightTone}`}>{row.weightDelta == null ? 'brak' : `${row.weightDelta === 0 ? '0,0' : signedPl(row.weightDelta)} kg`}</b>
              </span>
              <span role="cell" className="pb-num" data-l="Frekw.">
                <b>{row.attPct == null ? 'brak' : `${Math.round(row.attPct * 100)}%`}</b>
              </span>
              <span role="cell">
                <span className={`mp-pill pb-sig-${row.signal}`}>{SIGNAL_LABEL[row.signal]}</span>
              </span>
              <span role="cell" className="pb-act">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => act(client, row.action)}>
                  {ROW_ACTION_LABEL[row.action]}
                </button>
              </span>
              <span role="cell" className="pb-reason muted small">
                {row.reason}
              </span>
            </div>
          ))}
        </div>
        {!all && sorted.length > LIMIT && (
          <button type="button" className="btn btn-ghost btn-block" onClick={() => setAll(true)}>
            Pokaż pozostałych {sorted.length - LIMIT}
          </button>
        )}
        <p className="muted small">Masa na zielono, gdy idzie w stronę celu tej osoby. Siła: średnia zmiana w głównych ćwiczeniach. Frekwencja: zrobione treningi z planu.</p>
      </div>
    </Modal>
    {/* poza formularzem panelu: okno wiadomości ma własny formularz */}
    {write && <WriteModal client={write} onClose={() => setWrite(null)} text={`Cześć ${firstName(write)}, `} />}
    </>
  );
}
