import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Sheet } from '../components/Sheet';
import { Avatar, Field, Icon, Modal, Seg, Tag } from '../components/ui';
import { SetGroup } from '../components/SetGroup';
import { PalettePicker } from '../components/PalettePicker';
import { SecuritySettings } from './Security';
import { useStore } from '../data/store';
import { useAccess, useCan } from '../data/access';
import { addStaffNote, DEMO_AS_KEY, deleteStaff, deleteStaffNote, ensureDemoStaff, loadStaffState, onStaffChange, requestAccess, revokeAccess, saveStaff, type StaffState } from '../data/staff';
import { cloudMode } from '../data/config';
import { supabase } from '../data/supabase';
import { inviteLink } from '../lib/onboarding';
import type { Client } from '../domain';
import {
  newStaffId,
  accessOutdated,
  AREA_HINT,
  AREA_LABEL,
  AREA_MAX,
  inviteProblem,
  LEVEL_LABEL,
  logLine,
  normalizePerms,
  permsSummary,
  ROLE_AREAS,
  ROLE_LABEL,
  ROLE_PRESET,
  STAFF_LIMITS,
  type AccessStatus,
  type StaffLevel,
  type StaffMember,
  type StaffRole,
} from '../lib/staffPerms';


const LEVELS: StaffLevel[] = ['none', 'view', 'edit'];
const ACCESS_LABEL: Record<AccessStatus, string> = { oczekuje: 'czeka na zgodę', zgoda: 'zgoda', odrzucona: 'odmowa', cofnieta: 'zgoda cofnięta' };
const ACCESS_TONE: Record<AccessStatus, 'ok' | 'warn' | 'muted' | 'danger'> = { oczekuje: 'warn', zgoda: 'ok', odrzucona: 'muted', cofnieta: 'muted' };
const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('pl-PL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};
/** „2026-12-28 17:00” → „28.12 17:00” w dzienniku zmian. */
const niceDates = (t: string) => t.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (_, _y, m, d) => `${d}.${m}`);
/** Link dla współpracownika: ekran zakładania konta z wpisanym adresem. */
export const staffInviteLink = (email: string) => `${inviteLink(email)}&rola=wspolpracownik`;

/** Lista współpracowników (trener) — odświeża się po każdej zmianie. */
function useStaffState() {
  const { db } = useStore();
  const [state, setState] = useState<StaffState | null>(null);
  const [error, setError] = useState('');
  const refresh = useCallback(() => {
    void loadStaffState()
      .then((s) => {
        setState(s);
        setError('');
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e)));
  }, []);
  useEffect(() => {
    ensureDemoStaff(db);
    refresh();
    return onStaffChange(refresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh]);
  return { state, error, refresh };
}

/** Ustawienia → „Współpracownicy”: zaproszenie, uprawnienia, wstrzymanie, zgody podopiecznych, ostatnie zmiany. */
export function StaffSettings() {
  const { db } = useStore();
  const { state, error } = useStaffState();
  const [open, setOpen] = useState<StaffMember | 'new' | null>(null);
  const name = (id?: string) => db.clients.find((c) => c.id === id)?.name;
  if (error) return <p className="small text-danger">{error}</p>;
  if (!state) return <p className="muted small">Wczytuję…</p>;
  const recent = state.log.slice(0, 6);
  return (
    <div className="stack-sm staff-set">
      <p className="muted small">Asystent pomaga w kalendarzu, płatnościach i planach. Specjalista (fizjoterapeuta, dietetyk) widzi wybrane dane tylko tych podopiecznych, którzy sami się zgodzą. Ty decydujesz o zakresie i w każdej chwili wstrzymasz dostęp.</p>
      {state.staff.length > 0 && (
        <ul className="rows staff-list">
          {state.staff.map((m) => {
            const consents = state.access.filter((a) => a.staffId === m.id && a.status === 'zgoda').length;
            return (
              <li key={m.id} className="row row-top">
                <Avatar name={m.name || m.email} size={36} />
                <button type="button" className="grow staff-row-btn" onClick={() => setOpen(m)}>
                  <strong>{m.name || m.email}</strong>
                  <span className="muted small">
                    {[m.role === 'specjalista' ? m.specialty || ROLE_LABEL.specjalista : ROLE_LABEL.asystent, m.role === 'specjalista' ? `zgody: ${consents}` : null].filter(Boolean).join(' · ')}
                  </span>
                  <span className="muted small staff-perms">{permsSummary(m)}</span>
                </button>
                {m.status === 'wstrzymany' ? <Tag tone="warn">wstrzymany</Tag> : <Tag tone="ok">aktywny</Tag>}
              </li>
            );
          })}
        </ul>
      )}
      <div>
        <button type="button" className="btn btn-secondary" onClick={() => setOpen('new')}>
          <Icon name="plus" size={14} /> Zaproś współpracownika
        </button>
      </div>
      {recent.length > 0 && (
        <>
          <h4 className="form-section">Ostatnie zmiany</h4>
          <ul className="rows staff-log">
            {recent.map((e) => (
              <li key={e.id} className="row">
                <span className="grow small">
                  <b>{state.staff.find((s) => s.id === e.staffId)?.name ?? 'Współpracownik'}</b>: {niceDates(logLine(e, name(e.clientId))).replace(/^./, (c) => c.toLowerCase())}
                </span>
                <span className="muted small num">{when(e.at)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {open && <StaffSheet member={open === 'new' ? null : open} state={state} onClose={() => setOpen(null)} />}
    </div>
  );
}

function StaffSheet({ member, state, onClose }: { member: StaffMember | null; state: StaffState; onClose: () => void }) {
  const { db, ask, toast } = useStore();
  const [email, setEmail] = useState(member?.email ?? '');
  const [name, setName] = useState(member?.name ?? '');
  const [role, setRole] = useState<StaffRole>(member?.role ?? 'asystent');
  const [specialty, setSpecialty] = useState(member?.specialty ?? '');
  const [perms, setPerms] = useState(() => normalizePerms(member?.role ?? 'asystent', member?.perms ?? ROLE_PRESET.asystent));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [trainerEmail, setTrainerEmail] = useState<string | undefined>();
  const [saved, setSaved] = useState<StaffMember | null>(member);
  useEffect(() => {
    if (cloudMode()) void supabase.auth.getUser().then(({ data }) => setTrainerEmail(data.user?.email ?? undefined));
  }, []);
  // jeden identyfikator na formularz (uuid, bo taki typ ma kolumna w bazie)
  const newId = useRef(newStaffId());
  const switchRole = (r: StaffRole) => {
    setRole(r);
    setPerms(normalizePerms(r, member && member.role === r ? member.perms : ROLE_PRESET[r]));
  };
  const draft: StaffMember = { id: saved?.id ?? newId.current, email: email.trim().toLowerCase(), name: name.trim(), role, specialty: role === 'specjalista' ? specialty.trim() || undefined : undefined, perms, status: saved?.status ?? 'aktywny', createdAt: saved?.createdAt ?? new Date().toISOString() };
  const save = async (m: StaffMember, msg: string) => {
    setBusy(true);
    setErr('');
    try {
      await saveStaff(m);
      setSaved(m);
      toast(msg);
      return true;
    } catch (e) {
      setErr(e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const submit = async () => {
    if (!saved) {
      const p = inviteProblem(email, { trainerEmail, staffEmails: state.staff.map((s) => s.email), clientEmails: db.clients.map((c) => c.email ?? '').filter(Boolean) });
      if (p) return setErr(p);
    }
    const ok = await save(draft, saved ? 'Zapisano uprawnienia.' : 'Dodano współpracownika. Wyślij mu link do aplikacji.');
    if (ok && saved) onClose();
  };
  const link = staffInviteLink(draft.email);
  const access = saved ? state.access.filter((a) => a.staffId === saved.id) : [];
  const log = saved ? state.log.filter((e) => e.staffId === saved.id).slice(0, 12) : [];
  const clientName = (id?: string) => db.clients.find((c) => c.id === id)?.name;
  const active = db.clients.filter((c) => c.status !== 'zakończony').sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  const asStaff = () => {
    try {
      localStorage.setItem(DEMO_AS_KEY, saved!.id);
    } catch {
      // brak localStorage
    }
    location.assign(location.pathname);
  };

  return createPortal(
    <Sheet label={saved ? `Współpracownik: ${saved.name || saved.email}` : 'Nowy współpracownik'} onClose={onClose}>
      <div className="between">
        <div>
          <span className="eyebrow">{saved ? ROLE_LABEL[saved.role] : 'Zaproszenie'}</span>
          <h3>{saved ? saved.name || saved.email : 'Nowy współpracownik'}</h3>
        </div>
        <button type="button" className="icon-btn" aria-label="Zamknij" onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      <form
        className="stack staff-sheet"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {saved ? (
          <p className="muted small">
            {saved.email} · od {new Date(saved.createdAt).toLocaleDateString('pl-PL')}
            {saved.status === 'wstrzymany' ? ' · dostęp wstrzymany' : ''}
          </p>
        ) : (
          <Field label="E-mail" hint="Na ten adres współpracownik założy konto. Nie może to być adres podopiecznego.">
            <input className="input" type="email" required maxLength={STAFF_LIMITS.email} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="np. asystent@gmail.com" />
          </Field>
        )}
        <Field label="Imię i nazwisko">
          <input className="input" maxLength={STAFF_LIMITS.name} value={name} onChange={(e) => setName(e.target.value)} placeholder="np. Marta Kowalska" />
        </Field>
        <div className="field">
          <span>Rola</span>
          <Seg options={['Asystent', 'Specjalista'] as const} value={role === 'asystent' ? 'Asystent' : 'Specjalista'} onChange={(v) => switchRole(v === 'Asystent' ? 'asystent' : 'specjalista')} label="Rola" />
          <small className="muted">{role === 'asystent' ? 'Widzi wszystkich podopiecznych w wybranych obszarach.' : 'Tylko podgląd i tylko u podopiecznych, którzy się zgodzą.'}</small>
        </div>
        {role === 'specjalista' && (
          <Field label="Specjalizacja">
            <input className="input" maxLength={STAFF_LIMITS.specialty} value={specialty} onChange={(e) => setSpecialty(e.target.value)} placeholder="np. Fizjoterapeutka, Dietetyk" />
          </Field>
        )}
        <h4 className="form-section">Uprawnienia</h4>
        <ul className="rows staff-perm-list">
          {ROLE_AREAS[role].map((a) => {
            const opts = LEVELS.filter((l) => LEVELS.indexOf(l) <= LEVELS.indexOf(AREA_MAX[role][a])).map((l) => LEVEL_LABEL[l]);
            return (
              <li key={a} className="row staff-perm">
                <div className="grow">
                  <b>{AREA_LABEL[a]}</b>
                  <div className="muted small">{AREA_HINT[a]}</div>
                </div>
                <Seg options={opts} value={LEVEL_LABEL[perms[a]]} onChange={(v) => setPerms(normalizePerms(role, { ...perms, [a]: LEVELS.find((l) => LEVEL_LABEL[l] === v) }))} label={AREA_LABEL[a]} />
              </li>
            );
          })}
        </ul>
        {role === 'asystent' && <p className="muted small">Z planami asystent widzi też pomiary i dziennik żywienia (podgląd). Konto podopiecznego, zaproszenia, usuwanie i ustawienia zostają tylko u Ciebie.</p>}
        {err && <p className="auth-error">{err}</p>}
        <div className="actions staff-actions">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {saved ? 'Zapisz' : 'Dodaj'}
          </button>
          {saved && (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => void save({ ...saved, status: saved.status === 'aktywny' ? 'wstrzymany' : 'aktywny' }, saved.status === 'aktywny' ? 'Dostęp wstrzymany. Współpracownik nic nie zobaczy, dopóki go nie przywrócisz.' : 'Dostęp przywrócony.')}
            >
              {saved.status === 'aktywny' ? 'Wstrzymaj dostęp' : 'Przywróć dostęp'}
            </button>
          )}
        </div>
      </form>

      {saved && draft.email && (
        <div className="stack-sm">
          <h4 className="form-section">Link do aplikacji</h4>
          <p className="muted small">Współpracownik zakłada konto na adres {saved.email}, potwierdza e-mail i loguje się. Zobaczy tylko to, co zaznaczysz wyżej.</p>
          <div className="row-inline wrap">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void navigator.clipboard?.writeText(link).then(() => toast('Skopiowano link.'))}>
              <Icon name="copy" size={14} /> Kopiuj link
            </button>
            <a className="btn btn-ghost btn-sm" href={`mailto:${saved.email}?subject=${encodeURIComponent('Dostęp do panelu Fitowa')}&body=${encodeURIComponent(`Cześć! Dodałem Cię jako współpracownika w Fitowej. Załóż konto na ten adres: ${link}`)}`}>
              <Icon name="mail" size={14} /> Wyślij e-mailem
            </a>
            {!cloudMode() && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={asStaff}>
                <Icon name="eye" size={14} /> Podejrzyj panel jako {saved.role === 'asystent' ? 'asystent' : 'specjalista'}
              </button>
            )}
          </div>
        </div>
      )}

      {saved && saved.role === 'specjalista' && (
        <div className="stack-sm">
          <h4 className="form-section">Podopieczni</h4>
          <p className="muted small">Podopieczny dostaje prośbę w aplikacji i sam decyduje. Zgodę może cofnąć w każdej chwili.</p>
          <ul className="rows staff-clients">
            {active.map((c: Client) => {
              const a = access.find((x) => x.clientId === c.id);
              const outdated = a && a.status === 'zgoda' && accessOutdated(saved, a);
              return (
                <li key={c.id} className="row">
                  <span className="grow">
                    {c.name}
                    {a && (
                      <>
                        {' '}
                        <Tag tone={ACCESS_TONE[a.status]}>{ACCESS_LABEL[a.status]}</Tag>
                      </>
                    )}
                    {outdated && <span className="muted small"> · nowy zakres wymaga nowej zgody</span>}
                  </span>
                  {!a || a.status === 'odrzucona' || a.status === 'cofnieta' || outdated ? (
                    <button type="button" className="btn btn-ghost btn-sm" disabled={!c.email && cloudMode()} title={!c.email ? 'Podopieczny bez konta w aplikacji' : undefined} onClick={() => void requestAccess(saved.id, c.id).then(() => toast(`Wysłano prośbę do: ${c.name}.`), (e: Error) => toast(e.message))}>
                      {a ? 'Poproś ponownie' : 'Poproś o zgodę'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={async () => {
                        if (await ask(`Odebrać dostęp do danych: ${c.name}?`, { confirm: 'Odbierz' })) void revokeAccess(saved.id, c.id).then(() => toast('Dostęp odebrany.'));
                      }}
                    >
                      {a.status === 'oczekuje' ? 'Anuluj prośbę' : 'Odbierz dostęp'}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {saved && (
        <div className="stack-sm">
          <h4 className="form-section">Ostatnie zmiany</h4>
          {log.length ? (
            <ul className="rows staff-log">
              {log.map((e) => (
                <li key={e.id} className="row">
                  <span className="grow small">{niceDates(logLine(e, clientName(e.clientId)))}</span>
                  <span className="muted small num">{when(e.at)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">Jeszcze bez zmian.</p>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-sm staff-delete"
            onClick={async () => {
              if (!(await ask(`Usunąć współpracownika ${saved.name || saved.email}? Straci dostęp, a zgody podopiecznych i dziennik zmian zostaną usunięte. Jego notatki zostają.`, { confirm: 'Usuń' }))) return;
              await deleteStaff(saved.id).then(
                () => (toast('Usunięto współpracownika.'), onClose()),
                (e: Error) => toast(e.message),
              );
            }}
          >
            <Icon name="trash" size={14} /> Usuń współpracownika
          </button>
        </div>
      )}
    </Sheet>,
    document.body,
  );
}

/**
 * Notatki współpracowników przy podopiecznym (Przegląd): trener czyta (i usuwa), współpracownik dodaje nową
 * i widzi swoje. Specjalista bez zgody podopiecznego nic tu nie zobaczy (w chmurze pilnuje tego baza).
 */
export function StaffNotesCard({ client }: { client: Client }) {
  const acc = useAccess();
  const { toast, ask } = useStore();
  const [notes, setNotes] = useState<StaffState['notes'] | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const isStaff = acc.kind === 'staff';
  const refresh = useCallback(() => {
    if (isStaff && cloudMode()) {
      // współpracownik: swoje notatki (RLS staff_own)
      void supabase
        .from('staff_notes')
        .select('*')
        .eq('client_id', client.id)
        .order('created_at', { ascending: false })
        .then(({ data }) => setNotes(((data ?? []) as { id: string; staff_id: string | null; author: string; client_id: string; text: string; created_at: string }[]).map((r) => ({ id: r.id, staffId: r.staff_id, author: r.author, clientId: r.client_id, text: r.text, at: r.created_at }))));
      return;
    }
    void loadStaffState()
      .then((s) => setNotes(s.notes.filter((n) => n.clientId === client.id && (!isStaff || n.staffId === (acc.kind === 'staff' ? acc.me.id : '')))))
      .catch(() => setNotes([]));
  }, [client.id, isStaff, acc]);
  useEffect(() => {
    refresh();
    return onStaffChange(refresh);
  }, [refresh]);
  const list = useMemo(() => notes ?? [], [notes]);
  if (!isStaff && !list.length) return null;
  return (
    <section className="card staff-notes">
      <div className="between">
        <span className="eyebrow">{isStaff ? 'Notatka dla trenera' : 'Notatki współpracowników'}</span>
      </div>
      {isStaff && (
        <form
          className="stack-sm"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!text.trim() || acc.kind !== 'staff') return;
            setBusy(true);
            try {
              await addStaffNote(acc.me, client.id, text);
              setText('');
              toast('Notatka wysłana do trenera.');
              refresh();
            } catch (er) {
              toast((er as Error).message || 'Nie udało się zapisać notatki.');
            } finally {
              setBusy(false);
            }
          }}
        >
          <textarea className="input" rows={3} maxLength={STAFF_LIMITS.note} value={text} onChange={(e) => setText(e.target.value)} placeholder="np. zalecenia po wizycie, na co uważać w planie" />
          <div>
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !text.trim()}>
              Wyślij trenerowi
            </button>
          </div>
        </form>
      )}
      {list.length > 0 && (
        <ul className="rows staff-note-list">
          {list.slice(0, 10).map((n) => (
            <li key={n.id} className="row row-top">
              <div className="grow">
                <p className="staff-note-text">{n.text}</p>
                <span className="muted small">
                  {n.author} · {when(n.at)}
                </span>
              </div>
              {!isStaff && (
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Usuń notatkę"
                  onClick={async () => {
                    if (await ask('Usunąć tę notatkę?', { confirm: 'Usuń' })) void deleteStaffNote(n.id).then(refresh);
                  }}
                >
                  <Icon name="trash" size={16} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Pasek u góry panelu współpracownika: kim jest i (demo) powrót do panelu trenera. */
export function StaffBar() {
  const acc = useAccess();
  if (acc.kind !== 'staff') return null;
  const who = [acc.me.name || acc.me.email, acc.me.role === 'specjalista' ? acc.me.specialty || ROLE_LABEL.specjalista : ROLE_LABEL.asystent].join(' · ');
  return (
    <div className="staff-bar" role="status">
      <Icon name="user" size={16} />
      <span className="grow">
        {acc.demo ? 'Podgląd panelu: ' : 'Panel współpracownika: '}
        <b>{who}</b>
      </span>
      {acc.demo && acc.onExit && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={acc.onExit}>
          Wróć do panelu trenera
        </button>
      )}
    </div>
  );
}

/** Ustawienia współpracownika: kim jest, co widzi, wygląd, logowanie dwuetapowe, wylogowanie. */
export function StaffOwnSettings({ onClose, signOut }: { onClose: () => void; signOut?: () => void }) {
  const acc = useAccess();
  if (acc.kind !== 'staff') return null;
  const m = acc.me;
  return (
    <Modal title="Ustawienia" onClose={onClose}>
      <div className="set-groups">
        <SetGroup icon="user" title="Konto" hint={m.email} open>
          <p className="small">
            <b>{m.name || m.email}</b> · {m.role === 'specjalista' ? m.specialty || ROLE_LABEL.specjalista : ROLE_LABEL.asystent}
          </p>
          <p className="muted small">Twoje uprawnienia: {permsSummary(m)}. Zakres ustala trener.</p>
          {m.role === 'specjalista' && <p className="muted small">Widzisz tylko podopiecznych, którzy zgodzili się w swojej aplikacji. Każdy może tę zgodę cofnąć.</p>}
          {signOut && (
            <button type="button" className="btn btn-ghost" onClick={signOut}>
              {acc.demo ? 'Wróć do panelu trenera' : 'Wyloguj'}
            </button>
          )}
        </SetGroup>
        <SetGroup icon="eye" title="Wygląd" hint="Kolory i styl">
          <PalettePicker />
        </SetGroup>
        {!acc.demo && (
          <SetGroup icon="lock" title="Bezpieczeństwo" hint="Logowanie dwuetapowe kodem z aplikacji">
            <SecuritySettings />
          </SetGroup>
        )}
      </div>
    </Modal>
  );
}

/** Zdrowie (tylko podgląd) dla współpracownika z obszarem „Zdrowie i notatki”: urazy, przeciwwskazania, wywiad. */
export function StaffHealthCard({ client }: { client: Client }) {
  const can = useCan();
  const { db } = useStore();
  if (!can.staff || !can.can('health', 'view', client.id)) return null;
  const h = db.trainer_notes.find((n) => n.clientId === client.id)?.health;
  const injuries = (client.injuryLog ?? []).filter((i) => i.status !== 'wyleczony');
  const rows: [string, string | undefined][] = [
    ['Urazy (opis)', client.injuries],
    ['Choroby', h?.conditions],
    ['Leki', h?.meds],
    ['Ograniczenia', h?.restrictions],
    ['Czego unikać', h?.contraindications],
    ['Zgoda lekarza / fizjo', [h?.clearanceBy, h?.clearanceDate].filter(Boolean).join(', ') || undefined],
  ];
  const shown = rows.filter(([, v]) => v && v.trim());
  return (
    <section className="card staff-health">
      <span className="eyebrow">Zdrowie · podgląd</span>
      {injuries.length > 0 && (
        <ul className="rows">
          {injuries.map((i) => (
            <li key={i.id} className="row">
              <span className="grow">
                <b>{i.name}</b>
                {i.side ? ` (${i.side})` : ''}
                {i.note && <div className="muted small">{i.note}</div>}
              </span>
              <Tag tone={i.status === 'aktywny' ? 'danger' : 'warn'}>{i.status}</Tag>
            </li>
          ))}
        </ul>
      )}
      {shown.length > 0 && (
        <dl className="staff-health-list">
          {shown.map(([k, v]) => (
            <div key={k}>
              <dt className="muted small">{k}</dt>
              <dd className="small">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {!injuries.length && !shown.length && <p className="muted small">Brak wpisów o zdrowiu.</p>}
    </section>
  );
}
