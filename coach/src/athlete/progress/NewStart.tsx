/** 193. Rekord od powrotu: ekran ćwiczenia z nowym startem i ustawienie daty. Logika: lib/newStart.ts. */
import { useMemo, useState } from 'react';
import '../../styles/zdrowie-postep.css';
import type { Client, ISODate } from '../../domain';
import { Icon } from '../../components/ui';
import { Switch } from '../../components/Switch';
import { useStore } from '../../data/store';
import { newStartOf, prefOf } from '../../lib/athletePrefs';
import { addDays, todayISO } from '../../lib/dates';
import { monthLoc } from '../../lib/monthReport';
import { gapText, returnBoard, returnRecord, suggestStart, type ReturnRecord } from '../../lib/newStart';
import { kgPl, liftList, liftDays } from '../../lib/progressBase';
import { dLong, dShort, ScreenTop } from './parts';
import { useProgress } from './useProgress';

const monthYear = (d: ISODate) => new Date(`${d}T12:00:00`).toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' });

/** Wykres: dawna linia szara, nowa ciemna, między nimi kreska „nowy start”. */
function ReturnChart({ r, from, showLife }: { r: ReturnRecord; from: ISODate; showLife: boolean }) {
  const W = 340;
  const H = 190;
  const base = H - 30;
  const old = showLife ? r.days.filter((d) => d.date < from) : [];
  const now = r.days.filter((d) => d.date >= from);
  const all = [...old, ...now].map((d) => d.load);
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const Y = (v: number) => (hi === lo ? base / 2 + 14 : base - 22 - ((v - lo) / (hi - lo)) * (base - 54));
  const t = (d: ISODate) => new Date(`${d}T12:00:00`).getTime();
  // dwie osie: przerwa jest skrócona, żeby obie linie były czytelne
  const split = old.length ? 210 : 24;
  const part = (list: typeof now, x0: number, x1: number, a: number) => {
    const b = t(list[list.length - 1]?.date ?? from);
    return list.map((d) => [b === a ? x0 : x0 + ((t(d.date) - a) / (b - a)) * (x1 - x0), Y(d.load)] as const);
  };
  const po = old.length ? part(old, 8, 150, t(old[0].date)) : [];
  const pn = part(now, split, W - 14, Math.min(t(from), t(now[0].date)));
  const line = (p: (readonly [number, number])[]) => p.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const topI = r.life ? old.findIndex((d) => d.date === r.life!.date) : -1;
  const end = pn[now.findIndex((d) => d.date === r.best.date)];
  return (
    <svg className="zd-ret" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${r.name}: rekord od powrotu ${kgPl(r.best.load)} kg${r.life && showLife ? `, rekord życia ${kgPl(r.life.load)} kg` : ''}`}>
      <line className="zd-ret-axis" x1={4} x2={old.length ? 156 : W - 4} y1={base} y2={base} />
      {old.length > 0 && <line className="zd-ret-axis is-gap" x1={160} x2={split - 4} y1={base} y2={base} />}
      {old.length > 0 && <line className="zd-ret-axis" x1={split} x2={W - 4} y1={base} y2={base} />}
      {po.length > 1 && <polyline className="zd-ret-old" points={line(po)} />}
      {topI >= 0 && (
        <g>
          <circle className="zd-ret-olddot" cx={po[topI][0]} cy={po[topI][1]} r={4.5} />
          <text className="zd-ret-t" x={Math.min(96, po[topI][0] + 10)} y={po[topI][1] - 7}>
            {kgPl(r.life!.load)} kg
          </text>
        </g>
      )}
      <line className="zd-ret-start" x1={split} x2={split} y1={30} y2={base} />
      <text className="zd-ret-t" x={split + 8} y={38}>
        nowy start
      </text>
      {pn.length > 1 && <polyline className="zd-ret-new" pathLength={1} points={line(pn)} />}
      {end && <circle className="zd-ret-dot" cx={end[0]} cy={end[1]} r={6} />}
      {old.length > 0 && (
        <text className="zd-ret-t" x={4} y={H - 8}>
          {old[0].date.slice(0, 4) === old[old.length - 1].date.slice(0, 4) ? old[0].date.slice(0, 4) : `${old[0].date.slice(0, 4)} do ${old[old.length - 1].date.slice(0, 4)}`}
        </text>
      )}
      <text className="zd-ret-t" x={split} y={H - 8}>
        {monthYear(from)}
      </text>
    </svg>
  );
}

/** Jedno ćwiczenie: najlepszy wynik od powrotu, rekord życia niżej i ciszej. */
export function ReturnDetail({ name, client, back, onBack, onEdit, onAll }: { name: string; client: Client; back: string; onBack: () => void; onEdit: () => void; onAll: () => void }) {
  const { data } = useProgress(client);
  const start = newStartOf(client)!;
  const r = useMemo(() => returnRecord(data.sessions, name, start.from), [data.sessions, name, start.from]);
  const showLife = start.showLife !== false;
  return (
    <>
      <ScreenTop
        back={back}
        onBack={onBack}
        right={
          <button type="button" className="mp-toplink zd-edit" onClick={onEdit}>
            <Icon name="edit" size={16} /> nowy start
          </button>
        }
      />
      {!r ? (
        <div className="mp-card">
          <b>{name}</b>
          <p className="mp-q-text">Od nowego startu nie ma jeszcze zapisu tego ćwiczenia z ciężarem.</p>
        </div>
      ) : (
        <div className="zd zd-return">
          <p className="muted small">{name}</p>
          <p className="zd-best">
            <Icon name="trophy" size={20} /> Najlepszy od powrotu
          </p>
          <p className="zd-big">
            {kgPl(r.best.load)}
            <small>kg</small>
          </p>
          <p className="muted small">
            {dLong(r.best.date)}
            {r.gain > 0 ? `, o ${kgPl(r.gain)} kg więcej niż ${r.first.date.slice(0, 7) === r.best.date.slice(0, 7) ? `${dShort(r.first.date)}` : `w ${monthLoc(r.first.date.slice(0, 7))}`}` : ', pierwszy wynik po powrocie'}
          </p>
          <ReturnChart r={r} from={start.from} showLife={showLife} />
          {showLife && r.life && (
            <p className="zd-life">
              <span className="muted small">Rekord życia, {monthYear(r.life.date)}</span>
              <b>{kgPl(r.life.load)} kg</b>
            </p>
          )}
        </div>
      )}
      <button type="button" className="link small zd-center" onClick={onAll}>
        Wyniki według liczby powtórzeń
      </button>
    </>
  );
}

/** Tablica „Moje rekordy” po ustawieniu nowego startu. */
export function ReturnBoard({ client, onPick }: { client: Client; onPick: (name: string) => void }) {
  const { data } = useProgress(client);
  const start = newStartOf(client)!;
  const rows = useMemo(() => returnBoard(data.sessions, start.from), [data.sessions, start.from]);
  const showLife = start.showLife !== false;
  // ćwiczenia, których po powrocie jeszcze nie było: rekord życia nie ginie
  const rest = useMemo(() => {
    const have = new Set(rows.map((r) => r.name));
    return liftList(data.sessions)
      .filter((l) => !have.has(l.name) && l.count >= 3)
      .slice(0, 8)
      .map((l) => ({ name: l.name, top: liftDays(data.sessions, l.name).reduce((a, d) => (d.load > a.load ? d : a)) }));
  }, [data.sessions, rows]);
  return (
    <>
      {rows.length ? (
        <ul className="mp-card mp-rows">
          {rows.map((r) => (
            <li key={r.name}>
              <button type="button" className="mp-rec" onClick={() => onPick(r.name)}>
                <span className="mp-rec-l">
                  <b>{r.name}</b>
                  <span className="mp-muted mp-small">od powrotu, {dShort(r.best.date)}</span>
                </span>
                <span className="mp-rec-r">
                  <b className="mp-big">
                    {kgPl(r.best.load)} kg × {r.best.reps}
                  </b>
                  {showLife && r.life ? <span className="mp-muted mp-small">rekord życia {kgPl(r.life.load)} kg</span> : <span className="mp-muted mp-small">{r.gain > 0 ? `+${kgPl(r.gain)} kg od powrotu` : 'punkt wyjścia'}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mp-card">
          <b>Liczymy od {dLong(start.from)}</b>
          <p className="mp-q-text">Pierwszy zapisany trening z ciężarem ustawi punkt wyjścia.</p>
        </div>
      )}
      {showLife && rest.length > 0 && (
        <details className="mp-card zd-rest">
          <summary>Rekordy życia w innych ćwiczeniach</summary>
          {rest.map((x) => (
            <p key={x.name} className="zd-life">
              <span className="muted small">
                {x.name}, {monthYear(x.top.date)}
              </span>
              <b>{kgPl(x.top.load)} kg</b>
            </p>
          ))}
        </details>
      )}
    </>
  );
}

const DAYS = (y: number, m: number) => new Date(y, m + 1, 0).getDate();
function shift(iso: ISODate, d: number, m: number): ISODate {
  if (d) return addDays(iso, d);
  const [y, mo, day] = iso.split('-').map(Number);
  const t = new Date(y, mo - 1 + m, 1);
  const dd = Math.min(day, DAYS(t.getFullYear(), t.getMonth()));
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}
/** „3 sierpnia 2026” rozbite na dzień i miesiąc w dopełniaczu. */
const monthGen = (iso: ISODate, year = false) => dLong(iso, year).replace(/^\d+\s*/, '');

export function NewStartSetup({ client, onBack }: { client: Client; onBack: () => void }) {
  const { saveClientEntry } = useStore();
  const { data } = useProgress(client);
  const today = todayISO();
  const cur = prefOf(client, 'newStart');
  const tip = useMemo(() => suggestStart(data.sessions.filter((s) => s.date <= today)), [data.sessions, today]);
  const [date, setDate] = useState<ISODate>(cur?.from ?? tip?.date ?? today);
  const [praise, setPraise] = useState(cur?.praise !== false);
  const [life, setLife] = useState(cur?.showLife !== false);
  const [busy, setBusy] = useState(false);
  const set = (d: ISODate) => setDate(d > today ? today : d);
  const save = async (on: boolean) => {
    setBusy(true);
    const ok = await saveClientEntry(client.id, 'prefs', { id: 'newStart', ...(on ? { from: date } : {}), praise, showLife: life }, on ? `Liczymy od ${dLong(date, true)}. Rekord życia zostaje.` : 'Nowy start wyłączony. Rekordy liczą się z całej historii.');
    setBusy(false);
    if (ok) onBack();
  };
  const side = (k: -1 | 1) => (
    <div className="zd-wheel-side">
      <button type="button" aria-label={k < 0 ? 'Dzień wcześniej' : 'Dzień później'} disabled={k > 0 && date >= today} onClick={() => set(shift(date, k, 0))}>
        {Number(shift(date, k, 0).slice(8))}
      </button>
      <button type="button" aria-label={k < 0 ? 'Miesiąc wcześniej' : 'Miesiąc później'} disabled={k > 0 && date >= today} onClick={() => set(shift(date, 0, k))}>
        {monthGen(shift(date, 0, k))}
      </button>
    </div>
  );
  return (
    <>
      <ScreenTop back="Rekordy" onBack={onBack} />
      <div className="zd zd-setup">
        <p className="zd-q">Od kiedy liczyć na nowo?</p>
        <div
          className="zd-wheel"
          onWheel={(e) => {
            if (Math.abs(e.deltaY) > 8) set(shift(date, e.deltaY > 0 ? 1 : -1, 0));
          }}
        >
          {side(-1)}
          <label className="zd-wheel-now" key={date}>
            <b>{Number(date.slice(8))}</b>
            <span>{monthGen(date, true)}</span>
            <input type="date" aria-label="Dzień nowego startu" max={today} value={date} onChange={(e) => e.target.value && set(e.target.value)} />
          </label>
          {side(1)}
        </div>
        {tip && (
          <p className="muted small">
            {date === tip.date ? 'Aplikacja proponuje ten dzień, bo to pierwszy trening' : `Aplikacja proponuje ${dLong(tip.date, true)}, pierwszy trening`} po {gapText(tip.gap)} przerwy.
          </p>
        )}
        <div className="zd-switches">
          <div className="zd-switch">
            <span>Gratulacje od nowego startu</span>
            <Switch on={praise} label="Gratulacje od nowego startu" onClick={() => setPraise(!praise)} />
          </div>
          <div className="zd-switch">
            <span>Pokazuj też rekord życia</span>
            <Switch on={life} label="Pokazuj też rekord życia" onClick={() => setLife(!life)} />
          </div>
        </div>
        <button type="button" className="btn btn-primary btn-lg btn-block" disabled={busy} onClick={() => void save(true)}>
          {cur?.from ? 'Zapisz' : 'Zaczynam od nowa'}
        </button>
        {cur?.from && (
          <button type="button" className="link small zd-center" disabled={busy} onClick={() => void save(false)}>
            Wyłącz nowy start
          </button>
        )}
      </div>
    </>
  );
}
