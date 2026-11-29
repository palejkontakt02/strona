import { safeUrl } from '../format';
import { useState } from 'react';
import { Empty, IconBtn } from '../components/ui';
import { EXERCISE_CATEGORIES } from '../domain';
import { useStore } from '../data/store';
import { normalize, uid, nEx } from '../format';
import { put } from '../data/db';
import { atlasToAdd } from '../lib/library';
import { plural } from '../format';
import { useNav } from '../nav';
import { del } from '../data/db';
import { templatesOf } from '../lib/analytics';
import { TemplateAssignModal } from '../modals/AssignModal';
import type { Plan } from '../domain';

export function LibraryView() {
  const { db, apply, ask, toast } = useStore();
  const missing = atlasToAdd(db.library.map((e) => e.name));
  const addAtlas = async () => {
    const n = missing.length;
    if (!(await ask(`Dodać ${nEx(n)} z atlasu (nazwy po angielsku)? Ćwiczenia, które już masz (także pod polską nazwą, np. Przysiad ze sztangą = Back Squat), zostaną pominięte.`, { confirm: `Dodaj ${n}`, danger: false }))) return;
    const items = missing.map(([name, cat]) => ({ id: uid(), name, cat }));
    if (!(await apply(items.map((x) => put('library', x))))) return;
    toast(`Dodano ${nEx(n)} z atlasu.`, { label: 'Cofnij', run: () => void apply(items.map((x) => del('library', x.id)), `Cofnięto. Usunięto ${n} ${plural(n, 'ćwiczenie', 'ćwiczenia', 'ćwiczeń')} z atlasu.`) });
  };
  const { openModal } = useNav();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const list = db.library
    .filter((e) => (!cat || e.cat === cat) && normalize(e.name).includes(normalize(q.trim())))
    .sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  const grouped = EXERCISE_CATEGORIES.map((c) => ({ c, items: list.filter((e) => e.cat === c) })).filter((g) => g.items.length);

  return (
    <div className="page fade page-lib">
      <div className="page-head">
        <div>
          <h2>Biblioteka ćwiczeń</h2>
          <p className="muted small">{nEx(db.library.length)} · podpowiadane przy tworzeniu planów i zapisie treningu</p>
        </div>
        <div className="actions">
          {missing.length > 0 && (
            <button
              className="btn btn-secondary"
              onClick={() => void addAtlas()}
              title="Ćwiczenia siłowe, dwubojowe, plyometryczne, kondycyjne i rehabilitacyjne, nazwy po angielsku"
            >
              + Atlas ćwiczeń ({missing.length})
            </button>
          )}
          <button className="btn btn-primary" onClick={() => openModal({ kind: 'exercise' })}>
            + Ćwiczenie
          </button>
        </div>
      </div>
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
