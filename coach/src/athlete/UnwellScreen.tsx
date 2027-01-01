import { useRef, useState } from 'react';
import { useDialog } from '../components/useDialog';
import { Icon } from '../components/ui';
import { plural } from '../format';
import type { Run } from '../lib/run';
import '../styles/budowa7-a.css';

/** Nazwa powodu w wiadomości do trenera: bez objawów, podopieczny może dopisać swoje. */
const DEFAULT_NOTE = 'Przerwany, źle się czuję';

const hm = (at: number) => {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/**
 * „Źle się czuję” (192): zatrzymany zegar, trzy polecenia i numer 112; potem „Na dziś wystarczy” z zapisem przerwanego
 * treningu. Aplikacja nie ocenia objawów i sama nie wzywa pomocy. Treść dokładnie z zaakceptowanej makiety:
 * zmiany tylko po sprawdzeniu przez ratownika albo lekarza. Stan leży w `run.unwell`, więc przeżywa odświeżenie.
 */
export function UnwellScreen({ run, done, total, saving, onBetter, onBack, onSave }: { run: Run; done: number; total: number; saving: boolean; onBetter: () => void; /** „To pomyłka”: powrót do treningu. */ onBack: () => void; onSave: (note: string | null) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const u = run.unwell!;
  // „Wstecz” i Escape nie zamykają ekranu: wyjście tylko przyciskiem
  useDialog(ref, () => {});
  const [tell, setTell] = useState(true);
  const [note, setNote] = useState(DEFAULT_NOTE);
  if (u.step === 'help')
    return (
      <div ref={ref} className="a7-full" role="alertdialog" aria-modal="true" aria-label="Trening zatrzymany. Źle się czuję" tabIndex={-1}>
        <div className="a7-full-in">
          <div className="a7-bar">
            <span className="row-inline">
              <Icon name="pause" size={16} /> Trening zatrzymany
            </span>
            <span>{hm(u.at)}</span>
          </div>
          <ol className="a7-sos">
            <li>
              <b aria-hidden="true">1</b>
              <p>Odłóż ciężar i usiądź albo połóż się.</p>
            </li>
            <li>
              <b aria-hidden="true">2</b>
              <p>Powiedz komuś obok, że źle się czujesz.</p>
            </li>
            <li>
              <b aria-hidden="true">3</b>
              <p>Oddychaj spokojnie. Nie wstawaj gwałtownie.</p>
            </li>
          </ol>
          <div className="a7-grow" />
          <div className="a7-112">
            <b>Dzwoń od razu przy takich objawach</b>
            <p>ból lub ucisk w klatce piersiowej, duszność w spoczynku, drętwienie twarzy albo ręki, kłopot z mówieniem, omdlenie.</p>
            <a className="btn" href="tel:112">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M6.5 3.5h3l1.5 4-2 1.5a11 11 0 0 0 5.5 5.5l1.5-2 4 1.5v3a2 2 0 0 1-2.2 2A15.5 15.5 0 0 1 4.5 5.7a2 2 0 0 1 2-2.2z" />
              </svg>
              Zadzwoń 112
            </a>
          </div>
          <button type="button" className="btn btn-secondary btn-lg btn-block" onClick={onBetter}>
            Już mi lepiej
          </button>
        </div>
      </div>
    );
  return (
    <div ref={ref} className="a7-full" role="dialog" aria-modal="true" aria-label="Na dziś wystarczy" tabIndex={-1}>
      <div className="a7-full-in">
        <div className="a7-bar">
          <span>{run.name}</span>
          <span>zatrzymany {hm(u.at)}</span>
        </div>
        <div className="a7-grow" />
        <h1 className="a7-disp a7-big">Na dziś wystarczy</h1>
        <p className="muted">
          {done > 0
            ? `Zrobione ${done} z ${total} ${plural(total, 'ćwiczenia', 'ćwiczeń', 'ćwiczeń')}. Zapiszemy je jako przerwany trening, bez wpływu na rekordy.`
            : 'Zapiszemy, że trening został przerwany, bez wpływu na rekordy.'}
        </p>
        {total > 0 && (
          <div className="a7-segs" aria-hidden="true">
            {Array.from({ length: total }, (_, i) => (
              <i key={i} className={i < done ? 'd' : ''} />
            ))}
          </div>
        )}
        <div className="a7-tell">
          <button type="button" role="switch" aria-checked={tell} onClick={() => setTell(!tell)}>
            <b>Daj znać trenerowi</b>
            <span className={`a7-sw ${tell ? 'on' : ''}`} aria-hidden="true" />
          </button>
          {tell && <input className="input" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} aria-label="Wiadomość do trenera" />}
        </div>
        <div className="a7-grow" />
        <p className="muted small">Gdy to się powtarza, porozmawiaj z lekarzem przed następnym treningiem.</p>
        <button type="button" className="btn btn-primary btn-lg btn-block" disabled={saving} aria-busy={saving} onClick={() => onSave(tell ? note.trim() || DEFAULT_NOTE : null)}>
          Zapisz i zakończ
        </button>
        <button type="button" className="link small a7-center" disabled={saving} onClick={onBack}>
          To pomyłka, wróć do treningu
        </button>
      </div>
    </div>
  );
}
