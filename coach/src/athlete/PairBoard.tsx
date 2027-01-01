import { useEffect, useRef, useState } from 'react';
import { Avatar, Icon } from '../components/ui';
import type { PinnedNote } from '../domain';
import { clientById, sessionsOf } from '../data/ops';
import { useStore } from '../data/store';
import { fnum } from '../format';
import { fmtLast, lastExerciseLog, workIndex } from '../lib/lastResult';
import { pinnedApplies, pinnedOver, type RecentEx } from '../lib/liveCoach';
import { fmtClock, midName, nextTurn, pairNext, pairProgress, pairTarget, pairVariant, type PairTarget } from '../lib/pairView';
import { num } from '../lib/parse';
import { loadPerOf, runBlocks, type Run } from '../lib/run';
import { loadStep, stepLoad } from '../lib/strength';
import { Sheet } from '../components/Sheet';
import { QuickAdd, SetNoteSheet } from './LiveTools';
import { sendLive } from './liveCmd';
import '../styles/prowadzenie.css';

export type PairRest = { end: number; total: number } | null;

interface Person {
  id: string;
  name: string;
  first: string;
  run: Run | null;
  target: PairTarget | null;
  pinned?: PinnedNote;
}

/**
 * Widok treningu dla pary: wszystkie osoby na jednym ekranie, bez przełączania kart.
 * Wariant A (różne ćwiczenia): kolumny obok siebie. Wariant B (te same ćwiczenia): jedna osoba pod drugą, aktywna większa.
 * Wariant C (tablet poziomo, komputer): kolumny z całą tabelą serii i historią.
 * Zaliczenie serii idzie do odtwarzacza danej osoby (te same sprawdzenia, rekordy i przerwa co w pełnym widoku).
 */
export function PairBoard({
  ids,
  runs,
  rests,
  restMode,
  onRestMode,
  wide,
  onOpen,
  onTimer,
}: {
  ids: string[];
  runs: Record<string, Run | null>;
  rests: Record<string, PairRest | undefined>;
  restMode: 'shared' | 'own';
  onRestMode: (m: 'shared' | 'own') => void;
  wide: boolean;
  /** Pełny widok osoby (wybór treningu, RPE, nagrania, zakończenie). */
  onOpen: (id: string) => void;
  onTimer: () => void;
}) {
  const { db, toast } = useStore();
  const [, tick] = useState(0);
  // szybka notatka do serii i dodanie ćwiczenia w trakcie: te same arkusze co w pełnym widoku osoby
  const [noteFor, setNoteFor] = useState<{ id: string; k: number; i: number } | null>(null);
  const [addFor, setAddFor] = useState<string | null>(null);
  const [ownName, setOwnName] = useState('');
  useEffect(() => {
    const t = window.setInterval(() => tick((x) => x + 1), 1000);
    return () => window.clearInterval(t);
  }, []);
  const people: Person[] = ids.map((id) => {
    const c = clientById(db, id);
    const run = runs[id] ?? null;
    return { id, name: c?.name ?? '?', first: c?.name.split(' ')[0] ?? '?', run, target: pairTarget(run), pinned: db.trainer_notes.find((n) => n.clientId === id)?.pinned };
  });
  const variant = pairVariant(people.map((p) => p.run?.ex.map((e) => e.name) ?? []), wide);

  // pełny widok osoby ma stać na tym samym ćwiczeniu, co karta w widoku pary
  const sync = people.map((p) => (p.run && p.target && !(runBlocks(p.run).find((b) => b.includes(p.run!.idx)) ?? []).includes(p.target.k) ? `${p.id}:${p.target.k}` : '')).join('|');
  useEffect(() => {
    for (const p of people) if (p.run && p.target && !(runBlocks(p.run).find((b) => b.includes(p.run!.idx)) ?? []).includes(p.target.k)) sendLive(p.id, { cmd: 'idx', k: p.target.k });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sync]);

  // wariant B: kto teraz ćwiczy; po zaliczonej serii kolej następnej osoby
  const [turn, setTurn] = useState(ids[0]);
  const doneCount = useRef<Record<string, number>>({});
  const active = people.find((p) => p.id === turn && p.target) ?? people.find((p) => p.target) ?? people[0];
  useEffect(() => {
    const prev = doneCount.current;
    const now: Record<string, number> = {};
    for (const p of people) now[p.id] = pairProgress(p.run).done + (p.run?.ex.reduce((a, e) => a + e.sets.filter((s) => s.warmup && s.done).length, 0) ?? 0);
    doneCount.current = now;
    if (variant !== 'B' || !active) return;
    if (prev[active.id] != null && now[active.id] > prev[active.id]) setTurn(nextTurn(ids, active.id, (id) => !!people.find((p) => p.id === id)?.target));
  });

  const started = Math.min(...people.map((p) => p.run?.startedAt ?? Infinity));
  const elapsed = Number.isFinite(started) ? Math.max(0, Math.round((Date.now() - started) / 1000)) : 0;
  const restLeft = (id: string) => {
    const r = rests[id];
    return r ? Math.max(0, Math.round((r.end - Date.now()) / 1000)) : 0;
  };

  const setOf = (p: Person) => (p.run && p.target ? p.run.ex[p.target.k].sets[p.target.i] : null);
  const lastOf = (p: Person, k: number, i: number) => {
    if (!p.run) return '';
    const e = p.run.ex[k];
    const wi = workIndex(e.sets, i);
    const log = lastExerciseLog(sessionsOf(db, p.id), e.name, { before: p.run.date });
    return (wi != null ? fmtLast(log[wi]) : null) ?? '';
  };
  const done = (p: Person, k = p.target!.k, i = p.target!.i) => sendLive(p.id, { cmd: 'done', k, i });
  const setLoad = (p: Person, k: number, i: number, v: string) => sendLive(p.id, { cmd: 'set', k, i, patch: { load: v, edited: true } });
  const setReps = (p: Person, k: number, i: number, v: string) => sendLive(p.id, { cmd: 'set', k, i, patch: { reps: v, entered: true } });
  const bump = (p: Person, dir: 1 | -1) => {
    const s = setOf(p);
    if (!p.run || !p.target || !s) return;
    const e = p.run.ex[p.target.k];
    const kg = num(s.load) ?? 0;
    const v = stepLoad(kg, e.name, loadPerOf(e), dir);
    setLoad(p, p.target.k, p.target.i, v > 0 ? String(v).replace('.', ',') : '');
  };

  const head = (p: Person, extra?: React.ReactNode) => (
    <div className="pb-head">
      <button type="button" className="pb-who" onClick={() => onOpen(p.id)} aria-label={`Pełny widok: ${p.name}`} title="Pełny widok tej osoby">
        <Avatar name={p.name} size={26} />
        <b>{variant === 'C' ? p.name : p.first}</b>
      </button>
      {extra}
    </div>
  );
  const pips = (p: Person) => {
    if (!p.run || !p.target) return null;
    const sets = p.run.ex[p.target.k].sets.filter((s) => !s.warmup);
    return (
      <span className="pb-pips" aria-hidden="true">
        {sets.map((s, j) => (
          <i key={j} className={s.done ? 'on' : j === p.target!.setNo - 1 ? 'cur' : ''} />
        ))}
      </span>
    );
  };
  const empty = (p: Person) =>
    !p.run || !p.run.ex.length ? (
      <div className="pb-empty">
        <p className="muted small">Trening jeszcze nie wybrany.</p>
        <button type="button" className="btn btn-secondary btn-block" onClick={() => onOpen(p.id)}>
          Wybierz trening
        </button>
      </div>
    ) : (
      <div className="pb-empty">
        <p className="pb-alldone">
          <Icon name="check" size={16} /> Wszystkie serie zrobione
        </p>
        <button type="button" className="btn btn-primary btn-block" onClick={() => onOpen(p.id)}>
          Zakończ i zapisz
        </button>
        {tools(p)}
      </div>
    );
  const pin = (p: Person, exName: string, load?: string) =>
    pinnedApplies(p.pinned, exName) ? (
      <span className={`tag ${pinnedOver(p.pinned, exName, load) ? 'tag-danger' : 'tag-warn'} pb-pin`}>{p.pinned?.limitKg ? `limit ${fnum(p.pinned.limitKg)} kg` : 'uwaga z notatki'}</span>
    ) : null;
  const fields = (p: Person, k: number, i: number, big = false) => {
    const e = p.run!.ex[k];
    const s = e.sets[i];
    if (e.cardio || e.perSide)
      return (
        <button type="button" className="link small pb-full" onClick={() => onOpen(p.id)}>
          {e.cardio ? 'Cardio' : `${s.reps || '?'} na stronę`}: wynik wpisz w pełnym widoku
        </button>
      );
    const unit = s.unit === 's' ? 's' : '';
    return (
      <span className={`pb-fields ${big ? 'big' : ''}`}>
        <label className="pb-field">
          <PbInput key={`l${k}-${i}`} inputMode="decimal" value={String(s.load ?? '').replace('.', ',')} placeholder={s.sug ? String(s.sug).replace('.', ',') : '0'} disabled={s.done} onChange={(v) => setLoad(p, k, i, v)} label={`Ciężar, ${p.first}, ${e.name}, seria ${i + 1}`} />
          <span>kg</span>
        </label>
        <label className="pb-field">
          <span>×</span>
          <PbInput key={`r${k}-${i}`} inputMode={unit ? 'text' : 'numeric'} value={s.reps} disabled={s.done} onChange={(v) => setReps(p, k, i, v)} label={`${unit ? 'Czas' : 'Powtórzenia'}, ${p.first}, ${e.name}, seria ${i + 1}`} />
          {unit && <span>s</span>}
        </label>
      </span>
    );
  };
  /** Rząd narzędzi pod kartą osoby: notatka do bieżącej serii i dodanie ćwiczenia spoza planu. */
  const tools = (p: Person) => {
    if (!p.run || !p.run.ex.length) return null;
    const s = setOf(p);
    return (
      <span className="pb-tools">
        {p.target && s && (
          <button type="button" className={`link small pb-tool ${s.note ? 'has-note' : ''}`} aria-label={`Notatka do serii, ${p.first}, ${p.target.name}`} onClick={() => setNoteFor({ id: p.id, k: p.target!.k, i: p.target!.i })}>
            {s.note ? 'Notatka ✓' : 'Notatka'}
          </button>
        )}
        <button type="button" className="link small pb-tool" aria-label={`Dodaj ćwiczenie: ${p.first}`} onClick={() => (setOwnName(''), setAddFor(p.id))}>
          + Ćwiczenie
        </button>
      </span>
    );
  };
  const setLabel = (t: PairTarget) => (t.warmup ? 'seria wstępna' : `seria ${t.setNo} z ${t.setTotal}`);

  /* ---------- przerwa: wspólna albo osobna (3) ---------- */
  const running = people.filter((p) => restLeft(p.id) > 0);
  const sharedEnd = Math.max(0, ...people.map((p) => rests[p.id]?.end ?? 0));
  const sharedLeft = Math.max(0, Math.round((sharedEnd - Date.now()) / 1000));
  const shiftAll = (d: number) => {
    for (const p of people) {
      if (!p.run) continue;
      const base = rests[p.id] ?? (sharedLeft > 0 ? { end: sharedEnd, total: sharedLeft } : null);
      if (!base) continue;
      const end = Math.max(Date.now() + 1000, base.end + d * 1000);
      sendLive(p.id, { cmd: 'rest', rest: { end, total: Math.max(1, base.total + d) } });
    }
  };
  const restPanel = (
    <section className="pb-rest" aria-label="Przerwa">
      <div className="seg seg-sm" role="radiogroup" aria-label="Przerwa wspólna czy osobna">
        <button type="button" role="radio" aria-checked={restMode === 'shared'} className={restMode === 'shared' ? 'active' : ''} onClick={() => onRestMode('shared')}>
          Wspólna
        </button>
        <button type="button" role="radio" aria-checked={restMode === 'own'} className={restMode === 'own' ? 'active' : ''} onClick={() => onRestMode('own')}>
          Osobno
        </button>
      </div>
      {restMode === 'shared' ? (
        <div className={`pb-rest-tile shared ${sharedLeft > 0 ? 'on' : ''}`} role="timer">
          <span className="muted small">Przerwa dla {people.length === 2 ? 'obojga' : 'wszystkich'}</span>
          <b className="pb-rest-time num">{fmtClock(sharedLeft)}</b>
          {sharedLeft > 0 ? (
            <span className="pb-rest-btns">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => shiftAll(-15)} aria-label="Skróć przerwę o 15 sekund">
                −15 s
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => shiftAll(15)} aria-label="Wydłuż przerwę o 15 sekund">
                +15 s
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => people.forEach((p) => p.run && sendLive(p.id, { cmd: 'rest', rest: null }))}>
                Pomiń
              </button>
            </span>
          ) : (
            <span className="muted small">Ruszy dla wszystkich po zaliczonej serii.</span>
          )}
        </div>
      ) : (
        <div className="pb-rest-grid" style={{ gridTemplateColumns: `repeat(${Math.min(people.length, 2)}, minmax(0, 1fr))` }}>
          {people.map((p) => {
            const left = restLeft(p.id);
            return (
              <div key={p.id} className={`pb-rest-tile ${left > 0 ? 'on' : ''}`} role="timer" aria-label={`Przerwa: ${p.first}`}>
                <span className="muted small">Przerwa {p.first}</span>
                <b className="pb-rest-time num">{fmtClock(left)}</b>
                {left > 0 && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => sendLive(p.id, { cmd: 'rest', rest: null })}>
                    Pomiń
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );

  const cols = { gridTemplateColumns: `repeat(${Math.min(people.length, variant === 'C' ? 4 : 2)}, minmax(0, 1fr))` };
  return (
    <div className={`pb pb-${variant}`} data-variant={variant}>
      <div className="pb-top">
        <span className="pb-title">
          Trening {people.length === 2 ? 'pary' : 'grupy'}
          {variant === 'C' ? ` · ${people.map((p) => p.first).join(', ')}` : ''} · <b className="num">{fmtClock(elapsed)}</b>
        </span>
        <span className="pb-top-actions">
          {variant === 'C' && (restMode === 'shared' ? sharedLeft > 0 : running.length > 0) && (
            <span className="pb-rest-pill num">
              {restMode === 'shared' ? `wspólna przerwa ${fmtClock(sharedLeft)}` : running.map((p) => `${p.first} ${fmtClock(restLeft(p.id))}`).join(' · ')}
            </span>
          )}
          <button type="button" className="btn btn-ghost btn-sm" onClick={onTimer}>
            <Icon name="timer" size={16} /> Stoper
          </button>
        </span>
      </div>

      {variant === 'A' && (
        <>
          <div className="pb-grid" style={cols}>
            {people.map((p) => {
              const s = setOf(p);
              return (
                <section key={p.id} className="pb-card" aria-label={p.name}>
                  {head(p)}
                  {p.target && s ? (
                    <>
                      <h3 className="pb-ex">{p.target.name}</h3>
                      <span className="muted small">{setLabel(p.target)}</span>
                      {pin(p, p.target.name, s.load)}
                      {fields(p, p.target.k, p.target.i)}
                      {lastOf(p, p.target.k, p.target.i) && <span className="muted small">ostatnio {lastOf(p, p.target.k, p.target.i)}</span>}
                      <button type="button" className="btn btn-primary btn-block pb-done" onClick={() => done(p)}>
                        Zrobione
                      </button>
                      {pips(p)}
                      {tools(p)}
                    </>
                  ) : (
                    empty(p)
                  )}
                </section>
              );
            })}
          </div>
          {restPanel}
          <div className="pb-grid" style={cols}>
            {people.map((p) => {
              const nx = pairNext(p.run, p.target);
              return (
                <div key={p.id} className="pb-next">
                  <span className="muted small">zaraz</span>
                  <b>{nx ? `${nx.name} ${nx.text}` : p.target ? 'ostatnie ćwiczenie' : 'koniec'}</b>
                </div>
              );
            })}
          </div>
        </>
      )}

      {variant === 'B' && active && (
        <>
          {(() => {
            const p = active;
            const s = setOf(p);
            if (!p.target || !s) return <section className="pb-card pb-active">{head(p)}{empty(p)}</section>;
            const e = p.run!.ex[p.target.k];
            const step = String(loadStep(num(s.load) ?? 0, e.name, loadPerOf(e))).replace('.', ',');
            return (
              <section className="pb-card pb-active" aria-label={`Teraz: ${p.name}`}>
                {head(
                  p,
                  <>
                    <span className="tag tag-accent pb-now">teraz</span>
                    <span className="muted small pb-setno">{setLabel(p.target)}</span>
                  </>,
                )}
                <h3 className="pb-ex">{p.target.name}</h3>
                {pin(p, p.target.name, s.load)}
                {fields(p, p.target.k, p.target.i, true)}
                {lastOf(p, p.target.k, p.target.i) && <span className="muted small">ostatnio {lastOf(p, p.target.k, p.target.i)}</span>}
                <div className="pb-active-row">
                  {!e.cardio && !e.perSide && (
                    <>
                      <button type="button" className="btn btn-secondary" onClick={() => bump(p, -1)} aria-label={`Ciężar minus ${step} kg`}>
                        −{step}
                      </button>
                      <button type="button" className="btn btn-secondary" onClick={() => bump(p, 1)} aria-label={`Ciężar plus ${step} kg`}>
                        +{step}
                      </button>
                    </>
                  )}
                  <button type="button" className="btn btn-primary btn-lg pb-done" onClick={() => done(p)}>
                    Zrobione
                  </button>
                </div>
                {pips(p)}
                {tools(p)}
              </section>
            );
          })()}
          {people
            .filter((p) => p.id !== active.id)
            .map((p) => {
              const s = setOf(p);
              const left = restLeft(p.id);
              return (
                <section key={p.id} className="pb-card pb-wait" aria-label={p.name}>
                  {head(p, left > 0 ? <span className="tag tag-warn num">przerwa {fmtClock(left)}</span> : null)}
                  {p.target && s ? (
                    <div className="pb-wait-row">
                      <span className="muted small">
                        {p.target.name} · {[s.load && `${String(s.load).replace('.', ',')} kg`, s.reps && `× ${s.reps}`].filter(Boolean).join(' ')} · {setLabel(p.target)}
                      </span>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setTurn(p.id)}>
                        Przełącz
                      </button>
                    </div>
                  ) : (
                    empty(p)
                  )}
                </section>
              );
            })}
          {(() => {
            const nextId = nextTurn(ids, active.id, (id) => !!people.find((p) => p.id === id)?.target);
            const nx = people.find((p) => p.id === nextId);
            if (!active.target || !nx || nx.id === active.id || !nx.target) return null;
            return (
              <div className="pb-hint">
                <span className="muted small">Podpowiedź</span>
                <p>
                  {active.first} skończy serię, wtedy {nx.first} wchodzi na: {midName(nx.target.name)}.
                </p>
              </div>
            );
          })()}
          {restPanel}
        </>
      )}

      {variant === 'C' && (
        <>
          <div className="pb-grid" style={cols}>
            {people.map((p) => {
              if (!p.run || !p.target)
                return (
                  <section key={p.id} className="pb-card" aria-label={p.name}>
                    {head(p)}
                    {empty(p)}
                  </section>
                );
              const k = p.target.k;
              const e = p.run.ex[k];
              const log = lastExerciseLog(sessionsOf(db, p.id), e.name, { before: p.run.date });
              const lastNote = log.find((l) => l.note)?.note;
              let n = 0;
              return (
                <section key={p.id} className="pb-card" aria-label={p.name}>
                  {head(p, <span className="muted small">ćwiczenie {p.target.block} z {p.target.blocks}</span>)}
                  <h3 className="pb-ex">
                    {e.name} {pin(p, e.name, p.run.ex[k].sets[p.target.i]?.load)}
                  </h3>
                  <div className="pb-table">
                    {e.sets.map((s, i) => {
                      if (!s.warmup) n++;
                      return (
                        <div key={i} className={`pb-trow ${s.done ? 'done' : ''} ${i === p.target!.i ? 'cur' : ''}`}>
                          <span className="pb-tn num">{s.warmup ? 'W' : n}</span>
                          {fields(p, k, i)}
                          <button type="button" className="pb-check" aria-pressed={s.done} aria-label={s.done ? `Cofnij serię ${i + 1}, ${p.first}` : `Seria zaliczona ${i + 1}, ${p.first}`} onClick={() => done(p, k, i)}>
                            <Icon name="check" size={18} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                  {(log.length > 0 || lastNote) && (
                    <p className="muted small pb-last">
                      {log.length > 0 && `ostatnio: ${log.map((l) => fmtLast(l)).filter(Boolean).join(', ')}`}
                      {lastNote ? `${log.length ? ' · ' : ''}„${lastNote}”` : ''}
                    </p>
                  )}
                  {(() => {
                    const nx = pairNext(p.run, p.target);
                    return nx ? (
                      <p className="muted small pb-last">
                        zaraz: {nx.name} {nx.text}
                      </p>
                    ) : null;
                  })()}
                  {tools(p)}
                </section>
              );
            })}
          </div>
          {restPanel}
        </>
      )}
      {(() => {
        const p = noteFor && people.find((x) => x.id === noteFor.id);
        const e = p && p.run?.ex[noteFor!.k];
        const s = e?.sets[noteFor!.i];
        if (!p || !e || !s) return null;
        const wi = workIndex(e.sets, noteFor!.i);
        return (
          <SetNoteSheet
            exName={`${p.first} · ${e.name}`}
            setNo={wi != null ? String(wi + 1) : 'wstępnej'}
            result={[s.load && `${String(s.load).replace('.', ',')} kg`, s.reps && `× ${s.reps}`].filter(Boolean).join(' ')}
            note={s.note}
            onClose={() => setNoteFor(null)}
            onSave={(note) => {
              sendLive(p.id, { cmd: 'set', k: noteFor!.k, i: noteFor!.i, patch: { note: note || undefined } });
              setNoteFor(null);
            }}
          />
        );
      })()}
      {(() => {
        const p = addFor && people.find((x) => x.id === addFor);
        if (!p || !p.run) return null;
        const inRun = p.run.ex.map((e) => e.name);
        const add = (pick: { name: string; recent?: RecentEx }, where: 'end' | 'after') => {
          sendLive(p.id, { cmd: 'add', pick, where });
          setAddFor(null);
        };
        return (
          <Sheet label={`Dodaj ćwiczenie: ${p.name}`} onClose={() => setAddFor(null)}>
            <p className="muted small lt-sub">
              {p.name} · ćwiczenie spoza planu, serie jak ostatnio
            </p>
            <QuickAdd sessions={sessionsOf(db, p.id)} library={db.library} inRun={inRun} before={p.run.date} canAfter={!!p.target} onAdd={add} />
            <form
              className="lt-own"
              onSubmit={(ev) => {
                ev.preventDefault();
                const name = ownName.trim().slice(0, 80);
                if (!name) return;
                if (inRun.some((n) => n.trim().toLowerCase() === name.toLowerCase())) return toast('To ćwiczenie już jest w tym treningu.');
                add({ name }, 'end');
              }}
            >
              <label className="field grow">
                <span>Dopisz własne (na koniec)</span>
                <input className="input" value={ownName} maxLength={80} placeholder="np. Przysiad do skrzyni" onChange={(ev) => setOwnName(ev.target.value)} />
              </label>
              <button type="submit" className="btn btn-secondary" disabled={!ownName.trim()}>
                Dodaj
              </button>
            </form>
            <button type="button" className="btn btn-ghost btn-block" onClick={() => setAddFor(null)}>
              Anuluj
            </button>
          </Sheet>
        );
      })()}
    </div>
  );
}

/** Pole wyniku: wpis widać od razu, a wartość z odtwarzacza (np. po „+2,5”) nadpisuje je, gdy pole nie jest w edycji. */
function PbInput({ value, onChange, label, inputMode, placeholder, disabled }: { value: string; onChange: (v: string) => void; label: string; inputMode: 'decimal' | 'numeric' | 'text'; placeholder?: string; disabled?: boolean }) {
  const [v, setV] = useState(value);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setV(value);
  }, [value]);
  return (
    <input
      inputMode={inputMode}
      value={v}
      placeholder={placeholder}
      disabled={disabled}
      aria-label={label}
      onFocus={(ev) => {
        focused.current = true;
        ev.currentTarget.select();
      }}
      onBlur={() => {
        focused.current = false;
      }}
      onChange={(ev) => {
        setV(ev.target.value);
        onChange(ev.target.value);
      }}
    />
  );
}
