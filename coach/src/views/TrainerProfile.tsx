import { igHandle } from '../lib/recordShare';
import { DEFAULT_VISIT_TYPES } from '../lib/appts';
import { useEffect, useRef, useState } from 'react';
import { Field, Icon, Modal } from '../components/ui';
import type { Appointment } from '../domain';
import { put } from '../data/db';
import { deleteClientFile, fileUrl, isImage, saveClientFile } from '../data/files';
import { videoLinkProblem } from '../lib/welcomeVideo';
import { WelcomePlayer } from '../athlete/WelcomeVideo';
import { PROFILE_PHOTO_FOLDER, saveTrainerProfile, useTrainerProfile, type TrainerProfile } from '../data/trainerProfile';
import { useStore } from '../data/store';
import { fmtDay, fmtWeekday, initials, plural } from '../format';
import { todayISO } from '../lib/dates';
import { num } from '../lib/parse';
import { WorkWeekEditor } from '../components/WorkWeekEditor';
import { weekOf, weekProblem, withWeek, type WorkWeek } from '../lib/workWeek';
import { cancelByTrainer, fmtAccount, normalizeProfile, onVacation, pricesLine, profileProblems, vacationAppointments, vacationReplyText, WEEKDAYS, workHoursLine } from '../lib/trainerProfile';
import { useNav } from '../nav';
import { ReviewAskStat } from './ReviewAsk';
import { reviewLinkProblem } from '../lib/reviewAsk';
import { reminderSendAt, reminderText, VISIT_REMINDER_OPTIONS, visitReminderMode, type VisitReminderMode } from '../lib/visitReminder';

/* Profil trenera (Ustawienia → „Mój profil”): dane widoczne dla podopiecznych, cennik, godziny, urlop. */

/** Zdjęcie trenera (albo inicjały) — do użycia także w aplikacji podopiecznego. */
export function TrainerAvatar({ profile, size = 48 }: { profile: TrainerProfile; size?: number }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    let made: string | null = null;
    setSrc(null);
    if (profile.photo)
      fileUrl(profile.photo)
        .then((u) => {
          if (u.startsWith('blob:')) made = u;
          if (alive) setSrc(u);
        })
        .catch(() => undefined);
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [profile.photo]);
  return src ? (
    <img className="tp-avatar" src={src} alt={profile.name ? `Zdjęcie: ${profile.name}` : 'Zdjęcie trenera'} width={size} height={size} style={{ width: size, height: size }} />
  ) : (
    <span className="avatar tp-avatar" style={{ width: size, height: size, fontSize: size * 0.38 }} aria-hidden>
      {profile.name ? initials(profile.name) : <Icon name="user" size={Math.round(size * 0.5)} />}
    </span>
  );
}

/** Skrót profilu w Ustawieniach. */
export function TrainerProfileSummary() {
  const { profile, loaded } = useTrainerProfile();
  const { openModal } = useNav();
  const vac = profile.vacation;
  return (
    <div className="tp-summary">
      <TrainerAvatar profile={profile} size={44} />
      <div className="grow">
        <strong>{profile.name || (loaded ? 'Uzupełnij swój profil' : 'Wczytuję…')}</strong>
        <div className="muted small">{[profile.phone, pricesLine(profile)].filter(Boolean).join(' · ') || 'Imię, zdjęcie, telefon, dane do przelewu i cennik.'}</div>
        {vac && vac.to >= todayISO() && (
          <div className="small warn-text">
            {onVacation(profile) ? 'Na urlopie' : 'Urlop'} {fmtDay(vac.from)} – {fmtDay(vac.to)}
          </div>
        )}
      </div>
      <button type="button" className="btn btn-secondary" onClick={() => openModal({ kind: 'trainerProfile' })}>
        Mój profil…
      </button>
    </div>
  );
}

type Draft = Record<string, string>;

function toDraft(p: TrainerProfile): Draft {
  const s = (v: number | undefined) => (v != null ? String(v).replace('.', ',') : '');
  return {
    name: p.name ?? '',
    phone: p.phone ?? '',
    email: p.email ?? '',
    replyHours: p.replyHours ?? '',
    bankAccount: p.bankAccount ?? '',
    bankName: p.bankName ?? '',
    blikPhone: p.blikPhone ?? '',
    single: s(p.prices?.single),
    pkgN: s(p.prices?.package?.sessions),
    pkgPrice: s(p.prices?.package?.price),
    sub: s(p.prices?.subscription),
    duration: s(p.defaultDuration),
    whFrom: p.workHours?.from ?? '',
    whTo: p.workHours?.to ?? '',
    whDays: (p.workHours?.days ?? []).join(','),
    whWeek: p.workHours?.week ? JSON.stringify(p.workHours.week) : '',
    weeklyNote: p.weeklyNote ?? '',
    vacFrom: p.vacation?.from ?? '',
    vacTo: p.vacation?.to ?? '',
    vacMsg: p.vacation?.message ?? '',
    visitReminder: visitReminderMode(p),
    googleReviewLink: p.googleReviewLink ?? '',
    instagram: p.instagram ? `@${p.instagram}` : '',
    welcomeUrl: p.welcomeVideo?.url ?? '',
    welcomeNote: p.welcomeVideo?.note ?? '',
  };
}

const weekDraft = (d: Draft): WorkWeek => (d.whWeek ? (JSON.parse(d.whWeek) as WorkWeek) : {});

function fromDraft(base: TrainerProfile, d: Draft): TrainerProfile {
  const n = (k: string) => num(d[k] ?? '') ?? undefined;
  const days = d.whDays.split(',').filter(Boolean).map(Number);
  const pkgN = n('pkgN');
  const pkgPrice = n('pkgPrice');
  return normalizeProfile({
    ...base,
    name: d.name,
    phone: d.phone,
    email: d.email,
    replyHours: d.replyHours,
    bankAccount: d.bankAccount,
    bankName: d.bankName,
    blikPhone: d.blikPhone,
    prices: { single: n('single'), subscription: n('sub'), package: pkgN && pkgPrice != null ? { sessions: Math.round(pkgN), price: pkgPrice } : undefined },
    defaultDuration: n('duration') != null ? Math.round(n('duration')!) : undefined,
    workHours: d.whWeek ? withWeek(weekDraft(d)) : d.whFrom && d.whTo && days.length ? { from: d.whFrom, to: d.whTo, days } : undefined,
    weeklyNote: d.weeklyNote,
    vacation: d.vacFrom && d.vacTo ? { from: d.vacFrom, to: d.vacTo, message: d.vacMsg } : undefined,
    visitReminder: d.visitReminder as VisitReminderMode,
    googleReviewLink: d.googleReviewLink,
    instagram: d.instagram,
    welcomeVideo: d.welcomeUrl?.trim() ? { url: d.welcomeUrl, note: d.welcomeNote } : undefined,
  });
}

export function TrainerProfileModal() {
  const { db, apply, toast } = useStore();
  const { closeModal } = useNav();
  const { profile, loaded } = useTrainerProfile();
  const [d, setD] = useState<Draft>(() => toDraft(profile));
  const [photo, setPhoto] = useState<string | undefined>(profile.photo);
  const [busy, setBusy] = useState(false);
  const toTypes = (p: TrainerProfile) => (p.visitTypes ?? DEFAULT_VISIT_TYPES).map((t) => ({ name: t.name, min: t.duration ? String(t.duration) : '' }));
  const [types, setTypesRaw] = useState(() => toTypes(profile));
  const setTypes = (next: { name: string; min: string }[]) => {
    touched.current = true;
    setTypesRaw(next);
  };
  const [toCancel, setToCancel] = useState<Appointment[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const fileRef = useRef<HTMLInputElement>(null);
  const touched = useRef(false);
  // profil z chmury dochodzi po chwili — formularz bierze go, dopóki nic nie zmieniono
  useEffect(() => {
    if (loaded && !touched.current) {
      setD(toDraft(profile));
      setPhoto(profile.photo);
      setTypesRaw(toTypes(profile));
    }
  }, [loaded, profile]);
  const set = (k: string, v: string) => {
    touched.current = true;
    setD((x) => ({ ...x, [k]: v }));
  };
  const inp = (k: string, extra: Record<string, unknown> = {}) => <input className="input" value={d[k]} onChange={(e) => set(k, e.target.value)} {...extra} />;
  const draft = fromDraft({ ...profile, photo, visitTypes: types.map((t) => ({ name: t.name, duration: num(t.min) ?? undefined })) }, d);
  const problems = profileProblems(draft);
  const wvProblem = videoLinkProblem(d.welcomeUrl);
  if (wvProblem) problems.push(`Wideo powitalne: ${wvProblem}`);
  if (d.vacFrom && d.vacTo && d.vacTo < d.vacFrom) problems.push('Urlop: data końca przed datą początku.');
  const wkProblem = d.whWeek ? weekProblem(weekDraft(d)) : null;
  if (wkProblem) problems.push(`Godziny pracy: ${wkProblem}`);
  if (!d.whWeek && d.whFrom && d.whTo && !d.whDays.split(',').filter(Boolean).length) problems.push('Godziny pracy: zaznacz dni pracy.');
  if (!d.whWeek && !!d.whFrom !== !!d.whTo && d.whDays.split(',').filter(Boolean).length) problems.push('Godziny pracy: wpisz godzinę od i do.');
  for (const t of types) {
    const raw = String(t.min ?? '').trim();
    if (!raw || !t.name.trim()) continue;
    const v = num(raw);
    if (v == null || !Number.isInteger(v) || v < 5 || v > 600) {
      problems.push(`„${t.name.trim()}”: czas wizyty w pełnych minutach, od 5 do 600.`);
      break;
    }
  }
  const days = d.whDays.split(',').filter(Boolean).map(Number);
  const nameOf = (id: string) => db.clients.find((c) => c.id === id)?.name ?? '—';

  const pickPhoto = async (f: File) => {
    if (!isImage(f.type, f.name)) return toast('Wybierz zdjęcie (JPG, PNG).');
    setBusy(true);
    try {
      const r = await saveClientFile(f, PROFILE_PHOTO_FOLDER);
      touched.current = true;
      setPhoto(r.ref);
    } catch (e) {
      toast((e as Error).message === 'BUCKET' ? 'Brak koszyka plików. Uruchom w Supabase sekcję 18 z hardening.sql.' : 'Nie udało się wgrać zdjęcia. Sprawdź połączenie.');
    }
    setBusy(false);
  };

  const submit = async () => {
    if (busy) return;
    if (problems.length) return toast(problems[0]);
    setBusy(true);
    const before = profile;
    const r = await saveTrainerProfile(draft);
    setBusy(false);
    if (!r.ok) return toast(r.error ?? 'Nie udało się zapisać profilu.');
    if (before.photo && before.photo !== draft.photo) void deleteClientFile(before.photo);
    // nowy / zmieniony urlop: pytanie o odwołanie wizyt w tym czasie
    const v = draft.vacation;
    const changed = v && (v.from !== before.vacation?.from || v.to !== before.vacation?.to);
    const list = changed ? vacationAppointments(db.appointments, v) : [];
    if (list.length) {
      setToCancel(list);
      setPicked(new Set(list.map((a) => a.id)));
      toast('Zapisano profil.');
      return;
    }
    toast('Profil zapisany.');
    closeModal();
  };

  const cancelPicked = async () => {
    const list = (toCancel ?? []).filter((a) => picked.has(a.id));
    if (!list.length) return closeModal();
    setBusy(true);
    const ok = await apply(list.map((a) => put('appointments', cancelByTrainer(a))), `Odwołano ${list.length} ${plural(list.length, 'wizytę', 'wizyty', 'wizyt')}.`);
    setBusy(false);
    if (ok) closeModal();
  };

  if (toCancel) {
    const n = picked.size;
    return (
      <Modal title="Wizyty w czasie urlopu" onClose={closeModal} onSubmit={() => void cancelPicked()} submitLabel={n ? `Odwołaj ${n} ${plural(n, 'wizytę', 'wizyty', 'wizyt')}` : 'Gotowe'}>
        <p>
          Odwołać {toCancel.length} {plural(toCancel.length, 'wizytę', 'wizyty', 'wizyt')} w czasie urlopu ({fmtDay(draft.vacation!.from)} – {fmtDay(draft.vacation!.to)})?
        </p>
        <p className="muted small">Zaznaczone dostaną status „odwołana” (jak odwołanie przez Ciebie w kalendarzu). Podopieczni zobaczą to w aplikacji.</p>
        <ul className="rows tp-cancel">
          {toCancel.map((a) => (
            <li key={a.id} className="row">
              <label className="tp-check grow">
                <input
                  type="checkbox"
                  checked={picked.has(a.id)}
                  onChange={(e) =>
                    setPicked((s) => {
                      const x = new Set(s);
                      if (e.target.checked) x.add(a.id);
                      else x.delete(a.id);
                      return x;
                    })
                  }
                />
                <span className="row-time">
                  {fmtWeekday(a.date)} {fmtDay(a.date)}, {a.time}
                </span>
                <span className="ellipsis">{nameOf(a.clientId)}</span>
              </label>
            </li>
          ))}
        </ul>
        <button type="button" className="btn btn-ghost btn-sm" onClick={closeModal}>
          Zostaw wszystkie
        </button>
      </Modal>
    );
  }

  return (
    <Modal title="Mój profil" onClose={closeModal} onSubmit={() => void submit()} submitLabel={busy ? 'Zapisuję…' : 'Zapisz profil'}>
      <p className="muted small tp-lead">
        <Icon name="eye" size={14} /> Imię, zdjęcie, telefon, dane do przelewu, godziny odpowiedzi i urlop widzą Twoi podopieczni w aplikacji.
      </p>
      <div className="tp-photo">
        <TrainerAvatar profile={{ ...draft, photo }} size={64} />
        <div className="stack-sm">
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => fileRef.current?.click()}>
            {photo ? 'Zmień zdjęcie' : 'Dodaj zdjęcie'}
          </button>
          {photo && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => ((touched.current = true), setPhoto(undefined))}>
              Usuń zdjęcie
            </button>
          )}
        </div>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && void pickPhoto(e.target.files[0])} />
      </div>
      <div className="form-grid">
        <Field label="Imię i nazwisko" wide>
          {inp('name', { autoComplete: 'name' })}
        </Field>
        <Field label="Telefon">{inp('phone', { type: 'tel', inputMode: 'tel', placeholder: '+48 600 100 200' })}</Field>
        <Field label="E-mail">{inp('email', { type: 'email', inputMode: 'email', autoCapitalize: 'none' })}</Field>
        <Field label="Godziny odpowiedzi" wide hint="Podopieczny widzi to przy rozmowie.">
          {inp('replyHours', { placeholder: 'np. odpisuję do 20:00', maxLength: 120 })}
        </Field>
      </div>

      <h4 className="form-section">Dane do przelewu</h4>
      <div className="form-grid">
        <Field label="Numer konta" wide hint={d.bankAccount && !problems.some((p) => p.startsWith('Numer')) ? fmtAccount(d.bankAccount) : undefined}>
          {inp('bankAccount', { inputMode: 'numeric', placeholder: '12 3456 7890 1234 5678 9012 3456', autoComplete: 'off' })}
        </Field>
        <Field label="Bank / odbiorca">{inp('bankName', { placeholder: 'np. mBank, Jan Kowalski' })}</Field>
        <Field label="BLIK na telefon">{inp('blikPhone', { type: 'tel', inputMode: 'tel', placeholder: '+48 600 100 200' })}</Field>
      </div>

      <h4 className="form-section">Cennik</h4>
      <p className="muted small">Podpowiada stawki przy dodawaniu nowego podopiecznego.</p>
      <div className="form-grid tp-prices">
        <Field label="Sesja (zł)">{inp('single', { inputMode: 'decimal' })}</Field>
        <Field label="Pakiet: liczba sesji">{inp('pkgN', { inputMode: 'numeric', placeholder: 'np. 10' })}</Field>
        <Field label="Pakiet: cena (zł)">{inp('pkgPrice', { inputMode: 'decimal' })}</Field>
        <Field label="Abonament (zł / mies.)">{inp('sub', { inputMode: 'decimal' })}</Field>
      </div>

      <h4 className="form-section">Wizyty i godziny pracy</h4>
      <div className="form-grid">
        <Field label="Domyślna długość wizyty (min)">{inp('duration', { inputMode: 'numeric', placeholder: '60' })}</Field>
      </div>
      <div className="field field-wide visit-types">
        <span>Rodzaje wizyt (poza treningiem)</span>
        {types.map((t, i) => (
          <div key={i} className="visit-type-row">
            <input className="input" maxLength={40} placeholder="np. Masaż" aria-label="Nazwa rodzaju wizyty" value={t.name} onChange={(e) => setTypes(types.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
            <input className="input visit-type-min" inputMode="numeric" placeholder="min" aria-label={`Czas w minutach: ${t.name || 'rodzaj wizyty'}`} value={t.min} onChange={(e) => setTypes(types.map((x, j) => (j === i ? { ...x, min: e.target.value } : x)))} />
            <button type="button" className="icon-btn" aria-label={`Usuń rodzaj: ${t.name || 'pusty'}`} onClick={() => setTypes(types.filter((_, j) => j !== i))}>
              ×
            </button>
          </div>
        ))}
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTypes([...types, { name: '', min: '' }])}>
          + dodaj rodzaj wizyty
        </button>
        <span className="muted small">Wybierasz je przy dodawaniu wizyty. To sam termin w kalendarzu: bez treningu i bez zdejmowania z pakietu. Usunięcie rodzaju nie zmienia wizyt już zapisanych.</span>
      </div>
      <div className="field field-wide">
        <span>Godziny pracy</span>
        <div className="seg" role="group" aria-label="Jak ustawić godziny pracy">
          <button type="button" className={d.whWeek ? '' : 'active'} aria-pressed={!d.whWeek} onClick={() => set('whWeek', '')}>
            Tak samo codziennie
          </button>
          <button type="button" className={d.whWeek ? 'active' : ''} aria-pressed={!!d.whWeek} onClick={() => !d.whWeek && set('whWeek', JSON.stringify(weekOf(draft.workHours)))}>
            Każdy dzień osobno
          </button>
        </div>
      </div>
      {d.whWeek ? (
        <WorkWeekEditor week={weekDraft(d)} onChange={(w) => set('whWeek', JSON.stringify(w))} />
      ) : (
        <>
          <div className="form-grid">
            <Field label="Od">{inp('whFrom', { type: 'time' })}</Field>
            <Field label="Do">{inp('whTo', { type: 'time' })}</Field>
          </div>
          <div className="tp-days" role="group" aria-label="Dni pracy">
            {WEEKDAYS.map(([n, l]) => {
              const on = days.includes(n);
              return (
                <button key={n} type="button" className={`chip${on ? ' active' : ''}`} aria-pressed={on} onClick={() => set('whDays', (on ? days.filter((x) => x !== n) : [...days, n]).sort().join(','))}>
                  {l}
                </button>
              );
            })}
            {draft.workHours && <span className="muted small">{workHoursLine(draft.workHours)}</span>}
          </div>
        </>
      )}

      <div className="field field-wide">
        <span>Przypomnienie o wizycie dla podopiecznego</span>
        <div className="tp-days" role="radiogroup" aria-label="Kiedy przypominać o wizycie">
          {VISIT_REMINDER_OPTIONS.map((o) => {
            const on = (d.visitReminder || 'morning') === o.mode;
            return (
              <button key={o.mode} type="button" role="radio" className={`chip${on ? ' active' : ''}`} aria-checked={on} onClick={() => set('visitReminder', o.mode)}>
                {o.label}
              </button>
            );
          })}
        </div>
        <span className="muted small">{reminderPreview(visitReminderMode(draft), db.appointments, db.locations)}</span>
      </div>

      <h4 className="form-section">Opinie w Google</h4>
      <div className="form-grid">
        <Field label="Link do opinii Google" wide hint={reviewLinkProblem(d.googleReviewLink) ?? 'W Profilu firmy w Google: „Poproś o opinie”, skopiuj link (np. g.page/r/…/review).'}>
          {inp('googleReviewLink', { type: 'url', inputMode: 'url', autoCapitalize: 'none', placeholder: 'https://g.page/r/…/review' })}
        </Field>
      </div>
      <ReviewAskStat />

      <h4 className="form-section">Instagram</h4>
      <div className="form-grid">
        <Field label="Instagram" wide hint={d.instagram && !igHandle(d.instagram) ? 'Wpisz nazwę konta, np. @trener.sebastian (litery, cyfry, kropka, podkreślenie).' : 'Podpis na grafikach z rekordem podopiecznego, np. @trener.sebastian.'}>
          {inp('instagram', { inputMode: 'text', autoCapitalize: 'none', placeholder: '@konto' })}
        </Field>
      </div>
      <h4 className="form-section">Wideo powitalne</h4>
      <p className="muted small">Nowy podopieczny zobaczy je na ekranie Dziś przy pierwszym wejściu (po obejrzeniu karta znika), a później zawsze w zakładce Trener.</p>
      <div className="form-grid">
        <Field label="Link do filmu (YouTube albo Vimeo)" wide hint={wvProblem ?? 'Film może być „niepubliczny” na YouTube: zobaczą go tylko osoby z linkiem.'}>
          {inp('welcomeUrl', { type: 'text', inputMode: 'url', autoCorrect: 'off', spellCheck: false, autoCapitalize: 'none', placeholder: 'https://youtu.be/…' })}
        </Field>
        <Field label="Dopisek pod filmem (opcjonalnie)" wide>
          {inp('welcomeNote', { maxLength: 200, placeholder: 'np. Kilka słów o tym, jak będziemy pracować' })}
        </Field>
      </div>
      {d.welcomeUrl.trim() && !wvProblem && <WelcomePlayer url={d.welcomeUrl} title="Podgląd wideo powitalnego" />}

      <h4 className="form-section">Zdanie na tydzień</h4>
      <Field label="Dopisuje się do zapowiedzi tygodnia" wide>
        <textarea className="input" rows={2} maxLength={300} value={d.weeklyNote} onChange={(e) => set('weeklyNote', e.target.value)} placeholder="np. W tym tygodniu skupiamy się na technice przysiadu." />
      </Field>

      <h4 className="form-section">Urlop</h4>
      <p className="muted small">W tym czasie podopieczni widzą baner, automatyczne wiadomości są wstrzymane, a na wiadomość podopiecznego idzie automatyczna odpowiedź (raz dziennie).</p>
      <div className="form-grid">
        <Field label="Od">{inp('vacFrom', { type: 'date' })}</Field>
        <Field label="Do">{inp('vacTo', { type: 'date', min: d.vacFrom || undefined })}</Field>
        <Field label="Automatyczna odpowiedź" wide hint={draft.vacation ? `Podopieczny dostanie: „${vacationReplyText(draft)}”` : undefined}>
          <textarea className="input" rows={2} maxLength={500} value={d.vacMsg} onChange={(e) => set('vacMsg', e.target.value)} placeholder="np. Jestem na urlopie do 15.11, odpiszę po powrocie. W pilnej sprawie: SMS." />
        </Field>
      </div>
      {(d.vacFrom || d.vacTo) && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => ['vacFrom', 'vacTo', 'vacMsg'].forEach((k) => set(k, ''))}>
          Usuń urlop
        </button>
      )}
      {problems.length > 0 && (
        <p className="small danger-text" role="alert">
          {problems[0]}
        </p>
      )}
    </Modal>
  );
}

/** Podgląd przypomnienia: najbliższa zaplanowana wizyta (albo przykładowa o 17:00) w wybranym trybie. */
function reminderPreview(mode: VisitReminderMode, appts: Appointment[], locations: { id: string; name: string }[]): string {
  const now = todayISO();
  const next = appts.filter((a) => a.status === 'planned' && !a.sessionId && a.date >= now && a.time).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0];
  const sample: Appointment = next ?? { id: 'sample', clientId: '', date: now, time: '17:00', status: 'planned', locationId: locations[0]?.id };
  const { body } = reminderText(sample, mode, locations);
  const at = reminderSendAt(sample, mode);
  const hint = VISIT_REMINDER_OPTIONS.find((o) => o.mode === mode)?.hint ?? '';
  const when = mode === 'evening' ? `dzień wcześniej o ${at.time}` : `o ${at.time.replace(/^0/, '')}`;
  const time = sample.time.replace(/^0(\d)/, '$1');
  return `${hint} Przy wizycie o ${time} podopieczny dostanie ${when}: „${body}”`;
}
