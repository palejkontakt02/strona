import { useRef, useState } from 'react';
import { useTrash } from '../components/Trash';
import { Field, Icon, Modal } from '../components/ui';
import type { Appointment, AppointmentStatus, Client } from '../domain';
import { put } from '../data/db';
import { apptStart, clientById, deleteAppointment, undoChanges, extraPlanOf, extraState, followPlan, groupOf, parallelPlansOf, plansOf, saveAppointment, saveGroupAppointments, sessionsOf } from '../data/ops';
import { currentPlan, doneInPass, nextWorkout } from '../lib/plan';
import { canMove, followPlans, movesOf, moveVisit, seriesEdit, visitsLeftInPackage } from '../lib/calendarMove';
import { packageStatus } from '../lib/billing';
import { useStore } from '../data/store';
import { fmtShort, fmtWeekday, plural, uid } from '../format';
import { clashes, weeklyDates } from '../lib/calendar';
import { addDays, todayISO } from '../lib/dates';
import { firstFreeHour, suggestSlot } from '../lib/apptSuggest';
import { num, numIn } from '../lib/parse';
import { useNav, type ModalState } from '../nav';
import { APPT_STATUS } from '../views/CalendarView';
import { ClientSelect } from './ModalHost';
import { LocationSelect } from '../components/location';
import { useTrainerProfile } from '../data/trainerProfile';
import { hhmm, nextFree, dowShort } from '../lib/freeSlots';
import { blockAppts } from '../lib/timeBlocks';
import { isStanding, retimeSlot, standingSeries } from '../lib/standing';
import { DEFAULT_VISIT_TYPES, cleanVisitTypes } from '../lib/appts';
import { useCan } from '../data/access';
import type { Change } from '../data/db';

export function ApptModal({ m }: { m: Extract<ModalState, { kind: 'appt' }> }) {
  const { db, apply: applyAll, ask, choose, toast } = useStore();
  const trash = useTrash();
  const { closeModal, openModal, startLive, openClient } = useNav();
  // współpracownik: bez edycji kalendarza tylko krótka karta; z edycją zapisuje same wizyty (i plan, gdy ma plany),
  // treningi, pakiet i profil trenera zostają u trenera
  const can = useCan();
  const staff = can.staff;
  const canEdit = can.edit('calendar', m.appt?.clientId ?? m.clientId ?? null);
  const apply = (changes: Change[], msg?: string) =>
    applyAll(staff ? changes.filter((c) => c.col === 'appointments' || (c.col === 'plans' && can.edit('plans'))) : changes, msg);
  const [quick, setQuick] = useState((!!m.quick || !canEdit) && !!m.appt);
  const { profile, save: saveProfile } = useTrainerProfile();
  const editing = m.appt;
  // własne godziny dni: podpowiedź omija też przerwy i czas prywatny; bez nich zostaje dotychczasowa podpowiedź
  const blocksFor = (d: string) => (profile.workHours?.week ? blockAppts(profile.blocks, d, d) : []);
  const [clientId, setClientId] = useState(editing?.clientId ?? m.clientId ?? '');
  // nowa wizyta bez dnia: dziś, chyba że dziś nie ma już wolnej godziny (wieczorem) — wtedy jutro
  const [date, setDate] = useState(() => {
    if (editing?.date || m.date) return (editing?.date ?? m.date)!;
    const t = todayISO();
    if (m.time) return t;
    const now = new Date();
    return firstFreeHour([...db.appointments, ...blocksFor(t)], t, 60, { nowMin: now.getHours() * 60 + now.getMinutes(), wh: profile.workHours }) ? t : addDays(t, 1);
  });
  // nowa wizyta bez wskazanej godziny: zwyczaj klienta albo pierwsza wolna pełna godzina (7–20) — dopóki trener jej nie zmieni
  const autoSlot = !editing && !m.time;
  const newId = useRef(uid());
  const slotTouched = useRef(false);
  const slotFor = (cid: string, d: string) => {
    const now = new Date();
    return suggestSlot([...db.appointments, ...blocksFor(d)], cid, d, d === todayISO() ? now.getHours() * 60 + now.getMinutes() : undefined, profile.workHours);
  };
  const [initialSlot] = useState(() => (autoSlot ? slotFor(m.clientId ?? '', date) : null));
  const [time, setTime] = useState(editing?.time ?? m.time ?? initialSlot?.time ?? '17:00');
  const [duration, setDuration] = useState(String(editing?.duration ?? initialSlot?.duration ?? 60));
  const resuggest = (cid: string, d: string) => {
    if (!autoSlot || slotTouched.current) return;
    const sl = slotFor(cid, d);
    setTime(sl.time);
    setDuration(String(sl.duration));
  };
  const [locationId, setLocationId] = useState(editing?.locationId ?? clientById(db, editing?.clientId ?? m.clientId)?.locationId ?? db.locations[0]?.id ?? '');
  const [location, setLocation] = useState(editing?.location ?? '');
  const [note, setNote] = useState(editing?.note ?? '');
  const [status, setStatus] = useState<AppointmentStatus>(editing?.status ?? 'planned');
  // rodzaj wizyty: '' = trening; inne (konsultacja, masaż, własne) to sam termin — bez treningu, planu i pakietu
  const [kind, setKind] = useState(editing?.kind ?? '');
  const [newKind, setNewKind] = useState<string | null>(null);
  const visitTypes = profile.visitTypes ?? DEFAULT_VISIT_TYPES;
  const kindOpts = kind && !visitTypes.some((t) => t.name === kind) ? [...visitTypes, { name: kind }] : visitTypes;
  const pickKind = (name: string) => {
    setKind(name);
    if (editing || slotTouched.current) return;
    const d = name ? visitTypes.find((t) => t.name === name)?.duration : (profile.defaultDuration ?? 60);
    if (d) setDuration(String(d));
  };
  const addKind = () => {
    const name = (cleanVisitTypes([{ name: newKind ?? '' }]) ?? [])[0]?.name;
    if (!name) return toast('Wpisz nazwę rodzaju wizyty, np. Masaż.');
    const have = visitTypes.find((t) => t.name.toLowerCase() === name.toLowerCase());
    if (!have) void saveProfile({ ...profile, visitTypes: [...visitTypes, { name, duration: numIn(duration, 5, 600) ?? undefined }] });
    setKind(have?.name ?? name);
    setNewKind(null);
  };
  const [repeat, setRepeat] = useState(false);
  // trening na wizytę: „plan|planId|workoutId”, „rep|sessionId” albo „” (następny z planu przy starcie)
  const [link, setLink] = useState(() => (editing?.planRef ? `plan|${editing.planRef.planId}|${editing.planRef.workoutId}` : editing?.repeatOf ? `rep|${editing.repeatOf}` : ''));
  const cl = clientById(db, clientId);
  const pk = cl ? packageStatus(cl, sessionsOf(db, cl.id)) : null;
  const [charged, setCharged] = useState(!!editing && !!cl?.noShowCharges?.includes(editing.id));
  const [weeks, setWeeks] = useState('8');
  // trening w parze / małej grupie: pozostałe osoby w tym terminie
  const group = editing ? groupOf(db.appointments, editing).filter((x) => x.id !== editing.id) : [];
  const [partners, setPartners] = useState<string[]>(() => group.map((x) => x.clientId));
  const [addingPartner, setAddingPartner] = useState(false);

  // opcje treningu dla wybranego podopiecznego
  const linkOpts = (() => {
    if (!clientId) return null;
    const ss = sessionsOf(db, clientId);
    const main = currentPlan(plansOf(db, clientId));
    const plans = [...(main ? [main] : []), ...parallelPlansOf(db, clientId)];
    const fromPlans = plans.map((p) => {
      const done = doneInPass(p, ss);
      const nx = nextWorkout(p, ss);
      return {
        label: p.name,
        items: p.weeks.flatMap((w) =>
          w.workouts
            .filter((k) => k.exercises.some((e) => e.name.trim()))
            .filter((k) => !done.has(k.id) || `plan|${p.id}|${k.id}` === link)
            .map((k) => ({ v: `plan|${p.id}|${k.id}`, t: `${k.name} · ${w.name}${nx?.workout.id === k.id ? ' (następny)' : done.has(k.id) ? ' ✓' : ''}` })),
        ),
      };
    });
    const ex = extraPlanOf(db, clientId);
    const assigned = (ex?.weeks.flatMap((w) => w.workouts) ?? [])
      .filter((k) => k.exercises.some((e) => e.name.trim()) && extraState(k, ex!.id, ss, todayISO()).state !== 'done')
      .map((k) => ({ v: `plan|${ex!.id}|${k.id}`, t: `${k.name}${k.date ? ` · ${fmtShort(k.date)}` : ''}` }));
    const repeats = ss.filter((x) => x.exercises.length).slice(0, 12).map((x) => ({ v: `rep|${x.id}`, t: `${fmtShort(x.date)} · ${x.workoutName || 'Trening'}` }));
    return { fromPlans, assigned, repeats, hasPlan: !!main };
  })();
  // wybór od innego podopiecznego (zmiana osoby w formularzu) — nie przenosimy
  const linkOk = !link || !!linkOpts && [...linkOpts.fromPlans.flatMap((g) => g.items), ...linkOpts.assigned, ...linkOpts.repeats].some((o) => o.v === link) || link === (editing?.planRef ? `plan|${editing.planRef.planId}|${editing.planRef.workoutId}` : editing?.repeatOf ? `rep|${editing.repeatOf}` : '');
  const eff = linkOk ? link : '';
  // podpowiedź wolnych terminów (godziny pracy z profilu trenera) na 7 dni
  const free = (() => {
    if (editing || !profile.workHours) return [];
    const now = new Date();
    const need = numIn(duration, 5, 600) ?? 60;
    return nextFree([...db.appointments, ...blockAppts(profile.blocks, todayISO(), addDays(todayISO(), 7))], todayISO(), now.getHours() * 60 + now.getMinutes(), profile.workHours, { limit: 8, until: addDays(todayISO(), 7), off: profile.vacation })
      .filter((f) => f.slot.to - f.slot.from >= need)
      .slice(0, 4);
  })();
  const draft: Appointment = {
    ...(editing ?? {}),
    id: editing?.id ?? newId.current,
    clientId,
    date,
    time,
    duration: numIn(duration, 5, 600) ?? 60,
    locationId: locationId || undefined,
    location: location.trim() || db.locations.find((l) => l.id === locationId)?.name || undefined,
    note: note.trim() || undefined,
    status,
    kind: kind || undefined,
    groupId: partners.length && !kind ? editing?.groupId : undefined,
    planRef: !kind && eff.startsWith('plan|') ? { planId: eff.split('|')[1], workoutId: eff.split('|')[2] } : undefined,
    repeatOf: !kind && eff.startsWith('rep|') ? eff.split('|')[1] : undefined,
  };
  // Kolizje sprawdzamy dla każdego terminu serii (wizyty cykliczne), nie tylko pierwszego.
  const repeatN = repeat && !editing ? Math.min(24, Math.max(2, num(weeks) ?? 8)) : 1;
  // „do końca pakietu”: pozostałe treningi minus już zaplanowane wizyty
  const untilPkg = pk && !editing && !kind ? Math.min(24, visitsLeftInPackage(db, clientId, pk.left, todayISO())) : 0;
  const dateRef = useRef<HTMLInputElement>(null);
  const clash = weeklyDates(draft.date, repeatN).flatMap((d) => clashes({ ...draft, date: d }, [...db.appointments, ...blockAppts(profile.blocks, d, d)])).filter((c) => !partners.includes(c.clientId) || c.date !== draft.date || c.time !== draft.time);

  const linkedSessionId = editing?.sessionId;
  /** Wizyta z serii z nowym terminem: najpierw „Zapisz wizytę” (pytanie o kolejne wizyty), dopiero potem trening. */
  const movedSeries = () => {
    if (editing?.seriesId && (editing.date !== draft.date || editing.time !== draft.time)) {
      toast('Zmieniłeś termin wizyty z serii. Najpierw kliknij „Zapisz wizytę” (zapytam o kolejne wizyty), potem wpisz trening.');
      return true;
    }
    return false;
  };
  /** Zmiana dnia: jednostka planu przypięta do wizyty przechodzi razem z nią. */
  const planFollow = () => (editing && editing.date !== draft.date && draft.status === 'planned' ? followPlan(db, editing, draft.date) : []);
  const save = async () => {
    if (!clientId) return;
    if (duration.trim() && numIn(duration, 5, 600) == null) return toast('Czas wizyty: od 5 do 600 minut.');
    const n = repeatN;
    const seriesChanged = !!editing?.seriesId && (editing.date !== draft.date || editing.time !== draft.time || (editing.duration ?? 60) !== draft.duration || editing.locationId !== draft.locationId);
    // Anuluj / Escape: nic nie zapisujemy, formularz zostaje otwarty
    const what = seriesChanged ? await choose(editing.date !== draft.date ? 'To wizyta cykliczna. Przesunąć także kolejne zaplanowane wizyty z tej serii (o tyle samo dni, z tą godziną, czasem i miejscem)?' : 'To wizyta cykliczna. Zmienić godzinę / czas / miejsce także w kolejnych zaplanowanych wizytach z tej serii?', { confirm: 'Ta i następne', alt: 'Tylko ta', danger: false }) : null;
    if (seriesChanged && !what) return;
    const allNext = what === 'confirm';
    // nieobecność / późne odwołanie: opcjonalnie 1 trening z pakietu
    if (staff && editing?.sessionId && editing.date !== draft.date) return toast('Do tej wizyty jest zapisany trening. Jej dzień zmienia tylko trener.');
    const chargeNow = !staff && !kind && charged && (draft.status === 'noshow' || draft.status === 'cancel');
    const wasCharged = !!cl?.noShowCharges?.includes(draft.id);
    const chargeChange = !staff && cl && chargeNow !== wasCharged ? [put('clients', { ...cl, noShowCharges: chargeNow ? [...(cl.noShowCharges ?? []), draft.id] : (cl.noShowCharges ?? []).filter((x) => x !== draft.id) })] : [];
    if (kind && linkedSessionId) return toast('Do tej wizyty jest zapisany trening, więc zostaje treningiem. Usuń trening, żeby zmienić rodzaj.');
    if (partners.includes(clientId)) return toast('Ta sama osoba jest wybrana dwa razy.');
    // wizyta z zapisanym treningiem: odwołanie / nieobecność rozjechałyby się z treningiem (pakiet, płatność)
    const linkedS = editing?.sessionId ? db.sessions.find((x) => x.id === editing.sessionId) : undefined;
    if (linkedS && (draft.status === 'cancel' || draft.status === 'noshow'))
      return toast('Do tej wizyty jest zapisany trening. Najpierw usuń trening („Pokaż trening”, potem „Usuń trening”), wtedy odwołasz wizytę.');
    const pp = kind ? [] : partners;
    const grouped = pp.length > 0 || (!kind && !!editing?.groupId);
    const d2: Appointment = { ...draft, ...(allNext && editing?.stDate ? { stDate: draft.date } : {}), groupId: pp.length ? (editing?.groupId ?? uid()) : undefined };
    const main = grouped ? saveGroupAppointments(db, d2, pp, allNext ? 1 : n, editing) : saveAppointment(d2, n);
    const pairMsg = pp.length ? ` W parze z: ${partners.map((id) => clientById(db, id)?.name.split(' ')[0]).join(', ')}.` : '';
    const msg = n > 1 ? `Dodano ${n} ${plural(n, 'wizytę', 'wizyty', 'wizyt')} (co tydzień).` : allNext ? 'Zmieniono tę i kolejne wizyty z serii.' : chargeNow && !wasCharged ? 'Wizyta zapisana. 1 trening z pakietu.' : editing ? 'Wizyta zapisana.' : 'Wizyta dodana.';
    // zmiana daty wizyty z zapisanym treningiem — trening przechodzi razem z nią (jedna para wizyta + trening)
    const moveSession = linkedS && editing && editing.date !== draft.date ? [put('sessions', { ...linkedS, date: draft.date })] : [];
    // wizyta umówiona na jednostkę planu („Termin” w planie) — jednostka przechodzi na nowy dzień
    const later = allNext && editing ? seriesEdit(db, editing, d2) : [];
    const planMoves = editing && draft.status === 'planned' ? followPlans(db, [...(editing.date !== draft.date ? [{ appt: editing, date: draft.date }] : []), ...movesOf(db, later)]) : [];
    // stały termin (lib/standing.ts): „Ta i następne” przenosi też sam termin, żeby kolejne wizyty dopisywały się po nowemu
    const reSlot = allNext && editing && isStanding(editing) && cl ? retimeSlot(chargeChange[0]?.op === 'put' ? (chargeChange[0].item as Client) : cl, editing, d2) : null;
    if (!(await apply([...main, ...later, ...(reSlot ? [put('clients', reSlot)] : chargeChange), ...moveSession, ...planMoves], msg + pairMsg + (moveSession.length ? ' Zapisany trening przeniesiony na ten sam dzień.' : '')))) return;
    // „Odbyta” bez zapisanego treningu nie zejdzie z pakietu ani nie doliczy się klubowi
    if (!staff && !kind && draft.status === 'done' && !draft.sessionId && editing?.status !== 'done') {
      if (await ask('Wizyta odbyta bez zapisanego treningu: nie zejdzie z pakietu ani nie doliczy się klubowi. Zapisać trening teraz?', { confirm: 'Wpisz wykonany trening', danger: false })) {
        openModal({ kind: 'session', appt: draft, clientId: draft.clientId, date: draft.date });
        return;
      }
    }
    closeModal();
  };

  const remove = async () => {
    if (!editing) return;
    let whole = false;
    if (editing.seriesId) {
      const standing = !staff && isStanding(editing) && !!cl?.standing?.some((s) => editing.seriesId === standingSeries(s.id));
      const what = await choose(standing ? 'To wizyta ze stałego terminu. „Tę i kolejne” kończy też stały termin: nowe wizyty przestaną się dopisywać. Co usunąć?' : 'To wizyta cykliczna. Co usunąć?', { confirm: 'Tę i kolejne', alt: 'Tylko tę wizytę' });
      if (!what) return;
      whole = what === 'confirm';
    } else if (!(await ask('Usunąć tę wizytę?'))) return;
    const others = group.filter((x) => x.status === 'planned' && !x.sessionId);
    const withPartners = others.length > 0 && (await ask(`To trening w parze. Usunąć też wizytę: ${others.map((x) => clientById(db, x.clientId)?.name ?? '—').join(', ')}?`, { confirm: 'Usuń też', cancel: 'Tylko tę' }));
    const who = clientById(db, editing.clientId)?.name;
    if (!(await trash({ kind: 'appointment', title: `Wizyta ${fmtShort(editing.date)}, ${editing.time}`, sub: [who, whole ? 'ta i kolejne z serii' : ''].filter(Boolean).join(', ') || undefined }, deleteAppointment(db, editing, whole, withPartners).filter((c) => !staff || c.col === 'appointments'), staff ? 'Wizyta usunięta.' : 'Wizyta przeniesiona do Kosza.'))) return;
    closeModal();
  };

  const linkedSession = editing?.sessionId ? db.sessions.find((s) => s.id === editing.sessionId) : undefined;

  /** Szybkie przesunięcie (telefon): od razu zapis, para razem, seria — pytanie „Ta i następne?”, z „Cofnij”. */
  const quickMove = async (to: string) => {
    if (!editing || to === editing.date) return;
    const later = !!editing.seriesId && db.appointments.some((x) => x.seriesId === editing.seriesId && x.date > editing.date && x.status === 'planned');
    // Escape / zamknięcie pytania = nie przesuwamy wcale
    const pick = later ? await choose('To wizyta cykliczna. Przesunąć też kolejne zaplanowane wizyty z tej serii o tyle samo dni?', { confirm: 'Ta i następne', alt: 'Tylko ta', danger: false }) : 'alt';
    if (!pick) return;
    const all = pick === 'confirm';
    const changes = moveVisit(db, editing, to, editing.time, all);
    const undo = undoChanges(db, changes);
    const moved = changes.filter((c) => c.col === 'appointments' && (c as { item: Appointment }).item.seriesId === editing!.seriesId).length;
    if (!(await apply(changes))) return;
    closeModal();
    toast(`Przeniesiono na ${fmtWeekday(to)} ${fmtShort(to)}, ${editing.time}${all ? ` (i ${moved - 1} ${plural(moved - 1, 'kolejną', 'kolejne', 'kolejnych')})` : ''}.`, {
      label: 'Cofnij',
      run: () => void apply(undo, 'Cofnięto przeniesienie.'),
    });
  };
  const tomorrow = addDays(todayISO(), 1);
  const plusOne = editing ? addDays(editing.date, 1) : '';

  // krótka karta wizyty (dotknięcie w kalendarzu): co, kiedy, gdzie i najczęstsze akcje; formularz dopiero pod „Edytuj”
  if (quick && editing) {
    const place = db.locations.find((l) => l.id === editing.locationId)?.name ?? editing.location ?? '';
    const st = APPT_STATUS[editing.status];
    return (
      <Modal
        title={editing.kind || 'Wizyta'}
        onClose={closeModal}
        extraActions={
          canEdit ? (
            <button type="button" className="btn btn-secondary" onClick={() => setQuick(false)}>
              Edytuj
            </button>
          ) : undefined
        }
      >
        <div className="appt-quick">
          <b className="appt-quick-name">{cl?.name ?? 'Podopieczny'}</b>
          <p className="appt-quick-when">
            {fmtWeekday(editing.date)} {fmtShort(editing.date)} · {editing.time} · {editing.duration} min
          </p>
          <p className="muted small">{[place, st.label].filter(Boolean).join(' · ')}</p>
          {editing.note && <p className="pre small">{editing.note}</p>}
          <div className="appt-quick-actions">
            {staff ? null : linkedSession ? (
              <button type="button" className="btn btn-primary btn-lg" onClick={() => openModal({ kind: 'session', session: linkedSession })}>
                Pokaż trening
              </button>
            ) : (
              editing.status === 'planned' && !editing.kind && (
                <button
                  type="button"
                  className="btn btn-primary btn-lg"
                  onClick={() => {
                    closeModal();
                    startLive(editing.clientId, editing.id);
                  }}
                >
                  Prowadź trening
                </button>
              )
            )}
            <button
              type="button"
              className="btn btn-secondary btn-lg"
              onClick={() => {
                closeModal();
                openClient(editing.clientId);
              }}
            >
              Karta podopiecznego
            </button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      title={editing ? kind || 'Wizyta' : 'Nowa wizyta'}
      onClose={closeModal}
      onSubmit={save}
      submitLabel="Zapisz wizytę"
      extraActions={
        editing && (
          <>
            <button type="button" className="btn btn-ghost btn-danger-text" onClick={remove}>
              Usuń
            </button>
            {staff ? null : linkedSession ? (
              <button type="button" className="btn btn-secondary" onClick={() => openModal({ kind: 'session', session: linkedSession })}>
                Pokaż trening
              </button>
            ) : (
              status !== 'cancel' && !kind && (
                <>
                <button
                  type="button"
                  className="btn btn-secondary"
                  title="Prowadzisz trening 1:1 na swoim telefonie, seria po serii"
                  onClick={async () => {
                    if (movedSeries()) return;
                    // z partnerami — najpierw zapis pary, żeby prowadzenie otworzyło obie osoby
                    if (!(await apply(partners.length || editing.groupId ? saveGroupAppointments(db, draft, partners, 1, editing) : [put('appointments', draft), ...planFollow()]))) return;
                    startLive(clientId, draft.id, undefined, apptStart(draft));
                  }}
                >
                  {partners.length ? 'Prowadź w parze' : 'Prowadź trening'}
                </button>
                <button
                  type="button"
                  className={editing.date <= todayISO() && status === 'planned' ? 'btn btn-secondary' : 'btn btn-ghost'}
                  title="Trening już się odbył: wpisz, co zostało zrobione"
                  onClick={async () => {
                    if (movedSeries()) return;
                    if (!(await apply([put('appointments', draft), ...planFollow()]))) return;
                    openModal({ kind: 'session', appt: draft, clientId, date });
                  }}
                >
                  Wpisz wykonany trening
                </button>
                </>
              )
            )}
          </>
        )
      }
    >
      <div className="form-grid">
        <Field label="Podopieczny" wide>
          <ClientSelect
            searchable
            value={clientId}
            onChange={(id) => {
              setClientId(id);
              resuggest(id, date);
              const loc = clientById(db, id)?.locationId;
              if (loc && !editing) setLocationId(loc);
            }}
          />
        </Field>
        <div className="field field-wide">
          <span>Rodzaj wizyty</span>
          <div className="repeat-chips visit-kinds" role="group" aria-label="Rodzaj wizyty">
            <button type="button" className={`chip-btn${!kind ? ' active' : ''}`} aria-pressed={!kind} onClick={() => pickKind('')}>
              Trening
            </button>
            {kindOpts.map((t) => (
              <button key={t.name} type="button" className={`chip-btn${kind === t.name ? ' active' : ''}`} aria-pressed={kind === t.name} onClick={() => pickKind(t.name)}>
                {t.name}
              </button>
            ))}
            {newKind == null && !staff && (
              <button type="button" className="chip-btn chip-add" onClick={() => setNewKind('')}>
                + własny
              </button>
            )}
          </div>
          {newKind != null && (
            <div className="visit-kind-new">
              <input
                className="input"
                autoFocus
                maxLength={40}
                placeholder="np. Fizjoterapia, Pomiary"
                aria-label="Nazwa własnego rodzaju wizyty"
                value={newKind}
                onChange={(e) => setNewKind(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addKind();
                  }
                }}
              />
              <button type="button" className="btn btn-secondary btn-sm" onClick={addKind}>
                Dodaj
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setNewKind(null)}>
                Anuluj
              </button>
            </div>
          )}
          {kind && <span className="muted small">To sam termin w kalendarzu: bez treningu i bez zdejmowania z pakietu. Listę rodzajów zmienisz w Ustawieniach, w profilu trenera.</span>}
        </div>
        {!kind && <div className="field field-wide">
          <span>Trening w parze / grupie</span>
          <div className="pair-chips">
            {partners.map((id) => {
              const pa = group.find((x) => x.clientId === id);
              return (
                <span key={id} className="pair-chip">
                  <Icon name="users" size={14} /> {clientById(db, id)?.name ?? '—'}
                  {pa && pa.status !== 'planned' && <i className="muted small"> · {APPT_STATUS[pa.status].label.toLowerCase()}</i>}
                  <button type="button" className="icon-btn icon-btn-sm" aria-label={`Usuń ${clientById(db, id)?.name ?? ''} z pary`} onClick={() => setPartners(partners.filter((x) => x !== id))}>
                    ×
                  </button>
                </span>
              );
            })}
            {addingPartner ? (
              <ClientSelect
                value=""
                required={false}
                onChange={(id) => {
                  if (id && id !== clientId && !partners.includes(id)) setPartners([...partners, id]);
                  setAddingPartner(false);
                }}
              />
            ) : (
              partners.length < 3 && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAddingPartner(true)} disabled={!clientId}>
                  + {partners.length ? 'kolejna osoba' : 'dodaj osobę (w parze)'}
                </button>
              )
            )}
          </div>
          {partners.length > 0 && <span className="muted small">Każda osoba ma swoją wizytę, status, trening i rozliczenie. Godzina, czas i miejsce są wspólne.</span>}
        </div>}
        <Field label="Data">
          <input ref={dateRef} className="input" type="date" value={date} onChange={(e) => (setDate(e.target.value), resuggest(clientId, e.target.value))} required />
        </Field>
        <Field label="Godzina">
          <input className="input" type="time" value={time} onChange={(e) => ((slotTouched.current = true), setTime(e.target.value))} required />
        </Field>
        <Field label="Czas (min)">
          <input className="input" inputMode="numeric" value={duration} onChange={(e) => ((slotTouched.current = true), setDuration(e.target.value))} />
        </Field>
        <Field label="Miejsce">
          <LocationSelect value={locationId} onChange={(v) => { setLocationId(v); setLocation(''); }} />
        </Field>
        {!editing && free.length > 0 && (
          <div className="field field-wide">
            <span>Wolne terminy</span>
            <div className="repeat-chips appt-free" role="group" aria-label="Wolne terminy">
              {free.map((f) => (
                <button
                  key={f.date + f.slot.from}
                  type="button"
                  className={`chip-btn${date === f.date && time === hhmm(f.slot.from) ? ' active' : ''}`}
                  onClick={() => {
                    slotTouched.current = true;
                    setDate(f.date);
                    setTime(hhmm(f.slot.from));
                  }}
                >
                  {f.date === todayISO() ? 'dziś' : f.date === addDays(todayISO(), 1) ? 'jutro' : `${dowShort(f.date)} ${fmtShort(f.date)}`} {hhmm(f.slot.from)}
                </button>
              ))}
            </div>
          </div>
        )}
        {linkOpts && !linkedSession && !kind && (
          <Field label="Trening na tę wizytę" wide hint="Po „Prowadź trening” od razu otworzy się ten trening.">
            <select className="input" value={eff} onChange={(e) => setLink(e.target.value)} aria-label="Trening na tę wizytę">
              <option value="">{linkOpts.hasPlan ? 'Następny z planu (w dniu wizyty)' : 'Bez przypisanego treningu'}</option>
              {linkOpts.fromPlans.map((g) =>
                g.items.length ? (
                  <optgroup key={g.label} label={`Z planu: ${g.label}`}>
                    {g.items.map((o) => (
                      <option key={o.v} value={o.v}>
                        {o.t}
                      </option>
                    ))}
                  </optgroup>
                ) : null,
              )}
              {linkOpts.assigned.length > 0 && (
                <optgroup label="Zadane / poza planem">
                  {linkOpts.assigned.map((o) => (
                    <option key={o.v} value={o.v}>
                      {o.t}
                    </option>
                  ))}
                </optgroup>
              )}
              {linkOpts.repeats.length > 0 && (
                <optgroup label="Powtórz zrobiony trening">
                  {linkOpts.repeats.map((o) => (
                    <option key={o.v} value={o.v}>
                      {o.t}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </Field>
        )}
        {editing && canMove(editing) && (
          <div className="field field-wide appt-move">
            <span>Przesuń{group.length ? ' (razem z parą)' : ''}</span>
            <div className="appt-move-btns">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void quickMove(plusOne)}>
                +1 dzień
              </button>
              {tomorrow !== plusOne && tomorrow !== editing.date && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void quickMove(tomorrow)}>
                  Jutro, {editing.time}
                </button>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  const el = dateRef.current;
                  el?.focus();
                  try {
                    el?.showPicker?.();
                  } catch {
                    // przeglądarka bez okienka wyboru daty — pole ma fokus
                  }
                }}
              >
                Wybierz…
              </button>
            </div>
          </div>
        )}
        {editing && (
          <Field label={partners.length ? `Status: ${cl?.name.split(' ')[0] ?? ''}` : 'Status'} wide>
            <select className="input" value={status} onChange={(e) => setStatus(e.target.value as AppointmentStatus)}>
              {(Object.keys(APPT_STATUS) as AppointmentStatus[]).map((s) => (
                <option key={s} value={s}>
                  {APPT_STATUS[s].label}
                  {kind ? '' : s === 'done' ? ' (rozliczenie przy zapisie treningu)' : s === 'cancel' || s === 'noshow' ? ' (nie schodzi z pakietu, chyba że zaznaczysz niżej)' : ''}
                </option>
              ))}
            </select>
          </Field>
        )}
        {!staff && editing && !kind && (status === 'noshow' || status === 'cancel') && pk && (
          <label className="check field-wide">
            <input type="checkbox" checked={charged} onChange={(e) => setCharged(e.target.checked)} /> Pobierz 1 trening z pakietu (nieobecność / późne odwołanie)
          </label>
        )}
        {!editing && !kind && repeat && pk && pk.left < repeatN && (
          <p className="small warn-text field-wide">Pakiet: zostało {pk.left} {pk.left === 1 ? 'trening' : 'treningów'}, a dodajesz {repeatN} {plural(repeatN, 'wizytę', 'wizyty', 'wizyt')}. Przypomnij o nowym pakiecie.</p>
        )}
        <Field label="Notatka" wide>
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {editing?.seriesId && <p className="muted small field-wide"><Icon name="repeat" size={14} /> {isStanding(editing) ? 'Stały termin (wizyty dopisują się same).' : 'Wizyta cykliczna (co tydzień).'} Zmianę godziny, czasu lub miejsca możesz zastosować do kolejnych wizyt z serii.</p>}
        {!editing && (
          <div className="field-wide check-row repeat-row">
            <label className="check">
              <input type="checkbox" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} /> Powtarzaj co tydzień
            </label>
            {/* jedno stuknięcie: liczba tygodni od razu (włącza powtarzanie) */}
            <span className="repeat-chips" role="group" aria-label="Ile tygodni">
              {[
                ['×4', 4],
                ['×8', 8],
                ...(untilPkg >= 2 ? [[`do końca pakietu (${untilPkg})`, untilPkg] as const] : []),
              ].map(([label, n]) => (
                <button
                  key={label}
                  type="button"
                  className={`chip-btn ${repeat && num(weeks) === n ? 'active' : ''}`}
                  aria-pressed={repeat && num(weeks) === n}
                  onClick={() => {
                    setRepeat(true);
                    setWeeks(String(n));
                  }}
                >
                  {label}
                </button>
              ))}
            </span>
            {repeat && (
              <label className="check">
                przez
                <input className="input input-xs" inputMode="numeric" value={weeks} onChange={(e) => setWeeks(e.target.value)} /> tyg. (2–24)
              </label>
            )}
          </div>
        )}
      </div>
      {clash.length > 0 && (
        <p className="warn-box">
          Kolizja{repeatN > 1 ? ` (${clash.length} w serii)` : ''}: {clash.map((c) => `${repeatN > 1 ? fmtShort(c.date) + ' ' : ''}${clientById(db, c.clientId)?.name ?? c.kind ?? '—'} ${c.time}`).join(', ')}
        </p>
      )}
    </Modal>
  );
}
