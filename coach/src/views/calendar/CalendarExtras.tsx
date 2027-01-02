import { useCan } from '../../data/access';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Field, Icon, Modal } from '../../components/ui';
import { put } from '../../data/db';
import { clientById } from '../../data/ops';
import { useStore } from '../../data/store';
import { useTrainerProfile } from '../../data/trainerProfile';
import type { Appointment, CoachReply, ISODate } from '../../domain';
import { fmtLong, fmtShort, fmtWeekday, plural, uid } from '../../format';
import { addDays, todayISO, toMinutes } from '../../lib/dates';
import { hhmm } from '../../lib/freeSlots';
import { holidayOn, holidayVisits, proposeMoves } from '../../lib/holidays';
import { offerNote, offerRefused, PROPOSED } from '../../lib/moveAnswer';
import { hoursText, weekLoad } from '../../lib/occupancy';
import { BLOCK_KINDS, blockAppts, blockIdOf, blockWhen, isBlockAppt, removeBlock, type BlockKind, type TimeBlock } from '../../lib/timeBlocks';
import { rangeLabel } from '../../lib/weekReview';
import { useNav } from '../../nav';
import { HoursModal } from './HoursModal';
import { useStandingSync } from './standingSync';
import '../../styles/b5-trener.css';

const OPEN_BLOCK = 'fitowa-block-open';
const DAYS: [number, string][] = [[1, 'pon'], [2, 'wt'], [3, 'śr'], [4, 'czw'], [5, 'pt'], [6, 'sob'], [7, 'nd']];
/** 420 → „7:00”, 930 → „15:30”. */
const clock = (min: number) => hhmm(min).replace(/^0/, '');
const dayLabel = (d: ISODate) => `${fmtWeekday(d).replace('.', '')} ${fmtShort(d)}`;

/** Przerwy i czas prywatny z profilu jako zajęte terminy (tylko w pamięci) w dniach `from`–`to`. */
export function useBlockAppts(from: ISODate, to: ISODate): Appointment[] {
  const { profile } = useTrainerProfile();
  return useMemo(() => blockAppts(profile.blocks, from, to), [profile.blocks, from, to]);
}

/** Nazwa święta w nagłówku dnia kalendarza. */
export function HolidayTag({ date, full }: { date: ISODate; full?: boolean }) {
  const h = holidayOn(date);
  return h ? (
    <span className="b5-holiday-tag" title={`${h.name}: dzień ustawowo wolny od pracy`} aria-label={`święto: ${h.name}`}>
      {full ? h.name : 'św.'}
    </span>
  ) : null;
}

/** Kafelek bloku bez podopiecznego (przerwa, czas prywatny) w siatce kalendarza. */
export function BlockTile({ a, style, className = '' }: { a: Appointment; style?: CSSProperties; className?: string }) {
  const end = hhmm(toMinutes(a.time) + (a.duration || 60));
  return (
    <button type="button" className={`tile b5-block-tile ${className}`} style={style} onClick={() => window.dispatchEvent(new CustomEvent(OPEN_BLOCK, { detail: { id: blockIdOf(a.id), date: a.date } }))} aria-label={`${a.kind}, ${a.time}–${end}: blok bez podopiecznego`}>
      <span className="tile-time">
        {a.time}–{end}
      </span>
      <span className="tile-name">{a.kind}</span>
    </button>
  );
}

export { isBlockAppt };

/** Pasek nad kalendarzem: „Zablokuj czas”, „Obłożenie tygodnia” i wizyty wypadające w święta. */
export function CalendarExtras({ ws, anchor, canEdit }: { ws: ISODate; anchor: ISODate; canEdit: boolean }) {
  const { db } = useStore();
  const { profile } = useTrainerProfile();
  const today = todayISO();
  const [block, setBlock] = useState<{ date: ISODate; edit?: TimeBlock } | null>(null);
  const [load, setLoad] = useState(false);
  const [hol, setHol] = useState(false);
  const [hours, setHours] = useState(false);
  // blokady czasu i godziny pracy są w profilu trenera, a propozycje terminów idą jako jego wiadomości: współpracownik ich nie zapisze
  const staff = useCan().staff;
  useStandingSync();
  useEffect(() => {
    if (staff) return;
    const f = (e: Event) => {
      const d = (e as CustomEvent<{ id: string; date: ISODate }>).detail;
      const b = (profile.blocks ?? []).find((x) => x.id === d.id);
      if (b) setBlock({ date: d.date, edit: b });
    };
    window.addEventListener(OPEN_BLOCK, f);
    return () => window.removeEventListener(OPEN_BLOCK, f);
  }, [profile.blocks, staff]);
  const from = ws > today ? ws : today;
  const to = addDays(ws, 6) > addDays(today, 28) ? addDays(ws, 6) : addDays(today, 28);
  const inHoliday = holidayVisits(db.appointments, from, to, profile.holidayWork).filter((a) => !(a.note ?? '').includes(PROPOSED) || offerRefused(clientById(db, a.clientId), a.id));
  if (!canEdit) return null;
  return (
    <div className="b5-cal-extras">
      <div className="b5-cal-tools">
        {!staff && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setBlock({ date: anchor < today ? today : anchor })}>
            <Icon name="lock" size={14} /> Zablokuj czas
          </button>
        )}
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setLoad(true)}>
          <Icon name="dash" size={14} /> Obłożenie tygodnia
        </button>
        {!staff && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setHours(true)}>
            <Icon name="watch" size={14} /> Godziny pracy
          </button>
        )}
      </div>
      {hours && <HoursModal onClose={() => setHours(false)} />}
      {inHoliday.length > 0 && (
        <div className="b5-hol-banner" role="status">
          <span>
            <b>
              {inHoliday.length} {plural(inHoliday.length, 'wizyta wypada', 'wizyty wypadają', 'wizyt wypada')} w święta.
            </b>{' '}
            <span className="muted small">{[...new Set(inHoliday.map((a) => holidayOn(a.date)!.name))].slice(0, 3).join(', ')}</span>
          </span>
          {!staff && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setHol(true)}>
              Przełóż
            </button>
          )}
        </div>
      )}
      {block && <BlockModal date={block.date} edit={block.edit} onClose={() => setBlock(null)} />}
      {load && <LoadModal ws={ws} onClose={() => setLoad(false)} />}
      {hol && <HolidayModal visits={inHoliday} onClose={() => setHol(false)} />}
    </div>
  );
}

/* ---------- 34: przerwy i czas prywatny ---------- */

export function BlockModal({ date, edit, span, onClose }: { date: ISODate; edit?: TimeBlock; /** Nowa blokada z gotowymi godzinami (wolne okno z osi dnia). */ span?: { from: string; to: string }; onClose: () => void }) {
  const { toast, db } = useStore();
  const { profile, save } = useTrainerProfile();
  const [kind, setKind] = useState<BlockKind>('Przerwa');
  const [day, setDay] = useState(date);
  const [from, setFrom] = useState(span?.from ?? '13:00');
  const [to, setTo] = useState(span?.to ?? '14:00');
  const [rep, setRep] = useState<'one' | 'work' | 'pick'>('one');
  const [days, setDays] = useState<number[]>([]);
  const blocks = profile.blocks ?? [];
  const drop = async (onlyDate?: ISODate) => {
    if (await save({ ...profile, blocks: removeBlock(blocks, edit!.id, onlyDate) })) {
      toast(onlyDate ? 'Blok usunięty z tego dnia.' : 'Blok usunięty.');
      onClose();
    } else toast('Nie udało się zapisać. Sprawdź połączenie.');
  };
  if (edit)
    return (
      <Modal title={`${edit.kind}, ${edit.from}–${edit.to}`} onClose={onClose}>
        <p className="small">
          Blok bez podopiecznego: <b>{blockWhen(edit)}</b>. W tym czasie kalendarz nie podpowiada wolnych terminów, a nowa wizyta zgłosi kolizję.
        </p>
        <div className="stack-sm">
          {!edit.date && (
            <button type="button" className="btn btn-secondary" onClick={() => void drop(date)}>
              Usuń tylko {dayLabel(date)}
            </button>
          )}
          <button type="button" className="btn btn-danger" onClick={() => void drop()}>
            {edit.date ? 'Usuń blok' : 'Usuń cały powtarzany blok'}
          </button>
        </div>
      </Modal>
    );
  const repDays = rep === 'work' ? [1, 2, 3, 4, 5] : rep === 'pick' ? days : null;
  // wizyty, które już stoją w tym czasie (tylko informacja: blok ich nie usuwa)
  const hit = rep === 'one' && from < to ? db.appointments.filter((a) => a.date === day && a.status === 'planned' && a.time < to && hhmm(toMinutes(a.time) + (a.duration || 60)) > from) : [];
  return (
    <Modal
      title="Zablokuj czas"
      submitLabel="Zablokuj"
      onClose={onClose}
      onSubmit={async () => {
        if (!from || !to || to <= from) return toast('Godzina „do” musi być późniejsza niż „od”.');
        if (repDays && !repDays.length) return toast('Wybierz przynajmniej jeden dzień tygodnia.');
        const b: TimeBlock = { id: uid(), kind, from, to, ...(repDays ? { days: repDays, since: day } : { date: day }) };
        if (!(await save({ ...profile, blocks: [...blocks, b] }))) return toast('Nie udało się zapisać. Sprawdź połączenie.');
        toast(`${kind} ${from}–${to}: czas zablokowany.`);
        onClose();
      }}
    >
      <div className="repeat-chips" role="group" aria-label="Rodzaj bloku">
        {BLOCK_KINDS.map((k) => (
          <button key={k} type="button" className={`chip-btn ${kind === k ? 'active' : ''}`} aria-pressed={kind === k} onClick={() => setKind(k)}>
            {k}
          </button>
        ))}
      </div>
      <div className="form-grid b5-block-form">
        <Field label={rep === 'one' ? 'Dzień' : 'Od dnia'} wide>
          <input className="input" type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} required />
        </Field>
        <Field label="Od">
          <input className="input" type="time" step={300} value={from} onChange={(e) => setFrom(e.target.value)} required />
        </Field>
        <Field label="Do">
          <input className="input" type="time" step={300} value={to} onChange={(e) => setTo(e.target.value)} required />
        </Field>
      </div>
      <p className="eyebrow">Powtarzaj</p>
      <div className="repeat-chips" role="group" aria-label="Powtarzanie">
        {([['one', 'tylko ten dzień'], ['work', 'pon–pt'], ['pick', 'wybrane dni']] as const).map(([k, l]) => (
          <button key={k} type="button" className={`chip-btn ${rep === k ? 'active' : ''}`} aria-pressed={rep === k} onClick={() => setRep(k)}>
            {l}
          </button>
        ))}
      </div>
      {rep === 'pick' && (
        <div className="repeat-chips" role="group" aria-label="Dni tygodnia">
          {DAYS.map(([n, l]) => (
            <button key={n} type="button" className={`chip-btn ${days.includes(n) ? 'active' : ''}`} aria-pressed={days.includes(n)} onClick={() => setDays(days.includes(n) ? days.filter((x) => x !== n) : [...days, n].sort())}>
              {l}
            </button>
          ))}
        </div>
      )}
      {hit.length > 0 && (
        <p className="small warn-text">
          W tym czasie {plural(hit.length, 'jest już wizyta', 'są już wizyty', 'jest już wizyt')}: {hit.map((a) => `${a.time} ${clientById(db, a.clientId)?.name ?? ''}`).join(', ')}. Blok {plural(hit.length, 'jej', 'ich', 'ich')} nie usuwa.
        </p>
      )}
      <p className="muted small">Blok zajmuje czas w kalendarzu: nie wpadnie tam podpowiedź wolnego terminu. Podopieczni nie widzą, co to za blok.</p>
    </Modal>
  );
}

/* ---------- 35: obłożenie tygodnia ---------- */

function LoadModal({ ws, onClose }: { ws: ISODate; onClose: () => void }) {
  const { db, toast } = useStore();
  const { openModal } = useNav();
  const { profile } = useTrainerProfile();
  const [week, setWeek] = useState(ws);
  const today = todayISO();
  const blocks = useBlockAppts(week, addDays(week, 6));
  const now = new Date();
  const w = weekLoad(db.appointments, blocks, week, profile.workHours, { off: profile.vacation, from: today, nowMin: now.getHours() * 60 + now.getMinutes() });
  const propose = async (date: ISODate, from: number, to: number) => {
    const text = `Mam wolny termin: ${fmtLong(date)}, między ${hhmm(from)} a ${hhmm(to)}. Pasuje Ci któraś godzina?`;
    try {
      await navigator.clipboard.writeText(text);
      toast('Gotowy tekst skopiowany. Wklej go w rozmowie z podopiecznym.');
    } catch {
      toast(text);
    }
  };
  return (
    <Modal title="Obłożenie tygodnia" onClose={onClose} wide>
      <div className="b5-load-nav">
        <button type="button" className="icon-btn" aria-label="Poprzedni tydzień" onClick={() => setWeek(addDays(week, -7))}>
          <Icon name="chevL" size={18} />
        </button>
        <b>{rangeLabel(week, addDays(week, 6))}</b>
        <button type="button" className="icon-btn" aria-label="Następny tydzień" onClick={() => setWeek(addDays(week, 7))}>
          <Icon name="chevR" size={18} />
        </button>
      </div>
      {w.days.length === 0 ? (
        <p className="muted">W tym tygodniu nie ma godzin pracy (urlop albo dni wolne w profilu).</p>
      ) : (
        <>
          <dl className="b5-load-kpi">
            <div>
              <dt>Zajęte</dt>
              <dd>{hoursText(w.busy)}</dd>
            </div>
            <div>
              <dt>Wolne</dt>
              <dd>{hoursText(w.free)}</dd>
            </div>
            <div>
              <dt>Obłożenie</dt>
              <dd>{w.pct}%</dd>
            </div>
          </dl>
          <ul className="b5-load-days">
            {w.days.map((d) => (
              <li key={d.date}>
                <span className="b5-load-day first-cap">{dayLabel(d.date)}</span>
                <span className="b5-load-bar" role="img" aria-label={`Zajęte ${hoursText(d.busy)} z ${hoursText(d.work)}`}>
                  <i style={{ width: `${d.work ? Math.round((d.busy / d.work) * 100) : 0}%` }} />
                </span>
                <span className="b5-load-num">
                  {hoursText(d.busy).replace(' h', '')} z {hoursText(d.work)}
                </span>
              </li>
            ))}
          </ul>
          <h4 className="form-section">Największe wolne okna</h4>
          {w.top.length === 0 ? (
            <p className="muted small">Brak wolnych okien od 3 godzin.</p>
          ) : (
            <ul className="rows">
              {w.top.map((t) => (
                <li key={`${t.date}-${t.slot.from}`} className="row b5-load-win">
                  <span className="grow">
                    <b className="first-cap">
                      {dayLabel(t.date)}, {clock(t.slot.from)}–{clock(t.slot.to)}
                    </b>{' '}
                    <span className="muted small">{hoursText(t.min)}</span>
                  </span>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => void propose(t.date, t.slot.from, t.slot.to)}>
                    Zaproponuj
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => (onClose(), openModal({ kind: 'appt', date: t.date, time: hhmm(t.slot.from) }))}>
                    Umów
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="muted small">Liczone z Twoich godzin pracy (przycisk „Godziny pracy” nad kalendarzem). Przerwy i czas prywatny nie wchodzą do czasu pracy. „Zaproponuj” kopiuje gotowy tekst do wklejenia w rozmowie.</p>
        </>
      )}
    </Modal>
  );
}

/* ---------- 38: święta ---------- */

function HolidayModal({ visits, onClose }: { visits: Appointment[]; onClose: () => void }) {
  const { db, apply, toast } = useStore();
  const { profile, save } = useTrainerProfile();
  const today = todayISO();
  const last = visits.length ? addDays(visits[visits.length - 1].date, 15) : today;
  const blocks = useBlockAppts(today, last);
  const found = useMemo(() => proposeMoves(visits, [...db.appointments, ...blocks], today, profile.workHours, profile.vacation), [visits, db.appointments, blocks, today, profile.workHours, profile.vacation]);
  // para ćwiczy razem: obie osoby dostają ten sam termin
  const props = found.map((p) => {
    const lead = p.appt.groupId ? found.find((x) => x.appt.groupId === p.appt.groupId && x.appt.date === p.appt.date) : undefined;
    return lead && lead !== p ? { ...p, date: lead.date, time: lead.time } : p;
  });
  const [off, setOff] = useState<string[]>([]);
  const picked = props.filter((p) => !off.includes(p.appt.id));
  const send = async () => {
    const at = new Date().toISOString();
    const byClient = new Map<string, typeof picked>();
    for (const p of picked) byClient.set(p.appt.clientId, [...(byClient.get(p.appt.clientId) ?? []), p]);
    const changes = [];
    for (const [cid, list] of byClient) {
      const c = clientById(db, cid);
      if (!c) continue;
      // jedna wiadomość na wizytę: pod każdą podopieczny ma przyciski „Pasuje” / „Nie pasuje”
      const sent = list.map(
        (p): CoachReply => ({
          id: uid(),
          at,
          text: `Wizyta ${dayLabel(p.appt.date)} o ${p.appt.time} wypada w święto (${holidayOn(p.appt.date)?.name}). Proponuję ${dayLabel(p.date)} o ${p.time}. Pasuje?`,
          move: { apptId: p.appt.id, fromDate: p.appt.date, fromTime: p.appt.time, date: p.date, time: p.time },
        }),
      );
      changes.push(put('clients', { ...c, replies: [...(c.replies ?? []), ...sent].slice(-200) }));
      for (const p of list) changes.push(put('appointments', { ...p.appt, note: offerNote(p.appt.note, p) }));
    }
    if (await apply(changes, `Wysłano ${picked.length} ${plural(picked.length, 'propozycję', 'propozycje', 'propozycji')}. Gdy ktoś odpowie „Pasuje”, wizytę przeniesiesz jednym przyciskiem na Pulpicie.`)) onClose();
  };
  const keep = async () => {
    const dates = [...new Set([...(profile.holidayWork ?? []), ...visits.map((v) => v.date)])];
    if (await save({ ...profile, holidayWork: dates })) {
      toast('Zostaje bez zmian. Te dni nie będą już podpowiadane.');
      onClose();
    } else toast('Nie udało się zapisać. Sprawdź połączenie.');
  };
  return (
    <Modal title={`Święta: ${visits.length} ${plural(visits.length, 'wizyta', 'wizyty', 'wizyt')} w dni wolne`} onClose={onClose}>
      <p className="muted small">Proponowane terminy są wolne u Ciebie. Podopieczny dostanie wiadomość z przyciskami „Pasuje” i „Nie pasuje”. Po zgodzie wizytę przeniesiesz jednym przyciskiem na Pulpicie, w „Kto wymaga uwagi”.</p>
      <ul className="rows b5-hol-list">
        {visits.map((v) => {
          const p = props.find((x) => x.appt.id === v.id);
          const on = !!p && !off.includes(v.id);
          return (
            <li key={v.id} className="row">
              <label className="check b5-hol-row">
                <input type="checkbox" checked={on} disabled={!p} onChange={() => setOff(on ? [...off, v.id] : off.filter((x) => x !== v.id))} />
                <span className="grow">
                  <b>{clientById(db, v.clientId)?.name ?? 'Wizyta'}</b>
                  <span className="muted small b5-hol-from">
                    {dayLabel(v.date)} {v.time} · {holidayOn(v.date)?.name}
                  </span>
                  <span className="small">{p ? `na ${dayLabel(p.date)} ${p.time}` : 'brak wolnego terminu w najbliższych 2 tygodniach'}</span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <div className="stack-sm">
        <button type="button" className="btn btn-primary" disabled={!picked.length} onClick={() => void send()}>
          Wyślij {picked.length} {plural(picked.length, 'propozycję', 'propozycje', 'propozycji')}
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => void keep()}>
          Zostaw bez zmian, pracuję w święta
        </button>
      </div>
    </Modal>
  );
}
