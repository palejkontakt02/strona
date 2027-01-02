import { consentWithdrawn, erasureStatus } from '../lib/rodo';
import { ClientActionsSheet, QuickAddSheet, useLongPress } from '../components/QuickAdd';
import { useCan } from '../data/access';
import { StaffHealthCard, StaffNotesCard } from './Staff';
import type { Client as RodoClient } from '../domain';
import { AccountBadge } from '../components/accounts';
import { useAccounts } from '../data/accounts';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Avatar, Dot, Icon, Seg, Tag, type Tone } from '../components/ui';
import type { ClientStatus } from '../domain';
import { lastSessionDate, sessionsOf, plansOf } from '../data/ops';
import { useStore } from '../data/store';
import { needsReview } from '../data/videos';
import { ago, ageOf, fmtDay, fmtWeekday, normalize, yearsText } from '../format';
import { clientAlerts } from '../lib/alerts';
import { skipAlerts } from '../lib/plan';
import { notesFlags, trainerNotesOf } from './client/Health';
import { todayISO } from '../lib/dates';
import { trainerUnread } from '../lib/comms';
import { useNav, type ClientTab } from '../nav';
import { MenuButton } from '../components/MenuButton';
import { ClientHabits, ClientTargets } from './client/Habits';
import { ClientOverview } from './client/Overview';
import { PinnedNoteCard } from './client/PinnedNote';
import { ClientPlans } from './client/Plans';
import { ClientSessions } from './client/Sessions';
import { ClientMonitoring } from './client/Monitoring';
import { ClientMeasurements } from './client/Measurements';
import { ClientPayments } from './client/Payments';
import { ClientProfile } from './client/Profile';
import { OverviewTable } from './OverviewTable';
import { AddLeadSheet, LeadList, clearOpenLeads, peekOpenLeads } from './Leads';
import { openInbox } from './Inbox';
import { PersonSwipe } from '../components/PersonSwipe';
import { plural } from '../format';
import { GroupsView } from './Groups';
import { countNew } from '../lib/leads';
import { ClientLabels, LabelCloud, useLabels } from './Labels';
import { sameLabel } from '../lib/labels';
import { LighterWeekModal } from '../components/LighterWeek';

const MODES = ['Lista', 'Tabela'] as const;
type Mode = (typeof MODES)[number];
const MODE_KEY = 'fitowa-clients-mode';
function readMode(): Mode {
  try {
    return localStorage.getItem(MODE_KEY) === 'Tabela' ? 'Tabela' : 'Lista';
  } catch {
    return 'Lista';
  }
}

export const STATUS_TONE: Record<ClientStatus, Tone> = { aktywny: 'accent', pauza: 'neutral', zakończony: 'muted' };
const STATUS_LABEL: Record<ClientStatus, string> = { aktywny: 'Aktywny', pauza: 'Pauza', zakończony: 'Zakończony' };

export function StatusTag({ status }: { status: ClientStatus }) {
  return <Tag tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Tag>;
}

const WHO = ['Osoby', 'Grupy'] as const;
const WHO_KEY = 'fitowa-clients-who';
const FILTERS = ['Aktywni', 'Z alertem', 'Dziś', 'Wszyscy', 'Zainteresowani'] as const;

export function ClientsView() {
  const { db, cloud, leads } = useStore();
  const accounts = useAccounts(cloud);
  const { go, clientId, openClient, closeClient, clientTab, setClientTab, openModal, startAthlete, startLive, previewAthlete } = useNav();
  const [query, setQuery] = useState('');
  const [who, setWhoState] = useState<(typeof WHO)[number]>(() => (sessionStorage.getItem(WHO_KEY) === 'Grupy' ? 'Grupy' : 'Osoby'));
  const setWho = (w: (typeof WHO)[number]) => {
    setWhoState(w);
    sessionStorage.setItem(WHO_KEY, w);
  };
  const [filterState, setFilter] = useState<(typeof FILTERS)[number]>(() => (peekOpenLeads() ? 'Zainteresowani' : 'Aktywni'));
  useEffect(clearOpenLeads, []);
  // wybrany filtr widoczny w przewijanym pasku (telefon: „Zainteresowani” jest na końcu)
  useEffect(() => {
    const b = document.querySelector<HTMLElement>('.sidebar-row .seg button.active');
    const bar = b?.parentElement;
    if (b && bar && (b.offsetLeft < bar.scrollLeft || b.offsetLeft + b.offsetWidth > bar.scrollLeft + bar.clientWidth)) bar.scrollLeft = b.offsetLeft - 8;
  }, [filterState]);
  const [addLead, setAddLead] = useState(false);
  // zaznaczanie kilku osób (np. „Lżejszy tydzień dla zaznaczonych”); null = zwykła lista
  const [picking, setPicking] = useState<string[] | null>(null);
  // przytrzymanie osoby na liście (albo prawy przycisk myszy): szybkie akcje bez wchodzenia w kartę
  const [quickFor, setQuickFor] = useState<string | null>(null);
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const press = useLongPress((id) => !picking && !can.staff && setQuickFor(id));
  const [lighterFor, setLighterFor] = useState<string[] | null>(null);
  const togglePick = (id: string) => setPicking((cur) => (cur ? (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]) : cur));
  // „Zainteresowani” tylko, gdy lista jest dostępna (trener; w chmurze po założeniu tabeli leads)
  const filters = leads ? FILTERS : FILTERS.filter((f) => f !== 'Zainteresowani');
  const filter = !leads && filterState === 'Zainteresowani' ? 'Aktywni' : filterState;
  const showLeads = filter === 'Zainteresowani' && !!leads;
  // telefon: lista kart albo tabela wszystkich (na komputerze tabela jest w prawym panelu)
  const [mode, setModeState] = useState<Mode>(readMode);
  const setMode = (m: Mode) => {
    setModeState(m);
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {
      /* bez localStorage — tylko w tej karcie */
    }
  };
  const today = todayISO();
  // własna etykieta (208): dotknięte słowo zawęża listę, także osoby na pauzie
  const labels = useLabels();
  const [labelState, setLabel] = useState('');
  const label = labels.find((l) => labelState && sameLabel(l.label, labelState));

  const q = normalize(query.trim());
  const words = q.split(/\s+/).filter(Boolean);
  const digits = query.replace(/\D/g, '');
  const list = db.clients
    .filter((c) =>
      label ? label.ids.includes(c.id) :
      // wpisana fraza szuka we wszystkich statusach (podopieczny na pauzie też się znajdzie)
      filter === 'Aktywni'
        ? !!q || c.status === 'aktywny'
        : filter === 'Z alertem'
          ? c.status === 'aktywny' && clientAlerts(c, sessionsOf(db, c.id), today, [...notesFlags(trainerNotesOf(db.trainer_notes, c.id), c.intake), ...skipAlerts(plansOf(db, c.id), today, sessionsOf(db, c.id))]).length > 0
          : filter === 'Dziś'
            ? db.appointments.some((a) => a.clientId === c.id && a.date === today && a.status !== 'cancel')
            : true,
    )
    // szukanie także po celu, poziomie, urazach, notatkach, kontakcie i miejscu (np. „ACL”, „powrót”, „online”)
    .filter((c) => {
      if (!q) return true;
      const hay = normalize([c.name, c.sport, c.position, c.goal, c.level, c.injuries, c.notes, c.phone, c.email, db.locations.find((l) => l.id === c.locationId)?.name].filter(Boolean).join(' '));
      return words.every((w) => hay.includes(w)) || (digits.length >= 4 && (c.phone ?? '').replace(/\D/g, '').includes(digits));
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  const selected = db.clients.find((c) => c.id === clientId);
  // współpracownik (sekcja 49): tylko jego zakładki, bez akcji trenera (trening na żywo, zaproszenia, nowy podopieczny)
  const can = useCan();
  const tabs = selected ? can.clientTabs(selected.id) : [];
  const tabNow: ClientTab = can.staff && !tabs.includes(clientTab) ? 'Przegląd' : clientTab;

  // Osoby / Grupy: stałe grupy i zajęcia grupowe (views/Groups.tsx); współpracownik widzi tylko osoby
  if (who === 'Grupy' && !can.staff && !selected) return <GroupsView onPeople={() => setWho('Osoby')} />;

  return (
    <div className={`master-detail ${selected ? 'show-detail' : ''}`}>
      <aside className={`sidebar${mode === 'Tabela' ? ' sidebar-table' : ''}`}>
        <h2 className="cl-title">Podopieczni</h2>
        {!can.staff && (
          <div className="cl-mode grp-who">
            <Seg options={WHO} value={selected ? 'Osoby' : who} onChange={(w) => (setWho(w), w === 'Grupy' && closeClient())} label="Podopieczni: osoby albo grupy" />
          </div>
        )}
        <div className="cl-mode">
          <Seg options={MODES} value={mode} onChange={setMode} label="Widok podopiecznych" />
        </div>
        <input className="input" type="search" placeholder={showLeads ? 'Szukaj: imię, cel, telefon…' : 'Szukaj: imię, cel, uraz, miejsce…'} value={query} onChange={(e) => setQuery(e.target.value)} />
        <div className="sidebar-row">
          <Seg options={filters} value={filter} onChange={setFilter} label="Filtr" counts={{ Zainteresowani: countNew(leads) }} />
          {can.staff ? null : showLeads ? (
            <button className="btn btn-primary btn-sm" onClick={() => setAddLead(true)} title="Nowy zainteresowany wpisany ręcznie">
              + Dodaj ręcznie
            </button>
          ) : (
            <>
              <button className={`btn btn-sm ${picking ? 'btn-secondary' : 'btn-ghost'}`} aria-pressed={!!picking} onClick={() => setPicking(picking ? null : [])} title="Zaznacz kilka osób, np. lżejszy tydzień dla wszystkich">
                {picking ? 'Gotowe' : 'Zaznacz'}
              </button>
              <button className="btn btn-primary btn-sm" onClick={() => openModal({ kind: 'client' })}>
                + Nowy
              </button>
            </>
          )}
        </div>
        {!can.staff && !showLeads && !picking && <LabelCloud active={label?.label ?? ''} onPick={setLabel} />}
        {addLead && <AddLeadSheet onClose={() => setAddLead(false)} />}
        {showLeads && leads ? (
          <LeadList leads={leads} query={query} />
        ) : (
        <>
        {list.length > 0 && <p className="ps-count">{list.length} {plural(list.length, 'osoba', 'osoby', 'osób')}</p>}
        <ul className="client-list">
          {list.map((c) => {
            const alerts = c.status === 'aktywny' ? clientAlerts(c, sessionsOf(db, c.id), today, [...notesFlags(trainerNotesOf(db.trainer_notes, c.id), c.intake), ...skipAlerts(plansOf(db, c.id), today, sessionsOf(db, c.id))]) : [];
            const red = alerts.some((a) => a.level === 'red');
            // najbliższa zaplanowana wizyta — tylko do wyświetlenia na karcie
            const next = db.appointments
              .filter((a) => a.clientId === c.id && a.status === 'planned' && a.date >= today)
              .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0];
            return (
              <PersonSwipe key={c.id} name={c.name} off={!!picking || can.staff} onWrite={() => openInbox(go, { clientId: c.id })} onTrain={() => startLive(c.id)} onNote={() => setNoteFor(c.id)} onMore={() => setQuickFor(c.id)}>
                <button className={`client-card ${c.id === clientId && !picking ? 'selected' : ''} ${picking?.includes(c.id) ? 'is-picked' : ''}`} aria-pressed={picking ? picking.includes(c.id) : undefined} {...press.props(c.id)} onClick={() => (press.skipClick() ? undefined : picking ? togglePick(c.id) : openClient(c.id, clientTab))}>
                  {picking && (
                    <span className="cl-pick" aria-hidden="true">
                      {picking.includes(c.id) && <Icon name="check" size={14} />}
                    </span>
                  )}
                  <Avatar name={c.name} />
                  <div className="client-card-body">
                    <div className="client-card-top">
                      <strong>{c.name}</strong>
                      <span className="row-inline">
                        {(() => {
                          const n = db.sessions.filter((x) => x.clientId === c.id && needsReview(x)).length;
                          return n > 0 ? (
                            <Tag tone="accent">
                              <span aria-label="nagrania do obejrzenia"><Icon name="cam" size={13} /> {n}</span>
                            </Tag>
                          ) : null;
                        })()}
                        {trainerUnread(c) > 0 && (
                          <Tag tone="warn">
                            <span aria-label="nowe wiadomości"><Icon name="mail" size={13} /> {trainerUnread(c)}</span>
                          </Tag>
                        )}
                        {(c.weeklyReports ?? []).some((r) => !r.seenAt) && (
                          <Tag tone="accent">
                            <span aria-label="nowy raport tygodniowy"><Icon name="clipboard" size={13} /> {(c.weeklyReports ?? []).filter((r) => !r.seenAt).length}</span>
                          </Tag>
                        )}
                        {alerts.length > 0 ? <Dot tone={red ? 'danger' : 'warn'} /> : <StatusTag status={c.status} />}
                      </span>
                    </div>
                    <div className="muted small ellipsis">{[c.sport, c.goal].filter(Boolean).join(' · ')}</div>
                    <div className="muted small row-inline client-card-meta">
                      <span className="client-last">Ostatni trening: {ago(lastSessionDate(db, c.id))}</span>
                      {next && (
                        <span className={`client-next ${next.date === today ? 'is-today' : ''}`} title="Najbliższa wizyta">
                          <Icon name="cal" size={13} />
                          {next.date === today ? 'dziś' : `${fmtWeekday(next.date)} ${fmtDay(next.date)}`}, {next.time}
                        </span>
                      )}
                      <AccountBadge client={c} state={accounts} />
                    </div>
                  </div>
                  {/* krótki wiersz (wygląd Nowoczesny / Sportowy): po prawej to, co teraz ważne — alert albo najbliższa wizyta */}
                  {(() => {
                    const when = next ? `${next.date === today ? 'dziś' : `${fmtWeekday(next.date)} ${fmtDay(next.date)}`} ${next.time}` : '';
                    const unread = (c.inbox ?? []).filter((n) => !n.read && !n.hidden).length;
                    const short = alerts[0]?.text.split(/[:·(,]|\s\d/)[0].trim().toLowerCase().slice(0, 26);
                    const second = alerts.length && when ? when : unread ? `${unread} ${unread === 1 ? 'wiadomość' : 'wiad.'}` : alerts.length || when ? '' : c.status === 'aktywny' ? (lastSessionDate(db, c.id) ? `trening ${ago(lastSessionDate(db, c.id))}` : 'jeszcze bez treningu') : '';
                    return (
                      <span className="client-right">
                        {alerts.length > 0 ? (
                          <b className={red ? 'cr-red' : 'cr-warn'}>
                            <i aria-hidden="true" /> {short}
                            {alerts.length > 1 ? ` +${alerts.length - 1}` : ''}
                          </b>
                        ) : when ? (
                          <b className={next?.date === today ? 'cr-today' : ''}>{when}</b>
                        ) : (
                          <b className="cr-none">{c.status === 'aktywny' ? 'brak wizyty' : c.status}</b>
                        )}
                        {second && <span>{second}</span>}
                      </span>
                    );
                  })()}
                </button>
              </PersonSwipe>
            );
          })}
          {list.length === 0 && <li className="empty">Brak wyników.</li>}
        </ul>
        </>
        )}
        {picking && !showLeads && (
          <div className="cl-pickbar" role="region" aria-label="Zaznaczeni podopieczni">
            <span className="small">
              Zaznaczono <b>{picking.length}</b>
              {list.length > picking.length && (
                <>
                  {' · '}
                  <button type="button" className="link small" onClick={() => setPicking(list.map((c) => c.id))}>
                    wszystkich z listy
                  </button>
                </>
              )}
            </span>
            <button type="button" className="btn btn-primary btn-sm" disabled={!picking.length} onClick={() => setLighterFor(picking)}>
              <Icon name="minus" size={14} /> Lżejszy tydzień dla zaznaczonych
            </button>
          </div>
        )}
        {/* portal: panel listy ma własną warstwę, więc okno w nim chowało się pod przyklejoną kolumną tabeli (komputer) */}
        {quickFor && db.clients.some((c) => c.id === quickFor) && createPortal(<ClientActionsSheet client={db.clients.find((c) => c.id === quickFor)!} onClose={() => setQuickFor(null)} />, document.body)}
        {noteFor && createPortal(<QuickAddSheet clientId={noteFor} note onClose={() => setNoteFor(null)} />, document.body)}
        {lighterFor && createPortal(<LighterWeekModal clientIds={lighterFor} onClose={() => setLighterFor(null)} />, document.body)}
        {mode === 'Tabela' && !selected && (
          <div className="cl-table-mobile">
            <OverviewTable compact />
          </div>
        )}
      </aside>

      <section className="detail-pane">
        {selected ? (
          <div className="detail">
            <button className="btn btn-ghost btn-sm back" onClick={closeClient}>
              <Icon name="chevL" size={14} /> Wszyscy podopieczni
            </button>
            <header className="detail-header">
              <Avatar name={selected.name} size={64} />
              <div className="grow">
                <h2>{selected.name}</h2>
                {/* telefon: status, cel i dane w jednej linii z wielokropkiem (CSS) */}
                <div className="detail-sub" title={[selected.goal, ageOf(selected.dob) != null && yearsText(ageOf(selected.dob)!), selected.sport, selected.level].filter(Boolean).join(' · ')}>
                <div className="tags">
                  <StatusTag status={selected.status} />
                  {selected.goal && <Tag outline>{selected.goal}</Tag>}
                </div>
                <div className="muted small detail-meta">
                  {[
                    ageOf(selected.dob) != null && yearsText(ageOf(selected.dob)!),
                    selected.height && `${selected.height} cm`,
                    selected.sport && (selected.position ? `${selected.sport} (${selected.position})` : selected.sport),
                    selected.level,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
                </div>
              </div>
              {!can.staff && <div className="detail-actions">
                <button className="btn btn-primary" onClick={() => startLive(selected.id)} title="Prowadź trening 1:1 na żywo, seria po serii">
                  <Icon name="play" size={14} /> Prowadź trening
                </button>
                <button className="btn btn-secondary" onClick={() => startAthlete(selected.id)} title="Tryb podopiecznego: oddajesz telefon podopiecznemu, sam wpisuje serie">
                  Daj podopiecznemu
                </button>
                <button
                  className="btn btn-secondary"
                  title="Trening poza planem na wybrany dzień"
                  onClick={() => openModal({ kind: 'assign', clientId: selected.id })}
                >
                  + Zadaj trening
                </button>
                {previewAthlete && (
                  <button className="btn btn-ghost" onClick={() => previewAthlete(selected.id)} title="Aplikacja podopiecznego tak, jak ją widzi. Tylko podgląd, nic się nie zapisuje">
                    <Icon name="eye" size={14} /> Zobacz jako {selected.name.split(' ')[0]}
                  </button>
                )}
              </div>}
            </header>

            {!can.staff && <ConsentAlerts client={selected} />}
            {!can.staff && <ClientLabels key={`lb-${selected.id}`} client={selected} />}
            {!can.staff && <PinnedNoteCard client={selected} />}

            {/* telefon (wygląd Nowoczesny / Sportowy): jedna główna akcja pod kciukiem, reszta pod „⋯” */}
            {!can.staff && createPortal(
            <div className="client-dock">
              <button className="btn btn-secondary btn-lg client-dock-back" aria-label="Wróć do listy podopiecznych" onClick={closeClient}>
                <Icon name="chevL" size={18} />
              </button>
              <button className="btn btn-primary btn-lg" onClick={() => startLive(selected.id)}>
                <Icon name="play" size={16} /> Prowadź trening
              </button>
              <MenuButton
                label="Więcej akcji"
                title={selected.name}
                className="btn btn-secondary btn-lg client-dock-more"
                items={[
                  { icon: 'user', text: 'Daj podopiecznemu', hint: 'Oddajesz telefon, sam wpisuje serie', run: () => startAthlete(selected.id) },
                  { icon: 'plus', text: 'Zadaj trening', hint: 'Trening poza planem na wybrany dzień', run: () => openModal({ kind: 'assign', clientId: selected.id }) },
                  { icon: 'cal', text: 'Umów wizytę', run: () => openModal({ kind: 'appt', clientId: selected.id }) },
                  ...(previewAthlete ? [{ icon: 'eye', text: `Zobacz jako ${selected.name.split(' ')[0]}`, hint: 'Aplikacja podopiecznego, tylko podgląd', run: () => previewAthlete(selected.id) }] : []),
                  { icon: 'edit', text: 'Zapisz wykonany trening', run: () => openModal({ kind: 'session', clientId: selected.id, date: todayISO() }) },
                ]}
              >
                <span aria-hidden="true">⋯</span>
              </MenuButton>
            </div>,
              document.body,
            )}

            {can.staff ? (
              <div className="tabs-scroll">
                <Seg options={tabs} value={tabNow} onChange={setClientTab} label="Zakładki podopiecznego" />
              </div>
            ) : (
              <ClientTabs value={clientTab} onChange={setClientTab} />
            )}

            <div className="fade" key={`${selected.id}-${tabNow}`}>
              {tabNow === 'Przegląd' && (
                <>
                  <StaffNotesCard client={selected} />
                  <StaffHealthCard client={selected} />
                </>
              )}
              {tabNow === 'Przegląd' && <ClientOverview client={selected} />}
              {tabNow === 'Plan' && <ClientPlans client={selected} />}
              {tabNow === 'Treningi' && <ClientSessions client={selected} />}
              {tabNow === 'Monitoring' && <ClientMonitoring client={selected} />}
              {tabNow === 'Nawyki i żywienie' && (
                <div className="stack">
                  <ClientHabits client={selected} />
                  <ClientTargets client={selected} />
                </div>
              )}
              {tabNow === 'Pomiary i testy' && <ClientMeasurements client={selected} />}
              {tabNow === 'Płatności' && <ClientPayments client={selected} />}
              {tabNow === 'Profil' && !can.staff && <ClientProfile client={selected} />}
            </div>
          </div>
        ) : (
          <div className="cl-overview">
            <OverviewTable />
          </div>
        )}
      </section>
    </div>
  );
}

/** Zakładki karty podopiecznego: 5 pozycji mieści się na telefonie bez przewijania; reszta pod „Więcej”. */
const PROGRESS_TABS = ['Monitoring', 'Pomiary i testy'] as const;
const MORE_TABS: { tab: ClientTab; text: string; icon: string; hint: string }[] = [
  { tab: 'Nawyki i żywienie', text: 'Nawyki i żywienie', icon: 'check', hint: 'Nawyki, cele żywieniowe' },
  { tab: 'Płatności', text: 'Płatności', icon: 'money', hint: 'Pakiety, wpłaty, rozliczenie' },
  { tab: 'Profil', text: 'Dane i konto', icon: 'user', hint: 'Kontakt, zdrowie, ankieta, dostęp do aplikacji' },
];
function ClientTabs({ value, onChange }: { value: ClientTab; onChange: (t: ClientTab) => void }) {
  const inProgress = (PROGRESS_TABS as readonly string[]).includes(value);
  const more = MORE_TABS.find((m) => m.tab === value);
  const tab = (t: ClientTab, text: string, on: boolean) => (
    <button key={text} type="button" role="tab" aria-selected={on} className={on ? 'active' : ''} onClick={() => onChange(t)}>
      {text}
    </button>
  );
  return (
    <>
      <div className="tabs-scroll client-tabs5">
        <div className="seg" role="tablist" aria-label="Zakładki podopiecznego">
          {tab('Przegląd', 'Przegląd', value === 'Przegląd')}
          {tab('Plan', 'Plan', value === 'Plan')}
          {tab('Treningi', 'Treningi', value === 'Treningi')}
          {tab(inProgress ? value : 'Monitoring', 'Postępy', inProgress)}
          <MenuButton
            label="Więcej"
            title="Więcej"
            className={`client-more${more ? ' active' : ''}`}
            items={[
              ...MORE_TABS.map((m) => ({ icon: m.icon, text: m.text, hint: m.hint, run: () => onChange(m.tab) })),
              {
                icon: 'heart',
                text: 'Zdrowie',
                hint: 'Urazy, przeciwwskazania, ankieta',
                run: () => {
                  onChange('Profil');
                  window.setTimeout(() => document.getElementById('client-health')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 150);
                },
              },
            ]}
          >
            {more ? more.text : 'Więcej'} <span aria-hidden="true">▾</span>
          </MenuButton>
        </div>
      </div>
      {inProgress && (
        <div className="client-subtabs">
          <Seg options={PROGRESS_TABS} value={value as (typeof PROGRESS_TABS)[number]} onChange={onChange} label="Postępy" />
        </div>
      )}
    </>
  );
}

/** RODO: wycofane zgody / prośba o usunięcie konta — bursztynowa informacja dla trenera. */
function ConsentAlerts({ client }: { client: RodoClient }) {
  const items: string[] = [];
  if (consentWithdrawn(client, 'health')) items.push('Wycofał(a) zgodę na dane o zdrowiu. Usuń urazy, ankietę i samopoczucie albo zakończ współpracę.');
  if (consentWithdrawn(client, 'media')) items.push('Wycofał(a) zgodę na zdjęcia i nagrania. Usuń zdjęcia sylwetki i nagrania techniki.');
  const er = erasureStatus(client);
  if (er.state !== 'none') items.push('Prośba o usunięcie konta. Usuń podopiecznego w panelu, konto w Supabase (Authentication, Users) i jego pliki w Storage.');
  if (!items.length) return null;
  return (
    <div className="consent-alert" role="status">
      {items.map((t) => (
        <p key={t}>
          <Icon name="alert" size={14} /> {t}
        </p>
      ))}
    </div>
  );
}
