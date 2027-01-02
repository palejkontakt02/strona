import { OwnFilmButton } from '../components/OwnFilm';
import { isUploadedFilm } from '../lib/offlineFilms';
import { useCan } from '../data/access';
import { safeUrl } from '../format';
import { useState } from 'react';
import { Empty, IconBtn } from '../components/ui';
import { EXERCISE_CATEGORIES } from '../domain';
import { useStore } from '../data/store';
import { fuzzyMatch, uid, nEx } from '../format';
import { put } from '../data/db';
import { atlasToAdd } from '../lib/library';
import { plural } from '../format';
import { useNav } from '../nav';
import { del } from '../data/db';
import { templatesOf } from '../lib/analytics';
import { TemplateAssignModal } from '../modals/AssignModal';
import type { Plan } from '../domain';
import { WarmupLibrarySheet } from '../components/WarmupLibrary';

export function LibraryView() {
  const { db, apply, ask, toast } = useStore();
  // współpracownik: biblioteka do czytania; z edycją planów dodaje i poprawia ćwiczenia (atlas, rozgrzewki i usuwanie: trener)
  const can = useCan();
  const staff = can.staff;
  const libEdit = can.edit('plans');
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
  const [warmups, setWarmups] = useState(false);
  const [cat, setCat] = useState('');
  const list = db.library
    .filter((e) => (!cat || e.cat === cat) && fuzzyMatch(e.name, q))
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
          <h2 data-bar="Ćwiczenia">Biblioteka ćwiczeń</h2>
          <p className="muted small">{nEx(db.library.length)} · podpowiadane przy tworzeniu planów i zapisie treningu</p>
        </div>
        <div className="actions">
          {missing.length > 0 && !staff && (
            <button
              className="btn btn-secondary"
              onClick={() => void addAtlas()}
              title="Ćwiczenia siłowe, dwubojowe, plyometryczne, kondycyjne i rehabilitacyjne, nazwy po angielsku"
            >
              + Atlas ćwiczeń ({missing.length})
            </button>
          )}
          {!staff && <button className="btn btn-secondary" onClick={() => setWarmups(true)} title="Gotowe zestawy rozgrzewek i Twoje własne">
            Rozgrzewki
          </button>}
          {libEdit && <button className="btn btn-primary" onClick={() => openModal({ kind: 'exercise' })}>
            + Ćwiczenie
          </button>}
        </div>
        {warmups && <WarmupLibrarySheet onClose={() => setWarmups(false)} />}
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
                  {isUploadedFilm(e.video) && <OwnFilmButton film={e.video!} name={e.name} />}
                  {safeUrl(e.video) && (
                    <a href={safeUrl(e.video)} target="_blank" rel="noreferrer" className="small" onClick={(ev) => ev.stopPropagation()}>
                      wideo ↗
                    </a>
                  )}
                  {libEdit && <IconBtn icon="edit" label={`Edytuj ${e.name}`} onClick={() => openModal({ kind: 'exercise', exercise: e })} />}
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
  const can = useCan();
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
            {!can.staff && <button className="btn btn-secondary btn-sm" onClick={() => setAssign(t)}>
              Przypisz…
            </button>}
            {can.edit('plans') && <IconBtn icon="edit" label={`Edytuj szablon ${t.name}`} onClick={() => openModal({ kind: 'plan', plan: t })} />}
            {!can.staff && <IconBtn
              icon="trash"
              label={`Usuń szablon ${t.name}`}
              danger
              onClick={async () => {
                if (await ask(`Usunąć szablon „${t.name}”? Plany przypisane z niego zostają.`, { confirm: 'Usuń szablon' })) await apply([del('plans', t.id)], 'Szablon usunięty.');
              }}
            />}
          </li>
        ))}
      </ul>
      {assign && <TemplateAssignModal template={assign} onClose={() => setAssign(null)} />}
    </section>
  );
}
