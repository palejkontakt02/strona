import type { ISODate } from '../domain';
import { fmtDay } from '../format';
import { KARNET_WEEKS, validToFor } from '../lib/karnet';
import '../styles/b5-trener.css';

/** Pakiet: „Ważny przez” (4 / 8 / 12 tyg. / bez terminu / własna data) i dwa przełączniki widoku u podopiecznego. Data jest tylko informacją. */
export function KarnetFields({ date, validTo, onValidTo, show, onShow, remind, onRemind }: { date: ISODate; validTo: ISODate | ''; onValidTo: (d: ISODate | '') => void; show: boolean; onShow: (v: boolean) => void; remind: boolean; onRemind: (v: boolean) => void }) {
  const weeks = KARNET_WEEKS.find((w) => validTo && validToFor(date, w) === validTo);
  return (
    <div className="field field-wide b5-karnet-fields">
      <span>Ważny przez</span>
      <div className="repeat-chips" role="group" aria-label="Ważność pakietu">
        {KARNET_WEEKS.map((w) => (
          <button key={w} type="button" className={`chip-btn ${weeks === w ? 'active' : ''}`} aria-pressed={weeks === w} onClick={() => onValidTo(validToFor(date, w))}>
            {w} tyg.
          </button>
        ))}
        <button type="button" className={`chip-btn ${!validTo ? 'active' : ''}`} aria-pressed={!validTo} onClick={() => onValidTo('')}>
          bez terminu
        </button>
      </div>
      <label className="b5-karnet-date-in">
        <span className="muted small">Ważny do</span>
        <input className="input" type="date" min={date} value={validTo} onChange={(e) => onValidTo(e.target.value)} aria-label="Pakiet ważny do" />
      </label>
      {validTo && <small className="muted">Ważny do {fmtDay(validTo)}. To tylko informacja dla Was obojga: aplikacja niczego nie blokuje i nie zmienia rozliczeń.</small>}
      <label className="check">
        <input type="checkbox" checked={show} onChange={(e) => onShow(e.target.checked)} />
        <span>Pokaż pakiet podopiecznemu (licznik wejść{validTo ? ' i data' : ''} na ekranie „Dziś”)</span>
      </label>
      {validTo && (
        <label className="check">
          <input type="checkbox" checked={remind} onChange={(e) => onRemind(e.target.checked)} />
          <span>
            Przypomnij 7 dni przed końcem ważności
            <small className="muted b5-block">Tobie na liście „Kto wymaga uwagi”, a podopiecznemu w rozmowie, jeśli masz włączoną automatyczną wiadomość „Kończy się ważność pakietu” (Ustawienia)</small>
          </span>
        </label>
      )}
    </div>
  );
}
