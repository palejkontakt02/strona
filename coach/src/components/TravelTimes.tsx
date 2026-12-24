/**
 * „Dojazdy między miejscami” (Ustawienia → Miejsca i kluby): czas dojazdu dla każdej pary miejsc, ustawiany raz.
 * Używa go realna stawka za godzinę (Płatności → Liczby, lib/hourlyRate.ts). Zapis w profilu trenera (travel).
 */
import { useState } from 'react';
import { useStore } from '../data/store';
import { useTrainerProfile } from '../data/trainerProfile';
import { cleanTravel, travelKey } from '../lib/hourlyRate';
import { num } from '../lib/parse';
import { locStyle } from './location';

export function TravelTimes() {
  const { db, toast } = useStore();
  const { profile, save, loaded } = useTrainerProfile();
  const locs = db.locations;
  const pairs: [string, string][] = [];
  for (let i = 0; i < locs.length; i++) for (let j = i + 1; j < locs.length; j++) pairs.push([locs[i].id, locs[j].id]);
  const [d, setD] = useState<Record<string, string> | null>(null);
  const [busy, setBusy] = useState(false);
  if (locs.length < 2 || !loaded) return null;
  const val = (k: string) => d?.[k] ?? (profile.travel?.[k] ? String(profile.travel[k]) : '');
  const name = (id: string) => locs.find((l) => l.id === id);

  const submit = async () => {
    if (!d) return;
    setBusy(true);
    const next: Record<string, number> = { ...(profile.travel ?? {}) };
    for (const [k, v] of Object.entries(d)) {
      const n = num(v);
      if (n != null && n > 0) next[k] = n;
      else delete next[k];
    }
    const ok = await save({ ...profile, travel: cleanTravel(next) });
    setBusy(false);
    if (ok) {
      setD(null);
      toast('Czasy dojazdu zapisane.');
    } else toast('Nie udało się zapisać.');
  };

  return (
    <div className="tt-box">
      <h4 className="form-section">Dojazdy między miejscami</h4>
      <p className="muted small">Ile minut jedziesz z jednego miejsca do drugiego. Liczy się w realnej stawce za godzinę (Płatności, Liczby). Puste pole: 0 min.</p>
      <ul className="rows tt-list">
        {pairs.map(([a, b]) => {
          const k = travelKey(a, b);
          const la = name(a)!;
          const lb = name(b)!;
          return (
            <li key={k} className="row">
              <span className="grow tt-pair">
                <span>
                  <span className="loc-dot" style={locStyle(la)} /> {la.name}
                </span>
                <span>
                  <span className="loc-dot" style={locStyle(lb)} /> {lb.name}
                </span>
              </span>
              <span className="tt-min">
                <input
                  className="input input-sm"
                  inputMode="numeric"
                  value={val(k)}
                  placeholder="0"
                  aria-label={`Dojazd ${la.name} i ${lb.name} w minutach`}
                  onChange={(e) => setD((x) => ({ ...(x ?? {}), [k]: e.target.value }))}
                />
                <span className="muted small">min</span>
              </span>
            </li>
          );
        })}
      </ul>
      {d && (
        <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={() => void submit()}>
          {busy ? 'Zapisuję…' : 'Zapisz dojazdy'}
        </button>
      )}
    </div>
  );
}
