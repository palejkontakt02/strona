import { ComebackSettings } from './ComebackSettings';
import { MaxTrySettings } from './MaxTrySettings';
import { useTrash } from '../../components/Trash';
import { hasPause } from '../../lib/pause';
import { clientDeleteChanges } from '../../lib/clientDelete';
import { withRecontact, type Recontact } from '../../lib/recontact';
import { EndExtras } from './Farewell';
import { PauseSheet, ResumeSheet, withPauseReason } from './Pause';
import { SimpleScreenSetting } from '../../athlete/SimpleHome';
import { ReturnPlanCard } from './ReturnPlanCard';
import { CycleRuleSettings } from './CycleRule';
import { isFemale } from '../../lib/gender';
import { VbtSettings } from './VbtSettings';
import { LimitsCard } from '../../components/HealthLimits';
import { ClientHealth, ClientIntakeCard, trainerNotesOf } from './Health';
import { useEffect, useRef, useState } from 'react';
import { Card, Empty, Field, Icon, IconBtn, Modal, Tag } from '../../components/ui';
import type { Billing, Client, ClientSource, Material, ClientStatus, TrainerNotes } from '../../domain';
import { END_REASONS, SOURCES, SOURCE_LABEL } from '../../lib/bizStats';
import { put } from '../../data/db';
import { sessionsOf } from '../../data/ops';
import { useStore } from '../../data/store';
import { fmtDate, slugify } from '../../format';
import { num } from '../../lib/parse';
import { parseDur } from '../../lib/running';
import { useNav } from '../../nav';
import { LocationSelect } from '../../components/location';
import { AccountStatusCard } from '../../components/accounts';
import { isEmail, normalizePhone } from '../../lib/onboarding';
import { endSummary, refundPayment, type EndSummary } from '../../lib/clientEnd';
import { todayISO } from '../../lib/dates';
import { fmtDay, fmtWeekday, plural, pln, uid } from '../../format';
import { cancelByTrainer } from '../../lib/trainerProfile';
import type { Change } from '../../data/db';

type Draft = Record<string, string>;

const TEXT_FIELDS = ['name', 'phone', 'email', 'goal', 'level', 'sport', 'position', 'experience', 'injuries', 'notes'] as const;
const DATE_FIELDS = ['dob', 'targetDate', 'startDate'] as const;
const NUM_FIELDS = ['height', 'daysPerWeek', 'singleRate', 'pairRate', 'subRate', 'pkgSize', 'pkgPrice'] as const;

export function toDraft(c: Partial<Client>): Draft {
  const d: Draft = { status: c.status ?? 'aktywny', billing: c.billing ?? '', dominant: c.dominant ?? '', locationId: c.locationId ?? '' };
  for (const k of [...TEXT_FIELDS, ...DATE_FIELDS]) d[k] = (c[k] as string | undefined) ?? '';
  for (const k of NUM_FIELDS) d[k] = c[k] != null ? String(c[k]) : '';
  d.runHrMax = c.run?.hrMax != null ? String(c.run.hrMax) : '';
  d.runT5k = c.run?.t5k ?? '';
  d.runLthr = c.run?.lthr != null ? String(c.run.lthr) : '';
  d.source = c.source ?? '';
  return d;
}

/** Notatki trenera z ustawionym (albo usuniętym, gdy pusty) powodem zakończenia współpracy. */
export function withEndReason(tn: TrainerNotes, reason: string): TrainerNotes {
  const next: TrainerNotes = { ...tn };
  if (reason.trim()) next.endReason = reason.trim();
  else delete next.endReason;
  return next;
}

export function fromDraft(base: Client, d: Draft): Client {
  const c: Client = { ...base, status: d.status as ClientStatus, billing: (d.billing || undefined) as Billing | undefined, dominant: d.dominant as Client['dominant'], locationId: d.locationId || undefined };
  for (const k of TEXT_FIELDS) (c as unknown as Record<string, unknown>)[k] = d[k].trim() || undefined;
  c.name = d.name.trim();
  // telefon: polski numer zapisany jednolicie (+48 600 100 200); nierozpoznany zostaje jak wpisany
  if (c.phone) c.phone = normalizePhone(c.phone) ?? c.phone;
  if (c.email) c.email = c.email.toLowerCase();
  for (const k of DATE_FIELDS) (c as unknown as Record<string, unknown>)[k] = d[k] || undefined;
  for (const k of NUM_FIELDS) (c as unknown as Record<string, unknown>)[k] = num(d[k]) ?? undefined;
  // skąd przyszedł: pole może nie istnieć w starszych szkicach — wtedy zostaje zapisane
  if (d.source !== undefined) c.source = (SOURCES as readonly string[]).includes(d.source) ? (d.source as ClientSource) : undefined;
  // powrót do współpracy: data i powód zakończenia przestają obowiązywać
  if (c.status !== 'zakończony' && (base.endedAt || base.endReason)) {
    delete c.endedAt;
    delete c.endReason;
  }
  // koniec pauzy: dzień powrotu przestaje obowiązywać
  if (c.status !== 'pauza' && base.pause) delete c.pause;
  // bieganie: strefy tętna / tempa (pola z formularza; brak — bez zmian w zapisie)
  if (d.runHrMax !== undefined || d.runT5k !== undefined || d.runLthr !== undefined) {
    const hrMax = num(d.runHrMax ?? '') ?? undefined;
    const t5k = (d.runT5k ?? '').trim() || undefined;
    // tętno progowe: pole może nie istnieć w starszych formularzach — wtedy zostaje zapisane
    const lthr = d.runLthr !== undefined ? num(d.runLthr) ?? undefined : base.run?.lthr;
    c.run = hrMax || t5k || lthr ? { ...base.run, hrMax, t5k, lthr } : undefined;
  }
  return c;
}

/** Pola formularza danych klienta (używane w Profilu i w oknie „Nowy podopieczny”). */
export function ClientFields({ d, set, compact }: { d: Draft; set: (k: string, v: string) => void; compact?: boolean }) {
  const inp = (k: string, type = 'text', extra: Record<string, unknown> = {}) => (
    <input className="input" type={type} value={d[k]} onChange={(e) => set(k, e.target.value)} {...extra} />
  );
  return (
    <div className="form-grid">
      <Field label="Imię i nazwisko" wide={compact}>
        {inp('name', 'text', { required: true, autoFocus: compact })}
      </Field>
      <Field label="Telefon" hint={d.phone?.trim() && !normalizePhone(d.phone) ? <span className="warn-text">Sprawdź numer, np. 600 100 200 albo +48 600 100 200.</span> : undefined}>
        {inp('phone', 'tel', {
          inputMode: 'tel',
          autoComplete: 'off',
          placeholder: '+48 600 100 200',
          onBlur: () => {
            const n = normalizePhone(d.phone);
            if (n && n !== d.phone) set('phone', n);
          },
        })}
      </Field>
      <Field
        label="E-mail"
        hint={d.email?.trim() && !isEmail(d.email) ? <span className="warn-text">Sprawdź adres e-mail. Tym adresem podopieczny założy konto.</span> : compact ? 'Potrzebny do konta w aplikacji.' : undefined}
      >
        {inp('email', 'email', { inputMode: 'email', autoComplete: 'off', autoCapitalize: 'none', spellCheck: false, placeholder: 'np. anna@gmail.com' })}
      </Field>
      <Field label="Cel" wide>
        {inp('goal')}
      </Field>
      <Field label="Sport / aktywność">{inp('sport')}</Field>
      {!compact && <Field label="Pozycja">{inp('position')}</Field>}
      {!compact && (
        <>
          <Field label="Data urodzenia">{inp('dob', 'date')}</Field>
          <Field label="Wzrost (cm)">{inp('height', 'text', { inputMode: 'numeric' })}</Field>
          <Field label="Strona dominująca">
            <select className="input" value={d.dominant} onChange={(e) => set('dominant', e.target.value)}>
              <option value="">—</option>
              <option value="prawa">prawa</option>
              <option value="lewa">lewa</option>
            </select>
          </Field>
          <Field label="Staż treningowy">{inp('experience')}</Field>
          <Field label="Poziom">{inp('level')}</Field>
          <Field label="Dni treningowe / tydz.">{inp('daysPerWeek', 'text', { inputMode: 'numeric' })}</Field>
          <Field label="Bieg: tętno maks.">
            {inp('runHrMax', 'text', { inputMode: 'numeric', placeholder: 'z testu, np. 192' })}
            {d.runHrMax?.trim() && !((num(d.runHrMax) ?? 0) > 120 && (num(d.runHrMax) ?? 0) < 230) && <span className="small warn-text">Tętno maks. zwykle 121–229. Przy tej wartości strefy liczą się z wieku.</span>}
          </Field>
          <Field label="Tętno progowe (LTHR)" hint="Test: 30 min biegu solo na maksa, równym tempem; LTHR = średnie tętno z ostatnich 20 min. Gdy wpisane, strefy liczą się od progu.">
            {inp('runLthr', 'text', { inputMode: 'numeric', placeholder: 'z testu, np. 172' })}
            {d.runLthr?.trim() && !((num(d.runLthr) ?? 0) >= 100 && (num(d.runLthr) ?? 0) <= 215) && <span className="small warn-text">Tętno progowe zwykle 100–215. Przy tej wartości strefy liczą się z tętna maks.</span>}
          </Field>
          <Field label="Bieg: czas na 5 km">
            {inp('runT5k', 'text', { placeholder: 'np. 25:30' })}
            {d.runT5k?.trim() && !((parseDur(d.runT5k) ?? 0) > 10 && (parseDur(d.runT5k) ?? 0) < 90) && <span className="small warn-text">Wpisz czas całych 5 km (np. 25:30), nie tempo na km. Inaczej tempa stref się nie policzą.</span>}
          </Field>
          <Field label="Najbliższy start / cel">{inp('targetDate', 'date')}</Field>
          <Field label="Początek współpracy">{inp('startDate', 'date')}</Field>
          <Field label="Skąd przyszedł">
            <select className="input" value={d.source ?? ''} onChange={(e) => set('source', e.target.value)}>
              <option value="">—</option>
              {SOURCES.map((k) => (
                <option key={k} value={k}>
                  {SOURCE_LABEL[k]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Status">
            <select className="input" value={d.status} onChange={(e) => set('status', e.target.value)}>
              <option value="aktywny">aktywny</option>
              <option value="pauza">pauza</option>
              <option value="zakończony">zakończony</option>
            </select>
          </Field>
        </>
      )}
      <Field label="Rozliczenie">
        <select className="input" value={d.billing} onChange={(e) => set('billing', e.target.value)}>
          <option value="">automatycznie</option>
          <option value="pakiet">pakiet</option>
          <option value="abonament">abonament</option>
          <option value="pojedyncza">sesje pojedyncze</option>
          <option value="klub">przez klub (klub mi wypłaca)</option>
          <option value="brak">brak</option>
        </select>
      </Field>
      <Field label="Miejsce treningów">
        <LocationSelect value={d.locationId} onChange={(v) => set('locationId', v)} />
      </Field>
      <Field label="Stawka za sesję (zł)">{inp('singleRate', 'text', { inputMode: 'decimal' })}</Field>
      <Field label="Stawka w parze (zł)">{inp('pairRate', 'text', { inputMode: 'decimal', placeholder: 'za osobę' })}</Field>
      {!compact && (
        <>
          <Field label="Abonament (zł / mies.)">{inp('subRate', 'text', { inputMode: 'decimal' })}</Field>
          <Field label="Pakiet: liczba sesji">{inp('pkgSize', 'text', { inputMode: 'numeric' })}</Field>
          <Field label="Pakiet: cena (zł)">{inp('pkgPrice', 'text', { inputMode: 'decimal' })}</Field>
          <Field label="Urazy (podsumowanie)" wide>
            {inp('injuries')}
          </Field>
          <Field
            label="Notatki (widzi podopieczny)"
            wide
            hint={
              <span className="warn-text notes-warn">
                <Icon name="eye" size={13} /> Widoczne dla podopiecznego. Prywatne rzeczy wpisuj w „Tylko Ty” (karta Zdrowie i wywiad).
              </span>
            }
          >
            <textarea className="input" rows={3} value={d.notes} onChange={(e) => set('notes', e.target.value)} />
          </Field>
        </>
      )}
    </div>
  );
}

const INJ_TONE = { aktywny: 'danger', 'w rehabilitacji': 'warn', przewlekły: 'muted', wyleczony: 'ok' } as const;

export function ClientProfile({ client }: { client: Client }) {
  const { db, apply, ask, latestDb } = useStore();
  const trash = useTrash();
  const { openModal, closeClient } = useNav();
  const [d, setD] = useState<Draft>(() => toDraft(client));
  // zmiany spoza formularza (e-mail z „Zaproś do aplikacji”, inne urządzenie, aplikacja podopiecznego) trafiają do szkicu;
  // pola, które trener właśnie zmienia, zostają jego — autozapis nie nadpisze nowszych danych starymi
  const synced = useRef<Draft>(d);
  useEffect(() => {
    const fresh = toDraft(client);
    const before = synced.current;
    synced.current = fresh;
    setD((cur) => {
      const next: Draft = { ...fresh };
      for (const k of Object.keys(cur)) if (cur[k] !== before[k]) next[k] = cur[k];
      return next;
    });
  }, [client]);
  const [dirty, setDirty] = useState(false);
  const [resuming, setResuming] = useState(false);
  const [ending, setEnding] = useState<EndSummary | null>(null);
  // pauza zawsze z datą powrotu (Pause.tsx); rozliczenie zamknięte → „Kiedy się odezwać” i „Co dać na drogę”
  const [pausing, setPausing] = useState(false);
  const [extras, setExtras] = useState<{ cancelIds: string[]; refund: boolean; reason: string } | null>(null);
  const set = (k: string, v: string) => {
    if (k === 'status' && v === 'pauza' && client.status !== 'pauza') return setPausing(true);
    // powrót z pauzy z datą: okno „Koniec pauzy” pyta o stałe terminy
    if (k === 'status' && v === 'aktywny' && hasPause(client)) return setResuming(true);
    // „zakończony”: najpierw okno z przyszłymi wizytami i niewykorzystanym pakietem
    if (k === 'status' && v === 'zakończony' && client.status !== 'zakończony') return setEnding(endSummary(client, db.sessions, db.appointments, todayISO()));
    setD((x) => ({ ...x, [k]: v }));
    setDirty(true);
  };
  const finishEnd = async (cancelIds: string[], refund: boolean, reason = '', extra: { recontact: Recontact | null; material: Material | null } = { recontact: null, material: null }): Promise<boolean> => {
    if (!ending || !d.name.trim()) return false;
    const today = todayISO();
    const rp = refund ? refundPayment(ending, today, uid()) : null;
    const base = toSave(client, { ...d, status: 'zakończony' });
    const next: Client = { ...base, endedAt: today, ...(rp ? { payments: [...base.payments, rp] } : {}), ...(extra.material ? { materials: [...(base.materials ?? []), extra.material] } : {}) };
    // powód zakończenia: tylko w prywatnych notatkach trenera (dane klienta czyta też podopieczny)
    delete next.endReason;
    const changes: Change[] = [put('clients', next), put('trainer_notes', withRecontact(withPauseReason(withEndReason(trainerNotesOf(latestDb().trainer_notes, client.id), reason), null), extra.recontact)), ...ending.future.filter((a) => cancelIds.includes(a.id)).map((a) => put('appointments', cancelByTrainer(a)))];
    const parts = [cancelIds.length && `odwołano ${cancelIds.length} ${plural(cancelIds.length, 'wizytę', 'wizyty', 'wizyt')}`, rp && `zwrot ${pln(-rp.amount)}`].filter(Boolean);
    if (await apply(changes, `Współpraca zakończona${parts.length ? `: ${parts.join(', ')}` : ''}.`)) {
      setD((x) => ({ ...x, status: 'zakończony' }));
      setDirty(false);
      if (!extras) setEnding(null);
      return true;
    }
    return false;
  };

  /** Powrót do współpracy: powód zakończenia znika też z prywatnych notatek. */
  const reasonCleanup = (next: Client): Change[] => {
    const tn = db.trainer_notes.find((n) => n.clientId === client.id);
    if (!tn) return [];
    let clean = tn;
    if (next.status !== 'zakończony' && (tn.endReason || tn.recontact)) clean = withRecontact(withEndReason(clean, ''), null);
    if (next.status !== 'pauza' && tn.pauseReason) clean = withPauseReason(clean, null);
    return clean === tn ? [] : [put('trainer_notes', clean)];
  };
  const save = async (quiet = false) => {
    if (!d.name.trim()) return;
    const draft = { ...d };
    const key = JSON.stringify(draft);
    // autozapis nie ponawia w kółko tego samego, odrzuconego zapisu (ponowi go zmiana w formularzu albo „Zapisz”)
    if (quiet && failed.current === key) return;
    const next = toSave(client, draft);
    const ok = await apply([put('clients', next), ...reasonCleanup(next)], quiet ? undefined : 'Zapisano zmiany.');
    if (ok) {
      failed.current = '';
      // pisanie w trakcie zapisu: nowsza treść jeszcze nie jest zapisana, autozapis ma ją dokończyć
      if (JSON.stringify(toSave(client, latest.current.d)) === JSON.stringify(next)) setDirty(false);
      return;
    }
    // błąd zapisu: wpisane zmiany zostają w formularzu jako niezapisane
    const old = toDraft(client);
    const saved = toDraft(next);
    synced.current = old;
    setD((cur) => {
      const back: Draft = { ...draft };
      for (const k of Object.keys(cur)) if (cur[k] !== old[k] && cur[k] !== saved[k]) back[k] = cur[k];
      failed.current = JSON.stringify(back);
      return back;
    });
    setDirty(true);
  };
  /** Nieudany zapis (treść formularza), którego autozapis nie powtarza. */
  const failed = useRef('');
  /** Adres zajęty przez inną osobę nie trafia do zapisu: jedno konto to jeden profil (tak samo w oknie „Nowy podopieczny”). */
  const emailTaken = (email: string) => {
    const em = email.trim().toLowerCase();
    return !!em && em !== (client.email ?? '').trim().toLowerCase() && db.clients.some((x) => x.id !== client.id && x.email?.trim().toLowerCase() === em);
  };
  const toSave = (base: Client, draft: Draft): Client => {
    const c = fromDraft(base, draft);
    return emailTaken(draft.email) ? { ...c, email: base.email } : c;
  };
  // autozapis: chwilę po ostatniej zmianie i przy wyjściu z zakładki (zmiany nie giną po przejściu do „Przegląd”)
  const latest = useRef({ d, dirty, client, apply, toSave, reasonCleanup });
  latest.current = { d, dirty, client, apply, toSave, reasonCleanup };
  useEffect(() => {
    if (!dirty) return;
    const t = window.setTimeout(() => void save(true), 1500);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d, dirty]);
  useEffect(
    () => () => {
      const { d: dd, dirty: dt, client: c, apply: ap, toSave: ts, reasonCleanup: rc } = latest.current;
      if (!dt || !dd.name.trim()) return;
      const next = ts(c, dd);
      void ap([put('clients', next), ...rc(next)], 'Zapisano zmiany w profilu.');
    },
    [],
  );

  const exportData = () => {
    const data = {
      client,
      plans: db.plans.filter((p) => p.clientId === client.id),
      sessions: sessionsOf(db, client.id),
      appointments: db.appointments.filter((a) => a.clientId === client.id),
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `dane-${slugify(client.name)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const remove = async () => {
    if (!(await ask(`Usunąć podopiecznego ${client.name} razem z planami, treningami i wizytami? Wszystko trafi do Kosza i przez 30 dni da się to przywrócić.`))) return;
    const ok = await trash(
      { kind: 'client', title: client.name, sub: 'z planami, treningami i wizytami' },
      clientDeleteChanges(db, client),
      `${client.name}: przeniesiono do Kosza.`,
    );
    if (ok) closeClient();
  };

  const injuries = [...client.injuryLog].sort((a, b) => b.date.localeCompare(a.date));

  return (
    <div className="stack profile-stack">
      <AccountStatusCard client={client} />
      <ClientIntakeCard client={client} />
      <div id="client-health" className="scroll-anchor">
        <LimitsCard client={client} />
        <ClientHealth client={client} />
      </div>
      <form
        id="client-data"
        className="card scroll-anchor"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="card-head">
          <h4>Dane podopiecznego</h4>
          {dirty ? (
            <button type="submit" className="btn btn-primary btn-sm">
              Zapisz
            </button>
          ) : (
            <span className="save-state"><Icon name="check" size={14} /> Zapisano</span>
          )}
        </div>
        <ClientFields d={d} set={set} />
        {emailTaken(d.email) && <p className="small warn-text">Ten e-mail ma już inny podopieczny, dlatego nie został zapisany. Jedno konto to jeden profil.</p>}
      </form>

      <Card
        className="section-gap"
        title="Historia urazów"
        action={
          <button className="btn btn-secondary btn-sm" onClick={() => openModal({ kind: 'injury', clientId: client.id })}>
            + Uraz
          </button>
        }
      >
        {injuries.length === 0 ? (
          <Empty>Brak zapisanych urazów.</Empty>
        ) : (
          <ul className="rows">
            {injuries.map((i) => (
              <li key={i.id} className="row row-top">
                <div className="grow">
                  <strong>{i.name}</strong>
                  {i.side && <span className="muted"> · {i.side}</span>}
                  <div className="muted small">
                    {fmtDate(i.date)}
                    {i.returnDate && ` · powrót: ${fmtDate(i.returnDate)}`}
                  </div>
                  {i.note && <div className="small">{i.note}</div>}
                </div>
                <Tag tone={INJ_TONE[i.status]}>{i.status}</Tag>
                <IconBtn icon="edit" label="Edytuj uraz" onClick={() => openModal({ kind: 'injury', clientId: client.id, injury: i })} />
              </li>
            ))}
          </ul>
        )}
      </Card>

      <SimpleScreenSetting client={client} />
      <ReturnPlanCard client={client} />
      <ComebackSettings client={client} />
      {(isFemale(client) || client.cycleRule) && <CycleRuleSettings client={client} />}
      <VbtSettings client={client} />
      <MaxTrySettings client={client} />
      {ending && !extras && <EndClientModal client={client} s={ending} onClose={() => setEnding(null)} onConfirm={(c, r, why) => void finishEnd(c, r, why)} onNext={(c, r, why) => setExtras({ cancelIds: c, refund: r, reason: why })} />}
      {ending && extras && <EndExtras client={client} onClose={() => (setExtras(null), setEnding(null))} onFinish={(x) => finishEnd(extras.cancelIds, extras.refund, extras.reason, x)} />}
      {pausing && <PauseSheet client={client} onClose={() => setPausing(false)} />}
      {resuming && hasPause(client) && <ResumeSheet client={client} onClose={() => setResuming(false)} />}

      <Card className="section-gap" title="Dane osobowe (RODO)">
        <p className="muted small">Eksport wszystkich danych podopiecznego do pliku albo usunięcie (przez 30 dni można je cofnąć w Koszu).</p>
        <div className="actions">
          <button className="btn btn-secondary btn-sm" onClick={exportData}>
            Eksportuj dane (JSON)
          </button>
          <button className="btn btn-danger btn-sm" onClick={remove}>
            Usuń podopiecznego
          </button>
        </div>
      </Card>
    </div>
  );
}

/** Okno przy zmianie statusu na „zakończony”: przyszłe wizyty, niewykorzystany pakiet, tryb tylko do odczytu. */
function EndClientModal({ client, s, onClose, onConfirm, onNext }: { client: Client; s: EndSummary; onClose: () => void; /** Zakończ od razu, bez pytań o kontakt i pliku. */ onConfirm: (cancelIds: string[], refund: boolean, reason: string) => void; onNext: (cancelIds: string[], refund: boolean, reason: string) => void }) {
  const [cancel, setCancel] = useState(true);
  const [reason, setReason] = useState('');
  const [refund, setRefund] = useState<'refund' | 'keep'>('keep');
  const first = client.name.split(' ')[0];
  const n = s.future.length;
  return (
    <Modal title="Zakończyć współpracę?" onClose={onClose} onSubmit={() => onNext(cancel ? s.future.map((a) => a.id) : [], refund === 'refund', reason)}
      submitLabel="Dalej"
      extraActions={
        <button type="button" className="btn btn-ghost" onClick={() => onConfirm(cancel ? s.future.map((a) => a.id) : [], refund === 'refund', reason)}>
          Zakończ od razu
        </button>
      }
    >
      {n > 0 ? (
        <div className="end-block">
          <label className="tp-check">
            <input type="checkbox" checked={cancel} onChange={(e) => setCancel(e.target.checked)} />
            <span>
              <b>
                Odwołać {n} {plural(n, 'przyszłą wizytę', 'przyszłe wizyty', 'przyszłych wizyt')}?
              </b>
            </span>
          </label>
          <ul className="plain small muted end-list">
            {s.future.slice(0, 6).map((a) => (
              <li key={a.id}>
                {fmtWeekday(a.date)} {fmtDay(a.date)}, {a.time}
              </li>
            ))}
            {n > 6 && <li>… i {n - 6} więcej</li>}
          </ul>
        </div>
      ) : (
        <p className="small muted">Brak zaplanowanych wizyt.</p>
      )}
      {s.unused > 0 && (
        <div className="end-block">
          <p>
            <b>
              Niewykorzystane sesje z pakietu: {s.unused}
              {s.value > 0 ? ` (wartość ${pln(s.value)})` : ''}
            </b>
          </p>
          <div className="seg seg-sm" role="radiogroup" aria-label="Niewykorzystane sesje">
            {(
              [
                ['refund', 'Zaznacz jako zwrot'],
                ['keep', 'Zostaw'],
              ] as const
            ).map(([k, l]) => (
              <button key={k} type="button" role="radio" aria-checked={refund === k} className={refund === k ? 'active' : ''} onClick={() => setRefund(k)}>
                {l}
              </button>
            ))}
          </div>
          {refund === 'refund' && <p className="small muted">W płatnościach pojawi się zwrot −{pln(s.value)} (pakiet wyzeruje się).</p>}
        </div>
      )}
      <div className="end-block">
        <Field label="Powód zakończenia (opcjonalnie)" hint="Do statystyk w Płatnościach, zakładka Liczby.">
          <select className="input" value={reason} onChange={(e) => setReason(e.target.value)}>
            <option value="">—</option>
            {END_REASONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <p className="small coach-note-lite">
        Konto podopiecznego ({first}) w aplikacji będzie tylko do odczytu. Historia zostaje, status zmienisz w każdej chwili.
      </p>
    </Modal>
  );
}
