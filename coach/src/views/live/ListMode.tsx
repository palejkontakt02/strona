import { useEffect, useMemo, useRef, useState } from 'react';
import { beep } from '../../athlete/ModeTimer';
import { Sheet } from '../../components/Sheet';
import { Empty, Icon, Tag } from '../../components/ui';
import { put } from '../../data/db';
import { useStore } from '../../data/store';
import type { LibraryExercise } from '../../domain';
import { uid } from '../../format';
import { fmtLoad, stepLoad } from '../../lib/groupPlan';
import { firstName } from '../../lib/groups';
import {
  addEx, addRest, allDone, clearVariants, confirmLoads, doseText, dueFor, effective, exFlagged, flagOf, goEx, isDone, waitsFor, loadHints, mmss, needsLoads, nextStep, setDone, setVariant, skipRest, upNext, variantCount,
  type HealthNote, type LiveState, type VariantKind,
} from '../../lib/groupLive';
import { Flag, SheetTop, Who, type Up } from './bits';

export interface ModeProps {
  s: LiveState;
  up: Up;
  now: number;
  wide: boolean;
  notes: Record<string, HealthNote | undefined>;
}

const norm = (x: string) => x.trim().toLowerCase().replace(/\s+/g, ' ');
const libOf = (library: LibraryExercise[], name: string) => library.find((l) => norm(l.name) === norm(name));

/** Dopisanie ćwiczenia w trakcie zajęć (grupa bez planu albo dodatek). */
export function AddExSheet({ up, onClose }: { up: Up; onClose: () => void }) {
  const { db } = useStore();
  const [name, setName] = useState('');
  const [sets, setSets] = useState('3');
  const [reps, setReps] = useState('10');
  const lib = libOf(db.library, name);
  return (
    <Sheet label="Dodaj ćwiczenie" onClose={onClose}>
      <SheetTop title="Dodaj ćwiczenie" sub="Tylko na te zajęcia. Plan grupy zostaje bez zmian." onClose={onClose} />
      <label className="gl-field">
        <span>Nazwa</span>
        <input className="input" list="gl-lib" value={name} onChange={(e) => setName(e.target.value)} placeholder="np. Przysiad goblet" autoFocus />
      </label>
      <datalist id="gl-lib">
        {db.library.slice(0, 400).map((l) => (
          <option key={l.id} value={l.name} />
        ))}
      </datalist>
      <div className="gl-two">
        <label className="gl-field">
          <span>Serie (rundy)</span>
          <input className="input" inputMode="numeric" value={sets} onChange={(e) => setSets(e.target.value)} />
        </label>
        <label className="gl-field">
          <span>Powtórzenia</span>
          <input className="input" value={reps} onChange={(e) => setReps(e.target.value)} />
        </label>
      </div>
      <button
        type="button"
        className="btn btn-primary btn-block btn-lg"
        disabled={!name.trim()}
        onClick={() => {
          up((s) => addEx(s, { name, sets: Number(sets) || 1, reps: reps.trim() || '10', ...(lib?.timed ? { timed: true } : {}) }, `lx-${uid()}`));
          onClose();
        }}
      >
        Dodaj do zajęć
      </button>
    </Sheet>
  );
}

/* ---------- lista grupy z odhaczaniem serii i wspólną przerwą (27) ---------- */

export function ListMode({ s, up, now, wide, notes }: ModeProps) {
  const e = s.ex[s.exIdx];
  const [weights, setWeights] = useState(false);
  const [variant, setVariant_] = useState<{ pid: string; kind?: VariantKind | 'plan' } | null>(null);
  const [adding, setAdding] = useState(false);
  const left = s.rest ? Math.ceil((s.rest.end - now) / 1000) : 0;
  const rang = useRef(0);
  useEffect(() => {
    if (!s.rest || left > 0) return;
    if (rang.current !== s.rest.end) {
      rang.current = s.rest.end;
      if (s.opts.sound) beep(880, 0.4);
    }
    up(skipRest);
  }, [left, s.rest, s.opts.sound, up]);

  if (!e)
    return (
      <>
        <Empty>Te zajęcia nie mają jeszcze ćwiczeń. Dodaj je tutaj albo ustaw plan grupy, żeby następnym razem były gotowe.</Empty>
        <button type="button" className="btn btn-primary btn-block" onClick={() => setAdding(true)}>
          + Dodaj ćwiczenie
        </button>
        {adding && <AddExSheet up={up} onClose={() => setAdding(false)} />}
      </>
    );

  const head = (
    <div className="gl-exhead">
      <button type="button" className="icon-btn" aria-label="Poprzednie ćwiczenie" disabled={s.exIdx === 0} onClick={() => up((x) => goEx(x, x.exIdx - 1))}>
        <Icon name="chevL" />
      </button>
      <div className="gl-exhead-mid">
        <h3>{e.name}</h3>
        <p className="small muted">
          {e.sets} × {e.timed && /^\d+$/.test(e.reps) ? `${e.reps} s` : e.reps}
          {e.noLoad ? '' : ' · każdy swój ciężar'} · {wide ? 'ćwiczenie' : 'ćw.'} {s.exIdx + 1} z {s.ex.length}
        </p>
      </div>
      <button type="button" className="icon-btn" aria-label="Następne ćwiczenie" disabled={s.exIdx >= s.ex.length - 1} onClick={() => up((x) => goEx(x, x.exIdx + 1))}>
        <Icon name="chevR" />
      </button>
    </div>
  );

  if (weights || needsLoads(s, e.id))
    return (
      <>
        {head}
        <Weights key={e.id} s={s} up={up} wide={wide} notes={notes} exId={e.id} onDone={() => setWeights(false)} />
      </>
    );

  const due = dueFor(s, e.id, s.setNo);
  const people = s.people.filter((p) => p.mark === 'in' && !p.leftAt);
  const next = upNext(s);
  const vc = variantCount(s, e.id);
  return (
    <>
      {head}
      <div className="card gl-list">
        <ul className="rows">
          {people.map((p, i) => {
            const eff = effective(s, p.id, e.id, s.setNo);
            const done = isDone(s, p.id, e.id, s.setNo);
            const waits = waitsFor(p, s.setNo, e.id);
            const flag = flagOf(s, notes, p.id);
            const cell = s.cells[p.id]?.[e.id];
            return (
              <li key={p.id} className={`row gl-row ${eff.skip || waits ? 'off' : ''}`}>
                <button type="button" className="gl-row-main" onClick={() => setVariant_({ pid: p.id })} aria-label={`${p.name}: wersja ćwiczenia`}>
                  <Who name={p.name} i={i} />
                  <span className="gl-row-name">
                    <b>{firstName(p.name)}</b>
                    <Flag kind={flag} title={s.pain[p.id]?.note ?? notes[p.id]?.tag} />
                    {p.guest && <span className="gl-mini">gość</span>}
                  </span>
                  <span className="gl-row-what">
                    {(wide || eff.variant || eff.skip) && <b>{eff.skip ? e.name : eff.name} </b>}
                    <span className={wide ? 'small muted' : 'gl-dose'}>{eff.skip ? 'pomija' : waits ? `od serii ${p.fromRound}` : doseText(e, eff)}</span>
                    {eff.variant && !eff.skip && <span className={`gl-mini ${eff.variant === 'swap' ? 'pain' : 'warn'}`}>{eff.variant === 'easier' ? 'łatwiej' : eff.variant === 'harder' ? 'trudniej' : eff.why || 'zamiennik'}</span>}
                    {!eff.variant && exFlagged(notes[p.id], e.name) && <span className="gl-mini warn">{notes[p.id]!.limitKg ? `limit ${notes[p.id]!.limitKg} kg` : 'uważaj'}</span>}
                  </span>
                </button>
                {wide && !eff.skip && (
                  <span className="gl-quick">
                    <button type="button" className={`gl-q ${cell?.v?.kind === 'easier' ? 'on' : ''}`} onClick={() => setVariant_({ pid: p.id, kind: 'easier' })}>
                      łatwiej
                    </button>
                    <button type="button" className={`gl-q ${cell?.v?.kind === 'harder' ? 'on' : ''}`} onClick={() => setVariant_({ pid: p.id, kind: 'harder' })}>
                      trudniej
                    </button>
                    <button type="button" className={`gl-q pain ${cell?.v?.kind === 'swap' ? 'on' : ''}`} onClick={() => setVariant_({ pid: p.id, kind: 'swap' })}>
                      ból
                    </button>
                  </span>
                )}
                <span className="gl-bars" aria-hidden="true">
                  {Array.from({ length: e.sets }, (_, k) => (
                    <i key={k} className={isDone(s, p.id, e.id, k + 1) ? 'done' : k + 1 === s.setNo && !eff.skip ? 'now' : ''} />
                  ))}
                </span>
                <button type="button" className={`gl-check ${done ? 'on' : ''}`} role="checkbox" aria-checked={done} aria-label={`${firstName(p.name)}: seria ${s.setNo} zrobiona`} disabled={eff.skip || waits} onClick={() => up((x) => setDone(x, p.id, e.id, x.setNo, !done, Date.now()))}>
                  {done && <Icon name="check" size={18} />}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="gl-list-tools">
          {!e.noLoad && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setWeights(true)}>
              Ciężary
            </button>
          )}
          {vc > 0 && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => up((x) => clearVariants(x, e.id))}>
              Przywróć plan wszystkim ({vc})
            </button>
          )}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdding(true)}>
            + Ćwiczenie
          </button>
        </div>
      </div>

      <div className="gl-foot">
        <div className="gl-foot-two">
          <div className={`gl-rest ${s.rest ? 'on' : ''}`}>
            <span className="small muted">Wspólna przerwa</span>
            <b className="num gl-rest-n">{s.rest ? mmss(Math.max(0, left)) : e.rest ? e.rest : 'brak'}</b>
            {s.rest && (
              <span className="gl-rest-btns">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => up((x) => addRest(x, 15))}>
                  +15 s
                </button>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => up(skipRest)}>
                  Pomiń
                </button>
              </span>
            )}
          </div>
          {next && (
            <div className="gl-nextcard">
              <span className="small">{next.label}</span>
              <b>{next.text}</b>
            </div>
          )}
        </div>
        <div className="gl-actions">
          <button type="button" className="btn btn-secondary btn-lg" disabled={!due.length || due.every((p) => isDone(s, p.id, e.id, s.setNo))} onClick={() => up((x) => allDone(x, e.id, x.setNo, Date.now()))}>
            Wszyscy zrobili
          </button>
          <button type="button" className="btn btn-primary btn-lg grow" disabled={s.setNo >= e.sets && s.exIdx >= s.ex.length - 1} onClick={() => up((x) => nextStep(x, Date.now()))}>
            {s.setNo < e.sets ? `Dalej: seria ${s.setNo + 1} z ${e.sets}` : s.exIdx < s.ex.length - 1 ? 'Dalej: następne ćwiczenie' : 'To już wszystko'}
          </button>
        </div>
      </div>
      {variant && <VariantSheet s={s} up={up} notes={notes} pid={variant.pid} exId={e.id} round={s.setNo} preset={variant.kind} onClose={() => setVariant_(null)} />}
      {adding && <AddExSheet up={up} onClose={() => setAdding(false)} />}
    </>
  );
}

/* ---------- to samo ćwiczenie, każdy swój ciężar (84) ---------- */

function Weights({ s, up, wide, notes, exId, onDone }: { s: LiveState; up: Up; wide: boolean; notes: Record<string, HealthNote | undefined>; exId: string; onDone: () => void }) {
  const { db } = useStore();
  const e = s.ex.find((x) => x.id === exId)!;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const hints = useMemo(() => loadHints(s, exId, db.sessions, notes), [exId, s.people, db.sessions]);
  const people = s.people.filter((p) => p.mark === 'in' && !p.leftAt && hints[p.id]);
  const first = !s.confirmed.includes(exId);
  const [edited, setVals] = useState<Record<string, string>>({});
  // osoba, która dołączyła przy otwartym ekranie, też ma swoją podpowiedź
  const vals: Record<string, string> = Object.fromEntries(people.map((p) => [p.id, edited[p.id] ?? ((first && hints[p.id].load) || effective(s, p.id, exId).load)]));
  const set = (pid: string, v: string) => setVals((cur) => ({ ...cur, [pid]: v }));
  const back = people.filter((p) => hints[p.id].why === 'po przerwie').map((p) => firstName(p.name));
  const delta = (d: number) => (d ? <b className={d > 0 ? 'gl-up' : 'gl-down'}>{d > 0 ? '+' : '−'}{String(Math.abs(d)).replace('.', ',')}{wide ? ' kg' : ''}</b> : null);
  const ctl = (pid: string, name: string) => (
    <span className="gl-load">
      <button type="button" aria-label={`${name}: mniej`} onClick={() => set(pid, stepLoad(vals[pid] ?? '', -(Number(vals[pid]) >= 40 ? 2.5 : 1)))}>
        <Icon name="minus" size={16} />
      </button>
      <label className="gl-load-val">
        <input inputMode="decimal" value={(vals[pid] ?? '').replace('.', ',')} onChange={(ev) => set(pid, ev.target.value.replace(',', '.').replace(/[^\d.]/g, '').slice(0, 6))} aria-label={`${name}: ciężar w kg`} />
        <span>kg</span>
      </label>
      <button type="button" aria-label={`${name}: więcej`} onClick={() => set(pid, stepLoad(vals[pid] ?? '', Number(vals[pid]) >= 40 ? 2.5 : 1))}>
        <Icon name="plus" size={16} />
      </button>
    </span>
  );
  return (
    <>
      <div className="card gl-weights">
        {wide ? (
          <table className="gl-table">
            <thead>
              <tr>
                <th>Osoba</th>
                <th>Ostatnio</th>
                <th>Podpowiedź</th>
                <th>Dziś</th>
              </tr>
            </thead>
            <tbody>
              {people.map((p, i) => {
                const h = hints[p.id];
                const eff = effective(s, p.id, exId);
                return (
                  <tr key={p.id}>
                    <td>
                      <span className="gl-cellwho">
                        <Who name={p.name} i={i} />
                        <b>{firstName(p.name)}</b>
                        <Flag kind={flagOf(s, notes, p.id)} title={notes[p.id]?.tag} />
                      </span>
                      {eff.variant && <span className="small muted gl-sub">{eff.name}</span>}
                    </td>
                    <td className="small">{h.last}</td>
                    <td className="small">
                      {delta(h.delta)} <span className="muted">{h.why}{notes[p.id] && !notes[p.id]!.breakOnly && h.why === 'bez zmian' ? `, ${notes[p.id]!.tag}` : ''}</span>
                    </td>
                    <td>{ctl(p.id, firstName(p.name))}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <ul className="rows">
            {people.map((p) => {
              const h = hints[p.id];
              const eff = effective(s, p.id, exId);
              return (
                <li key={p.id} className="row gl-wrow">
                  <span className="grow gl-wrow-who">
                    <b>
                      {firstName(p.name)} <Flag kind={flagOf(s, notes, p.id)} title={notes[p.id]?.tag} />
                    </b>
                    <span className="small muted">
                      {eff.variant ? `${eff.name} · ` : ''}
                      {h.lastShort} {delta(h.delta)}
                    </span>
                  </span>
                  {ctl(p.id, firstName(p.name))}
                </li>
              );
            })}
          </ul>
        )}
        {people.length === 0 && <p className="small muted">Nikt z obecnych nie robi tego ćwiczenia.</p>}
      </div>
      {back.length > 0 && <p className="small muted">{back.join(', ')}: powrót po dłuższej przerwie, dlatego lżej.</p>}
      <div className="gl-actions">
        <button type="button" className="btn btn-secondary btn-lg" onClick={() => setVals(Object.fromEntries(people.map((p) => [p.id, hints[p.id].load])))}>
          {wide ? 'Wszystkim wg podpowiedzi' : 'Wg podpowiedzi'}
        </button>
        <button
          type="button"
          className="btn btn-primary btn-lg grow"
          onClick={() => {
            up((x) => confirmLoads(x, exId, vals));
            onDone();
          }}
        >
          Zatwierdź ciężary
        </button>
      </div>
      <p className="small muted">Zatwierdzone ciężary trafią po zajęciach do planu grupy. {e.rest ? `Przerwa między seriami: ${e.rest}.` : ''}</p>
    </>
  );
}

/* ---------- łatwiej, trudniej albo zamiennik dla jednej osoby (85) ---------- */

export function VariantSheet({ s, up, notes, pid, exId, round, preset, onClose }: { s: LiveState; up: Up; notes: Record<string, HealthNote | undefined>; pid: string; exId: string; round: number; preset?: VariantKind | 'plan'; onClose: () => void }) {
  const { db, apply } = useStore();
  const p = s.people.find((x) => x.id === pid)!;
  const e = s.ex.find((x) => x.id === exId)!;
  const cell = s.cells[pid]?.[exId];
  const lib = libOf(db.library, e.name);
  const base = cell?.swap?.name ?? e.name;
  const baseLoad = cell?.load ?? '';
  const [kind, setKind] = useState<VariantKind | 'plan'>(preset ?? cell?.v?.kind ?? 'plan');
  const init = (k: VariantKind) => (cell?.v?.kind === k ? cell.v.name : k === 'easier' ? (lib?.easier ?? '') : k === 'harder' ? (lib?.harder ?? '') : (lib?.alts?.[0] ?? ''));
  const [names, setNames] = useState<Record<VariantKind, string>>({ easier: init('easier'), harder: init('harder'), swap: init('swap') });
  const [loads, setLoads] = useState<Record<VariantKind, string>>({ easier: cell?.v?.kind === 'easier' ? (cell.v.load ?? '') : baseLoad, harder: cell?.v?.kind === 'harder' ? (cell.v.load ?? '') : baseLoad, swap: cell?.v?.kind === 'swap' ? (cell.v.load ?? '') : '' });
  const [why, setWhy] = useState(cell?.v?.why ?? '');
  const [scope, setScope] = useState<'round' | 'class'>(cell?.v?.round ? 'round' : 'class');
  const first = firstName(p.name);
  const note = notes[pid];
  const options: [VariantKind | 'plan', string, string][] = [
    ['easier', 'Łatwiej', 'np. przysiad do skrzyni'],
    ['plan', 'Zgodnie z planem', ''],
    ['harder', 'Trudniej', 'np. przysiad przedni'],
    ['swap', 'Boli', 'zamiennik bez obciążania tego miejsca'],
  ];
  const ok = kind === 'plan' || !!names[kind].trim();
  const save = () => {
    if (kind === 'plan') up((x) => setVariant(x, pid, exId, null, Date.now()));
    else {
      const name = names[kind].trim();
      up((x) => setVariant(x, pid, exId, { kind, name, load: loads[kind], ...(scope === 'round' ? { round } : {}), ...(kind === 'swap' ? { why: why.trim() || 'ból' } : {}) }, Date.now()));
      // wersja łatwiejsza / trudniejsza zapamiętana przy ćwiczeniu w bibliotece: następnym razem jedno dotknięcie
      if (lib && kind !== 'swap' && lib[kind] !== name) void apply([put('library', { ...lib, [kind]: name })]);
    }
    onClose();
  };
  return (
    <Sheet label={`Wersja ćwiczenia: ${first}`} onClose={onClose}>
      <div className="between gl-sheet-top">
        <span className="gl-cellwho">
          <Who name={p.name} />
          <b>{first}</b>
          {note && <span className="gl-mini warn">{note.tag}</span>}
          {s.pain[pid] && <span className="gl-mini pain">{s.pain[pid].note}</span>}
        </span>
        <button type="button" className="icon-btn" aria-label="Zamknij" onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      <p className="small muted">Zmiana tylko dla tej osoby. Reszta grupy bez zmian, a w historii zapisze się to, co {first} faktycznie ćwiczy.</p>
      <datalist id="gl-lib-v">
        {[...(lib?.alts ?? []), ...db.library.map((l) => l.name)].slice(0, 400).map((n, i) => (
          <option key={`${n}-${i}`} value={n} />
        ))}
      </datalist>
      <div className="gl-opts">
        {options.map(([k, title, ph]) => (
          <div key={k} className={`gl-opt ${kind === k ? 'on' : ''} ${k === 'swap' ? 'pain' : ''}`}>
            <button type="button" className="gl-opt-head" onClick={() => setKind(k)} aria-pressed={kind === k}>
              <span className="gl-cap">{title}</span>
              <b>{k === 'plan' ? base : names[k] || 'wybierz ćwiczenie'}</b>
              <span className="small muted">{k === 'plan' ? doseText(e, { load: baseLoad, reps: e.reps }) : names[k] ? doseText(e, { load: loads[k], reps: e.reps }) : ph}</span>
              {kind === k && <Tag tone="accent">wybrane</Tag>}
            </button>
            {kind === k && k !== 'plan' && (
              <div className="gl-opt-edit">
                <label className="gl-field">
                  <span>Ćwiczenie</span>
                  <input className="input" list="gl-lib-v" value={names[k]} onChange={(ev) => setNames({ ...names, [k]: ev.target.value })} placeholder={ph} />
                </label>
                <div className="gl-two">
                  <label className="gl-field">
                    <span>Ciężar (kg)</span>
                    <input className="input" inputMode="decimal" value={loads[k]} onChange={(ev) => setLoads({ ...loads, [k]: ev.target.value })} placeholder={baseLoad ? fmtLoad(baseLoad) : 'bez'} />
                  </label>
                  {k === 'swap' && (
                    <label className="gl-field">
                      <span>Co boli</span>
                      <input className="input" value={why} onChange={(ev) => setWhy(ev.target.value)} placeholder="np. kolano" />
                    </label>
                  )}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
      {kind !== 'plan' && (
        <div className="chips gl-chips">
          <button type="button" className={`chip ${scope === 'round' ? 'active' : ''}`} onClick={() => setScope('round')}>
            tylko ta runda
          </button>
          <button type="button" className={`chip ${scope === 'class' ? 'active' : ''}`} onClick={() => setScope('class')}>
            do końca zajęć
          </button>
        </div>
      )}
      <button type="button" className="btn btn-primary btn-block btn-lg" disabled={!ok} onClick={save}>
        {kind === 'plan' ? 'Zostaw zgodnie z planem' : `Zapisz dla: ${first}`}
      </button>
    </Sheet>
  );
}
