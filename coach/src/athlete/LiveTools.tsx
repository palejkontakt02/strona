import { useMemo, useState } from 'react';
import { Sheet } from '../components/Sheet';
import { Icon } from '../components/ui';
import type { LibraryExercise, PinnedNote, TrainingSession } from '../domain';
import { fnum } from '../format';
import { SET_TAGS, composeSetNote, nextUpInfo, parseSetNote, pinnedApplies, recentExercises, searchLibrary, swapOptions, type RecentEx } from '../lib/liveCoach';
import { fmtLast, lastExerciseLog } from '../lib/lastResult';
import type { RunExercise } from '../lib/run';
import '../styles/prowadzenie.css';

/**
 * Narzędzia trenera w prowadzeniu treningu: szybka notatka do serii, zamiana ćwiczenia w locie,
 * pasek „zaraz”, przypięta notatka i szybkie dodanie ćwiczenia spoza planu. Logika w lib/liveCoach.ts.
 */

/* ---------- szybka notatka do serii (4) ---------- */

export function SetNoteSheet({ exName, setNo, result, note, onSave, onClose }: { exName: string; setNo: string; result: string; note?: string; onSave: (note: string) => void; onClose: () => void }) {
  const init = useMemo(() => parseSetNote(note), [note]);
  const [tags, setTags] = useState<string[]>(init.tags);
  const [text, setText] = useState(init.text);
  const [custom, setCustom] = useState<string | null>(null);
  const all = [...SET_TAGS, ...tags.filter((t) => !(SET_TAGS as readonly string[]).includes(t))];
  const toggle = (t: string) => setTags((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]));
  const addCustom = () => {
    const t = (custom ?? '').trim().replace(/[:,]/g, ' ').slice(0, 24);
    if (t && !tags.includes(t)) setTags([...tags, t]);
    setCustom(null);
  };
  return (
    <Sheet label={`Notatka do serii ${setNo}`} onClose={onClose}>
      <h2>Notatka do serii {setNo}</h2>
      <p className="muted small lt-sub">
        {exName}
        {result ? ` · ${result}` : ''}. Zostaje przy serii i pokaże się przy następnym treningu.
      </p>
      <div className="lt-tags" role="group" aria-label="Etykiety">
        {all.map((t) => (
          <button key={t} type="button" className={`chip ${tags.includes(t) ? 'active' : ''}`} aria-pressed={tags.includes(t)} onClick={() => toggle(t)}>
            {t}
          </button>
        ))}
        {custom == null ? (
          <button type="button" className="chip lt-tag-add" onClick={() => setCustom('')}>
            + własna
          </button>
        ) : (
          <span className="lt-tag-new">
            <input className="input input-sm" autoFocus value={custom} maxLength={24} placeholder="np. chwyt" aria-label="Własna etykieta" onChange={(e) => setCustom(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addCustom())} />
            <button type="button" className="btn btn-secondary btn-sm" onClick={addCustom}>
              Dodaj
            </button>
          </span>
        )}
      </div>
      <label className="field">
        <span>Dopisek (opcjonalnie)</span>
        <input className="input" value={text} maxLength={300} placeholder="np. plecy zaokrąglone przy 4. powt." onChange={(e) => setText(e.target.value)} />
      </label>
      <button type="button" className="btn btn-primary btn-lg btn-block" onClick={() => onSave(composeSetNote(custom?.trim() ? [...tags, custom.trim()] : tags, text))}>
        Zapisz
      </button>
      {note && (
        <button type="button" className="btn btn-ghost btn-block" onClick={() => onSave('')}>
          Usuń notatkę
        </button>
      )}
    </Sheet>
  );
}

/* ---------- zamiana ćwiczenia w locie (5) ---------- */

export function SwapSheet({
  ex,
  library,
  history,
  before,
  inRun,
  canPlan,
  onPick,
  onClose,
}: {
  ex: RunExercise;
  library: LibraryExercise[];
  history: TrainingSession[];
  before: string;
  /** Ćwiczenia już w treningu (nie proponujemy ich). */
  inRun: string[];
  /** Trening z planu: można zmienić ćwiczenie w planie na stałe. */
  canPlan: boolean;
  onPick: (name: string, scope: 'today' | 'plan') => void;
  onClose: () => void;
}) {
  const [scope, setScope] = useState<'today' | 'plan'>('today');
  const [q, setQ] = useState('');
  const [own, setOwn] = useState('');
  const lib = library.find((l) => l.name.trim().toLowerCase() === ex.name.trim().toLowerCase());
  const options = useMemo(() => swapOptions(library, ex.name, history, { before, exclude: inRun }), [library, ex.name, history, before, inRun]);
  const found = useMemo(() => searchLibrary(library, q, [ex.name, ...inRun]), [library, q, ex.name, inRun]);
  const work = ex.sets.filter((s) => !s.warmup);
  const first = work[0];
  const pick = (name: string) => onPick(name, canPlan ? scope : 'today');
  const lastOf = (name: string) => fmtLast(lastExerciseLog(history, name, { before })[0]) ?? '';
  return (
    <Sheet label={`Zamień ćwiczenie: ${ex.name}`} onClose={onClose}>
      <div className="lt-swap-from">
        <b>{ex.name}</b>
        <span className="muted small">
          {work.length} × {first?.reps || '?'}
          {first?.load ? ` · ${String(first.load).replace('.', ',')} kg` : ''}
        </span>
      </div>
      <h2>Zamień na dziś</h2>
      {lib?.muscles?.length ? <p className="muted small lt-sub">te same mięśnie: {lib.muscles.map((m) => m.toLowerCase()).join(', ')}</p> : null}
      {options.length > 0 ? (
        <ul className="lt-list">
          {options.map((o) => (
            <li key={o.name}>
              <button type="button" className="lt-row" onClick={() => pick(o.name)}>
                <span className="lt-row-tx">
                  <b>{o.name}</b>
                  <span className="muted small">{o.last ? `ostatnio ${o.last}` : 'pierwszy raz'}</span>
                </span>
                <span className={`tag ${o.kind === 'zamiennik' ? 'tag-accent' : 'tag-muted'}`}>{o.kind}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">Brak podpowiedzi z bazy. Wyszukaj ćwiczenie albo dopisz własne.</p>
      )}
      <label className="field lt-search">
        <span className="sr-only">Szukaj w bazie</span>
        <input className="input" type="search" value={q} placeholder="Szukaj w bazie…" onChange={(e) => setQ(e.target.value)} />
      </label>
      {q.trim().length >= 2 && (
        <ul className="lt-list">
          {found.map((name) => (
            <li key={name}>
              <button type="button" className="lt-row" onClick={() => pick(name)}>
                <span className="lt-row-tx">
                  <b>{name}</b>
                  <span className="muted small">{lastOf(name) ? `ostatnio ${lastOf(name)}` : 'pierwszy raz'}</span>
                </span>
                <Icon name="chevR" size={16} />
              </button>
            </li>
          ))}
          {!found.length && <li className="muted small lt-empty">Nic takiego w bazie. Dopisz własne poniżej.</li>}
        </ul>
      )}
      <form
        className="lt-own"
        onSubmit={(e) => {
          e.preventDefault();
          if (own.trim()) pick(own.trim().slice(0, 80));
        }}
      >
        <label className="field grow">
          <span>Dopisz własne</span>
          <input className="input" value={own} maxLength={80} placeholder="np. Przysiad do skrzyni" onChange={(e) => setOwn(e.target.value)} />
        </label>
        <button type="submit" className="btn btn-secondary" disabled={!own.trim()}>
          Zamień
        </button>
      </form>
      {canPlan ? (
        <div className="seg lt-scope" role="radiogroup" aria-label="Zakres zamiany">
          <button type="button" role="radio" aria-checked={scope === 'today'} className={scope === 'today' ? 'active' : ''} onClick={() => setScope('today')}>
            tylko dziś
          </button>
          <button type="button" role="radio" aria-checked={scope === 'plan'} className={scope === 'plan' ? 'active' : ''} onClick={() => setScope('plan')}>
            zmień w planie na stałe
          </button>
        </div>
      ) : (
        <p className="muted small">Zamiana dotyczy tylko tego treningu. W historii zostanie to, co faktycznie zrobiono.</p>
      )}
      <button type="button" className="btn btn-ghost btn-block" onClick={onClose}>
        Anuluj
      </button>
    </Sheet>
  );
}

/* ---------- podgląd następnego ćwiczenia (6) ---------- */

export function NextUpBar({ block, onGo }: { block: RunExercise[]; onGo: () => void }) {
  const info = nextUpInfo(block);
  return (
    <button type="button" className="acard nextup nextup-rich" onClick={onGo} aria-label={`Następne ćwiczenie: ${info.title}`}>
      <span className="nextup-tx">
        <span className="nextup-title">
          <span className="muted small">zaraz</span> {info.title}
        </span>
        {info.sub && <span className="muted small">{info.sub}</span>}
      </span>
      <Icon name="chevR" size={18} />
    </button>
  );
}

/* ---------- przypięta notatka w prowadzeniu (24) ---------- */

export function PinnedBar({ pinned }: { pinned?: PinnedNote }) {
  const [open, setOpen] = useState(false);
  if (!pinned?.title) return null;
  return (
    <button type="button" className={`lt-pin-bar ${open ? 'open' : ''}`} aria-expanded={open} onClick={() => setOpen(!open)}>
      <span className="lt-pin-dot" aria-hidden="true" />
      <span className="lt-pin-tx">
        <b>{pinned.title}</b>
        {open && pinned.text && <span className="lt-pin-more">{pinned.text}</span>}
      </span>
    </button>
  );
}

export function PinnedChips({ pinned, exName, over }: { pinned?: PinnedNote; exName: string; over?: boolean }) {
  if (!pinnedApplies(pinned, exName)) return null;
  return (
    <p className="lt-pin-chips">
      <span className="tag tag-warn">dotyczy notatki</span>
      {pinned?.limitKg ? <span className={`tag ${over ? 'tag-danger' : 'tag-outline'}`}>limit {fnum(pinned.limitKg)} kg{over ? ' przekroczony' : ''}</span> : null}
    </p>
  );
}

/* ---------- szybkie dodanie ćwiczenia spoza planu (29) ---------- */

export function QuickAdd({
  sessions,
  library,
  inRun,
  before,
  canAfter,
  onAdd,
}: {
  sessions: TrainingSession[];
  library: LibraryExercise[];
  inRun: string[];
  before: string;
  /** Jest bieżące ćwiczenie, po którym można wstawić nowe. */
  canAfter: boolean;
  onAdd: (pick: { name: string; recent?: RecentEx }, where: 'end' | 'after') => void;
}) {
  const [q, setQ] = useState('');
  const [where, setWhere] = useState<'end' | 'after'>('end');
  const recent = useMemo(() => recentExercises(sessions, inRun, { before, limit: 40 }), [sessions, inRun, before]);
  const found = useMemo(() => searchLibrary(library, q, inRun), [library, q, inRun]);
  const byName = (name: string) => recent.find((r) => r.name.trim().toLowerCase() === name.trim().toLowerCase());
  const rows: { name: string; recent?: RecentEx }[] = q.trim().length >= 2 ? found.map((name) => ({ name, recent: byName(name) })) : recent.slice(0, 5).map((r) => ({ name: r.name, recent: r }));
  const w = canAfter ? where : 'end';
  return (
    <section className="acard lt-quick" aria-label="Szybkie dodanie ćwiczenia">
      <h3>Dodaj ćwiczenie</h3>
      <label className="field lt-search">
        <span className="sr-only">Szukaj w bazie</span>
        <input className="input" type="search" value={q} placeholder="Szukaj w bazie…" onChange={(e) => setQ(e.target.value)} />
      </label>
      <span className="eyebrow">{q.trim().length >= 2 ? 'Z bazy ćwiczeń' : 'Ostatnio używane'}</span>
      {rows.length > 0 ? (
        <ul className="lt-list">
          {rows.map((r) => (
            <li key={r.name} className="lt-row lt-row-static">
              <span className="lt-row-tx">
                <b>{r.name}</b>
                <span className="muted small">{r.recent?.last ? `ostatnio ${r.recent.last}` : 'pierwszy raz, 3 serie do wpisania'}</span>
              </span>
              <button type="button" className="btn btn-secondary btn-sm" aria-label={`Dodaj: ${r.name}`} onClick={() => onAdd(r, w)}>
                Dodaj
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small lt-empty">{q.trim().length >= 2 ? 'Nic takiego w bazie. Wpisz ćwiczenie w formularzu poniżej.' : 'Brak wcześniejszych ćwiczeń spoza tego treningu. Wyszukaj w bazie albo wpisz poniżej.'}</p>
      )}
      {canAfter && (
        <div className="seg seg-sm lt-scope" role="radiogroup" aria-label="Gdzie dodać">
          <button type="button" role="radio" aria-checked={w === 'end'} className={w === 'end' ? 'active' : ''} onClick={() => setWhere('end')}>
            na koniec
          </button>
          <button type="button" role="radio" aria-checked={w === 'after'} className={w === 'after' ? 'active' : ''} onClick={() => setWhere('after')}>
            po tym ćwiczeniu
          </button>
        </div>
      )}
    </section>
  );
}
