import { safeUrl } from '../format';
import { useState } from 'react';
import { Empty, IconBtn } from '../components/ui';
import { EXERCISE_CATEGORIES } from '../domain';
import { useStore } from '../data/store';
import { normalize, uid, nEx } from '../format';
import { put } from '../data/db';
import { atlasFill, atlasToAdd, fromAtlas } from '../lib/library';
import { plural } from '../format';
import { useNav } from '../nav';
import { del } from '../data/db';
import { templatesOf } from '../lib/analytics';
import { TemplateAssignModal } from '../modals/AssignModal';
import type { Plan } from '../domain';

export function LibraryView() {
  const { db, apply, ask, toast } = useStore();
  const missing = atlasToAdd(db.library.map((e) => e.name));
  const fill = atlasFill(db.library);
  const addAtlas = async () => {
    const n = missing.length;
    const f = fill.length;
    const parts = [
      n ? `dodać ${nEx(n)} z atlasu (nazwy po angielsku, z partiami mięśniowymi i typem)` : '',
      f ? `uzupełnić partie mięśniowe i typ w ${f} ${plural(f, 'ćwiczeniu', 'ćwiczeniach', 'ćwiczeniach')}, które już masz (Twoje ustawienia zostają)` : '',
    ].filter(Boolean);
    const skip = n ? ' Ćwiczenia, które już masz (także pod polską nazwą, np. Przysiad ze sztangą = Back Squat), nie zostaną zdublowane.' : '';
    const confirm = n && f ? `Dodaj ${n} i uzupełnij ${f}` : n ? `Dodaj ${n}` : `Uzupełnij ${f}`;
    if (!(await ask(`${parts.join(' i ')}?${skip}`.replace(/^./, (c) => c.toUpperCase()), { confirm, danger: false }))) return;
    const items = missing.map((a) => fromAtlas(a, uid()));
    const before = new Map(db.library.map((e) => [e.id, e]));
    if (!(await apply([...items.map((x) => put('library', x)), ...fill.map((x) => put('library', x))]))) return;
    const done = [n ? `Dodano ${nEx(n)}` : '', f ? `uzupełniono ${f}` : ''].filter(Boolean).join(', ');
    toast(`${done.replace(/^./, (c) => c.toUpperCase())} z atlasu.`, {
      label: 'Cofnij',
      run: () => void apply([...items.map((x) => del('library', x.id)), ...fill.map((x) => put('library', before.get(x.id)!))], 'Cofnięto zmiany z atlasu.'),
    });
  };
  const { openModal } = useNav();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const list = db.library
    .filter((e) => (!cat || e.cat === cat) && normalize(e.name).includes(normalize(q.trim())))
    .sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  // ćwiczenia z aktywnych planów bez filmu i bez wskazówek — podopieczny nie ma podpowiedzi „Jak wykonać”
  const noHelp = (() => {
    const lib = new Map(db.library.map((e) => [e.name.trim().toLowerCase(), e]));
    const names = new Map<string, string>();
    for (const p of db.plans)
      if (p.active && !p.template)
        for (const w of p.weeks) for (const k of w.workouts) for (const e of k.exercises) if (e.name.trim() && !e.cardio) names.set(e.name.trim().toLowerCase(), e.name.trim());
    return [...names].filter(([key]) => { const l = lib.get(key); return !l?.video && !l?.cues; }).map(([, n]) => n).sort((a, b) => a.localeCompare(b, 'pl'));
  })();
  const [showNoHelp, setShowNoHelp] = useState(false);
  const grouped = EXERCISE_CATEGORIES.map((c) => ({ c, items: list.filter((e) => e.cat === c) })).filter((g) => g.items.length);

  return (
    <div className="page fade page-lib">
      <div className="page-head">
        <div>
          <h2>Biblioteka ćwiczeń</h2>
          <p className="muted small">{nEx(db.library.length)} · podpowiadane przy tworzeniu planów i zapisie treningu</p>
        </div>
        <div className="actions">
          {missing.length + fill.length > 0 && (
            <button
              className="btn btn-secondary"
              onClick={() => void addAtlas()}
              title="Ćwiczenia siłowe, dwubojowe, plyometryczne, kondycyjne i rehabilitacyjne, nazwy po angielsku, z partiami mięśniowymi i typem (na stronę / na czas)"
            >
              {missing.length ? `+ Atlas ćwiczeń (${missing.length})` : `Uzupełnij z atlasu (${fill.length})`}
            </button>
          )}
          <button className="btn btn-primary" onClick={() => openModal({ kind: 'exercise' })}>
            + Ćwiczenie
          </button>
        </div>
      </div>
      {noHelp.length > 0 && (
        <div className="card lib-nohelp">
          <button type="button" className="link" aria-expanded={showNoHelp} onClick={() => setShowNoHelp(!showNoHelp)}>
            {noHelp.length} {plural(noHelp.length, 'ćwiczenie', 'ćwiczenia', 'ćwiczeń')} z aktywnych planów bez filmu i wskazówek
          </button>
          <span className="muted small"> · podopieczni nie mają przy nich podpowiedzi „Jak wykonać”</span>
          {showNoHelp && (
            <ul className="lib-nohelp-list">
              {noHelp.slice(0, 40).map((n) => {
                const ex = db.library.find((e) => e.name.trim().toLowerCase() === n.toLowerCase());
                return (
                  <li key={n}>
                    <button type="button" className="chip-btn" onClick={() => openModal(ex ? { kind: 'exercise', exercise: ex } : { kind: 'exercise', name: n })}>
                      {n} {ex ? '· uzupełnij' : '· dodaj do biblioteki'}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
      <PlanTemplates />
      <div className="filters">
        <input className="input input-sm" type="search" placeholder="Szukaj ćwiczenia…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input input-sm" value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Kategoria">
          <option value="">Wszystkie kategorie</option>
          {EXERCISE_CATEGORIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </div>
      {grouped.length === 0 && <Empty>Brak ćwiczeń.</Empty>}
      <div className="lib-grid">
        {grouped.map(({ c, items }) => (
          <section key={c} className="card">
            <div className="card-head">
              <h4>{c}</h4>
              <span className="muted small">{items.length}</span>
            </div>
            <ul className="rows">
              {items.map((e) => (
                <li key={e.id} className="row lib-row" onClick={(ev) => !(ev.target as HTMLElement).closest('a,button') && openModal({ kind: 'exercise', exercise: e })}>
                  <span className="grow">{e.name}</span>
                  {safeUrl(e.video) && (
                    <a href={safeUrl(e.video)} target="_blank" rel="noreferrer" className="small" onClick={(ev) => ev.stopPropagation()}>
                      wideo ↗
                    </a>
                  )}
                  <IconBtn icon="edit" label={`Edytuj ${e.name}`} onClick={() => openModal({ kind: 'exercise', exercise: e })} />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

/** Szablony planów: edycja, usunięcie i przypisanie kilku podopiecznym naraz. */
function PlanTemplates() {
  const { db, apply, ask } = useStore();
  const { openModal } = useNav();
  const [assign, setAssign] = useState<Plan | null>(null);
  const tpls = templatesOf(db.plans);
  if (!tpls.length) return null;
  return (
    <section className="card tpl-card">
      <div className="card-head">
        <h4>Szablony planów</h4>
        <span className="muted small">{tpls.length}</span>
      </div>
      <ul className="rows">
        {tpls.map((t) => (
          <li key={t.id} className="row tpl-row">
            <span className="grow">
              <strong>{t.name}</strong>
              <span className="muted small"> · {t.weeks.length} tyg. · {t.weeks.reduce((a, w) => a + w.workouts.length, 0)} jedn.</span>
            </span>
            <button className="btn btn-secondary btn-sm" onClick={() => setAssign(t)}>
              Przypisz…
            </button>
            <IconBtn icon="edit" label={`Edytuj szablon ${t.name}`} onClick={() => openModal({ kind: 'plan', plan: t })} />
            <IconBtn
              icon="trash"
              label={`Usuń szablon ${t.name}`}
              danger
              onClick={async () => {
                if (await ask(`Usunąć szablon „${t.name}”? Plany przypisane z niego zostają.`, { confirm: 'Usuń szablon' })) await apply([del('plans', t.id)], 'Szablon usunięty.');
              }}
            />
          </li>
        ))}
      </ul>
      {assign && <TemplateAssignModal template={assign} onClose={() => setAssign(null)} />}
    </section>
  );
}
