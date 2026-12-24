import { useState } from 'react';
import { Card } from '../../components/ui';
import type { Client } from '../../domain';
import { put } from '../../data/db';
import { useStore } from '../../data/store';
import { numIn } from '../../lib/parse';
import { DROP_DEFAULT, dropLimit } from '../../lib/barSpeed';

/**
 * Ustawienie trenera „Prędkość sztangi z kamery” (karta klienta → Profil): przy jakim spadku prędkości
 * od pierwszego powtórzenia odtwarzacz podpowiada koniec serii (domyślnie 25%). Zapis: client.vbtDrop.
 */
export function VbtSettings({ client }: { client: Client }) {
  const { apply, toast } = useStore();
  const cur = dropLimit(client.vbtDrop);
  const [pct, setPct] = useState(String(cur));
  const save = async () => {
    const p = numIn(pct, 5, 60);
    if (p == null) return toast('Spadek prędkości: od 5 do 60%.');
    await apply([put('clients', { ...client, vbtDrop: Math.round(p) })], 'Zapisano próg spadku prędkości.');
  };
  return (
    <Card title="Prędkość sztangi z kamery" className="comeback-settings">
      <p className="muted small">
        Podopieczny może mierzyć prędkość sztangi telefonem (przycisk „Licz kamerą” w treningu, wersja beta). Gdy prędkość spadnie o tyle od pierwszego powtórzenia, aplikacja podpowie koniec serii.
      </p>
      <div className="comeback-grid">
        <label className="field">
          <span>Kończ serię przy spadku (%)</span>
          <input className="input" inputMode="numeric" value={pct} onChange={(e) => setPct(e.target.value)} placeholder={String(DROP_DEFAULT)} />
        </label>
      </div>
      <button className="btn btn-primary btn-sm" disabled={pct === String(cur)} onClick={() => void save()}>
        Zapisz
      </button>
    </Card>
  );
}
