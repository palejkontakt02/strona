import { createContext, useContext, useState } from 'react';
import { createPortal } from 'react-dom';
import { Sheet } from './Sheet';
import { Icon } from './ui';
import { GLOSSARY, searchGlossary, termById, type GlossaryTerm, type TermId } from '../lib/glossary';

/* Słowniczek pojęć (lib/glossary.ts): „?” przy pojęciu i cały słowniczek w arkuszu. */

function TermBody({ t }: { t: GlossaryTerm }) {
  return (
    <>
      <p className="term-text">{t.text}</p>
      <p className="term-ex small">
        <span className="eyebrow">Przykład</span>
        {t.example}
      </p>
    </>
  );
}

/** Panel trenera (np. trening prowadzony przez trenera w odtwarzaczu) wyłącza znaki „?”: `<TermsOff.Provider value>`. */
export const TermsOff = createContext(false);

/** Arkusz w portalu (rodzic z transformacją, np. odtwarzacz, nie przesuwa arkusza). */
const portal = (node: JSX.Element) => (typeof document === 'undefined' ? node : createPortal(node, document.body));

/** Znak „?” przy pojęciu (RPE, tempo, superseria…): stuknięcie otwiera krótkie wyjaśnienie z przykładem. */
export function Term({ id, label, athleteOnly }: { id: TermId; /** Dopisek dla czytnika ekranu, gdy pojęcie nie stoi obok. */ label?: string; /** Tylko w aplikacji podopiecznego (wspólne komponenty, np. tabela planu). */ athleteOnly?: boolean }) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const off = useContext(TermsOff);
  const t = termById(id);
  if (!t || off) return null;
  // AthleteApp ustawia klasę „athlete-mode” na <body> — panel trenera nie dostaje znaków „?”
  if (athleteOnly && typeof document !== 'undefined' && !document.body.classList.contains('athlete-mode')) return null;
  return (
    <>
      <button
        type="button"
        className="kpi-hint term-q"
        aria-label={`Co to jest ${label ?? t.term}?`}
        title={t.text}
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          setOpen(true);
        }}
      >
        ?
      </button>
      {open &&
        portal(
          <Sheet label={t.term} onClose={() => setOpen(false)}>
            <div className="between sheet-top">
              <h2>{t.term}</h2>
              <button className="icon-btn" aria-label="Zamknij" onClick={() => setOpen(false)}>
                <Icon name="x" />
              </button>
            </div>
            <TermBody t={t} />
            <button
              type="button"
              className="link small"
              onClick={() => {
                setOpen(false);
                setAll(true);
              }}
            >
              Cały słowniczek
            </button>
          </Sheet>,
        )}
      {all && portal(<GlossarySheet onClose={() => setAll(false)} focus={id} />)}
    </>
  );
}

/** Cały słowniczek: wyszukiwarka i lista haseł (zakładka Trener, Ustawienia). */
export function GlossarySheet({ onClose, focus }: { onClose: () => void; focus?: TermId }) {
  const [q, setQ] = useState('');
  const list = searchGlossary(q);
  return (
    <Sheet label="Słowniczek" onClose={onClose}>
      <div className="between sheet-top">
        <h2>Słowniczek</h2>
        <button className="icon-btn" aria-label="Zamknij" onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      <p className="muted small">Pojęcia z planu i treningu, zwykłym językiem.</p>
      <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Szukaj, np. RPE, tempo" aria-label="Szukaj w słowniczku" />
      <dl className="glossary">
        {list.map((t) => (
          <div key={t.id} className={`glossary-item ${focus === t.id ? 'is-focus' : ''}`}>
            <dt>{t.term}</dt>
            <dd>
              <TermBody t={t} />
            </dd>
          </div>
        ))}
        {!list.length && <p className="muted small">Nie ma takiego hasła. Zapytaj trenera w rozmowie.</p>}
      </dl>
    </Sheet>
  );
}

/** Przycisk „Słowniczek” (zakładka Trener i Ustawienia podopiecznego). */
export function GlossaryButton({ className = 'btn btn-secondary btn-block ath-set-row' }: { className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        <Icon name="lib" size={18} /> Słowniczek pojęć
        <span className="muted small glossary-count">{GLOSSARY.length} haseł</span>
      </button>
      {open && portal(<GlossarySheet onClose={() => setOpen(false)} />)}
    </>
  );
}
