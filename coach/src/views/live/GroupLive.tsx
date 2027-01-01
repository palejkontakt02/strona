import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useWakeLock } from '../../athlete/playerDevice';
import { Tag } from '../../components/ui';
import { LiveOutdated, liveOpen, livePollMs, livePush, liveTicksLocal, onLiveChange } from '../../data/classLive';
import { del, put } from '../../data/db';
import { cleanExName } from '../../data/ops';
import { useStore } from '../../data/store';
import type { Group, GroupClass } from '../../domain';
import { clockPos, sharedNow } from '../../lib/classTimer';
import { blocksOf } from '../../lib/classBlocks';
import { firstName, withAttendance } from '../../lib/groups';
import {
  active, allIn, applyTicks, dropTicks, inList, setTab, attended, autoLog, buildSummary, defaultWorkoutId, healthList, healthNote, initLive, markCounts, markLine, memberViews, mmss, planWithLoads, publicView, refreshCheckin, roundInfo,
  sessionId, sessionsFromLive, setMark, setWorkout, startLive, type AttMark, type HealthNote, type LiveState, type LiveTab, type MemberTicks,
} from '../../lib/groupLive';
import { classWhen } from '../groupBits';
import { BoardMode, StationsMode, TimerMode } from './Circuit';
import { ListMode } from './ListMode';
import { LiveSummary } from './LiveSummary';
import { ResultsMode, TeamsSheet } from './Results';
import { ConnSheet, GuestSheet, PeopleSheet } from './Sheets';
import { Flag, Who, useNow, useTimerSignals, useWide, type Up } from './bits';
import '../../styles/grupa-live.css';

const KEY = (id: string) => `fitowa-group-live:${id}`;

function loadState(classId: string): LiveState | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY(classId)) || 'null') as LiveState | null;
    return v && v.v === 1 && v.classId === classId && Array.isArray(v.people) ? v : null;
  } catch {
    return null;
  }
}

/** Czy na tym urządzeniu są zaczęte (niezakończone) zajęcia. */
export const liveInProgress = (classId: string) => {
  const s = loadState(classId);
  return !!s && s.phase !== 'done' && s.phase !== 'checkin';
};

const MARKS: [AttMark, string][] = [['in', 'jest'], ['late', 'spóźni się'], ['out', 'nie ma']];
const TABS: [LiveTab, string][] = [['list', 'Lista'], ['stations', 'Stacje'], ['timer', 'Stoper'], ['results', 'Wyniki'], ['board', 'Tablica']];
const osoby = (n: number) => `${n} ${n === 1 ? 'osoba' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'osoby' : 'osób'}`;
const shortName = (name: string) => {
  const p = name.trim().split(/\s+/);
  return p.length > 1 ? `${p[0]} ${p[p.length - 1][0]}.` : p[0];
};

/**
 * Prowadzenie zajęć grupowych na żywo: obecność (81), uwagi zdrowotne (92), lista / stacje / stoper / wyniki / tablica,
 * osoby (91), goście (94), pary i drużyny (86), połączenie z ekranem sali i telefonami (83, 87, 90), podsumowanie (93).
 * Stan zajęć leży na tym urządzeniu (przetrwa odświeżenie); do bazy idzie obecność, treningi osób i podsumowanie.
 */
export function GroupLive({ group, cls, onExit, onOpenClass }: { onOpenClass?: (id: string) => void; /** Brak: zajęcia jednorazowe bez stałej grupy. */ group?: Group; cls: GroupClass; onExit: () => void }) {
  const { db, apply, ask } = useStore();
  const wide = useWide();
  const [s, setS] = useState<LiveState>(() => {
    const saved = loadState(cls.id);
    if (saved && saved.phase !== 'checkin') return saved;
    // przed startem lista, plan i ciężary zawsze z bieżących danych; zostają znaczniki obecności i goście
    return refreshCheckin(initLive(cls, group, db.clients, saved?.workoutId && group?.plan?.workouts.some((w) => w.id === saved.workoutId) ? saved.workoutId : defaultWorkoutId(group, cls, db.group_classes ?? [])), saved);
  });
  const up: Up = useCallback((f) => setS((cur) => f(cur)), []);
  const sRef = useRef(s);
  sRef.current = s;
  const [sheet, setSheet] = useState<'people' | 'guest' | 'teams' | 'conn' | null>(null);
  const [ticks, setTicks] = useState<Record<string, MemberTicks>>({});
  const [synced, setSynced] = useState(false);
  const [syncErr, setSyncErr] = useState('');
  const [busy, setBusy] = useState(false);
  const live = s.phase === 'live';
  const now = useNow(live, 250);
  useWakeLock(live);

  useEffect(() => {
    try {
      localStorage.setItem(KEY(cls.id), JSON.stringify(s));
    } catch {
      // bez zapisu na urządzeniu: stan zostaje w pamięci tej karty
    }
  }, [s, cls.id]);

  // uwagi zdrowotne: przypięta notatka, urazy i wywiad z karty, dłuższa przerwa, uwaga gościa
  const notes = useMemo(() => {
    const out: Record<string, HealthNote | undefined> = {};
    for (const p of s.people) {
      const c = db.clients.find((x) => x.id === p.id);
      const last = db.sessions.reduce((m, x) => (x.clientId === p.id && x.date < s.date && x.date > m ? x.date : m), '');
      out[p.id] = healthNote(c, db.trainer_notes.find((n) => n.clientId === p.id), last || undefined, s.date, p.guest?.health);
    }
    return out;
  }, [s.people, s.date, db.clients, db.sessions, db.trainer_notes]);
  const health = useMemo(() => healthList(s, notes), [s, notes]);

  // obwód: po każdej zakończonej pracy serie zapisują się osobom same
  useEffect(() => {
    if (!live) return;
    const t = window.setInterval(() => up((x) => autoLog(x, Date.now())), 500);
    return () => window.clearInterval(t);
  }, [live, up]);

  const st = sharedNow(s.timer, s.clock, now);
  useTimerSignals(st, live && s.clock.on, s.opts);

  /* ----- połączenie z ekranem sali i telefonami ----- */
  const wantSync = live && (s.share || s.self || !!s.screen);
  const opening = useRef(false);
  const open = useCallback(async (): Promise<string | null> => {
    try {
      const { code } = await liveOpen(cls.id, cls.groupId, Math.max(60, (cls.duration ?? 60) * 3));
      setSynced(true);
      setSyncErr('');
      // nowe połączenie (np. po wznowieniu zakończonych zajęć) ma nowy kod ekranu sali
      up((x) => (x.screen && x.screen.code !== code ? { ...x, screen: { ...x.screen, code } } : x));
      return code;
    } catch (e) {
      setSynced(false);
      setSyncErr(e instanceof LiveOutdated ? e.message : 'Brak połączenia z serwerem. Zajęcia działają dalej na tym urządzeniu.');
      return null;
    }
  }, [cls.id, cls.groupId, cls.duration, up]);
  useEffect(() => {
    if (!wantSync || synced || opening.current) return;
    opening.current = true;
    void open().finally(() => (opening.current = false));
  }, [wantSync, synced, open]);
  const lastTicks = useRef<Record<string, MemberTicks>>({});
  /** To, co zapisali uczestnicy: nowe odhaczenia dochodzą, cofnięte w telefonie znikają. */
  const take = useCallback(
    (got: Record<string, MemberTicks>) => {
      const prev = lastTicks.current;
      lastTicks.current = got;
      setTicks(got);
      up((x) => applyTicks(dropTicks(x, prev, got), got));
    },
    [up],
  );
  const push = useCallback(
    async (ended?: boolean) => {
      const cur = sRef.current;
      const t = Date.now();
      try {
        const got = await livePush(cur.classId, { pub: publicView(cur, t), members: cur.share || cur.self ? memberViews(cur, t) : {}, self: cur.self, ended });
        take(got);
      } catch (e) {
        if (e instanceof LiveOutdated) {
          setSynced(false);
          setSyncErr(e.message);
        }
      }
    },
    [take],
  );
  useEffect(() => {
    if (!synced || !live) return;
    const t = window.setTimeout(() => void push(), 120);
    return () => window.clearTimeout(t);
  }, [s, synced, live, push]);
  useEffect(() => {
    if (!synced || !live) return;
    const i = window.setInterval(() => void push(), livePollMs());
    const off = onLiveChange(() => {
      const got = liveTicksLocal(cls.id);
      if (got) take(got);
    });
    return () => {
      window.clearInterval(i);
      off();
    };
  }, [synced, live, push, cls.id, take]);
  const showCode = async () => {
    const code = await open();
    if (code) up((x) => ({ ...x, screen: { code, timer: true, stations: x.screen?.stations ?? true, table: x.screen?.table ?? false } }));
  };

  /* ----- start i koniec ----- */
  const current = (db.group_classes ?? []).find((c) => c.id === cls.id) ?? cls;
  const begin = async () => {
    setBusy(true);
    const present = s.people.filter((p) => p.mark === 'in' && !p.guest).map((p) => p.id);
    const ok = await apply([put('group_classes', { ...withAttendance(current, group, present), ...(s.workoutId ? { workoutId: s.workoutId } : {}) })]);
    setBusy(false);
    if (!ok) return;
    up((x) => (healthList(x, notes).length ? { ...x, phase: 'health' } : startLive(x, Date.now())));
  };
  const finish = async () => {
    if (!(await ask('Zakończyć zajęcia? Zapiszą się obecność, treningi w historii osób i podsumowanie.', { confirm: 'Zakończ zajęcia', danger: false }))) return;
    setBusy(true);
    const t = Date.now();
    // stan z tej chwili: w czasie pytania mogły dojść odhaczenia z telefonów i zakończone stacje
    const logged = autoLog(sRef.current, t);
    const fin: LiveState = { ...logged, phase: 'done', endedAt: t, clock: { pos: clockPos(logged.clock, t), at: t, on: false }, rest: undefined };
    const summary = buildSummary(fin, db.sessions, db.group_classes ?? [], t);
    const sessions = sessionsFromLive(fin, t).map((x) => ({ ...x, exercises: x.exercises.map((e) => ({ ...e, name: cleanExName(e.name) })) }));
    // ponowne zakończenie: komu cofnięto wszystkie serie, temu znika wcześniejszy zapis z tych zajęć
    const stale = db.sessions.filter((x) => fin.people.some((p) => x.id === sessionId(cls.id, p.id)) && !sessions.some((y) => y.id === x.id));
    const present = attended(fin).filter((p) => !p.guest).map((p) => p.id);
    const sent = current.summary as { messageAt?: string; messageTo?: number } | undefined;
    const nextCls: GroupClass = { ...withAttendance(current, group, present), summary: { ...summary, ...(sent?.messageAt ? { messageAt: sent.messageAt, messageTo: sent.messageTo } : {}) }, ...(fin.workoutId ? { workoutId: fin.workoutId } : {}) };
    const g = group && ((db.groups ?? []).find((x) => x.id === group.id) ?? group);
    const ok = await apply(
      [...sessions.map((x) => put('sessions', x)), ...stale.map((x) => del('sessions', x.id)), put('group_classes', nextCls), ...(g?.plan && fin.confirmed.length ? [put('groups', { ...g, plan: planWithLoads(g.plan, fin) })] : [])],
      `Zajęcia zapisane: ${present.length} obecnych, treningi w historii: ${sessions.length}.`,
    );
    setBusy(false);
    if (!ok) return;
    sRef.current = fin;
    setS(fin);
    if (synced) void push(true);
  };
  const leaveScreen = async () => {
    if (live && !(await ask('Wyjść z ekranu zajęć? Zajęcia nie są zakończone: stoper i odhaczenia zostaną na tym urządzeniu i wrócisz do nich przyciskiem „Wróć do zajęć”.', { confirm: 'Wyjdź', danger: false }))) return;
    onExit();
  };

  const loc = db.locations.find((l) => l.id === s.locationId)?.name;
  const n = markCounts(s);
  const blocks = blocksOf(current, group);

  if (s.phase === 'done' || (current.summary && s.phase === 'checkin'))
    return (
      <div className="gl-screen">
        <div className={`gl-wrap ${wide ? 'wide' : ''}`}>
          <LiveSummary
            group={group}
            cls={current}
            live={s.phase === 'done' ? s : undefined}
            wide={wide}
            onBack={onExit}
            onOpenClass={onOpenClass}
            onReopen={
              s.phase === 'done'
                ? () => {
                    setSynced(false);
                    lastTicks.current = {};
                    up((x) => ({ ...x, phase: 'live', endedAt: undefined }));
                  }
                : undefined
            }
          />
        </div>
      </div>
    );

  if (s.phase === 'checkin') {
    const ws = group?.plan?.workouts ?? [];
    return (
      <div className="gl-screen">
        <div className={`gl-wrap ${wide ? 'wide' : ''}`}>
          <header className="gl-top">
            <button type="button" className="btn btn-ghost btn-sm" onClick={onExit}>
              ‹ {group?.name ?? 'Zajęcia'}
            </button>
            <span className="small muted">{classWhen(cls)}</span>
            {wide && <span className="gl-pill">zapisanych {s.people.length}</span>}
          </header>
          <div>
            <h2 className="gl-title">{s.name}</h2>
            <p className="small muted">
              {[loc, `zapisanych ${s.people.length}`, blocks.length ? `układ: ${blocks.map((b) => b.title).join(', ')}` : ''].filter(Boolean).join(' · ')}
            </p>
          </div>
          {wide ? (
            <div className="gl-tiles">
              {s.people.map((p, i) => (
                <button key={p.id} type="button" className={`gl-tile ${p.mark}`} onClick={() => up((x) => setMark(x, p.id, p.mark === 'in' ? 'late' : p.mark === 'late' ? 'out' : 'in'))} aria-label={`${p.name}: ${MARKS.find(([m]) => m === p.mark)![1]}. Dotknij, żeby zmienić.`}>
                  <span className="gl-cellwho">
                    <Who name={p.name} i={i} />
                    <b>{firstName(p.name)}</b>
                    <Flag kind={notes[p.id] ? 'card' : null} title={notes[p.id]?.tag} />
                  </span>
                  <span className="gl-tile-mark">{MARKS.find(([m]) => m === p.mark)![1]}</span>
                  <span className="small muted">{p.guest ? 'gość, bez konta' : notes[p.id] ? notes[p.id]!.tag : !group ? 'zapis na te zajęcia' : group.memberIds.includes(p.id) ? 'stały skład' : 'spoza grupy'}</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="card gl-att">
              <div className="between">
                <b>Kto jest?</b>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => up(allIn)}>
                  Wszyscy są
                </button>
              </div>
              {s.people.length === 0 && <p className="small muted">Nikt nie jest zapisany. Dopisz osoby na ekranie zajęć albo dodaj gościa.</p>}
              <ul className="rows">
                {s.people.map((p) => (
                  <li key={p.id} className={`row gl-att-row ${p.mark}`}>
                    <span className="grow gl-att-name">
                      <b>{shortName(p.name)}</b>
                      <Flag kind={notes[p.id] ? 'card' : null} title={notes[p.id]?.tag} />
                      {p.guest && <span className="gl-mini">gość</span>}
                    </span>
                    <span className="gl-mark" role="radiogroup" aria-label={`Obecność: ${p.name}`}>
                      {MARKS.map(([m, label]) => (
                        <button key={m} type="button" role="radio" aria-checked={p.mark === m} className={`${m} ${p.mark === m ? 'on' : ''}`} onClick={() => up((x) => setMark(x, p.id, m))}>
                          {label}
                        </button>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {ws.length > 1 && (
            <div className="gl-wk">
              <span className="small muted">Jednostka planu na dziś</span>
              <div className="chips gl-chips">
                {ws.map((w) => (
                  <button key={w.id} type="button" className={`chip ${s.workoutId === w.id ? 'active' : ''}`} onClick={() => up((x) => setWorkout(x, group, w.id))}>
                    {w.name}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className={wide ? 'card gl-startbar' : 'gl-startcol'}>
            <div className={wide ? 'grow' : 'gl-hint'}>
              <b>{markLine(s)}</b>
              <p className="small muted">
                {[
                  n.out ? 'Nieobecnym zapisze się nieobecność.' : '',
                  n.late ? 'Spóźnionych dołączysz jednym dotknięciem, gdy przyjdą.' : '',
                  health.length ? `Na ${health.length} ${health.length === 1 ? 'osobę' : health.length < 5 ? 'osoby' : 'osób'} trzeba dziś uważać.` : '',
                  !s.ex.length ? `${group ? 'Grupa nie ma planu' : 'To zajęcia bez planu grupy'}: zaczniecie od stopera, a ćwiczenia dodasz w zakładce „Lista” albo „Stacje”.` : '',
                ]
                  .filter(Boolean)
                  .join(' ') || 'Zajęcia wystartują z obecnymi.'}
              </p>
            </div>
            <div className="gl-actions">
              <button type="button" className="btn btn-secondary btn-lg" onClick={() => setSheet('guest')}>
                + Gość
              </button>
              {wide && (
                <button type="button" className="btn btn-secondary btn-lg" onClick={() => up(allIn)}>
                  Wszyscy są
                </button>
              )}
              <button type="button" className="btn btn-primary btn-lg grow" disabled={busy || n.in === 0} onClick={() => void begin()}>
                Zaczynamy · {osoby(n.in)}
              </button>
            </div>
          </div>
          {sheet === 'guest' && <GuestSheet s={s} up={up} onClose={() => setSheet(null)} />}
        </div>
      </div>
    );
  }

  if (s.phase === 'health')
    return (
      <div className="gl-screen">
        <div className="gl-wrap">
          <header className="gl-top">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => up((x) => ({ ...x, phase: 'checkin' }))}>
              ‹ Obecność
            </button>
            <span className="small muted">przed startem</span>
          </header>
          <div>
            <h2 className="gl-title">Na kogo uważać dziś</h2>
            <p className="small muted">
              {health.length} z {n.in + n.late} osób · z kart, wywiadów i przypiętych notatek
            </p>
          </div>
          {health.map((h, i) => (
            <div key={h.id} className="card gl-health">
              <div className="between">
                <span className="gl-cellwho">
                  <Who name={h.name} i={i} />
                  <b>{firstName(h.name)}</b>
                </span>
                <span className="gl-mini warn">{h.note.tag}</span>
              </div>
              {h.note.line && <p className="small muted">{h.note.line}</p>}
              {h.today.map((t, k) => (
                <div key={k} className="between gl-health-row">
                  <span>{t.text}</span>
                  <Tag tone={t.tone === 'ok' ? 'ok' : t.tone === 'warn' ? 'warn' : 'neutral'}>{t.tag}</Tag>
                </div>
              ))}
            </div>
          ))}
          <p className="small muted">W trakcie zajęć znaczek stoi przy osobie i przy ćwiczeniu. Zamiennik ustawisz dotknięciem osoby.</p>
          <button type="button" className="btn btn-primary btn-lg btn-block" onClick={() => up((x) => startLive(x, Date.now()))}>
            Wiem, zaczynamy
          </button>
        </div>
      </div>
    );

  const info = roundInfo(s, now);
  const mode = { s, up, now, wide, notes };
  const late = s.people.filter((p) => p.mark === 'late').length;
  const tabs = TABS.filter(([t]) => t !== 'board' || s.self);
  return (
    <div className="gl-screen">
      <div className={`gl-wrap ${wide ? 'wide' : ''}`}>
        <header className="gl-top">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void finish()} disabled={busy}>
            ‹ Zakończ
          </button>
          <span className="gl-top-mid">
            <b className="ellipsis">{wide ? s.name : osoby(active(s).length)}</b>
            <span className="num muted"> · {mmss(Math.floor((now - (s.startedAt ?? now)) / 1000))}</span>
          </span>
          <span className="gl-pill">
            {inList(s) ? 'seria' : 'runda'} {info.round} z {info.rounds}
          </span>
        </header>
        <div className="gl-tabs" role="tablist" aria-label="Tryb zajęć">
          {tabs.map(([t, label]) => (
            <button key={t} type="button" role="tab" aria-selected={s.tab === t} className={s.tab === t ? 'active' : ''} onClick={() => up((x) => setTab(x, t))}>
              {label}
            </button>
          ))}
        </div>
        <div className="gl-tools">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSheet('people')}>
            Osoby: {active(s).length}
            {late ? <span className="gl-mini warn">{late} w drodze</span> : null}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSheet('teams')}>
            {s.teams?.ok ? (s.teams.kind === 'pairs' ? 'Pary: gotowe' : 'Drużyny: gotowe') : 'Pary i drużyny'}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSheet('conn')}>
            {s.screen ? `Ekran: ${s.screen.code}` : 'Ekran i telefony'}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void leaveScreen()}>
            Wyjdź
          </button>
        </div>
        {s.tab === 'list' && <ListMode {...mode} />}
        {s.tab === 'stations' && <StationsMode {...mode} />}
        {s.tab === 'timer' && <TimerMode {...mode} ticks={ticks} synced={synced} onConn={() => setSheet('conn')} />}
        {s.tab === 'results' && <ResultsMode {...mode} onScreen={() => setSheet('conn')} />}
        {s.tab === 'board' && <BoardMode {...mode} ticks={ticks} />}
        {sheet === 'people' && <PeopleSheet s={s} up={up} now={now} wide={wide} onGuest={() => setSheet('guest')} onClose={() => setSheet(null)} />}
        {sheet === 'guest' && <GuestSheet s={s} up={up} onClose={() => setSheet(null)} />}
        {sheet === 'teams' && <TeamsSheet s={s} up={up} group={group} notes={notes} wide={wide} onClose={() => setSheet(null)} />}
        {sheet === 'conn' && <ConnSheet s={s} up={up} now={now} ticks={ticks} synced={synced} error={syncErr} onCode={showCode} onClose={() => setSheet(null)} />}
      </div>
    </div>
  );
}

