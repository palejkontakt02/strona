import { useState } from 'react';
import { Card } from '../../components/ui';
import { put } from '../../data/db';
import { sessionsOf } from '../../data/ops';
import { useStore } from '../../data/store';
import type { Client } from '../../domain';
import { fmtDay, uid } from '../../format';
import { todayISO } from '../../lib/dates';
import { kgText, tryBest, tryDone } from '../../lib/maxTry';
import { numIn } from '../../lib/parse';
import { currentMax } from '../../lib/strength';
import '../../styles/budowa7-a.css';

/**
 * „Próba maksa” (171), karta klienta → Profil: trener włącza jedną próbę z ćwiczeniem i dotychczasowym maksimum.
 * Podopieczny widzi kartę na „Dziś”, a zapisana próba ją wyłącza. Zapis: client.maxTry.
 */
export function MaxTrySettings({ client }: { client: Client }) {
  const { db, latestDb, apply, toast } = useStore();
  const sessions = sessionsOf(db, client.id);
  const grant = client.maxTry;
  const done = grant && tryDone(sessions, grant);
  const [ex, setEx] = useState('');
  const [max, setMax] = useState('');
  const hint = ex.trim() ? currentMax(sessions, client.tests, ex.trim()) : null;
  const val = max.trim() || (hint ? kgText(Math.round(hint.value / 2.5) * 2.5) : '');
  const fresh = () => latestDb().clients.find((c) => c.id === client.id) ?? client;
  const enable = async () => {
    const m = numIn(val, 10, 500);
    if (!ex.trim()) return toast('Wybierz ćwiczenie.');
    if (m == null) return toast('Dotychczasowe maksimum: od 10 do 500 kg.');
    if (await apply([put('clients', { ...fresh(), maxTry: { id: uid(), exercise: ex.trim().slice(0, 80), max: m, at: new Date().toISOString() } })], 'Próba maksa włączona.')) {
      setEx('');
      setMax('');
    }
  };
  const off = () => void apply([put('clients', { ...fresh(), maxTry: undefined })], done ? 'Gotowe do następnej próby.' : 'Próba maksa wyłączona.');
  const best = done ? tryBest(done) : 0;
  const testName = grant ? `1RM ${grant.exercise}` : '';
  const hasTest = !!done && client.tests.some((t) => t.name === testName && t.date === done.date);
  const asTest = () => {
    const c = fresh();
    void apply([put('clients', { ...c, tests: [...c.tests, { id: uid(), date: done!.date, name: testName, value: best, unit: 'kg' }] })], `Zapisano test: ${testName}, ${kgText(best)} kg.`);
  };
  return (
    <Card title="Próba maksa krok po kroku" className="comeback-settings">
      {done ? (
        <>
          <p>
            <b>
              {grant!.exercise}: {kgText(best)} kg
            </b>{' '}
            <span className="muted">
              ({fmtDay(done.date)}, wcześniej {kgText(grant!.max)} kg)
            </span>
          </p>
          <div className="actions">
            <button type="button" className="btn btn-primary btn-sm" disabled={hasTest} onClick={asTest}>
              {hasTest ? 'Zapisane jako test' : 'Zapisz jako test 1RM'}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={off}>
              Nowa próba
            </button>
          </div>
        </>
      ) : grant ? (
        <>
          <p>
            <b>Włączona: {grant.exercise}</b> <span className="muted">maks. {kgText(grant.max)} kg, od {fmtDay(todayISO(new Date(grant.at)))}</span>
          </p>
          <p className="muted small">Podopieczny widzi kartę na ekranie Dziś. Próba wyłączy się sama po zapisie.</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={off}>
            Wyłącz
          </button>
        </>
      ) : (
        <>
          <p className="muted small">
            Aplikacja poprowadzi przez podejścia i po każdym zapyta, jak poszło. Podopieczny zacznie dopiero po potwierdzeniu, kto asekuruje, że blokady są ustawione i że nic go nie boli. Bez włączenia próby nie widzi.
          </p>
          <div className="comeback-grid">
            <label className="field">
              <span>Ćwiczenie</span>
              <input className="input" list="lib-exercises" value={ex} onChange={(e) => setEx(e.target.value)} placeholder="np. Przysiad ze sztangą" maxLength={80} />
            </label>
            <label className="field">
              <span>Dotychczasowe maksimum (kg)</span>
              <input className="input" inputMode="decimal" value={max} onChange={(e) => setMax(e.target.value)} placeholder={val || 'np. 100'} />
              {hint && <small className="muted">{hint.label}</small>}
            </label>
          </div>
          <button type="button" className="btn btn-primary btn-sm" disabled={!ex.trim() || !val} onClick={() => void enable()}>
            Włącz próbę
          </button>
        </>
      )}
    </Card>
  );
}
