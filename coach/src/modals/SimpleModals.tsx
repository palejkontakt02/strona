import { ShowcaseButton } from '../components/Showcase';
import { isShowcase } from '../lib/showcaseBoot';
import { SetGroup } from '../components/SetGroup';
import { BackupStatus, MonthReports } from '../components/MoneyExtras';
import { KarnetFields } from './KarnetFields';
import { TrashSettings } from '../components/Trash';
import { PlanCheckSetting } from '../components/PlanCheckSheet';
import { GoogleSheetsSettings } from '../components/GoogleSheets';
import { AccountsPanel } from '../components/accounts';
import { useEffect, useRef, useState } from 'react';
import { Field, Modal } from '../components/ui';
import { EXERCISE_CATEGORIES, MUSCLE_GROUPS, type Client, type ExerciseCategory, type Injury, type Measurement, type Payment, type TestResult } from '../domain';
import { del, normalizeDb, put, type Db } from '../data/db';
import { clientById } from '../data/ops';
import { isTemplate } from '../lib/analytics';
import { useStore } from '../data/store';
import { fnum, plural, uid } from '../format';
import type { PayMethod } from '../domain';
import { PAY_METHODS, PAY_METHOD_LABEL } from '../lib/paymentsReport';
import { addDays, todayISO } from '../lib/dates';
import { num, numIn } from '../lib/parse';
import { computeLsi } from '../lib/tests';
import { useNav, type ModalState } from '../nav';
import { MEASURE_FIELDS } from '../views/client/Measurements';
import { PalettePicker } from '../components/PalettePicker';
import { PushPrefs } from '../components/PushPrefs';
import { PushSettings } from '../components/PushSettings';
import { ClientFields, fromDraft, toDraft } from '../views/client/Profile';
import { ClientSelect } from './ModalHost';
import { requestInvite } from '../components/Onboarding';
import { isEmail, normalizePhone } from '../lib/onboarding';
import { TrainerProfileSummary } from '../views/TrainerProfile';
import { useTrainerProfile } from '../data/trainerProfile';
import { priceDefaults, pricesLine } from '../lib/trainerProfile';
import { renameCounts, renameIn } from '../lib/library';
import { convertedLead } from '../lib/leads';
import { useAccess, useCan } from '../data/access';
import { StaffOwnSettings, StaffSettings } from '../views/Staff';
import { SecuritySettings } from '../views/Security';

function useClient(id: string): Client | undefined {
  const { db } = useStore();
  return clientById(db, id);
}

/* ---------- nowy podopieczny ---------- */
export function ClientModal({ m }: { m: Extract<ModalState, { kind: 'client' }> }) {
  const { apply, toast, db, leads, saveLead } = useStore();
  const { closeModal, openClient } = useNav();
  const { profile } = useTrainerProfile();
  const [d, setD] = useState(() => (m.client ? toDraft(m.client) : priceDefaults(profile, toDraft({ status: 'aktywny', ...m.prefill }))));
  const set = (k: string, v: string) => setD((x) => ({ ...x, [k]: v }));
  // cennik z profilu dochodzi po chwili (chmura) — uzupełnia tylko puste stawki
  const prices = JSON.stringify(profile.prices ?? null);
  useEffect(() => {
    if (!m.client) setD((x) => priceDefaults(profile, x));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prices]);
  return (
    <Modal
      title={m.client ? 'Edytuj podopiecznego' : 'Nowy podopieczny'}
      onClose={closeModal}
      onSubmit={async () => {
        if (!d.name.trim()) return;
        if (d.email.trim() && !isEmail(d.email)) return toast('Sprawdź adres e-mail. Tym adresem podopieczny założy konto.');
        if (d.phone.trim() && !normalizePhone(d.phone)) return toast('Sprawdź numer telefonu, np. 600 100 200 albo +48 600 100 200.');
        const em = d.email.trim().toLowerCase();
        if (em && db.clients.some((x) => x.id !== m.client?.id && x.email?.trim().toLowerCase() === em)) return toast('Ten e-mail ma już inny podopieczny. Jedno konto to jeden profil.');
        const base: Client = m.client ?? { id: uid(), name: '', status: 'aktywny', startDate: todayISO(), createdAt: new Date().toISOString(), payments: [], measurements: [], tests: [], injuryLog: [], checkins: [] };
        const c = fromDraft(base, d);
        if (!m.client && !c.startDate) c.startDate = todayISO();
        if (!(await apply([put('clients', c)], m.client ? 'Zapisano.' : 'Dodano podopiecznego.'))) return; // błąd zapisu: okno zostaje
        // ze zgłoszenia: zgłoszenie dostaje status „podopieczny” i odnośnik do karty
        const lead = !m.client && m.leadId ? leads?.find((l) => l.id === m.leadId) : undefined;
        if (lead) void saveLead(convertedLead(lead, c.id));
        closeModal();
        // nowy podopieczny: Przegląd z „Pierwszymi krokami” i od razu okno zaproszenia
        if (!m.client) requestInvite(c.id);
        openClient(c.id, m.client ? undefined : 'Przegląd');
      }}
    >
      <ClientFields d={d} set={set} compact />
      {!m.client && profile.prices && <p className="muted small">Stawki z cennika: {pricesLine(profile).replace(/\.$/, '')}.</p>}
      {!m.client && <p className="muted small">Pozostałe dane (data urodzenia, staż, urazy…) uzupełnisz w zakładce Profil.</p>}
    </Modal>
  );
}

/* ---------- pomiar ---------- */
export function MeasurementModal({ m }: { m: Extract<ModalState, { kind: 'measurement' }> }) {
  const { apply, toast } = useStore();
  const { closeModal } = useNav();
  const client = useClient(m.clientId);
  // edycja tylko pomiaru trenera; wpis podopiecznego baza chroni (trener może go tylko ukryć)
  const editing = m.measurement && client?.measurements.some((x) => x.id === m.measurement!.id) ? m.measurement : undefined;
  const [date, setDate] = useState(editing?.date ?? todayISO());
  const [v, setV] = useState<Record<string, string>>(() => {
    const o: Record<string, string> = {};
    if (editing) for (const [k] of MEASURE_FIELDS) if (editing[k] != null) o[k] = String(editing[k]).replace('.', ',');
    return o;
  });
  const [note, setNote] = useState(editing?.note ?? '');
  if (!client) return null;
  return (
    <Modal
      title={editing ? 'Edycja pomiaru' : 'Nowy pomiar'}
      onClose={closeModal}
      onSubmit={async () => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return toast('Wybierz datę pomiaru.');
        if (date > todayISO()) return toast('Data pomiaru jest w przyszłości.');
        const meas: Measurement = { id: editing?.id ?? uid(), date, note: note.trim() || undefined };
        let any = false;
        for (const [k, label, unit, min, max] of MEASURE_FIELDS) {
          if (!v[k]?.trim()) continue;
          const n = numIn(v[k], min, max);
          if (n == null) return toast(`${label}: wpisz liczbę od ${min} do ${max} ${unit}.`);
          meas[k] = n;
          any = true;
        }
        if (!any) return toast('Wpisz przynajmniej jeden pomiar.');
        const ok = editing
          ? await apply([put('clients', { ...client, measurements: client.measurements.map((x) => (x.id === editing.id ? meas : x)) })], 'Pomiar zapisany.')
          : await apply([put('clients', { ...client, measurements: [...client.measurements, meas] })], 'Pomiar dodany.');
        if (ok) closeModal(); // błąd zapisu: okno z wpisanymi liczbami zostaje
      }}
    >
      <div className="form-grid form-grid-3">
        <Field label="Data">
          <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>
        {MEASURE_FIELDS.map(([k, label, unit], i) => (
          <Field key={k} label={`${label} (${unit})`}>
            <input className="input" inputMode="decimal" value={v[k] ?? ''} onChange={(e) => setV({ ...v, [k]: e.target.value })} autoFocus={i === 0} />
          </Field>
        ))}
        <Field label="Notatka" wide>
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

/* ---------- test ---------- */
// mniej = lepiej tylko dla testów na szybkość/czas wykonania; utrzymanie pozycji (stanie na 1 nodze, deska, wytrzymałość) — więcej = lepiej
const lowerByName = (n: string) => !/stani|utrzym|deska|plank|wytrzym|hold|izometr|balans|równowag|wall sit|sorensen/i.test(n) && /\(s\)|czas|sprint|timed|tętno|tug|505|t-test|bieg/i.test(n);

export function TestModal({ m }: { m: Extract<ModalState, { kind: 'test' }> }) {
  const { apply, toast } = useStore();
  const { closeModal } = useNav();
  const client = useClient(m.clientId);
  const [name, setName] = useState(m.name ?? '');
  const [date, setDate] = useState(todayISO());
  const [value, setValue] = useState('');
  const [left, setLeft] = useState('');
  const [right, setRight] = useState('');
  const [unit, setUnit] = useState('');
  const [involved, setInvolved] = useState<'' | 'L' | 'P'>('');
  const [lower, setLower] = useState(lowerByName(m.name ?? ''));
  const [note, setNote] = useState('');
  if (!client) return null;
  const L = num(left);
  const P = num(right);
  const lsi = L != null && P != null ? computeLsi(L, P, { involved: involved || undefined, lowerIsBetter: lower }) : null;
  const guessUnit = (n: string) => n.match(/\(([^)]+)\)\s*$/)?.[1] ?? (/^1RM/.test(n) ? 'kg' : '');

  return (
    <Modal
      title="Wynik testu"
      onClose={closeModal}
      onSubmit={async () => {
        if (!name.trim()) return;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return toast('Wybierz datę testu.');
        if (date > todayISO()) return toast('Data testu jest w przyszłości.');
        if (num(value) == null && !value.trim() && (L == null || P == null)) return toast('Wpisz wynik albo obie strony.');
        const t: TestResult = { id: uid(), date, name: name.trim(), // „138/86” (ciśnienie) i inne zapisy z ukośnikiem zostają tekstem, nie są ucinane do pierwszej liczby
          value: /\d\s*\/\s*\d/.test(value) ? value.trim() : num(value) ?? (value.trim() || undefined), unit: unit.trim() || undefined, note: note.trim() || undefined };
        if (L != null) t.left = L;
        if (P != null) t.right = P;
        if (lsi != null) t.lsi = lsi;
        if (involved) t.involved = involved;
        if (!(await apply([put('clients', { ...client, tests: [...client.tests, t] })], 'Wynik dodany.'))) return; // błąd zapisu: okno zostaje
        closeModal();
      }}
    >
      <div className="form-grid">
        <Field label="Test" wide>
          <input
            className="input"
            list="test-names"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setLower(lowerByName(e.target.value));
              if (!unit) setUnit(guessUnit(e.target.value));
            }}
            required
            autoFocus={!m.name}
          />
        </Field>
        <Field label="Data">
          <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>
        <Field label="Jednostka">
          <input className="input" value={unit} onChange={(e) => setUnit(e.target.value)} />
        </Field>
        <Field label="Wynik ogólny" wide>
          <input className="input" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} autoFocus={!!m.name} />
        </Field>
        <Field label="Lewa">
          <input className="input" inputMode="decimal" value={left} onChange={(e) => setLeft(e.target.value)} />
        </Field>
        <Field label="Prawa">
          <input className="input" inputMode="decimal" value={right} onChange={(e) => setRight(e.target.value)} />
        </Field>
        <Field label="Kończyna operowana / kontuzjowana">
          <select className="input" value={involved} onChange={(e) => setInvolved(e.target.value as '' | 'L' | 'P')}>
            <option value="">— (słabsza / silniejsza)</option>
            <option value="L">lewa</option>
            <option value="P">prawa</option>
          </select>
        </Field>
        <div className="field check-row">
          <label className="check">
            <input type="checkbox" checked={lower} onChange={(e) => setLower(e.target.checked)} /> niższy wynik = lepszy
          </label>
        </div>
        <p className="muted small field-wide">
          Wynik ogólny albo lewa/prawa; LSI liczy się samo.
          {lsi != null && (
            <strong className={lsi >= 90 ? 'text-ok' : lsi >= 80 ? 'text-warn' : 'text-danger'}> LSI: {fnum(lsi)}%</strong>
          )}
        </p>
        <Field label="Notatka" wide>
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

/* ---------- płatność ---------- */
const PAY_TITLE = { pakiet: 'Pakiet', abonament: 'Abonament', pojedyncza: 'Sesja pojedyncza', inna: 'Inna płatność' } as const;

export function PaymentModal({ m }: { m: Extract<ModalState, { kind: 'payment' }> }) {
  const { db, apply, toast } = useStore();
  const { closeModal } = useNav();
  const p = m.payment;
  const [clientId, setClientId] = useState(m.clientId ?? '');
  const client = clientById(db, clientId);
  const today = todayISO();
  const defAmount = (c?: Client) => (m.type === 'pakiet' ? c?.pkgPrice : m.type === 'abonament' ? c?.subRate : m.type === 'inna' ? undefined : c?.singleRate);
  const [amount, setAmount] = useState(p ? String(p.amount) : String(defAmount(client) ?? ''));
  const [sessions, setSessions] = useState(String(p?.sessions ?? client?.pkgSize ?? 10));
  const [month, setMonth] = useState(p?.month ?? today.slice(0, 7));
  const [desc, setDesc] = useState(p?.desc ?? '');
  const [date, setDate] = useState(p?.date ?? today);
  const [dueDate, setDueDate] = useState(p?.dueDate ?? addDays(today, 7));
  const [dueTouched, setDueTouched] = useState(false);
  // abonament i inna pozycja — zwykle do zapłaty; pakiet i sesja — zwykle płacone od razu
  const [paid, setPaid] = useState(p ? p.status === 'paid' : m.type !== 'abonament' && m.type !== 'inna');
  const [method, setMethod] = useState<PayMethod | ''>(p?.method ?? '');
  const [docNo, setDocNo] = useState(p?.doc ?? '');
  // karnet: data ważności (tylko informacja) i co widzi podopieczny
  const [validTo, setValidTo] = useState(p?.validTo ?? '');
  const [pkgShow, setPkgShow] = useState(client?.pkgShow !== false);
  const [pkgRemind, setPkgRemind] = useState(client?.pkgRemind !== false);

  return (
    <Modal
      title={`${p ? 'Edytuj' : 'Nowa płatność'}: ${PAY_TITLE[m.type]}`}
      onClose={closeModal}
      onSubmit={async () => {
        if (!client) return toast('Wybierz podopiecznego.');
        if (m.type === 'inna' && !desc.trim()) return toast('Wpisz nazwę płatności, np. Plan dietetyczny.');
        if (numIn(amount, 0.01, 1_000_000) == null) return toast('Podaj kwotę większą od zera, np. 1500 albo 1 500,00.');
        const pay: Payment = {
          id: p?.id ?? uid(),
          type: m.type,
          amount: num(amount)!,
          date,
          dueDate: dueDate || undefined,
          desc: desc.trim() || undefined,
          status: paid ? 'paid' : 'due',
          // Wpłata wpisywana wstecz liczy się w miesiącu swojej daty, nie dzisiejszym.
          paidDate: paid ? (p?.paidDate ?? (date && date < today ? date : today)) : undefined,
        };
        if (method) pay.method = method;
        if (docNo.trim()) pay.doc = docNo.trim().slice(0, 60);
        if (p?.remindedAt && !paid) pay.remindedAt = p.remindedAt;
        if (m.type === 'pakiet') pay.sessions = parseInt(sessions, 10) || 0;
        if (m.type === 'pakiet' && validTo && validTo >= date) pay.validTo = validTo;
        if (m.type === 'abonament') pay.month = month;
        const payments = p ? client.payments.map((x) => (x.id === p.id ? pay : x)) : [...client.payments, pay];
        if (!(await apply([put('clients', { ...client, payments, ...(m.type === 'pakiet' ? { pkgShow, pkgRemind } : {}) })], p ? 'Płatność zapisana.' : 'Płatność dodana.'))) return; // błąd zapisu: okno zostaje
        closeModal();
      }}
    >
      <div className="form-grid">
        {!m.clientId && (
          <Field label="Podopieczny" wide>
            <ClientSelect
              value={clientId}
              onChange={(id) => {
                setClientId(id);
                const c = clientById(db, id);
                if (defAmount(c) != null) setAmount(String(defAmount(c)));
                if (c?.pkgSize) setSessions(String(c.pkgSize));
              }}
            />
          </Field>
        )}
        {m.type === 'pakiet' && (
          <Field label="Liczba sesji">
            <input className="input" inputMode="numeric" value={sessions} onChange={(e) => setSessions(e.target.value)} required />
          </Field>
        )}
        {m.type === 'abonament' && (
          <Field label="Miesiąc">
            <input className="input" type="month" value={month} onChange={(e) => setMonth(e.target.value)} required />
          </Field>
        )}
        <Field label="Kwota (zł)">
          <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required />
        </Field>
        <Field label={m.type === 'inna' ? 'Nazwa' : 'Nazwa (opcjonalnie)'}>
          <input
            className="input"
            value={desc}
            maxLength={120}
            onChange={(e) => setDesc(e.target.value)}
            placeholder={m.type === 'inna' ? 'np. Plan dietetyczny, Konsultacja online' : m.type === 'pojedyncza' ? 'Sesja pojedyncza' : PAY_TITLE[m.type]}
            required={m.type === 'inna'}
          />
        </Field>
        <Field label="Data">
          <input className="input" type="date" value={date} onChange={(e) => {
            setDate(e.target.value);
            if (!p && !dueTouched && e.target.value) setDueDate(addDays(e.target.value, 7));
          }} required />
        </Field>
        <Field label="Termin płatności">
          <input className="input" type="date" value={dueDate} onChange={(e) => {
            setDueDate(e.target.value);
            setDueTouched(true);
          }} />
        </Field>
        <div className="field-wide check-row">
          <label className="check">
            <input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} /> Opłacone
          </label>
        </div>
        <Field label="Forma">
          <select className="input" value={method} onChange={(e) => setMethod(e.target.value as PayMethod | '')}>
            <option value="">—</option>
            {PAY_METHODS.map((k) => (
              <option key={k} value={k}>
                {PAY_METHOD_LABEL[k]}
              </option>
            ))}
          </select>
        </Field>
        {method === 'gotówka' && <p className="muted small field-wide">Gotówka: ta usługa nie korzysta ze zwolnienia z kasy fiskalnej (przelew / BLIK tak) i liczy się do limitu 20 000 zł sprzedaży osobom prywatnym w roku.</p>}
        <Field label="Dokument (opcjonalnie)">
          <input className="input" value={docNo} maxLength={60} onChange={(e) => setDocNo(e.target.value)} placeholder="nr paragonu / faktury" />
        </Field>
        {m.type === 'pakiet' && <KarnetFields date={date || today} validTo={validTo} onValidTo={setValidTo} show={pkgShow} onShow={setPkgShow} remind={pkgRemind} onRemind={setPkgRemind} />}
      </div>
    </Modal>
  );
}

/* ---------- uraz ---------- */
export function InjuryModal({ m }: { m: Extract<ModalState, { kind: 'injury' }> }) {
  const { apply, ask } = useStore();
  const { closeModal } = useNav();
  const client = useClient(m.clientId);
  const i = m.injury;
  const [f, setF] = useState({ name: i?.name ?? '', date: i?.date ?? todayISO(), side: i?.side ?? '', status: i?.status ?? 'aktywny', returnDate: i?.returnDate ?? '', note: i?.note ?? '' });
  if (!client) return null;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal
      title={i ? 'Uraz' : 'Nowy uraz'}
      onClose={closeModal}
      extraActions={
        i && (
          <button
            type="button"
            className="btn btn-ghost btn-danger-text"
            onClick={async () => {
              if (!(await ask('Usunąć ten uraz z historii?'))) return;
              if (!(await apply([put('clients', { ...client, injuryLog: client.injuryLog.filter((x) => x.id !== i.id) })], 'Uraz usunięty.'))) return; // błąd zapisu: okno zostaje
              closeModal();
            }}
          >
            Usuń
          </button>
        )
      }
      onSubmit={async () => {
        if (!f.name.trim()) return;
        const inj: Injury = { id: i?.id ?? uid(), name: f.name.trim(), date: f.date, side: f.side || undefined, status: f.status as Injury['status'], returnDate: f.returnDate || undefined, note: f.note.trim() || undefined };
        const injuryLog = i ? client.injuryLog.map((x) => (x.id === i.id ? inj : x)) : [...client.injuryLog, inj];
        if (!(await apply([put('clients', { ...client, injuryLog })], 'Zapisano uraz.'))) return; // błąd zapisu: okno zostaje
        closeModal();
      }}
    >
      <div className="form-grid">
        <Field label="Uraz" wide>
          <input className="input" value={f.name} onChange={set('name')} required autoFocus />
        </Field>
        <Field label="Data początku (urazu / rozpoznania)">
          <input className="input" type="date" value={f.date} onChange={set('date')} required />
        </Field>
        <Field label="Strona">
          <select className="input" value={f.side} onChange={set('side')}>
            <option value="">—</option>
            <option value="lewa">lewa</option>
            <option value="prawa">prawa</option>
            <option value="obie">obie</option>
          </select>
        </Field>
        <Field label="Status">
          <select className="input" value={f.status} onChange={set('status')}>
            <option value="aktywny">aktywny</option>
            <option value="w rehabilitacji">w rehabilitacji</option>
            <option value="przewlekły">przewlekły (stabilny)</option>
            <option value="wyleczony">wyleczony</option>
          </select>
        </Field>
        <Field label="Planowany powrót">
          <input className="input" type="date" value={f.returnDate} onChange={set('returnDate')} />
        </Field>
        <Field label="Notatka" wide>
          <input className="input" value={f.note} onChange={set('note')} />
        </Field>
      </div>
    </Modal>
  );
}

import { LibraryFilmField } from './LibraryFilmField';
import { isUploadedFilm } from '../lib/offlineFilms';
/* ---------- ćwiczenie w bibliotece ---------- */
export function ExerciseModal({ m }: { m: Extract<ModalState, { kind: 'exercise' }> }) {
  const { apply, ask, db, toast } = useStore();
  const { closeModal } = useNav();
  // współpracownik: dodaje i poprawia ćwiczenie; usuwanie i zmiana nazwy w historii treningów to sprawy trenera
  const staff = useCan().staff;
  const e = m.exercise;
  const [name, setName] = useState(e?.name ?? m.name ?? '');
  const [cat, setCat] = useState<ExerciseCategory>(e?.cat ?? 'Dół ciała');
  const [video, setVideo] = useState(e?.video ?? '');
  const [cues, setCues] = useState(e?.cues ?? '');
  const [muscles, setMuscles] = useState<string[]>(e?.muscles ?? []);
  const [perSide, setPerSide] = useState(!!e?.perSide);
  const [timed, setTimed] = useState(!!e?.timed);
  const [alts, setAlts] = useState((e?.alts ?? []).join(', '));
  return (
    <Modal
      title={e ? 'Ćwiczenie' : 'Nowe ćwiczenie'}
      onClose={closeModal}
      extraActions={
        e && !staff && (
          <button
            type="button"
            className="btn btn-ghost btn-danger-text"
            onClick={async () => {
              if (!(await ask(`Usunąć „${e.name}” z biblioteki? Plany i treningi zostaną bez zmian.`))) return;
              if (!(await apply([del('library', e.id)], 'Usunięto z biblioteki.'))) return; // błąd zapisu: okno zostaje
              closeModal();
            }}
          >
            Usuń
          </button>
        )
      }
      onSubmit={async () => {
        if (!name.trim()) return;
        const clash = db.library.find((x) => x.id !== e?.id && x.name.trim().toLowerCase() === name.trim().toLowerCase());
        if (clash) return toast(`W bibliotece jest już ćwiczenie „${clash.name}”. Zmień nazwę albo edytuj tamto ćwiczenie.`);
        const altList = [...new Set(alts.split(/[,;\n]/).map((x) => x.trim()).filter((x) => x && x.toLowerCase() !== name.trim().toLowerCase()))].slice(0, 6);
        const row = {
          id: e?.id ?? uid(),
          name: name.trim(),
          cat,
          video: video.trim() || undefined,
          cues: cues.trim().slice(0, 600) || undefined,
          muscles: muscles.length ? muscles : undefined,
          perSide: perSide || undefined,
          timed: timed || undefined,
          alts: altList.length ? altList : undefined,
          aka: e?.aka,
        };
        const item = put('library', row);
        // zmiana nazwy: ta sama nazwa w planach i historii — inaczej rozetnie historię i rekordy ćwiczenia
        const n = e && !staff && e.name.trim() !== name.trim() ? renameCounts(db.plans, db.sessions, e.name) : null;
        if (e && n && (n.plans || n.sessions)) {
          const all = await ask(`Zmienić nazwę „${e.name}” → „${name.trim()}” też w planach (${n.plans}) i historii treningów (${n.sessions})? Dzięki temu historia i rekordy ćwiczenia zostaną razem.`, { confirm: 'Zmień wszędzie', cancel: 'Tylko w bibliotece', danger: false });
          const r = all ? renameIn(db.plans, db.sessions, e.name, name.trim()) : { plans: [], sessions: [] };
          // zamienniki w innych ćwiczeniach wskazują nową nazwę
          const altFix = all
            ? db.library
                .filter((x) => x.id !== e.id && x.alts?.some((a) => a.trim().toLowerCase() === e.name.trim().toLowerCase()))
                .map((x) => put('library', { ...x, alts: x.alts!.map((a) => (a.trim().toLowerCase() === e.name.trim().toLowerCase() ? name.trim() : a)) }))
            : [];
          // dawna nazwa zostaje w bibliotece jako „aka”: notatki podopiecznych do ćwiczenia dalej się pokazują
          const akaItem = all ? put('library', { ...row, aka: [...new Set([...(e.aka ?? []), e.name.trim()])].filter((x) => x.toLowerCase() !== name.trim().toLowerCase()).slice(-5) }) : item;
          await apply([akaItem, ...altFix, ...r.plans.map((p) => put('plans', p)), ...r.sessions.map((s) => put('sessions', s))], all ? `Zmieniono nazwę w bibliotece, ${n.plans} ${plural(n.plans, 'planie', 'planach', 'planach')} i ${n.sessions} ${plural(n.sessions, 'treningu', 'treningach', 'treningach')}.` : 'Zapisano ćwiczenie (plany i historia bez zmian).');
          return closeModal();
        }
        if (!(await apply([item], 'Zapisano ćwiczenie.'))) return; // błąd zapisu: okno zostaje
        closeModal();
      }}
    >
      <div className="form-grid">
        <Field label="Nazwa" wide>
          <input className="input" value={name} onChange={(ev) => setName(ev.target.value)} required autoFocus />
        </Field>
        <Field label="Kategoria" wide>
          <select className="input" value={cat} onChange={(ev) => setCat(ev.target.value as ExerciseCategory)}>
            {EXERCISE_CATEGORIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
        <Field label="Link do wideo" wide>
          {isUploadedFilm(video) ? <span className="muted">Twój film jest w aplikacji</span> : <input className="input" type="url" value={video} onChange={(ev) => setVideo(ev.target.value)} placeholder="https://…" />}
        </Field>
        {!staff && <LibraryFilmField name={name} value={video} saved={e?.video} onChange={setVideo} />}
        <Field label="Wskazówki techniczne" wide hint="Podopieczny zobaczy je pod „Jak wykonać”. Krótko, 2–4 punkty.">
          <textarea className="input" rows={3} maxLength={600} value={cues} onChange={(ev) => setCues(ev.target.value)} placeholder="np. Łopatki ściągnięte, kolana nad stopami, opuszczanie 3 s" />
        </Field>
        <div className="field field-wide">
          <span>Partie mięśniowe</span>
          <div className="repeat-chips lib-muscles" role="group" aria-label="Partie mięśniowe">
            {MUSCLE_GROUPS.map((g) => (
              <button key={g} type="button" className={`chip-btn${muscles.includes(g) ? ' active' : ''}`} aria-pressed={muscles.includes(g)} onClick={() => setMuscles(muscles.includes(g) ? muscles.filter((x) => x !== g) : [...muscles, g])}>
                {g}
              </button>
            ))}
          </div>
        </div>
        <div className="field field-wide">
          <span>Domyślnie w planie</span>
          <label className="check">
            <input type="checkbox" checked={perSide} onChange={(ev) => setPerSide(ev.target.checked)} /> na stronę (jednostronne)
          </label>
          <label className="check">
            <input type="checkbox" checked={timed} onChange={(ev) => setTimed(ev.target.checked)} /> na czas (np. deska)
          </label>
        </div>
        <Field label="Zamienniki" wide hint="Po przecinku. Podopieczny wybierze zamiennik na jeden trening, gdy sprzęt jest zajęty.">
          <input className="input" list="lib-exercises" value={alts} onChange={(ev) => setAlts(ev.target.value)} placeholder="np. Wyciskanie hantli, Pompki" />
        </Field>
      </div>
    </Modal>
  );
}

/* ---------- dane: eksport, import, reset ---------- */
export function DataModal() {
  const { db, reset, importDb, ask, toast, cloud, signOut } = useStore();
  const { closeModal, go, openModal } = useNav();
  const file = useRef<HTMLInputElement>(null);
  const access = useAccess();

  const exportAll = () => {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `panel-trenera-kopia-${todayISO()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  // baza może odmówić albo zniknie sieć w połowie: bez tego okno zostawało bez żadnego komunikatu
  const replaceData = async (run: () => Promise<void>, failed = 'Nie udało się wczytać wszystkich danych. Sprawdź internet i spróbuj jeszcze raz.') => {
    try {
      await run();
    } catch {
      return toast(failed);
    }
    closeModal();
    go('Pulpit');
  };

  const onImport = async (f: File) => {
    let next: Db;
    try {
      const data = JSON.parse(await f.text()) as Partial<Db>;
      if (!Array.isArray(data.clients) || !Array.isArray(data.sessions)) throw new Error('format');
      next = normalizeDb(data);
      // kopia zrobiona przed dodaniem grup nie ma tej części: obecne grupy zostają, zamiast zniknąć
      if (data.groups === undefined) next = { ...next, groups: db.groups, group_classes: db.group_classes };
    } catch {
      return toast('To nie jest kopia z tej aplikacji.');
    }
    if (!(await ask('Zastąpić obecne dane danymi z pliku?', { confirm: 'Importuj' }))) return;
    await replaceData(() => importDb(next), 'Nie udało się przywrócić kopii. Sprawdź internet i wczytaj ten sam plik jeszcze raz.');
  };

  // współpracownik: tylko wygląd, bezpieczeństwo i wylogowanie (dane, konta i automaty zostają u trenera)
  if (access.kind === 'staff') return <StaffOwnSettings onClose={closeModal} signOut={signOut} />;

  return (
    <Modal title="Ustawienia" onClose={closeModal}>
      <div className="set-groups">
      <SetGroup icon="user" title="Konto" hint="Twój profil, konta podopiecznych, wylogowanie" open>
        <TrainerProfileSummary />
        <h4 className="form-section">Konta w aplikacji</h4>
        <AccountsPanel />
        {signOut && (
          <button type="button" className="btn btn-ghost" onClick={signOut}>
            Wyloguj
          </button>
        )}
      </SetGroup>
      {!isShowcase() && (
        <SetGroup icon="eye" title="Tryb pokazowy" hint="Pokaż aplikację komuś na przykładowych danych">
          <ShowcaseButton />
        </SetGroup>
      )}
      <SetGroup icon="eye" title="Wygląd i powiadomienia" hint="Kolory, styl, powiadomienia na telefonie">
        <PalettePicker />
        <PushSettings role="trainer" />
        <PushPrefs role="trainer" />
      </SetGroup>
      <SetGroup icon="users" title="Współpracownicy" hint="Asystent, fizjoterapeuta, dietetyk: zaproszenia i uprawnienia">
        <StaffSettings />
      </SetGroup>
      <SetGroup icon="lock" title="Bezpieczeństwo" hint="Logowanie dwuetapowe kodem z aplikacji">
        <SecuritySettings />
      </SetGroup>
      <SetGroup icon="dumbbell" title="Miejsca i kluby" hint={db.locations.map((l) => l.name).join(' · ') || 'Brak zapisanych miejsc'}>
        <p className="muted small">Miejsce oznacza wizyty i treningi. Przy klubie ustawisz stawkę, którą klub Ci wypłaca.</p>
        <button type="button" className="btn btn-secondary" onClick={() => openModal({ kind: 'locations' })}>
          Miejsca i kluby…
        </button>
      </SetGroup>
      <SetGroup icon="clipboard" title="Plany" hint="Sprawdzanie planu przed zapisem">
        <PlanCheckSetting />
        <p className="muted small">Przed zapisem planu pokazuje serie na partię i uwagi. Niczego nie blokuje.</p>
      </SetGroup>
      <SetGroup icon="repeat" title="Automaty i integracje" hint="Automatyczne wiadomości, Arkusze Google">
        <p className="muted small">Rekord, przerwa w treningach, koniec pakietu, urodziny. Wysyłane same, raz.</p>
        <button type="button" className="btn btn-secondary" onClick={() => openModal({ kind: 'autoMessages' })}>
          Automatyczne wiadomości…
        </button>
        <h4 className="form-section">Arkusze Google</h4>
        <GoogleSheetsSettings />
      </SetGroup>
      <TrashSettings />
      <SetGroup icon="download" title="Dane i raporty" hint="Kopia zapasowa, raport miesięczny, import, czyszczenie">
      {cloud ? (
        <p className="small">
          Dane są <strong>w chmurze</strong>. Podopieczni widzą tylko swoje treningi i plany.
        </p>
      ) : (
        <p className="small">
          Dane są teraz zapisywane <strong>tylko w tej przeglądarce</strong> na tym urządzeniu. Rób kopię zapasową, zanim wyczyścisz dane przeglądarki.
        </p>
      )}
      <p className="muted small">
        {[`${db.clients.length} ${plural(db.clients.length, 'podopieczny', 'podopiecznych', 'podopiecznych')}`, `${db.sessions.length} ${plural(db.sessions.length, 'trening', 'treningi', 'treningów')}`, `${db.appointments.length} ${plural(db.appointments.length, 'wizyta', 'wizyty', 'wizyt')}`, `${db.plans.filter((p) => !isTemplate(p)).length} ${plural(db.plans.filter((p) => !isTemplate(p)).length, 'plan', 'plany', 'planów')}`].join(' · ')}
      </p>
      <BackupStatus onBackup={exportAll} />
      <div className="stack-sm">
        <button type="button" className="btn btn-secondary" onClick={() => file.current?.click()}>
          Przywróć z pliku…
        </button>
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = ''; // ten sam plik da się wybrać drugi raz
          if (f) void onImport(f);
        }} />
      </div>
      <MonthReports />
      {/* osobno i zwinięte — z dala od kopii zapasowej, żeby nie kliknąć przez pomyłkę */}
      <details className="danger-zone">
        <summary>Strefa niebezpieczna</summary>
        <p className="muted small">Te przyciski zastępują albo usuwają dane{cloud ? ' w chmurze, także u podopiecznych' : ''}. Najpierw pobierz kopię zapasową.</p>
        <div className="stack-sm">
        <button
          type="button"
          className="btn btn-ghost"
          onClick={async () => {
            if (await ask('Zastąpić obecne dane danymi przykładowymi?', { confirm: 'Wczytaj przykładowe' })) {
              await replaceData(() => reset('seed'));
            }
          }}
        >
          Wczytaj dane przykładowe
        </button>
        <button
          type="button"
          className="btn btn-danger"
          onClick={async () => {
            if (await ask('Usunąć wszystkich podopiecznych, plany, treningi i wizyty? Biblioteka ćwiczeń zostanie. Zrób wcześniej kopię zapasową.', { confirm: 'Wyczyść wszystko' })) {
              await replaceData(() => reset('empty'));
            }
          }}
        >
          Wyczyść dane i zacznij od zera
        </button>
        </div>
      </details>
      </SetGroup>
      </div>
    </Modal>
  );
}
