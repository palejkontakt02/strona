import { useState } from 'react';
import { createLocalRepository } from '../data/localRepository';
import { supabase } from '../data/supabase';
import { uid } from '../format';
import { refNote } from '../lib/referral';
import '../styles/b5-podopieczny.css';

/**
 * Strona z linku polecającego (/app/?od=KOD): znajomy zostawia imię i kontakt, zgłoszenie trafia do trenera
 * z dopiskiem, kto polecił. Bez konta i bez logowania (funkcja submit_lead w bazie, źródło „polecenie”).
 */
export function ReferLanding({ code, cloud }: { code: string; cloud: boolean }) {
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [goal, setGoal] = useState('');
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const send = async () => {
    const n = name.trim();
    const c = contact.trim();
    const email = /^\S+@\S+\.\S+$/.test(c) ? c : undefined;
    const phone = !email && c.replace(/\D/g, '').length >= 9 ? c : undefined;
    if (n.length < 2) return setErr('Wpisz imię.');
    if (!email && !phone) return setErr('Podaj telefon albo e-mail, żeby trener mógł się odezwać.');
    setBusy(true);
    setErr('');
    try {
      if (cloud) {
        const { error } = await supabase.rpc('submit_lead', { p_name: n, p_email: email ?? null, p_phone: phone ?? null, p_goal: goal.trim() || null, p_message: refNote(code), p_source: 'polecenie' });
        if (error) throw error;
      } else {
        await createLocalRepository().saveLead?.({ id: uid(), createdAt: new Date().toISOString(), name: n, email, phone, goal: goal.trim() || undefined, message: refNote(code), source: 'polecenie', status: 'nowe' });
      }
      setOk(true);
    } catch {
      setErr('Nie udało się wysłać. Sprawdź połączenie i spróbuj jeszcze raz.');
    }
    setBusy(false);
  };
  return (
    <div className="center-screen b5-refland">
      <div className="card b5-refland-card">
        <span className="eyebrow">Polecenie od znajomego</span>
        {ok ? (
          <>
            <h1>Dziękuję, mam Twój kontakt</h1>
            <p className="muted">Trener odezwie się, żeby umówić pierwszy trening. Niczego więcej nie musisz robić.</p>
          </>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <h1>Umów pierwszy trening</h1>
            <p className="muted">Zostaw imię i kontakt. Trener odezwie się i ustalicie termin.</p>
            <label className="field">
              <span>Imię</span>
              <input className="input" value={name} maxLength={80} autoComplete="given-name" onChange={(e) => setName(e.target.value)} required />
            </label>
            <label className="field">
              <span>Telefon albo e-mail</span>
              <input className="input" value={contact} maxLength={120} onChange={(e) => setContact(e.target.value)} required />
            </label>
            <label className="field">
              <span>Na czym Ci zależy (opcjonalnie)</span>
              <input className="input" value={goal} maxLength={160} onChange={(e) => setGoal(e.target.value)} placeholder="np. wracam po przerwie" />
            </label>
            {err && (
              <p className="small warn-text" role="alert">
                {err}
              </p>
            )}
            <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
              {busy ? 'Wysyłam…' : 'Wyślij zgłoszenie'}
            </button>
            <p className="muted small">Dane trafią tylko do trenera i posłużą do kontaktu w sprawie treningu.</p>
          </form>
        )}
        <button type="button" className="link small" onClick={() => location.assign(location.pathname)}>
          Mam już konto: przejdź do logowania
        </button>
      </div>
    </div>
  );
}
