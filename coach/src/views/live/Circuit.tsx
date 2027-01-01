import { useEffect, useState } from 'react';
import { Sheet } from '../../components/Sheet';
import { Empty, Icon } from '../../components/ui';
import { useStore } from '../../data/store';
import { SHARED_MODES, clockPos, nextRound, normCircuit, nudge, reclock, sharedNow, skipPhase, type SharedCfg, type SharedMode } from '../../lib/classTimer';
import { firstName } from '../../lib/groups';
import { absRound, active, board, exFlagged, flagOf, inList, moveTo, phonesOn, resetTimer, setDone, setStations, stationOf, stationsAt, toggleTimer, type LiveState, type MemberTicks } from '../../lib/groupLive';
import { AddExSheet, VariantSheet, type ModeProps } from './ListMode';
import { Flag, SheetTop, Stepper, TimerFace, Toggle, Who, type Up } from './bits';

const setTimer = (up: Up, f: (t: SharedCfg) => SharedCfg) => up((s) => {
  const timer = f(s.timer);
  return { ...s, timer, clock: reclock(timer, s.clock, Date.now(), s.timer) };
});
const resetTo = (up: Up, mode: SharedMode) => up((s) => resetTimer(s, mode, Date.now()));

/* ---------- tryb stacji: obwód z rotacją (82) i znaczki zdrowotne w trakcie (92) ---------- */

export function StationsMode({ s, up, now, wide, notes }: ModeProps) {
  const [cfg, setCfg] = useState(false);
  const [moving, setMoving] = useState<string | 'pick' | null>(null);
  const [variant, setVariant] = useState<{ pid: string; exId: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const started = s.clock.on || clockPos(s.clock, now) > 0;
  useEffect(() => {
    if (s.timer.mode !== 'circuit' && !started) resetTo(up, 'circuit');
  }, [s.timer.mode, started, up]);

  if (!s.stations.length)
    return (
      <>
        <Empty>Obwód nie ma jeszcze stacji. Każde ćwiczenie zajęć to jedna stacja.</Empty>
        <button type="button" className="btn btn-primary btn-block" onClick={() => setAdding(true)}>
          + Dodaj ćwiczenie
        </button>
        {adding && <AddExSheet up={up} onClose={() => setAdding(false)} />}
      </>
    );
  if (s.timer.mode !== 'circuit')
    return (
      <div className="card gl-note">
        <p>Stoper chodzi teraz w trybie {SHARED_MODES.find(([m]) => m === s.timer.mode)?.[1]}. Stacje z rotacją potrzebują trybu „Obwód”.</p>
        <button type="button" className="btn btn-primary" onClick={() => resetTo(up, 'circuit')}>
          Przełącz stoper na obwód
        </button>
      </div>
    );

  const st = sharedNow(s.timer, s.clock, now);
  const c = normCircuit(s.timer.circuit);
  const stations = stationsAt(s, st.shift, absRound(s, st.round));
  const moveNow = st.kind === 'rest' && !st.done;
  const flagged = active(s).filter((p) => notes[p.id] || s.pain[p.id]);
  const after = stationsAt(s, st.shift + 1, absRound(s, st.round));
  const chips = (
    <div className="chips gl-chips">
      <button type="button" className="chip" onClick={() => setCfg(true)}>
        praca {c.work} s
      </button>
      <button type="button" className="chip" onClick={() => setCfg(true)}>
        przerwa {c.rest} s
      </button>
      <button type="button" className="chip" onClick={() => setCfg(true)}>
        {c.rounds} {c.rounds === 1 ? 'runda' : c.rounds < 5 ? 'rundy' : 'rund'}
      </button>
      <button type="button" className={`chip ${c.auto ? 'active' : ''}`} onClick={() => setTimer(up, (t) => ({ ...t, circuit: { ...t.circuit, auto: true } }))}>
        zmiana sama
      </button>
      <button type="button" className={`chip ${!c.auto ? 'active' : ''}`} onClick={() => setTimer(up, (t) => ({ ...t, circuit: { ...t.circuit, auto: false } }))}>
        na przycisk
      </button>
    </div>
  );
  const face = (
    <TimerFace
      st={st}
      running={s.clock.on}
      started={started}
      extra={
        wide && !st.done ? (
          <span className="small muted">
            stacja {st.station} z {st.stations} w tej rundzie
          </span>
        ) : undefined
      }
    />
  );
  const buttons = (
    <div className="gl-actions">
      <button type="button" className="btn btn-secondary btn-lg" onClick={() => up((x) => toggleTimer(x, Date.now()))}>
        {st.done ? 'Od nowa' : s.clock.on ? 'Pauza' : started ? 'Wznów' : 'Start'}
      </button>
      {wide && (
        <button type="button" className="btn btn-secondary btn-lg" onClick={() => setMoving('pick')}>
          Przesuń osobę
        </button>
      )}
      <button type="button" className="btn btn-primary btn-lg grow" disabled={st.done || !started} onClick={() => up((x) => ({ ...x, clock: skipPhase(x.timer, x.clock, Date.now()) }))}>
        {moveNow ? 'Zaczynamy pracę' : st.waiting || !wide ? 'Zmień stacje' : 'Zmień stacje teraz'}
      </button>
    </div>
  );
  return (
    <>
      {wide ? (
        <div className="gl-split">
          {face}
          <div className="card gl-cfgcard">
            <span className="gl-cap">Ustawienia obwodu</span>
            {chips}
          </div>
        </div>
      ) : (
        face
      )}
      <div className={wide ? 'gl-stgrid' : 'card gl-stlist'}>
        {stations.map((x, i) => {
          const exFlag = x.people.some((p) => s.pain[p.id]) ? 'pain' : x.people.some((p) => exFlagged(notes[p.id], x.name) || p.eff.variant) ? 'card' : null;
          return wide ? (
            <div key={x.exId} className="card gl-st">
              <div className="gl-st-head">
                <span className="gl-num">{x.n}</span>
                <b className="grow">{x.name}</b>
                <Flag kind={exFlag} />
              </div>
              {x.people.map((p, k) => (
                <button key={p.id} type="button" className="gl-st-person" onClick={() => setVariant({ pid: p.id, exId: x.exId })}>
                  <Who name={s.people.find((q) => q.id === p.id)?.name ?? p.name} i={i + k} size={24} />
                  <span className="grow">
                    <b>{p.name}</b> <Flag kind={flagOf(s, notes, p.id)} title={s.pain[p.id]?.note ?? notes[p.id]?.tag} />
                    {p.guest && <span className="gl-mini">gość</span>}
                    {(p.eff.variant || s.pain[p.id] || exFlagged(notes[p.id], x.name)) && (
                      <span className={`gl-st-why ${s.pain[p.id] ? 'pain' : ''}`}>
                        {[s.pain[p.id] ? `ból: ${s.pain[p.id].note}` : notes[p.id]?.tag, p.eff.variant ? p.eff.name.toLowerCase() : 'tu bez zmian'].filter(Boolean).join(': ')}
                      </span>
                    )}
                  </span>
                  <span className="small muted">{p.dose}</span>
                </button>
              ))}
              {x.people.length === 0 && <span className="small muted">wolna stacja</span>}
            </div>
          ) : (
            <div key={x.exId} className="gl-strow">
              <span className="gl-num">{x.n}</span>
              <span className="grow">
                <b>{x.name}</b>
                <span className="gl-strow-people small muted">
                  {x.people.length === 0 && 'wolna stacja'}
                  {x.people.map((p, k) => (
                    <button key={p.id} type="button" className={k > 0 ? 'sep' : ''} onClick={() => setVariant({ pid: p.id, exId: x.exId })}>
                      {p.name}
                      {p.guest ? ' (gość)' : ''}
                      {p.eff.variant ? `: ${p.eff.name.toLowerCase()}` : ''} {p.eff.skip ? 'pomija' : p.eff.load ? p.dose.split(' × ')[0] : ''}
                    </button>
                  ))}
                </span>
              </span>
              <Flag kind={exFlag} />
            </div>
          );
        })}
      </div>
      {!wide && chips}
      {wide && flagged.length > 0 && (
        <div className="gl-split">
          <div className="card gl-legend">
            <p>
              <Flag kind="card" /> <b>Uwaga z karty</b>: uraz albo przeciwwskazanie
            </p>
            <p>
              <Flag kind="pain" /> <b>Ból zgłoszony dziś</b> na zajęciach
            </p>
          </div>
          {!st.done && (
            <div className="gl-hint">
              <span className="small muted">Po następnej zmianie</span>
              <p>
                {flagged
                  .map((p) => {
                    const stn = after.find((x) => x.people.some((q) => q.id === p.id));
                    const me = stn?.people.find((q) => q.id === p.id);
                    if (!stn || !me) return '';
                    const warn = exFlagged(notes[p.id], stn.name) && !me.eff.variant && !me.eff.skip;
                    return `${firstName(p.name)} trafi na: ${stn.name.toLowerCase()}. ${warn ? 'Uwaga, to ćwiczenie jest na liście do unikania.' : me.eff.variant ? `Robi ${me.eff.name.toLowerCase()}.` : 'Nic do zmiany.'}`;
                  })
                  .filter(Boolean)
                  .join(' ')}
              </p>
            </div>
          )}
        </div>
      )}
      {!wide && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMoving('pick')}>
          Przesuń osobę na inną stację
        </button>
      )}
      {buttons}
      {cfg && (
        <Sheet label="Ustawienia obwodu" onClose={() => setCfg(false)}>
          <SheetTop title="Ustawienia obwodu" sub="Zmiana działa od razu, także na ekranie sali." onClose={() => setCfg(false)} />
          <Stepper label="Praca" unit=" s" value={c.work} min={10} max={300} step={5} set={(v) => setTimer(up, (t) => ({ ...t, circuit: { ...t.circuit, work: v } }))} />
          <Stepper label="Przerwa i zmiana" unit=" s" value={c.rest} min={0} max={120} step={5} set={(v) => setTimer(up, (t) => ({ ...t, circuit: { ...t.circuit, rest: v } }))} />
          <Stepper label="Rundy" value={c.rounds} min={1} max={10} set={(v) => setTimer(up, (t) => ({ ...t, circuit: { ...t.circuit, rounds: v } }))} />
          <Toggle label="Zmiana stacji sama" hint="Wyłączone: po pracy stoper czeka na Twoje dotknięcie." on={c.auto} onChange={(v) => setTimer(up, (t) => ({ ...t, circuit: { ...t.circuit, auto: v } }))} />
          <span className="gl-cap">Stacje</span>
          <ul className="rows">
            {s.ex.map((e) => {
              const on = s.stations.includes(e.id);
              return (
                <li key={e.id} className="row">
                  <button type="button" className="gl-toggle" role="switch" aria-checked={on} disabled={started || (on && s.stations.length === 1)} onClick={() => up((x) => setStations(x, x.ex.map((y) => y.id).filter((id) => (id === e.id ? !on : x.stations.includes(id)))))}>
                    <span className="grow">{e.name}</span>
                    <span className={`gl-pill ${on ? 'on' : ''}`}>{on ? `stacja ${s.stations.indexOf(e.id) + 1}` : 'poza obwodem'}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {started && <p className="small muted">Listę stacji zmienisz przed startem stopera.</p>}
          <button type="button" className="btn btn-ghost btn-block" disabled={started} onClick={() => (setCfg(false), setAdding(true))}>
            + Dodaj ćwiczenie
          </button>
        </Sheet>
      )}
      {moving && (
        <Sheet label="Przesuń osobę" onClose={() => setMoving(null)}>
          <SheetTop title="Przesuń osobę" sub={moving === 'pick' ? 'Wybierz osobę, potem stację.' : `${firstName(s.people.find((p) => p.id === moving)?.name ?? '')}: na którą stację?`} onClose={() => setMoving(null)} />
          {moving === 'pick' ? (
            <div className="chips gl-chips">
              {active(s).map((p) => (
                <button key={p.id} type="button" className="chip" onClick={() => setMoving(p.id)}>
                  {firstName(p.name)} · stacja {stationOf(s, p.id, st.shift) + 1}
                </button>
              ))}
            </div>
          ) : (
            <ul className="rows">
              {stations.map((x, i) => (
                <li key={x.exId} className="row">
                  <button
                    type="button"
                    className="gl-toggle"
                    onClick={() => {
                      up((y) => moveTo(y, moving, i, sharedNow(y.timer, y.clock, Date.now()).shift));
                      setMoving(null);
                    }}
                  >
                    <span className="gl-num">{x.n}</span>
                    <span className="grow">{x.name}</span>
                    <span className="small muted">{x.people.length ? x.people.map((p) => p.name).join(', ') : 'wolna'}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Sheet>
      )}
      {variant && <VariantSheet s={s} up={up} notes={notes} pid={variant.pid} exId={variant.exId} round={absRound(s, st.round)} onClose={() => setVariant(null)} />}
      {adding && <AddExSheet up={up} onClose={() => setAdding(false)} />}
    </>
  );
}

/* ---------- wspólny stoper rund (90) ---------- */

export function TimerMode({ s, up, now, wide, ticks, synced, onConn }: ModeProps & { ticks: Record<string, MemberTicks>; synced: boolean; onConn: () => void }) {
  const { ask } = useStore();
  const st = sharedNow(s.timer, s.clock, now);
  const started = s.clock.on || clockPos(s.clock, now) > 0;
  const t = s.timer;
  const phones = phonesOn(s, ticks, now);
  const change = async (m: SharedMode) => {
    if (m === t.mode) return;
    if (started && !st.done && !(await ask('Zmienić tryb stopera? Ten, który teraz chodzi, zatrzyma się i nowy zacznie od początku. Zapisane serie zostają.', { confirm: 'Zmień tryb', danger: false }))) return;
    resetTo(up, m);
  };
  const without = active(s).filter((p) => !phones.includes(p.id));
  const sees = phones.length;
  const cfg =
    t.mode === 'circuit' ? (
      <>
        <Stepper label="Praca" unit=" s" value={t.circuit.work} min={10} max={300} step={5} disabled={started} set={(v) => setTimer(up, (x) => ({ ...x, circuit: { ...x.circuit, work: v } }))} />
        <Stepper label="Przerwa" unit=" s" value={t.circuit.rest} min={0} max={120} step={5} disabled={started} set={(v) => setTimer(up, (x) => ({ ...x, circuit: { ...x.circuit, rest: v } }))} />
        <Stepper label="Rundy" value={t.circuit.rounds} min={1} max={10} disabled={started} set={(v) => setTimer(up, (x) => ({ ...x, circuit: { ...x.circuit, rounds: v } }))} />
      </>
    ) : t.mode === 'emom' ? (
      <>
        <Stepper label="Nowa runda co" unit=" s" value={t.emom.every} min={20} max={300} step={10} disabled={started} set={(v) => setTimer(up, (x) => ({ ...x, emom: { ...x.emom, every: v } }))} />
        <Stepper label="Rundy" value={t.emom.rounds} min={1} max={40} disabled={started} set={(v) => setTimer(up, (x) => ({ ...x, emom: { ...x.emom, rounds: v } }))} />
      </>
    ) : t.mode === 'amrap' ? (
      <Stepper label="Czas" unit=" min" value={t.amrap.minutes} min={1} max={60} disabled={started} set={(v) => setTimer(up, (x) => ({ ...x, amrap: { minutes: v } }))} />
    ) : (
      <>
        <Stepper label="Praca" unit=" s" value={t.tabata.work} min={5} max={120} step={5} disabled={started} set={(v) => setTimer(up, (x) => ({ ...x, tabata: { ...x.tabata, work: v } }))} />
        <Stepper label="Przerwa" unit=" s" value={t.tabata.rest} min={0} max={120} step={5} disabled={started} set={(v) => setTimer(up, (x) => ({ ...x, tabata: { ...x.tabata, rest: v } }))} />
        <Stepper label="Rundy" value={t.tabata.rounds} min={1} max={20} disabled={started} set={(v) => setTimer(up, (x) => ({ ...x, tabata: { ...x.tabata, rounds: v } }))} />
      </>
    );
  const controls = (
    <>
      <div className="gl-three">
        <button type="button" className="btn btn-secondary" disabled={!started || st.done} onClick={() => up((x) => ({ ...x, clock: nudge(x.timer, x.clock, Date.now(), -10) }))}>
          −10 s
        </button>
        <button type="button" className="btn btn-secondary" disabled={!started || st.done} onClick={() => up((x) => ({ ...x, clock: nudge(x.timer, x.clock, Date.now(), 10) }))}>
          +10 s
        </button>
        <button type="button" className="btn btn-secondary" aria-label={t.mode === 'circuit' ? 'Następna stacja' : 'Następna runda'} disabled={!started || st.done || t.mode === 'amrap'} onClick={() => up((x) => ({ ...x, clock: nextRound(x.timer, x.clock, Date.now()) }))}>
          {t.mode === 'circuit' ? 'Stacja ›' : 'Runda ›'}
        </button>
      </div>
    </>
  );
  const big = (
    <button type="button" className="btn btn-primary btn-lg btn-block gl-big" onClick={() => up((x) => toggleTimer(x, Date.now()))}>
      {st.done ? 'Od nowa' : s.clock.on ? 'Pauza dla wszystkich' : started ? 'Wznów dla wszystkich' : 'Start dla wszystkich'}
    </button>
  );
  const settings = (
    <div className="card gl-set">
      <Toggle label="Odliczanie 3, 2, 1 przed zmianą" on={s.opts.countdown} onChange={(v) => up((x) => ({ ...x, opts: { ...x.opts, countdown: v } }))} />
      <Toggle label="Dźwięk przy zmianie" hint="Także na telefonach uczestników i na ekranie sali." on={s.opts.sound} onChange={(v) => up((x) => ({ ...x, opts: { ...x.opts, sound: v } }))} />
      <button type="button" className="gl-toggle" onClick={onConn}>
        <span className="grow">Ekran na sali i telefony</span>
        <span className={`gl-pill ${s.screen ? 'on' : ''}`}>{s.screen ? `kod ${s.screen.code}` : 'połącz'}</span>
      </button>
    </div>
  );
  const head = (
    <div className="between gl-timer-head">
      <div className="chips gl-chips">
        {SHARED_MODES.map(([m, label]) => (
          <button key={m} type="button" className={`chip ${t.mode === m ? 'active' : ''}`} onClick={() => void change(m)}>
            {label}
          </button>
        ))}
      </div>
      <span className={`gl-pill ${sees ? 'on' : ''}`}>{!synced ? 'tylko tutaj' : sees ? `widzi ${sees} ${sees === 1 ? 'osoba' : sees < 5 ? 'osoby' : 'osób'}` : 'nikt nie patrzy'}</span>
    </div>
  );
  if (wide)
    return (
      <>
        {head}
        <div className="gl-split wide-timer">
          <div className="gl-col">
            <TimerFace st={st} running={s.clock.on} started={started} />
            {controls}
            {big}
          </div>
          <div className="gl-col">
            {!started ? (
              <div className="card gl-set">
                <span className="gl-cap">Ustawienia</span>
                {cfg}
              </div>
            ) : (
              st.rounds > 1 && (
                <div className="card gl-plan">
                  <span className="gl-cap">Plan rund</span>
                  <ul className="rows">
                    {Array.from({ length: Math.min(st.rounds, 12) }, (_, i) => (
                      <li key={i} className="row">
                        <span className={`grow ${i + 1 === st.round && !st.done ? 'b' : ''}`}>Runda {i + 1}</span>
                        {i + 1 < st.round || st.done ? <span className="gl-pill on">zrobiona</span> : i + 1 === st.round ? <span className="gl-pill now">teraz</span> : <span className="small muted">{t.mode === 'circuit' ? `${t.circuit.work} s / ${t.circuit.rest} s` : t.mode === 'tabata' ? `${t.tabata.work} s / ${t.tabata.rest} s` : `${t.emom.every} s`}</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              )
            )}
            <div className="card gl-conn">
              <div className="between">
                <span className="gl-cap">Połączeni</span>
                <span className="small muted">
                  {phones.length} {phones.length === 1 ? 'telefon' : phones.length > 1 && phones.length < 5 ? 'telefony' : 'telefonów'}
                </span>
              </div>
              <div className="gl-avs">
                {phones.map((id, i) => (
                  <Who key={id} name={s.people.find((p) => p.id === id)?.name ?? ''} i={i} />
                ))}
              </div>
              {without.length > 0 && <p className="small muted">{without.map((p) => firstName(p.name)).join(', ')}: bez telefonu, {without.length === 1 ? 'patrzy' : 'patrzą'} na ekran sali albo na Ciebie.</p>}
            </div>
            {settings}
          </div>
        </div>
      </>
    );
  return (
    <>
      {head}
      <TimerFace st={st} running={s.clock.on} started={started} segments />
      {controls}
      {!started && <div className="card gl-set">{cfg}</div>}
      {settings}
      {big}
    </>
  );
}

/* ---------- tablica grupy: uczestnicy odhaczają sami (87) ---------- */

export function BoardMode({ s, up, now, wide, ticks }: ModeProps & { ticks: Record<string, MemberTicks> }) {
  const b = board(s, ticks, now);
  const st = sharedNow(s.timer, s.clock, now);
  const circuit = !inList(s) && s.timer.mode === 'circuit' && s.stations.length > 0;
  const round = circuit ? absRound(s, st.round) : s.setNo;
  const ack = (pid: string) => up((x) => ({ ...x, helpAck: { ...x.helpAck, [pid]: new Date().toISOString() } }));
  const tag = (r: (typeof b.rows)[number]) =>
    r.state === 'help' || r.state === 'hard' ? (
      <button type="button" className="gl-mini warn gl-tagbtn" onClick={() => ack(r.id)} title="Dotknij, gdy już pomogłeś">
        {r.text}
      </button>
    ) : r.state === 'stuck' ? (
      <span className="gl-mini warn">{r.text}</span>
    ) : null;
  const total = (
    <div className="card gl-prog">
      <div className="between">
        <b>
          Grupa: {b.done} z {b.total} serii
        </b>
        <span className="small muted">na sali: {b.rows.length}</span>
      </div>
      <span className="gl-bar">
        <i style={{ width: `${b.total ? Math.round((b.done / b.total) * 100) : 0}%` }} />
      </span>
    </div>
  );
  const cols = circuit ? s.stations.map((id) => s.ex.find((e) => e.id === id)!) : [];
  return (
    <>
      {!wide && total}
      <div className="card gl-board">
        {wide && circuit ? (
          <table className="gl-table">
            <thead>
              <tr>
                <th>Osoba</th>
                {cols.map((e, i) => (
                  <th key={e.id} className="c">
                    {i + 1}
                    <br />
                    <span className="small">{e.name.split(' ')[0]}</span>
                  </th>
                ))}
                <th>Stan</th>
              </tr>
            </thead>
            <tbody>
              {b.rows.map((r, i) => (
                <tr key={r.id}>
                  <td>
                    <span className="gl-cellwho">
                      <Who name={s.people.find((p) => p.id === r.id)?.name ?? r.name} i={i} />
                      <b>{r.name}</b>
                    </span>
                  </td>
                  {cols.map((e, k) => {
                    const on = r.dots[k] === 'done';
                    return (
                      <td key={e.id} className="c">
                        <button type="button" className={`gl-check sm ${on ? 'on' : ''} ${r.dots[k] === 'now' ? 'now' : ''}`} role="checkbox" aria-checked={on} aria-label={`${r.name}: ${e.name}`} onClick={() => up((x) => setDone(x, r.id, e.id, round, !on, Date.now()))}>
                          {on && <Icon name="check" size={14} />}
                        </button>
                      </td>
                    );
                  })}
                  <td>{tag(r) ?? <span className="small muted">{r.text}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <ul className="rows">
            {b.rows.map((r) => {
              const [exId] = r.curKey.split('|');
              return (
                <li key={r.id} className="row gl-brow">
                  <span className="grow">
                    <b>{r.name}</b>
                    <span className="small muted gl-sub">
                      {r.exName}
                      {r.state === 'nophone' ? ' · bez telefonu' : ''}
                    </span>
                  </span>
                  {tag(r) ?? (
                    <span className="gl-dots" aria-label={`${r.dots.filter((d) => d === 'done').length} z ${r.dots.length}`}>
                      {r.dots.map((d, k) => (
                        <i key={k} className={d} />
                      ))}
                    </span>
                  )}
                  <button type="button" className={`gl-check sm ${r.curDone ? 'on' : ''}`} role="checkbox" aria-checked={r.curDone} aria-label={`${r.name}: zrobione`} disabled={!exId} onClick={() => up((x) => setDone(x, r.id, exId, round, !r.curDone, Date.now()))}>
                    {r.curDone && <Icon name="check" size={14} />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <p className="small muted">Osoby, które wymagają uwagi, są zawsze na górze. Za osobę bez telefonu odhaczasz Ty.</p>
      {wide && (
        <div className="gl-split">
          <div className="gl-rest on">
            <span className="small muted">{st.done ? 'Stoper' : st.title}</span>
            <b className="num gl-rest-n">{st.done ? 'koniec' : `${Math.floor(st.left / 60)}:${String(st.left % 60).padStart(2, '0')}`}</b>
          </div>
          {total}
        </div>
      )}
    </>
  );
}

export type { LiveState };
