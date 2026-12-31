import { useMemo, useState } from 'react';
import { Sheet } from '../../components/Sheet';
import { Icon, Tag } from '../../components/ui';
import { useStore } from '../../data/store';
import type { Group } from '../../domain';
import { uid } from '../../format';
import { firstName } from '../../lib/groups';
import {
  RESULT_KINDS, active, balance, bestBefore, finish, flagOf, hasResult, levelBars, levelScores, makeTeams, mmss, moveInTeams, newResult, rank, resultScore, setResult, swapInTeams, teamTitle,
  type LiveResult, type LiveTeams, type ResultKind,
} from '../../lib/groupLive';
import type { ModeProps } from './ListMode';
import { Flag, SheetTop, Who } from './bits';

/* ---------- wyniki całej grupy: na czas, AMRAP, powtórzenia (89) ---------- */

export function ResultsMode({ s, up, now, wide, onScreen }: ModeProps & { onScreen: () => void }) {
  const { db } = useStore();
  const [sel, setSel] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ kind: ResultKind; title: string } | null>(s.results.length ? null : { kind: 'time', title: '' });
  const res = s.results.find((r) => r.id === sel) ?? s.results[s.results.length - 1];
  const people = s.people.filter((p) => p.mark === 'in');
  const before = useMemo(() => (res ? bestBefore(db.group_classes ?? [], s.classId, res.kind, res.title) : {}), [db.group_classes, s.classId, res?.kind, res?.title]);
  const isRecord = (r: LiveResult, pid: string) => hasResult(r.kind, r.rows[pid]) && before[pid] != null && resultScore(r.kind, r.rows[pid]) > before[pid];

  if (draft || !res)
    return (
      <div className="card gl-newres">
        <span className="gl-cap">Nowy test</span>
        <div className="chips gl-chips">
          {RESULT_KINDS.map(([k, label]) => (
            <button key={k} type="button" className={`chip ${draft?.kind === k ? 'active' : ''}`} onClick={() => setDraft({ kind: k, title: draft?.title ?? '' })}>
              {label}
            </button>
          ))}
        </div>
        <label className="gl-field">
          <span>Co robicie</span>
          <input className="input" value={draft?.title ?? ''} onChange={(e) => setDraft({ kind: draft?.kind ?? 'time', title: e.target.value })} placeholder={draft?.kind === 'amrap' ? 'np. AMRAP 12 min' : draft?.kind === 'reps' ? 'np. Pompki, maks. w 1 min' : 'np. 5 rund: 10 przysiadów, 10 pompek, 200 m'} />
        </label>
        <p className="small muted">{draft?.kind === 'time' ? 'Dotykasz osobę, gdy kończy, a czas zapisuje się sam.' : draft?.kind === 'amrap' ? 'Po końcu czasu wpisujesz każdemu rundy i dodatkowe powtórzenia.' : 'Wpisujesz każdemu liczbę powtórzeń.'} Ta sama nazwa na kolejnych zajęciach pozwala wykryć rekord.</p>
        <div className="gl-actions">
          {s.results.length > 0 && (
            <button type="button" className="btn btn-secondary btn-lg" onClick={() => setDraft(null)}>
              Anuluj
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary btn-lg grow"
            onClick={() => {
              const id = `res-${uid()}`;
              up((x) => newResult(x, draft?.kind ?? 'time', draft?.title ?? '', id));
              setSel(id);
              setDraft(null);
            }}
          >
            Zaczynamy test
          </button>
        </div>
      </div>
    );

  const table = rank(res, s.people);
  const kindLabel = RESULT_KINDS.find(([k]) => k === res.kind)![1];
  const elapsed = res.startedAt ? Math.floor((now - res.startedAt) / 1000) : 0;
  const head = (
    <div className="between gl-timer-head">
      <div className="chips gl-chips">
        {s.results.map((r) => (
          <button key={r.id} type="button" className={`chip ${r.id === res.id ? 'active' : ''}`} onClick={() => setSel(r.id)}>
            {r.title}
          </button>
        ))}
        <button type="button" className="chip" onClick={() => setDraft({ kind: res.kind, title: '' })}>
          + Nowy test
        </button>
      </div>
      <span className="small muted">{kindLabel}</span>
    </div>
  );
  const tableCard = (
    <div className="card gl-rank">
      <span className="gl-cap">Tabela wyników</span>
      {table.length === 0 ? (
        <p className="small muted">Tabela ułoży się po pierwszym wyniku.</p>
      ) : (
        <ul className="rows">
          {table.map((r) => (
            <li key={r.id} className="row">
              <span className="gl-place num">{r.place}</span>
              <span className="grow">
                <b>{r.name}</b> {isRecord(res, r.id) && <Tag tone="ok">rekord</Tag>}
              </span>
              <b className="num">{r.text}</b>
            </li>
          ))}
        </ul>
      )}
      {people.some((p) => !hasResult(res.kind, res.rows[p.id])) && table.length > 0 && <p className="small muted">{people.filter((p) => !hasResult(res.kind, res.rows[p.id])).map((p) => firstName(p.name)).join(', ')}: brak wyniku.</p>}
    </div>
  );
  const screenBtn = (
    <button type="button" className={`btn btn-secondary btn-lg ${s.screen?.table ? 'is-on' : ''}`} onClick={() => (s.screen ? up((x) => (x.screen ? { ...x, screen: { ...x.screen, table: !x.screen.table } } : x)) : onScreen())}>
      {s.screen?.table ? 'Tabela jest na ekranie sali' : 'Na ekran sali'}
    </button>
  );

  if (res.kind === 'time')
    return (
      <>
        {head}
        <div className={wide ? 'gl-split' : ''}>
          <div className="gl-col">
            <div className="gl-face">
              <span className="gl-face-next">{res.title}</span>
              <b className="gl-digits num">{mmss(elapsed)}</b>
              <div className="gl-actions">
                {!res.startedAt ? (
                  <button type="button" className="btn btn-primary" onClick={() => up((x) => ({ ...x, results: x.results.map((r) => (r.id === res.id ? { ...r, startedAt: Date.now() } : r)) }))}>
                    Start
                  </button>
                ) : (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => up((x) => ({ ...x, results: x.results.map((r) => (r.id === res.id ? { ...r, startedAt: Date.now(), rows: {} } : r)) }))}>
                    Zacznij od nowa
                  </button>
                )}
              </div>
            </div>
            <div className="card gl-rank">
              <ul className="rows">
                {table.map((r) => (
                  <li key={r.id} className="row">
                    <span className="gl-place num">{r.place}</span>
                    <span className="grow">
                      <b>{r.name}</b> {isRecord(res, r.id) && <Tag tone="ok">rekord</Tag>}
                    </span>
                    <button type="button" className="gl-undo num" onClick={() => up((x) => finish(x, res.id, r.id, Date.now()))} aria-label={`${r.name}: cofnij czas ${r.text}`} title="Dotknij, żeby cofnąć">
                      {r.text}
                    </button>
                  </li>
                ))}
                {people
                  .filter((p) => !hasResult('time', res.rows[p.id]))
                  .map((p) => (
                    <li key={p.id} className="row">
                      <span className="grow">
                        <b>{firstName(p.name)}</b>
                        {p.leftAt && <span className="small muted"> · już poza salą</span>}
                      </span>
                      <button type="button" className="btn btn-primary btn-sm" disabled={!res.startedAt} onClick={() => up((x) => finish(x, res.id, p.id, Date.now()))}>
                        Meta
                      </button>
                    </li>
                  ))}
              </ul>
            </div>
            <p className="small muted">Dotknij „Meta”, gdy osoba kończy. Pomyłkę cofniesz, dotykając zapisany czas.</p>
          </div>
          {wide && (
            <div className="gl-col">
              {tableCard}
              {screenBtn}
            </div>
          )}
        </div>
        {!wide && screenBtn}
      </>
    );

  const numIn = (pid: string, key: 'rounds' | 'reps', ph: string) => (
    <input
      className="gl-resin num"
      inputMode="numeric"
      placeholder={ph}
      aria-label={`${firstName(s.people.find((p) => p.id === pid)?.name ?? '')}: ${ph}`}
      value={res.rows[pid]?.[key] ?? ''}
      onChange={(e) => {
        const raw = e.target.value.replace(/\D/g, '').slice(0, 4);
        const cur = res.rows[pid] ?? {};
        const next = { ...cur, [key]: raw === '' ? undefined : Number(raw) };
        const empty = res.kind === 'amrap' ? next.rounds == null && next.reps == null : next.reps == null;
        up((x) => setResult(x, res.id, pid, empty ? null : res.kind === 'amrap' ? { rounds: next.rounds ?? 0, ...(next.reps != null ? { reps: next.reps } : {}) } : { reps: next.reps }));
      }}
    />
  );
  return (
    <>
      {head}
      <div className={wide ? 'gl-split' : ''}>
        <div className="card gl-rank">
          <span className="gl-cap">Wpisz wynik</span>
          <p className="small muted">{res.title}</p>
          <ul className="rows">
            {people.map((p) => (
              <li key={p.id} className="row">
                <b className="grow">{firstName(p.name)}</b>
                {res.kind === 'amrap' ? (
                  <>
                    {numIn(p.id, 'rounds', 'rundy')}
                    <span className="muted">+</span>
                    {numIn(p.id, 'reps', 'powt.')}
                  </>
                ) : (
                  numIn(p.id, 'reps', 'powt.')
                )}
              </li>
            ))}
          </ul>
        </div>
        <div className="gl-col">
          {tableCard}
          {screenBtn}
        </div>
      </div>
      <p className="small muted">Wyniki zapisują się od razu. Po „Zakończ” trafią do historii każdej osoby i do podsumowania zajęć.</p>
    </>
  );
}

/* ---------- pary i drużyny jednym przyciskiem (86) ---------- */

export function TeamsSheet({ s, up, group, notes, onClose, wide }: Pick<ModeProps, 's' | 'up' | 'notes' | 'wide'> & { group?: Group; onClose: () => void }) {
  const { db } = useStore();
  const ids = active(s).map((p) => p.id);
  const scores = useMemo(() => levelScores(ids, db.clients, group?.plan), [ids.join('|'), db.clients, group?.plan]);
  const make = (kind: LiveTeams['kind'], n: number, by: LiveTeams['by']): LiveTeams => ({ kind, n, by, groups: makeTeams(ids, scores, kind, n, by) });
  const [t, setT] = useState<LiveTeams>(() => (s.teams && s.teams.groups.flat().every((id) => ids.includes(id)) && s.teams.groups.flat().length === ids.length ? s.teams : make('pairs', 2, 'level')));
  const [picked, setPicked] = useState<string | null>(null);
  const name = (id: string) => s.people.find((p) => p.id === id)?.name ?? '';
  const pct = t.kind === 'teams' ? balance(t.groups, scores) : [];
  const tap = (id: string) => {
    if (!picked) return setPicked(id);
    if (picked !== id) setT({ ...t, groups: swapInTeams(t.groups, picked, id), ok: false });
    setPicked(null);
  };
  const drop = (i: number) => {
    if (!picked) return;
    setT({ ...t, groups: moveInTeams(t.groups, picked, i), ok: false });
    setPicked(null);
  };
  const save = (patch: Partial<LiveTeams>) => up((x) => ({ ...x, teams: { ...t, ...patch } }));
  return (
    <Sheet label="Pary i drużyny" onClose={onClose}>
      <SheetTop title={`Dobierz · osoby na sali: ${ids.length}`} onClose={onClose} />
      <div className="between gl-timer-head">
        <div className="chips gl-chips">
          {([['pairs', 2, 'Pary'], ['teams', 2, '2 drużyny'], ['teams', 3, '3 drużyny']] as const).map(([k, n, label]) => (
            <button key={label} type="button" className={`chip ${t.kind === k && (k === 'pairs' || t.n === n) ? 'active' : ''}`} disabled={k === 'teams' && ids.length < n} onClick={() => (setT(make(k, n, t.by)), setPicked(null))}>
              {label}
            </button>
          ))}
        </div>
        <div className="chips gl-chips">
          {([['level', 'Według poziomu'], ['random', 'Losowo']] as const).map(([b, label]) => (
            <button key={b} type="button" className={`chip ${t.by === b ? 'active' : ''}`} onClick={() => (setT(make(t.kind, t.n, b)), setPicked(null))}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className={`gl-teams ${wide ? 'wide' : ''}`}>
        {t.groups.map((g, i) => {
          const tt = teamTitle(t.kind, g, i, scores);
          return (
            <div key={i} className={`card gl-team ${picked && !g.includes(picked) ? 'target' : ''}`}>
              <button type="button" className="gl-team-head" disabled={!picked || g.includes(picked)} onClick={() => drop(i)}>
                <span className="gl-cap">
                  {tt.title} · {tt.hint}
                </span>
                {picked && !g.includes(picked) && <span className="small">przenieś tutaj</span>}
              </button>
              {g.map((id, k) => (
                <button key={id} type="button" className={`gl-team-person ${picked === id ? 'picked' : ''}`} onClick={() => tap(id)} aria-pressed={picked === id}>
                  <Who name={name(id)} i={i + k} />
                  <b className="grow">
                    {firstName(name(id))} <Flag kind={flagOf(s, notes, id)} title={notes[id]?.tag} />
                  </b>
                  <span className={`gl-level l${levelBars(scores[id] ?? 0.5)}`} aria-label={`poziom ${levelBars(scores[id] ?? 0.5)} z 3`}>
                    <i />
                    <i />
                    <i />
                  </span>
                  <Icon name="more" size={14} />
                </button>
              ))}
            </div>
          );
        })}
      </div>
      {t.kind === 'teams' && (
        <div className="card gl-balance">
          <div className="between">
            <b>Równowaga sił</b>
            <span className="small muted">{pct.map((p, i) => `${String.fromCharCode(65 + i)} ${p}%`).join(' · ')}</span>
          </div>
          <span className="gl-balbar">
            {pct.map((p, i) => (
              <i key={i} style={{ flex: Math.max(1, p) }} />
            ))}
          </span>
          <p className="small muted">Liczone z poziomu i stażu w karcie oraz ciężarów w planie grupy.</p>
        </div>
      )}
      <p className="small muted">{picked ? `Wybrano: ${firstName(name(picked))}. Dotknij drugą osobę, żeby zamienić je miejscami, albo nagłówek grupy, żeby ją tam przenieść.` : 'Żeby poprawić ręcznie, dotknij osobę, a potem drugą osobę albo nagłówek innej grupy.'}</p>
      <div className="gl-actions wrap">
        <button type="button" className="btn btn-secondary btn-lg" onClick={() => (setT(make(t.kind, t.n, 'random')), setPicked(null))}>
          Losuj jeszcze raz
        </button>
        <button
          type="button"
          className={`btn btn-secondary btn-lg ${s.teams?.show ? 'is-on' : ''}`}
          onClick={() => {
            save({ ok: true, show: !s.teams?.show });
          }}
        >
          {s.teams?.show ? 'Zdejmij z ekranu sali' : 'Pokaż na ekranie sali'}
        </button>
        <button
          type="button"
          className="btn btn-primary btn-lg grow"
          onClick={() => {
            save({ ok: true, show: s.teams?.show });
            onClose();
          }}
        >
          Zatwierdź
        </button>
      </div>
    </Sheet>
  );
}
