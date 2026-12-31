import { useState, type ReactNode } from 'react';
import { ReferralSummary, ReferredBy } from './LeadsRefer';
import { createPortal } from 'react-dom';
import { Dot, Field, Icon } from '../components/ui';
import { Sheet } from '../components/Sheet';
import { useStore } from '../data/store';
import { useNav } from '../nav';
import { normalize } from '../format';
import { TrialSheet } from './TrialSheet';
import {
  LEAD_SOURCE_LABEL,
  LEAD_SOURCES,
  LEAD_STATUS_LABEL,
  LEAD_STATUS_TONE,
  LEAD_STATUSES,
  LIMITS,
  leadToClientPrefill,
  leadWhen,
  matchingClient,
  newLead,
  newLeadId,
  sortLeads,
  validateLead,
  type Lead,
  type LeadSource,
  type LeadStatus,
} from '../lib/leads';

const OPEN_KEY = 'fitowa-open-leads';

/** Arkusz nad całym ekranem (panel boczny Podopiecznych ma własny kontekst warstw — tabela przykrywałaby arkusz). */
function TopSheet({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  return createPortal(
    <Sheet label={label} onClose={onClose}>
      {children}
    </Sheet>,
    document.body,
  );
}

/** Przejście do Podopiecznych od razu na liście „Zainteresowani” (np. z Pulpitu). */
export function openLeads(go: (s: 'Klienci') => void) {
  try {
    sessionStorage.setItem(OPEN_KEY, '1');
  } catch {
    /* bez sessionStorage — zwykłe przejście */
  }
  go('Klienci');
}

/** Znacznik z openLeads (odczyt bez czyszczenia: StrictMode woła inicjalizator stanu dwa razy). */
export function peekOpenLeads(): boolean {
  try {
    return sessionStorage.getItem(OPEN_KEY) === '1';
  } catch {
    return false;
  }
}
export function clearOpenLeads() {
  try {
    sessionStorage.removeItem(OPEN_KEY);
  } catch {
    /* bez sessionStorage */
  }
}

export function LeadStatusMark({ status }: { status: LeadStatus }) {
  return (
    <span className="lead-status">
      <Dot tone={LEAD_STATUS_TONE[status]} />
      {LEAD_STATUS_LABEL[status]}
    </span>
  );
}

/** Lista zainteresowanych w panelu bocznym Podopiecznych (filtr „Zainteresowani”). */
export function LeadList({ leads, query }: { leads: Lead[]; query: string }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const q = normalize(query.trim());
  const digits = query.replace(/\D/g, '');
  const list = sortLeads(leads).filter((l) => {
    if (!q) return true;
    const hay = normalize([l.name, l.goal, l.email, l.message, l.note, LEAD_SOURCE_LABEL[l.source]].filter(Boolean).join(' '));
    return q.split(/\s+/).every((w) => hay.includes(w)) || (digits.length >= 4 && (l.phone ?? '').replace(/\D/g, '').includes(digits));
  });
  const open = leads.find((l) => l.id === openId);
  return (
    <>
      <ReferralSummary leads={leads} />
      <ul className="client-list lead-list">
        {list.map((l) => (
          <li key={l.id}>
            <button className={`client-card lead-card${l.status === 'nowe' ? ' is-new' : ''}`} onClick={() => setOpenId(l.id)}>
              <div className="client-card-body">
                <div className="client-card-top">
                  <strong className="ellipsis">{l.name}</strong>
                  <LeadStatusMark status={l.status} />
                </div>
                <div className="muted small ellipsis">{[l.goal, LEAD_SOURCE_LABEL[l.source], leadWhen(l.createdAt)].filter(Boolean).join(' · ')}</div>
              </div>
            </button>
          </li>
        ))}
        {list.length === 0 && <li className="empty">{leads.length ? 'Brak wyników.' : 'Na razie brak zgłoszeń. Zgłoszenia z formularza na stronie pojawią się tutaj.'}</li>}
      </ul>
      {open && <LeadSheet lead={open} onClose={() => setOpenId(null)} />}
    </>
  );
}

/** Szczegóły zgłoszenia: wiadomość, kontakt, status, notatka, dodanie jako podopiecznego. */
function LeadSheet({ lead, onClose }: { lead: Lead; onClose: () => void }) {
  const { db, saveLead, deleteLead, ask, toast } = useStore();
  const { openModal, openClient } = useNav();
  const [note, setNote] = useState(lead.note ?? '');
  const dirty = note.trim() !== (lead.note ?? '').trim();
  const client = lead.clientId ? db.clients.find((c) => c.id === lead.clientId) : undefined;
  const same = !client ? matchingClient(lead, db.clients) : undefined;
  const tel = (lead.phone ?? '').replace(/[^\d+]/g, '');
  const [trial, setTrial] = useState(false);
  if (trial) return <TrialSheet lead={lead} onClose={() => setTrial(false)} />;
  return (
    <TopSheet label={`Zgłoszenie: ${lead.name}`} onClose={onClose}>
      <div className="between">
        <div>
          <span className="eyebrow">{[LEAD_SOURCE_LABEL[lead.source], leadWhen(lead.createdAt)].filter(Boolean).join(' · ')}</span>
          <h3>{lead.name}</h3>
        </div>
        <button type="button" className="icon-btn" aria-label="Zamknij" onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      <div className="stack lead-sheet">
        {lead.goal && (
          <p>
            <span className="muted small">Cel: </span>
            {lead.goal}
          </p>
        )}
        <ReferredBy lead={lead} />
        {lead.message && <p className="lead-msg">{lead.message}</p>}
        <div className="lead-contact">
          {lead.phone && (
            <a className="btn btn-secondary btn-sm" href={`tel:${tel}`}>
              <Icon name="phone" size={14} /> {lead.phone}
            </a>
          )}
          {lead.email && (
            <a className="btn btn-secondary btn-sm" href={`mailto:${lead.email}`}>
              <Icon name="mail" size={14} /> {lead.email}
            </a>
          )}
        </div>
        <Field label="Status">
          <select className="input" value={lead.status} onChange={(e) => void saveLead({ ...lead, status: e.target.value as LeadStatus }, 'Zmieniono status.')}>
            {LEAD_STATUSES.map((s) => (
              <option key={s} value={s}>
                {LEAD_STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Notatka">
          <textarea className="input" rows={3} maxLength={LIMITS.note} value={note} onChange={(e) => setNote(e.target.value)} placeholder="np. oddzwonić w piątek, pyta o pakiet 8 treningów" />
        </Field>
        {dirty && (
          <div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void saveLead({ ...lead, note: note.trim() || undefined }, 'Zapisano notatkę.')}>
              Zapisz notatkę
            </button>
          </div>
        )}
        {same && <p className="muted small">Ten kontakt ma już podopieczny: {same.name}.</p>}
        <div className="lead-actions">
          {client ? (
            <button type="button" className="btn btn-primary" onClick={() => (onClose(), openClient(client.id, 'Przegląd'))}>
              Otwórz kartę podopiecznego
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                onClose();
                openModal({ kind: 'client', prefill: leadToClientPrefill(lead), leadId: lead.id });
              }}
            >
              <Icon name="plus" size={14} /> Dodaj jako podopiecznego
            </button>
          )}
          {same && !client && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                void saveLead({ ...lead, status: 'podopieczny', clientId: same.id }).then((ok) => ok && toast(`Połączono z kartą: ${same.name}.`));
              }}
            >
              Połącz z kartą {same.name.split(' ')[0]}
            </button>
          )}
          {!client && (
            <button type="button" className="btn btn-secondary" onClick={() => setTrial(true)}>
              <Icon name="timer" size={14} /> Tydzień próbny
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost"
            onClick={async () => {
              if (!(await ask(`Usunąć zgłoszenie: ${lead.name}?`))) return;
              if (await deleteLead(lead.id)) onClose();
            }}
          >
            Usuń
          </button>
        </div>
      </div>
    </TopSheet>
  );
}

/** „Dodaj ręcznie”: zainteresowany wpisany przez trenera (telefon, polecenie, Instagram). */
export function AddLeadSheet({ onClose }: { onClose: () => void }) {
  const { saveLead, toast } = useStore();
  const [f, setF] = useState({ name: '', phone: '', email: '', goal: '', message: '', source: 'polecenie' as LeadSource });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const [busy, setBusy] = useState(false);
  return (
    <TopSheet label="Nowy zainteresowany" onClose={onClose}>
      <div className="between">
        <h3>Nowy zainteresowany</h3>
        <button type="button" className="icon-btn" aria-label="Zamknij" onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      <form
        className="stack lead-sheet"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          const err = validateLead(f);
          if (err) return toast(err);
          setBusy(true);
          const ok = await saveLead(newLead(f, newLeadId()), 'Dodano zainteresowanego.');
          setBusy(false);
          if (ok) onClose();
        }}
      >
        <div className="form-grid">
          <Field label="Imię">
            <input className="input" value={f.name} onChange={set('name')} maxLength={LIMITS.name} autoFocus required />
          </Field>
          <Field label="Skąd">
            <select className="input" value={f.source} onChange={set('source')}>
              {LEAD_SOURCES.map((s) => (
                <option key={s} value={s}>
                  {LEAD_SOURCE_LABEL[s]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Telefon">
            <input className="input" type="tel" inputMode="tel" value={f.phone} onChange={set('phone')} maxLength={LIMITS.phone} />
          </Field>
          <Field label="E-mail">
            <input className="input" type="email" inputMode="email" autoCapitalize="off" value={f.email} onChange={set('email')} maxLength={LIMITS.email} />
          </Field>
          <Field label="Cel" wide>
            <input className="input" value={f.goal} onChange={set('goal')} maxLength={LIMITS.goal} placeholder="np. powrót po kontuzji, redukcja" />
          </Field>
          <Field label="Wiadomość" wide>
            <textarea className="input" rows={3} value={f.message} onChange={set('message')} maxLength={LIMITS.message} />
          </Field>
        </div>
        <p className="muted small">Wystarczy imię i telefon albo e-mail.</p>
        <div className="lead-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Anuluj
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            Dodaj
          </button>
        </div>
      </form>
    </TopSheet>
  );
}
