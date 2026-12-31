import { useState } from 'react';
import { Sheet } from '../components/Sheet';
import { Icon } from '../components/ui';
import { SKIP_REASONS } from '../lib/plan';

/** „Nie dam rady”: przenieś trening na inny dzień, odpuść go (z powodem) albo zgłoś dłuższą nieobecność. */
export function CantSheet({ name, onClose, onMove, onSkip, onAbsence }: { name: string; onClose: () => void; onMove?: () => void; onSkip: (reason: string) => void; onAbsence: () => void }) {
  const [skip, setSkip] = useState(false);
  const [reason, setReason] = useState('');
  if (skip)
    return (
      <Sheet label="Odpuszczam ten trening" onClose={onClose}>
        <p className="muted small">„{name}” nie będzie zaległy, a plan pójdzie dalej. Trener dostanie informację i może ustalić z Tobą inny termin.</p>
        <div className="cant-reasons" role="radiogroup" aria-label="Powód">
          {SKIP_REASONS.map((r) => (
            <button key={r} type="button" role="radio" aria-checked={reason === r} className={`chip-btn${reason === r ? ' active' : ''}`} onClick={() => setReason(r)}>
              {r}
            </button>
          ))}
        </div>
        <div className="cant-actions">
          <button type="button" className="btn btn-secondary" onClick={() => setSkip(false)}>
            Wróć
          </button>
          <button type="button" className="btn btn-primary" disabled={!reason} onClick={() => onSkip(reason)}>
            Odpuszczam
          </button>
        </div>
      </Sheet>
    );
  return (
    <Sheet label="Nie dam rady" onClose={onClose}>
      <p className="muted small">Co robimy z treningiem „{name}”?</p>
      <div className="cant-opts">
        {onMove && (
          <button type="button" className="cant-opt" onClick={onMove}>
            <Icon name="cal" size={20} />
            <span>
              <b>Przenieś na inny dzień</b>
              <small>Zrobisz go później, reszta planu zostaje.</small>
            </span>
          </button>
        )}
        <button type="button" className="cant-opt" onClick={() => setSkip(true)}>
          <Icon name="x" size={20} />
          <span>
            <b>Odpuszczam ten trening</b>
            <small>Nie będzie zaległy, plan idzie dalej.</small>
          </span>
        </button>
        <button type="button" className="cant-opt" onClick={onAbsence}>
          <Icon name="alert" size={20} />
          <span>
            <b>Wypadam na dłużej</b>
            <small>Urlop, choroba albo kontuzja: podajesz od kiedy do kiedy.</small>
          </span>
        </button>
      </div>
    </Sheet>
  );
}
