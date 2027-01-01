import { useState } from 'react';
import { plural } from '../../format';
import { noticeText, type NoticeRow } from '../../lib/planNotice';
import { Sheet } from '../Sheet';
import '../../styles/plan-b7.css';

const CHIPS: [string, string][] = [
  ['Odpoczynek', 'Ciało ma teraz odpocząć, więc jest trochę lżej.'],
  ['Ból', 'Zmiana przez ból. Ma być spokojnie i bez bólu.'],
  ['Idzie za lekko', 'Szło za lekko, więc idziemy krok dalej.'],
];

/** „Dlaczego ta zmiana?” przy zapisie planu: jedno zdanie i jedna karta nad planem podopiecznego. */
export function WhySheet({ name, rows, initial = '', onSend, onSilent, onClose }: { name: string; rows: NoticeRow[]; initial?: string; onSend: (why: string) => void; onSilent: () => void; onClose: () => void }) {
  const [why, setWhy] = useState(initial);
  return (
    <Sheet label="Dlaczego ta zmiana?" onClose={onClose}>
      <div className="p7 p7-why">
        <h2 className="p7-disp p7-disp-l">Dlaczego ta zmiana?</h2>
        <p className="muted small">Jedno zdanie wystarczy. {name} zobaczy je nad planem.</p>
        <textarea className="input" rows={3} maxLength={300} value={why} aria-label="Powód zmiany" placeholder="Możesz też zostawić puste" onChange={(e) => setWhy(e.target.value)} />
        <div className="chips">
          {CHIPS.map(([l, t]) => (
            <button key={l} type="button" className={`chip ${why === t ? 'active' : ''}`} aria-pressed={why === t} onClick={() => setWhy(t)}>
              {l}
            </button>
          ))}
        </div>
        <details className="p7-why-rows">
          <summary>
            Na karcie: {rows.length} {plural(rows.length, 'zmiana', 'zmiany', 'zmian')}
          </summary>
          <ul>
            {rows.slice(0, 12).map((r) => (
              <li key={r.key}>
                <b>{r.name}</b> <span className="muted">{noticeText(r)}</span>
              </li>
            ))}
            {rows.length > 12 && <li className="muted">i {rows.length - 12} więcej</li>}
          </ul>
        </details>
        <button type="button" className="btn btn-primary btn-block" onClick={() => onSend(why)}>
          Wyślij jedną kartę
        </button>
        <button type="button" className="btn btn-ghost btn-block" onClick={onSilent}>
          Zmień bez informowania
        </button>
      </div>
    </Sheet>
  );
}
