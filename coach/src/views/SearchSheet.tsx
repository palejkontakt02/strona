import { useEffect, useMemo, useRef, useState } from 'react';
import { Sheet } from '../components/Sheet';
import { Icon } from '../components/ui';
import { useStore } from '../data/store';
import { countByKind, highlight, searchAll, SEARCH_GROUPS, type SearchHit, type SearchKind } from '../lib/search';
import { useNav } from '../nav';
import { openInbox } from './Inbox';
import { CommandCard, CommandExamples } from '../components/CommandCard';
import { parseCommand } from '../lib/searchCommands';
import { todayISO } from '../lib/dates';
import { useCan } from '../data/access';

const ICON: Record<SearchKind, string> = { msg: 'chat', note: 'edit', ex: 'dumbbell', plan: 'clipboard', person: 'user' };

function Marked({ text, q }: { text: string; q: string }) {
  return (
    <>
      {highlight(text, q).map((p, i) => (p.hit ? <mark key={i}>{p.t}</mark> : <span key={i}>{p.t}</span>))}
    </>
  );
}

/** Jedna wyszukiwarka trenera (górny pasek): wiadomości, notatki, ćwiczenia, plany, osoby. Logika: lib/search.ts. */
export function SearchSheet({ onClose }: { onClose: () => void }) {
  const { db } = useStore();
  const { go, openClient, openModal } = useNav();
  const [q, setQ] = useState('');
  const [picked, setKind] = useState<SearchKind | 'all'>('all');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const t = window.setTimeout(() => input.current?.focus(), 60);
    return () => window.clearTimeout(t);
  }, []);
  const hits = useMemo(() => searchAll(db, q), [db, q]);
  const counts = countByKind(hits);
  // polecenie zamiast szukania: „wpłata Marta 200”, „wizyta Kacper jutro 18” (lib/searchCommands.ts)
  const staff = useCan().staff;
  const cmd = useMemo(() => (staff ? null : parseCommand(q, db.clients, todayISO())), [q, db.clients, staff]);
  // wybrana zakładka bez trafień po zmianie zapytania wraca do „Wszystko” (inaczej lista byłaby pusta bez słowa wyjaśnienia)
  const kind = picked !== 'all' && !counts[picked] ? 'all' : picked;
  const shown = kind === 'all' ? hits : hits.filter((h) => h.kind === kind);
  // „Wszystko”: grupy w stałej kolejności, po 5 trafień z linkiem „Pokaż wszystkie”
  const groups = kind === 'all' ? SEARCH_GROUPS.filter((g) => g.kind !== 'all' && counts[g.kind] > 0).map((g) => ({ ...g, items: hits.filter((h) => h.kind === g.kind).slice(0, 5) })) : [];

  const open = (h: SearchHit) => {
    onClose();
    const t = h.target;
    if (t.to === 'chat') return openInbox(go, { clientId: t.clientId });
    if (t.to === 'client') return openClient(t.clientId, t.tab);
    if (t.to === 'session') {
      openClient(t.clientId, 'Treningi');
      window.setTimeout(() => openModal({ kind: 'review', sessionId: t.sessionId }), 0);
      return;
    }
    if (t.to === 'exercise') {
      const ex = db.library.find((e) => e.id === t.exerciseId);
      go('Ćwiczenia');
      if (ex) window.setTimeout(() => openModal({ kind: 'exercise', exercise: ex }), 0);
      return;
    }
    const plan = db.plans.find((p) => p.id === t.planId);
    if (!plan) return;
    if (db.clients.some((c) => c.id === plan.clientId)) openClient(plan.clientId, 'Plan');
    window.setTimeout(() => openModal({ kind: 'plan', plan }), 0);
  };

  const row = (h: SearchHit) => (
    <li key={h.id}>
      <button type="button" className="srch-row" onClick={() => open(h)}>
        <span className="srch-ico" aria-hidden="true">
          <Icon name={ICON[h.kind]} size={16} />
        </span>
        <span className="srch-body">
          <span className="srch-title">
            <Marked text={h.title} q={q} />
            {h.sub && <span className="muted small"> · {h.sub}</span>}
          </span>
          {h.snippet && (
            <span className="srch-snip small">
              <Marked text={h.snippet} q={q} />
            </span>
          )}
        </span>
        <Icon name="chevR" size={14} />
      </button>
    </li>
  );

  return (
    <Sheet label="Szukaj" onClose={onClose}>
      <div className="srch">
        <div className="srch-top">
          <label className="srch-field">
            <Icon name="search" size={18} />
            <input ref={input} className="input" type="search" enterKeyHint="search" placeholder="Szukaj albo wpisz polecenie, np. wpłata Marta 200" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Szukaj" />
          </label>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            Zamknij
          </button>
        </div>
        {q.trim().length >= 2 && (
          <div className="tabs-scroll srch-tabs">
            <div className="seg" role="tablist" aria-label="Rodzaj wyników">
              {SEARCH_GROUPS.map((g) => (
                <button key={g.kind} type="button" role="tab" aria-selected={kind === g.kind} className={kind === g.kind ? 'active' : ''} disabled={g.kind !== 'all' && !counts[g.kind]} onClick={() => setKind(g.kind)}>
                  {g.label}
                  <span className="seg-count">{counts[g.kind]}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="srch-results">
          {cmd && <CommandCard cmd={cmd} onDone={() => (setQ(''), input.current?.focus())} onClose={onClose} />}
          {q.trim().length < 2 ? (
            <>
              <p className="muted small srch-hint">Wpisz co najmniej 2 litery. Polskie znaki można pominąć, drobne literówki też trafiają (np. „przysaid”, „kolano bol”).</p>
              {!staff && <CommandExamples onPick={(x) => (setQ(x), input.current?.focus())} />}
            </>
          ) : !hits.length ? (
            cmd ? null :
            <p className="muted small srch-hint">Nic nie znaleziono dla „{q.trim()}”.</p>
          ) : kind === 'all' ? (
            groups.map((g) => (
              <section key={g.kind} className="srch-group">
                <div className="srch-group-head">
                  <p className="eyebrow">
                    {g.label} · {counts[g.kind as SearchKind]}
                  </p>
                  {counts[g.kind as SearchKind] > g.items.length && (
                    <button type="button" className="link small" onClick={() => setKind(g.kind)}>
                      Pokaż wszystkie
                    </button>
                  )}
                </div>
                <ul className="srch-list">{g.items.map(row)}</ul>
              </section>
            ))
          ) : (
            <ul className="srch-list">{shown.map(row)}</ul>
          )}
        </div>
      </div>
    </Sheet>
  );
}
