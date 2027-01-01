import { useMemo, useRef, useState } from 'react';
import { Icon, Modal } from './ui';
import { put } from '../data/db';
import { useStore } from '../data/store';
import { useTrainerProfile } from '../data/trainerProfile';
import type { Client, CoachReply, Payment } from '../domain';
import { fmtLong, plural, pln, uid } from '../format';
import { fmtLifted } from '../lib/athleteWeek';
import { localDay, todayISO } from '../lib/dates';
import { revenueForecast } from '../lib/forecast';
import { backupAge, backupDue, monthClient, monthMessage, monthName, monthSent, prevMonth } from '../lib/monthClient';
import { confirmMessage, confirmNumber, confirmRows, confirmSent } from '../lib/payConfirm';
import { DEFAULT_PARTS, monthOnly, monthReportHtml, nextMonth, nextPlanHint, pickParts, REPORT_PARTS, reportNote, type ReportParts } from '../lib/monthPrint';
import { openPrint } from '../lib/print';
import { useBackup } from './backupState';
import '../styles/b5-trener.css';

/* ---------- 42: potwierdzenie wpłaty (ekran i wiadomość, bez PDF) ---------- */

/** Ekran potwierdzenia wpłaty. Trener może wysłać je w rozmowie; podopieczny tylko ogląda. */
export function PayConfirmModal({ client, payment, trainer, onClose }: { client: Client; payment: Payment; trainer?: boolean; onClose: () => void }) {
  const { apply, toast } = useStore();
  const { profile } = useTrainerProfile();
  const sent = confirmSent(client, payment);
  const text = confirmMessage(client, payment);
  const busy = useRef(false);
  const send = async () => {
    if (busy.current) return; // drugie kliknięcie w trakcie wysyłki
    busy.current = true;
    const r: CoachReply = { id: uid(), at: new Date().toISOString(), text };
    if (await apply([put('clients', { ...client, replies: [...(client.replies ?? []), r].slice(-200) })], `Potwierdzenie wysłane w rozmowie: ${client.name.split(' ')[0]}.`)) onClose();
    busy.current = false;
  };
  return (
    <Modal title={`Potwierdzenie wpłaty nr ${confirmNumber(client.payments, payment)}`} onClose={onClose}>
      <dl className="b5-confirm">
        {confirmRows(client, payment, profile.name ? `trener ${profile.name}` : undefined).map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <p className="muted small">Potwierdza otrzymanie wpłaty. Nie jest fakturą ani paragonem.</p>
      {trainer && (
        <div className="stack-sm">
          <button type="button" className="btn btn-primary" onClick={() => void send()}>
            <Icon name="chat" size={16} /> {sent ? 'Wyślij jeszcze raz w rozmowie' : `Wyślij w rozmowie: ${client.name.split(' ')[0]}`}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(text);
                toast('Treść potwierdzenia skopiowana.');
              } catch {
                toast(text);
              }
            }}
          >
            <Icon name="copy" size={16} /> Kopiuj treść
          </button>
          {sent && <p className="muted small">Potwierdzenie tej wpłaty jest już w rozmowie. Podopieczny widzi je też w zakładce „Trener”, w historii wpłat.</p>}
        </div>
      )}
    </Modal>
  );
}

/* ---------- 43: prognoza przychodu ---------- */

const mShort = (ym: string) => new Date(`${ym}-15T12:00:00`).toLocaleDateString('pl-PL', { month: 'long' });

export function ForecastCard() {
  const { db } = useStore();
  const today = todayISO();
  const f = useMemo(() => revenueForecast(db, today), [db, today]);
  const [open, setOpen] = useState(false);
  const bars = [...f.history, { month: f.month, sum: f.total, forecast: true }] as { month: string; sum: number; partial?: boolean; forecast?: boolean }[];
  const max = Math.max(1, ...bars.map((b) => b.sum));
  const parts: [string, string, number][] = [
    ['Abonamenty', `${f.subs.people} ${plural(f.subs.people, 'osoba', 'osoby', 'osób')}, płatne co miesiąc`, f.subs.sum],
    ['Pakiety do odnowienia', `${f.packages.people} ${plural(f.packages.people, 'osoba kończy', 'osoby kończą', 'osób kończy')} pakiet w tym czasie`, f.packages.sum],
    ['Sesje pojedyncze', `${f.singles.visits ?? 0} ${plural(f.singles.visits ?? 0, 'wizyta', 'wizyty', 'wizyt')} z kalendarza i stałych terminów`, f.singles.sum],
  ];
  return (
    <section className="card b5-forecast" aria-label="Prognoza przychodu">
      <button type="button" className="b5-forecast-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>
          <span className="eyebrow first-cap">Prognoza · {monthName(f.month)} · szacunek</span>
          <strong>{pln(f.total)}</strong>
        </span>
        <Icon name={open ? 'chevU' : 'chevD'} size={18} />
      </button>
      {open && (
        <>
          <div className="b5-forecast-bars" role="img" aria-label={bars.map((b) => `${mShort(b.month)} ${pln(b.sum)}`).join(', ')}>
            {bars.map((b) => (
              <span key={b.month} className={b.forecast ? 'is-forecast' : ''}>
                <b>{pln(b.sum)}</b>
                <i style={{ height: `${Math.max(4, Math.round((b.sum / max) * 72))}px` }} />
                <small>
                  {mShort(b.month)}
                  {b.partial ? ' (dotąd)' : ''}
                </small>
              </span>
            ))}
          </div>
          <p className="eyebrow">Z czego to wynika</p>
          <ul className="rows">
            {parts.map(([t, sub, sum]) => (
              <li key={t} className="row">
                <span className="grow">
                  <b>{t}</b>
                  <span className="muted small b5-block">{sub}</span>
                </span>
                <b className="num">{pln(sum)}</b>
              </li>
            ))}
          </ul>
          <dl className="b5-load-kpi b5-forecast-sure">
            <div>
              <dt>Pewne</dt>
              <dd>{pln(f.sure)}</dd>
            </div>
            <div>
              <dt>Do potwierdzenia</dt>
              <dd>{pln(f.maybe)}</dd>
            </div>
          </dl>
          <p className="muted small">To szacunek, nie obietnica. Zakłada, że kończące się pakiety zostaną odnowione, a umówione wizyty się odbędą. Niczego nie zmienia w rozliczeniach.</p>
        </>
      )}
    </section>
  );
}

/* ---------- 80: kopia zapasowa i raport miesięczny w jednym miejscu ---------- */

/** Nagłówek sekcji „Dane”: kiedy była ostatnia kopia i przypomnienie 1. dnia miesiąca. */
export function BackupStatus({ onBackup }: { onBackup: () => void }) {
  const today = todayISO();
  const { at: last, remind = true, loaded, onlyHere, save } = useBackup();
  const age = backupAge(last, today);
  const due = loaded && backupDue(last, today, remind);
  return (
    <div className={`b5-backup ${due ? 'is-due' : ''}`}>
      <div className="between">
        <b>Kopia zapasowa</b>
        <span className={`small ${due ? 'warn-text' : 'muted'}`}>{!loaded ? '' : age == null ? 'jeszcze nie robiona' : age === 0 ? 'zrobiona dziś' : `${age} ${plural(age, 'dzień', 'dni', 'dni')} temu`}</span>
      </div>
      {last && <p className="muted small first-cap">Ostatnia kopia: {fmtLong(localDay(last))}. W pliku: podopieczni, plany, treningi, wizyty i grupy.</p>}
      {due && <p className="small warn-text">Pora na kopię: zrób ją teraz, zajmie chwilę.</p>}
      <button
        type="button"
        className="btn btn-primary"
        onClick={() => {
          onBackup();
          void save({ at: new Date().toISOString() });
        }}
      >
        <Icon name="download" size={16} /> Pobierz kopię teraz
      </button>
      <label className="check">
        <input
          type="checkbox"
          checked={remind}
          onChange={(e) => void save({ remind: e.target.checked })}
        />
        <span>Przypominaj 1. dnia miesiąca (na Pulpicie)</span>
      </label>
      {onlyHere && <p className="small warn-text">Data kopii zapisała się tylko na tym urządzeniu. Na koncie zapisze się następnym razem, gdy będzie połączenie z bazą.</p>}
    </div>
  );
}

/** Pulpit: przypomnienie o kopii, gdy minął miesiąc. */
export function BackupReminder({ onOpen }: { onOpen: () => void }) {
  const today = todayISO();
  const [hidden, setHidden] = useState(false);
  const b = useBackup();
  if (hidden || !b.loaded || !backupDue(b.at, today, b.remind !== false) || b.skip === today.slice(0, 7)) return null;
  return (
    <div className="b5-hol-banner" role="status">
      <span>
        <b>Pora na kopię zapasową.</b> <span className="muted small">Raz w miesiącu, jeden plik: podopieczni, plany, treningi, wizyty i grupy.</span>
      </span>
      <span className="b5-row-acts">
        <button type="button" className="btn btn-primary btn-sm" onClick={onOpen}>
          Ustawienia
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => {
            setHidden(true);
            void b.save({ skip: today.slice(0, 7) });
          }}
        >
          Nie teraz
        </button>
      </span>
    </div>
  );
}

/** Raport miesięczny dla każdej osoby: przegląd, zdanie od trenera, wysyłka w rozmowie albo wydruk. */
export function MonthReports() {
  const { db, apply, ask } = useStore();
  const { profile } = useTrainerProfile();
  const today = todayISO();
  const [month, setMonth] = useState(() => prevMonth(today));
  const [open, setOpen] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [next, setNext] = useState('');
  const [parts, setParts] = useState<ReportParts>(DEFAULT_PARTS);
  const nextName = monthOnly(nextMonth(month));
  const list = useMemo(() => db.clients.filter((c) => c.status === 'aktywny').map((c) => ({ c, r: monthClient(c, db.sessions, month) })).sort((a, b) => Number(b.r.ready) - Number(a.r.ready) || a.c.name.localeCompare(b.c.name, 'pl')), [db.clients, db.sessions, month]);
  const ready = list.filter((x) => x.r.ready);
  const waiting = ready.filter((x) => !monthSent(x.c, month));
  const busy = useRef(false);
  const send = async (items: typeof list, own: { comment?: string; next?: string } = {}) => {
    if (busy.current) return false; // drugie kliknięcie w trakcie wysyłki
    busy.current = true;
    const at = new Date().toISOString();
    const ok = await apply(
      items.map(({ c, r }) => put('clients', { ...c, replies: [...(c.replies ?? []), { id: uid(), at, text: monthMessage(pickParts(r, parts), reportNote(r, { parts, ...own })) } as CoachReply].slice(-200) })),
      items.length === 1 ? `Raport wysłany w rozmowie: ${items[0].c.name.split(' ')[0]}.` : `Wysłano ${items.length} ${plural(items.length, 'raport', 'raporty', 'raportów')}.`,
    );
    busy.current = false;
    return ok;
  };
  return (
    <div className="b5-month">
      <div className="between">
        <b>Raport miesięczny</b>
        <input className="input b5-month-pick" type="month" value={month} max={today.slice(0, 7)} onChange={(e) => e.target.value && (setMonth(e.target.value), setOpen(null))} aria-label="Miesiąc raportu" />
      </div>
      <p className="muted small">Gotowy 1. dnia miesiąca dla każdej osoby. Przeglądasz, dopisujesz zdanie i wysyłasz w rozmowie. Osoby z mniej niż 2 treningami są pomijane.</p>
      <div className="repeat-chips" role="group" aria-label="Co ma być w raporcie">
        {REPORT_PARTS.map(([k, label]) => (
          <button key={k} type="button" className={`chip-btn ${parts[k] ? 'active' : ''}`} aria-pressed={parts[k]} onClick={() => setParts({ ...parts, [k]: !parts[k] })}>
            {label}
          </button>
        ))}
      </div>
      <ul className="b5-notes-list">
        {list.map(({ c, r }) => {
          const sent = monthSent(c, month);
          const isOpen = open === c.id;
          return (
            <li key={c.id} className={isOpen ? 'is-open' : ''}>
              <button type="button" className="b5-notes-head" disabled={!r.ready} aria-expanded={isOpen} onClick={() => (setOpen(isOpen ? null : c.id), setComment(''), setNext(nextPlanHint(c, db.plans, db.appointments, month)))}>
                <span className="grow">
                  <b>{c.name}</b>
                  <span className="muted small b5-block">{r.ready ? `${r.done}${r.goal ? ` z ${r.goal}` : ''} ${plural(r.done, 'trening', 'treningi', 'treningów')}${r.records.length ? ` · ${r.records.length} ${plural(r.records.length, 'rekord', 'rekordy', 'rekordów')}` : ''}` : 'za mało treningów w miesiącu'}</span>
                </span>
                <span className={`tag ${sent ? 'tag-ok' : r.ready ? 'tag-accent' : 'tag-muted'}`}>{sent ? 'wysłany' : r.ready ? 'gotowy' : 'pominięty'}</span>
              </button>
              {isOpen && (
                <div className="b5-notes-edit">
                  <dl className="b5-load-kpi">
                    <div>
                      <dt>Treningi</dt>
                      <dd>
                        {r.done}
                        {r.goal ? ` z ${r.goal}` : ''}
                      </dd>
                    </div>
                    <div>
                      <dt>Łączny ciężar</dt>
                      <dd>{r.kg > 0 ? fmtLifted(r.kg) : 'brak'}</dd>
                    </div>
                    <div>
                      <dt>Rekordy</dt>
                      <dd>{r.records.length}</dd>
                    </div>
                  </dl>
                  {r.records.length > 0 && <p className="small">{r.records.map((x) => `${x.name} ${x.load} kg × ${x.reps}`).join(' · ')}</p>}
                  {r.measures.length > 0 && <p className="small">{r.measures.map((m) => `${m.label}: ${String(m.from).replace('.', ',')} → ${String(m.to).replace('.', ',')} ${m.unit}`).join(' · ')}</p>}
                  <p className="muted small">
                    {parts.pain || parts.paid ? 'W tym miesiącu' : 'Tylko dla Ciebie'}: {r.painMax != null ? `najwyższy ból ${r.painMax}/10` : 'bez zgłoszeń bólu'} · wpłaty {pln(r.paid)}
                  </p>
                  <textarea className="input" rows={2} maxLength={400} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Zdanie od Ciebie (opcjonalnie)" aria-label={`Komentarz do raportu: ${c.name}`} />
                  <label className="field">
                    <span>Plan na {nextName} (opcjonalnie)</span>
                    <textarea className="input" rows={2} maxLength={400} value={next} onChange={(e) => setNext(e.target.value)} placeholder="np. 3 treningi w tygodniu, test sprawnościowy" />
                  </label>
                  <div className="b5-notes-acts">
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => openPrint(`Raport miesięczny · ${c.name} · ${monthName(month)}`, monthReportHtml(r, { parts, comment, next, trainer: profile.name?.split(' ')[0] }))}>
                      <Icon name="print" size={14} /> Drukuj / PDF
                    </button>
                    <button type="button" className="btn btn-primary btn-sm" onClick={async () => (await send([{ c, r }], { comment, next })) && setOpen(null)}>
                      {sent ? 'Wyślij ponownie' : 'Wyślij w rozmowie'}
                    </button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {waiting.length > 1 && (
        <button type="button" className="btn btn-secondary" onClick={async () => (await ask(`Wysłać raport za ${monthName(month)} do ${waiting.length} ${plural(waiting.length, 'osoby', 'osób', 'osób')}? Pójdzie bez komentarza, tylko z liczbami.`, { confirm: 'Wyślij wszystkim', danger: false })) && void send(waiting)}>
          Wyślij wszystkim gotowym ({waiting.length})
        </button>
      )}
      {ready.length === 0 && <p className="muted small">W miesiącu {monthName(month)} nikt nie ma jeszcze 2 treningów.</p>}
    </div>
  );
}
