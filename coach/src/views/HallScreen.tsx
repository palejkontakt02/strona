import { useEffect, useMemo, useRef, useState } from 'react';
import { useWakeLock } from '../athlete/playerDevice';
import { LiveOutdated, liveJoin, livePollMs, liveScreen, onLiveChange } from '../data/classLive';
import type { Clock } from '../lib/classTimer';
import { sharedNow } from '../lib/classTimer';
import { cleanCode, mmss, screenStations, type LivePublic } from '../lib/groupLive';
import { useNow, useTimerSignals } from './live/bits';
import '../styles/grupa-live.css';

const TOKEN = 'fitowa-hall-token';
const THEME = 'fitowa-hall-theme';
const store = (k: string, v: string | null) => {
  try {
    if (v == null) sessionStorage.removeItem(k);
    else sessionStorage.setItem(k, v);
  } catch {
    // bez pamięci karty: po odświeżeniu trzeba wpisać kod jeszcze raz
  }
};
const read = (k: string) => {
  try {
    return sessionStorage.getItem(k);
  } catch {
    return null;
  }
};

/** Czy adres prosi o ekran sali (`/app/?ekran`). */
export const isHallUrl = (search: string) => new URLSearchParams(search).has('ekran');

/**
 * Ekran sali (83): telewizor albo laptop bez logowania. Łączy się krótkim kodem z telefonu trenera i pokazuje
 * tylko stoper, rundę, stacje z imionami, drużyny i tabelę wyników. Bez ciężarów, nazwisk i uwag zdrowotnych.
 */
export function HallScreen() {
  const [token, setToken] = useState<string | null>(() => read(TOKEN));
  const [code, setCode] = useState(() => cleanCode(new URLSearchParams(location.search).get('ekran') ?? ''));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [dark, setDark] = useState(() => read(THEME) !== 'jasny');
  const [got, setGot] = useState<{ pub: LivePublic; at: number } | null>(null);
  const [lost, setLost] = useState(false);
  const misses = useRef(0);
  const now = useNow(!!got, 200);
  useWakeLock(!!token);

  // jasny / ciemny: istniejące motywy aplikacji, tylko na czas ekranu sali
  useEffect(() => {
    const root = document.documentElement;
    const prev = root.dataset.palette;
    root.dataset.palette = dark ? 'mono' : 'biel';
    store(THEME, dark ? 'ciemny' : 'jasny');
    return () => {
      if (prev) root.dataset.palette = prev;
      else delete root.dataset.palette;
    };
  }, [dark]);

  useEffect(() => {
    if (!token) return;
    let stop = false;
    const tick = async () => {
      try {
        const r = await liveScreen(token);
        if (stop) return;
        if (!r) {
          // tuż po otwarciu zajęć stan może jeszcze nie być wysłany: kilka prób, potem prośba o nowy kod
          if (++misses.current >= 4) {
            store(TOKEN, null);
            setToken(null);
            setGot(null);
            setErr('Ten kod już nie działa. Wpisz nowy kod z telefonu trenera.');
          }
          return;
        }
        misses.current = 0;
        setLost(false);
        setGot({ pub: r.pub, at: Date.now() - r.age });
      } catch (e) {
        if (stop) return;
        if (e instanceof LiveOutdated) setErr(e.message);
        setLost(true);
      }
    };
    void tick();
    const i = window.setInterval(() => void tick(), livePollMs());
    const off = onLiveChange(() => void tick());
    return () => {
      stop = true;
      window.clearInterval(i);
      off();
    };
  }, [token]);

  const pub = got?.pub;
  const clock: Clock = useMemo(() => (got ? { pos: got.pub.clock.pos, at: got.at, on: got.pub.clock.on, ...(got.pub.clock.hold != null ? { hold: got.pub.clock.hold } : {}) } : { pos: 0, at: 0, on: false }), [got]);
  const st = useMemo(() => (pub ? sharedNow(pub.cfg, clock, now) : null), [pub, clock, now]);
  useTimerSignals(st ?? IDLE, !!pub && !pub.ended && pub.clock.on && pub.mode !== 'list', { sound: !!pub?.sound, countdown: !!pub?.countdown });

  const join = async () => {
    setBusy(true);
    setErr('');
    try {
      const r = await liveJoin(code);
      if (r === 'bad') setErr('Nie ma zajęć z takim kodem. Sprawdź kod na telefonie trenera.');
      else if (r === 'busy') setErr('Za dużo prób. Odczekaj kilka minut i wpisz kod jeszcze raz.');
      else {
        misses.current = 0;
        store(TOKEN, r.token);
        setToken(r.token);
      }
    } catch (e) {
      setErr(e instanceof LiveOutdated ? e.message : 'Brak połączenia. Sprawdź internet i spróbuj jeszcze raz.');
    } finally {
      setBusy(false);
    }
  };
  const leave = () => {
    store(TOKEN, null);
    setToken(null);
    setGot(null);
    setCode('');
  };
  const tools = (
    <span className="row-inline">
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDark(!dark)}>
        {dark ? 'Jasny' : 'Ciemny'}
      </button>
      {typeof document.documentElement.requestFullscreen === 'function' && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => undefined)}>
          Pełny ekran
        </button>
      )}
      {token && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={leave}>
          Rozłącz
        </button>
      )}
    </span>
  );

  if (!token)
    return (
      <div className="gl-hall">
        <div className="gl-hall-top">
          <b>Ekran sali</b>
          {tools}
        </div>
        <form
          className="gl-hall-join"
          onSubmit={(e) => {
            e.preventDefault();
            if (code.length === 6 && !busy) void join();
          }}
        >
          <h1>Wpisz kod zajęć</h1>
          <p className="muted">Trener widzi go w swoim telefonie: „Ekran i telefony”. Kod działa do końca zajęć.</p>
          <input className="input" inputMode="numeric" autoComplete="off" aria-label="Kod zajęć, 6 cyfr" value={code} onChange={(e) => setCode(cleanCode(e.target.value))} placeholder="000000" autoFocus />
          {err && <p className="auth-error">{err}</p>}
          <button type="submit" className="btn btn-primary btn-lg" disabled={code.length !== 6 || busy}>
            {busy ? 'Łączę…' : 'Połącz'}
          </button>
          <p className="small muted">Na tym ekranie będą tylko imiona, stoper i stacje.</p>
        </form>
      </div>
    );
  if (!pub || !st)
    return (
      <div className="gl-hall">
        <div className="gl-hall-top">
          <b>Ekran sali</b>
          {tools}
        </div>
        <p className="gl-hall-msg">{lost ? 'Brak połączenia. Próbuję dalej…' : 'Łączę z zajęciami…'}</p>
      </div>
    );
  if (pub.ended)
    return (
      <div className="gl-hall">
        <div className="gl-hall-top">
          <b>{pub.name}</b>
          {tools}
        </div>
        <p className="gl-hall-msg">
          <b>Koniec zajęć.</b>
          <br />
          Dzięki za dziś!
        </p>
        {pub.table && <Table t={pub.table} />}
      </div>
    );

  const started = pub.clock.on || pub.clock.pos > 0;
  const stations = pub.mode === 'stations' && pub.stations?.length ? screenStations(pub, st.shift) : null;
  const rest = pub.mode === 'list' && pub.list?.rest != null ? Math.max(0, Math.ceil(pub.list.rest - (now - got!.at) / 1000)) : null;
  const more = !!stations || !!pub.teams || !!pub.table;
  return (
    <div className={`gl-hall ${more ? 'has-more' : ''}`}>
      <div className="gl-hall-top">
        <b>{pub.name}</b>
        <span>{lost ? 'brak połączenia, stoper liczy dalej' : pub.mode === 'list' && pub.list ? `seria ${pub.list.set} z ${pub.list.sets}` : !st.done && st.rounds > 1 ? `runda ${st.round} z ${st.rounds}` : ''}</span>
        {tools}
      </div>
      {pub.mode === 'list' && pub.list ? (
        <div className={`gl-hall-face ${rest ? 'rest' : ''}`} role="timer" aria-live="off">
          <span className="gl-hall-label">{rest ? 'Przerwa' : 'Teraz'}</span>
          {rest ? <b className="gl-hall-digits">{mmss(rest)}</b> : <b className="gl-hall-digits gl-hall-ex">{pub.list.ex}</b>}
          <span className="gl-hall-next">{rest ? `potem: ${pub.list.ex}, seria ${pub.list.set}` : `seria ${pub.list.set} z ${pub.list.sets}`}</span>
        </div>
      ) : (
        <div className={`gl-hall-face ${st.kind === 'rest' && !st.done ? 'rest' : ''}`} role="timer" aria-live="off">
          <span className="gl-hall-label">{st.done ? 'Koniec' : !started ? 'Gotowi' : !pub.clock.on && !st.waiting ? 'Pauza' : st.title}</span>
          <b className="gl-hall-digits">{st.done ? 'koniec' : mmss(st.left)}</b>
          <span className="gl-bar" aria-hidden="true">
            <i style={{ width: `${Math.round((st.done ? 1 : st.frac) * 100)}%` }} />
          </span>
          {!st.done && st.next && <span className="gl-hall-next">{st.next}</span>}
        </div>
      )}
      {stations && (
        <div className="gl-hall-grid">
          {stations.map((x) => (
            <div key={x.n} className="gl-hall-st">
              <span className="gl-cap">Stacja {x.n}</span>
              <b>{x.name}</b>
              <span>{x.names.length ? x.names.join(', ') : 'wolna'}</span>
            </div>
          ))}
        </div>
      )}
      {pub.teams && (
        <div className="gl-hall-grid">
          {pub.teams.map((t, i) => (
            <div key={i} className="gl-hall-st">
              <span className="gl-cap">{t.title}</span>
              <b>{t.names.join(', ')}</b>
            </div>
          ))}
        </div>
      )}
      {pub.table && <Table t={pub.table} />}
    </div>
  );
}

const IDLE = { kind: 'work', title: '', left: 0, total: 0, frac: 0, round: 1, rounds: 1, station: 1, stations: 1, shift: 0, step: 0, next: '', waiting: false, done: false } as const;

function Table({ t }: { t: NonNullable<LivePublic['table']> }) {
  return (
    <table className="gl-hall-table">
      <caption className="gl-cap">{t.title}</caption>
      <tbody>
        {t.rows.map((r, i) => (
          <tr key={i}>
            <td>{r.place}.</td>
            <td>{r.name}</td>
            <td>{r.text}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
