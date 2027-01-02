import { useSheetSync } from './data/sheetSyncEngine';
import { QuickAddSheet } from './components/QuickAdd';
import { TrashPurge } from './components/Trash';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { plural } from './format';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineBadge } from './components/OfflineBadge';
import type { RunStart } from './athlete/start';
import { Icon } from './components/ui';
import { ModalHost } from './modals/ModalHost';
import { useBack } from './lib/backStack';
import { CLIENT_TABS, NavCtx, SECTIONS, sectionLabel, type ClientTab, type ModalState, type NavValue, type Section } from './nav';
import { AthleteApp, loadRun } from './athlete/AthleteApp';
import { LiveSession, PairLive } from './athlete/LiveSession';
import { groupOf } from './data/ops';
import { useStore } from './data/store';
import { useLocalScheduler } from './data/scheduled';
import { put } from './data/db';
import { savePlan } from './data/ops';
import { defaultCharge } from './lib/billing';
import { dueBlock } from './lib/plan';
import { todayISO } from './lib/dates';
import type { Plan } from './domain';
import { deviceId, markNeedsUpdate, wantedMark } from './lib/liveMark';
import { CalendarView } from './views/CalendarView';
import { ClientsView } from './views/ClientsView';
import { Dashboard } from './views/Dashboard';
import { StaffDashboard } from './views/StaffDashboard';
import { LibraryView } from './views/LibraryView';
import { PaymentsView } from './views/PaymentsView';
import { Inbox } from './views/Inbox';
import { trainerUnread } from './lib/comms';
import { tabKind, withTransition } from './lib/vt';
import { useStartName } from './lib/startName';
import { isShowcase } from './lib/showcaseBoot';
import { useTrainerProfile } from './data/trainerProfile';
import { TabPill } from './components/TabPill';
import { SearchSheet } from './views/SearchSheet';
import { ViewAsAthlete } from './athlete/ViewAsAthlete';
import { consumeGo, setIntent } from './lib/shortcuts';
import { staffModalAllowed, useCan } from './data/access';
import { StaffBar } from './views/Staff';

/** Zakładki dolnego paska od lewej do prawej (234). */
const BAR_ORDER: Section[] = ['Pulpit', 'Kalendarz', 'Klienci', 'Wiadomości'];
const ICON: Record<Section, string> = {
  Pulpit: 'dash',
  Kalendarz: 'cal',
  Klienci: 'users',
  Płatności: 'money',
  Ćwiczenia: 'lib',
  Wiadomości: 'chat',
};
/** Kolejność w menu na komputerze (Wiadomości zaraz po Pulpicie). */
const DESKTOP_NAV: Section[] = ['Pulpit', 'Wiadomości', 'Kalendarz', 'Klienci', 'Płatności', 'Ćwiczenia'];

/** Odznaka z liczbą nieprzeczytanych wiadomości. */
function UnreadBadge({ n }: { n: number }) {
  if (!n) return null;
  return (
    <span className="nav-badge" aria-label={`${n} nieprzeczytanych`}>
      {n > 99 ? '99+' : n}
    </span>
  );
}

export function App() {
  const [section, setSection] = useState<Section>('Pulpit');
  const [clientId, setClientId] = useState<string | null>(null);
  const [clientTab, setClientTab] = useState<ClientTab>('Przegląd');
  const [modal, setModal] = useState<ModalState | null>(null);
  const [athlete, setAthlete] = useState<{ id: string; start?: RunStart } | null>(null);
  const [live, setLive] = useState<{ clientId: string; appointmentId?: string; editSessionId?: string; start?: RunStart; pair?: { clientId: string; appointmentId?: string }[] } | null>(null);
  const [bannerOpen, setBannerOpen] = useState(false);
  // jedna wyszukiwarka (lupa w górnym pasku, Ctrl+K / „/”)
  const [searchOpen, setSearchOpen] = useState(false);
  // „+”: wizyta, wpłata, notatka, pomiar, nowy podopieczny (components/QuickAdd.tsx)
  const [quickAdd, setQuickAdd] = useState(false);
  // „Zobacz jako {imię}”: aplikacja podopiecznego tylko do odczytu
  const [viewAs, setViewAs] = useState<string | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
      if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey)) {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // nowy dzień (północ, powrót do aplikacji rano): ekrany liczone od „dziś” odświeżają się same
  const [day, setDay] = useState(todayISO);
  useEffect(() => {
    const tick = () => setDay((d) => (d === todayISO() ? d : todayISO()));
    const t = window.setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  const { db, apply, ask, cloud, fresh } = useStore();
  // współpracownik (asystent / specjalista): okrojone menu i bez zapisów w tle (sekcja 49)
  const can = useCan();
  const staff = can.staff;
  const show = (s: Section) => can.sections.includes(s);
  const addAppt = can.can('calendar', 'edit');
  // arkusze Google podopiecznych: synchronizacja w tle (po połączeniu konta Google w Ustawieniach)
  useSheetSync(cloud && !staff);
  // trening prowadzony na żywo jest tylko w pamięci telefonu trenera — znacznik w danych klienta
  // pokazuje podopiecznemu, że trening trwa (inaczej mógłby zacząć drugi zapis u siebie)
  const dbRef = useRef(db);
  dbRef.current = db;
  const syncing = useRef(false);
  // przygotowany kolejny blok („Duplikuj plan”) włącza się sam w dniu startu — zapis w danych (stary plan nieaktywny)
  const activating = useRef(false);
  // każdy blok próbujemy włączyć raz na uruchomienie aplikacji — odrzucony zapis (cofnięcie) nie zapętla prób
  const autoTried = useRef(new Set<string>());
  useEffect(() => {
    // tylko na świeżych danych z chmury: kopia z urządzenia mogłaby nadpisać nowsze zmiany planu
    if (!fresh || activating.current || staff) return;
    const today = todayISO();
    const due = [...new Set(db.plans.filter((p) => p.autoStart && !p.active && db.clients.find((c) => c.id === p.clientId)?.status !== 'pauza').map((p) => p.clientId))]
      .map((cid) => dueBlock(db.plans.filter((p) => p.clientId === cid && !p.parallel), today))
      .filter((b): b is Plan => !!b && !autoTried.current.has(b.id));
    if (!due.length) return;
    activating.current = true;
    due.forEach((b) => autoTried.current.add(b.id));
    let cur = db;
    const changes = due.flatMap((b) => {
      const ch = savePlan(cur, { ...b, active: true });
      cur = { ...cur, plans: cur.plans.map((p) => (p.clientId === b.clientId && !p.extra && !p.parallel ? (p.id === b.id ? { ...b, active: true } : { ...p, active: false }) : p)) };
      return ch;
    });
    void apply(changes, due.length === 1 ? `Włączono „${due[0].name}”. Blok startuje dziś.` : `Włączono ${due.length} przygotowane bloki. Start dziś.`).finally(() => {
      activating.current = false;
    });
  }, [db, apply, fresh, staff]);
  useEffect(() => {
    const sync = async () => {
      if (staff || !fresh || syncing.current || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
      const now = Date.now();
      const todo = dbRef.current.clients.filter((c) => markNeedsUpdate(c, wantedMark(loadRun(c.id, 'live')), now, deviceId()));
      if (!todo.length) return;
      syncing.current = true;
      try {
        await apply(
          todo.map((c) => {
            const want = wantedMark(loadRun(c.id, 'live'));
            return put('clients', { ...c, liveBy: want ? { ...want, at: new Date(now).toISOString(), dev: deviceId() } : undefined });
          }),
        );
      } finally {
        syncing.current = false;
      }
    };
    void sync();
    const t = setInterval(() => void sync(), 10_000);
    return () => clearInterval(t);
  }, [apply, live, fresh, staff]);
  useStartName(useTrainerProfile().profile.name, !staff && !isShowcase());
  // 222: kropka przy Kalendarzu świeci tylko, gdy dziś czeka jeszcze wizyta
  const visitsLeft = (() => {
    const d = new Date();
    const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    return db.appointments.some((a) => a.status === 'planned' && a.date === todayISO() && a.time >= hm);
  })();
  const unreadAll = staff ? 0 : db.clients.reduce((a, c) => a + trainerUnread(c), 0);

  const sectionRef = useRef(section);
  sectionRef.current = section;
  const go = useCallback((to: Section) => {
    // współpracownik: sekcja spoza jego uprawnień (skrót, link z pulpitu, wyszukiwarka) → Pulpit zamiast pustej strony
    const s = can.sections.includes(to) ? to : 'Pulpit';
    // na telefonie treść wjeżdża z tej strony, w którą jedzie pole na dolnym pasku (234); na komputerze paska nie ma
    const phone = matchMedia('(max-width: 900px)').matches;
    withTransition(
      () => {
        setSection(s);
        if (s !== 'Klienci') setClientId(null);
      },
      phone ? tabKind(BAR_ORDER, sectionRef.current, s) : 'fade',
    );
    window.scrollTo(0, 0);
  }, [can]);

  // systemowy „Wstecz”: karta podopiecznego → lista → Pulpit (okna i trening mają własne wpisy)
  useBack(section !== 'Pulpit', () => go('Pulpit'));
  useBack(!!clientId, () => setClientId(null));
  // na karcie podopiecznego „Wstecz” najpierw wraca z zakładki do Przeglądu, dopiero potem zamyka kartę
  useBack(!!clientId && clientTab !== 'Przegląd', () => setClientTab('Przegląd'));

  const nav = useMemo<NavValue>(
    () => ({
      section,
      go,
      clientId,
      clientTab,
      openClient: (id, tab = 'Przegląd') => {
        withTransition(() => {
          setSection('Klienci');
          setClientId(id);
          setClientTab(CLIENT_TABS.includes(tab) ? tab : 'Przegląd');
        }, 'in');
        window.scrollTo(0, 0);
      },
      setClientTab,
      closeClient: () => withTransition(() => setClientId(null), 'out'),
      // współpracownik: tylko okna z jego obszarów (pozostałe edytory zapisuje wyłącznie trener)
      openModal: (m) => (staffModalAllowed(can, m) ? setModal(m) : undefined),
      closeModal: () => setModal(null),
      previewAthlete: (id) => {
        if (staff) return;
        setModal(null);
        setViewAs(id);
        window.scrollTo(0, 0);
      },
      startAthlete: (id, start) => {
        if (staff) return; // treningi zapisuje tylko trener albo podopieczny
        setModal(null);
        setAthlete({ id, start });
        window.scrollTo(0, 0);
      },
      startLive: (clientId, appointmentId, editSessionId, start) => {
        if (staff) return;
        const go = () => {
          setModal(null);
          setAthlete(null);
          setLive({ clientId, appointmentId, editSessionId, start });
          window.scrollTo(0, 0);
        };
        // wizyta, a podopieczny już zapisał trening tego dnia (sam, z telefonu) — połącz zamiast drugiego zapisu
        const cur = dbRef.current;
        const appt = appointmentId && !editSessionId ? cur.appointments.find((a) => a.id === appointmentId && !a.sessionId) : undefined;
        const own = appt
          ? cur.sessions.filter((s) => s.clientId === clientId && s.date === appt.date && !cur.appointments.some((a) => a.sessionId === s.id)).sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))[0]
          : undefined;
        if (!appt || !own) return go();
        const first = (cur.clients.find((c) => c.id === clientId)?.name ?? '').split(' ')[0];
        void ask(`${first} zapisał(a) już ${appt.date === todayISO() ? 'dziś' : 'tego dnia'} trening „${own.workoutName || 'Trening'}”. Połączyć go z tą wizytą zamiast zapisywać drugi? (Potem ustawisz rozliczenie.)`, { confirm: 'Połącz z wizytą', cancel: 'Nowy trening', danger: false }).then(async (link) => {
          if (!link) return go();
          // trening z trenerem: rozliczenie jak zwykle u tego podopiecznego (pakiet / pojedyncza / klub), nie „brak” z zapisu podopiecznego
          const cl = cur.clients.find((c) => c.id === clientId);
          const charge = own.charge === 'brak' && cl ? defaultCharge(cl, cur.sessions.filter((s) => s.clientId === clientId && s.id !== own.id)) : own.charge;
          const linked = { ...own, solo: false, charge };
          const ok = await apply([put('appointments', { ...appt, status: 'done', sessionId: own.id }), put('sessions', linked)], 'Trening połączony z wizytą. Sprawdź rozliczenie.');
          if (ok) setModal({ kind: 'session', session: linked });
        });
      },
    }),
    [section, go, clientId, clientTab, ask, apply, can, staff],
  );

  // Powiadomienie push → podopieczny i zakładka (adres /app/?c=<id>&t=<zakładka>): przy starcie i z otwartej aplikacji.
  const openClient = nav.openClient;
  const clientsRef = useRef(db.clients);
  clientsRef.current = db.clients;
  useEffect(() => {
    const open = (url: string) => {
      const q = new URL(url, location.origin).searchParams;
      const id = q.get('c');
      if (id && clientsRef.current.some((c) => c.id === id)) openClient(id, (q.get('t') ?? 'Przegląd') as ClientTab);
    };
    if (location.search.includes('c=')) {
      open(location.href);
      history.replaceState(null, '', location.pathname);
    }
    const onMsg = (e: MessageEvent) => {
      const d = e.data as { type?: string; url?: string } | null;
      if (d?.type === 'fitowa-open' && typeof d.url === 'string') open(d.url);
    };
    navigator.serviceWorker?.addEventListener('message', onMsg);
    return () => navigator.serviceWorker?.removeEventListener('message', onMsg);
  }, [openClient]);

  // wersja próbna: otwarty panel wysyła zaplanowane wiadomości (w chmurze robi to baza)
  useLocalScheduler();

  // skrót z ikony aplikacji (manifest, /app/?go=…): Kalendarz dziś / tydzień, Wiadomości, Dodaj wizytę
  useEffect(() => {
    const a = consumeGo();
    if (!a) return;
    if (a === 'wiadomosci') go('Wiadomości');
    else if (a === 'wizyta') {
      if (addAppt) setModal({ kind: 'appt' });
    }
    else {
      setIntent(a === 'plan' ? 'cal-week' : 'cal-day');
      go('Kalendarz');
    }
  }, [go]);

  // trening w parze / grupie: z wizyty z partnerami albo wznowiony z paska „W toku”
  const liveAppt = live?.appointmentId ? db.appointments.find((a) => a.id === live.appointmentId) : undefined;
  const liveGroup = live && liveAppt && !live.editSessionId && !live.start ? groupOf(db.appointments, liveAppt).filter((a) => a.status !== 'cancel' && a.status !== 'noshow' && !a.sessionId) : [];
  const livePair = live?.pair ?? (liveGroup.length > 1 ? [liveAppt!, ...liveGroup.filter((a) => a.id !== liveAppt!.id)].map((a) => ({ clientId: a.clientId, appointmentId: a.id })) : null);
  // skład pary zapamiętany na starcie — po zapisie pierwszej osoby jej wizyta ma już sessionId i nie może wypaść z pary
  useEffect(() => {
    if (live && !live.pair && livePair) setLive((l) => (l && !l.pair ? { ...l, pair: livePair } : l));
  }, [live, livePair]);

  if (live) {
    const pair = livePair;
    if (pair && pair.length > 1)
      return (
        <NavCtx.Provider value={nav}>
          <PairLive people={pair} onExit={() => setLive(null)} />
        </NavCtx.Provider>
      );
    return (
      <NavCtx.Provider value={nav}>
        <LiveSession clientId={live.clientId} appointmentId={live.appointmentId} editSessionId={live.editSessionId} start={live.start} onExit={() => setLive(null)} />
      </NavCtx.Provider>
    );
  }

  // Treningi prowadzone na żywo, które czekają na dokończenie (np. po przejściu do kalendarza).
  const running = db.clients
    .map((c) => ({ c, run: loadRun(c.id, 'live') }))
    .filter((x) => x.run && !x.run.editSessionId);

  if (viewAs && db.clients.some((c) => c.id === viewAs)) {
    return (
      <NavCtx.Provider value={nav}>
        <ViewAsAthlete key={viewAs} clientId={viewAs} onExit={() => setViewAs(null)} />
      </NavCtx.Provider>
    );
  }

  if (athlete) {
    return (
      <NavCtx.Provider value={nav}>
        <AthleteApp key={athlete.id} clientId={athlete.id} start={athlete.start} onExit={() => setAthlete(null)} onTrainer={(st) => nav.startLive(athlete.id, undefined, undefined, st)} />
      </NavCtx.Provider>
    );
  }

  return (
    <NavCtx.Provider value={nav}>
      <nav className="topbar">
        <button className="logo" onClick={() => go('Pulpit')}>
          Fitowa
        </button>
        <div className="nav-links">
          {DESKTOP_NAV.filter((s) => SECTIONS.includes(s) && show(s)).map((s) => (
            <button key={s} className={section === s ? 'active' : ''} aria-current={section === s ? 'page' : undefined} onClick={() => go(s)}>
              {sectionLabel(s)}
              {s === 'Wiadomości' && <UnreadBadge n={unreadAll} />}
            </button>
          ))}
        </div>
        <span className="grow" />
        <OfflineBadge trainer />
        <button className="icon-btn icon-lbl-btn top-search" title="Szukaj (Ctrl+K)" onClick={() => setSearchOpen(true)}>
          <Icon name="search" />
          <span className="icon-lbl show-mobile">Szukaj</span>
          <span className="sr-only hide-mobile">Szukaj</span>
        </button>
        {addAppt && <button className="btn btn-primary btn-sm hide-mobile" aria-haspopup="dialog" title="Wizyta, wpłata, notatka, pomiar, nowy podopieczny" onClick={() => setQuickAdd(true)}>
          <Icon name="plus" size={16} /> Dodaj
        </button>}
        {/* telefon: Wiadomości są w dolnym pasku, tu rzadziej używane — z podpisami */}
        {show('Płatności') && <button className={`icon-btn icon-lbl-btn show-mobile${section === 'Płatności' ? ' active' : ''}`} aria-current={section === 'Płatności' ? 'page' : undefined} onClick={() => go('Płatności')}>
          <Icon name="money" />
          <span className="icon-lbl">Płatności</span>
        </button>}
        {show('Ćwiczenia') && <button className={`icon-btn icon-lbl-btn show-mobile${section === 'Ćwiczenia' ? ' active' : ''}`} aria-current={section === 'Ćwiczenia' ? 'page' : undefined} onClick={() => go('Ćwiczenia')}>
          <Icon name="lib" />
          <span className="icon-lbl">Ćwiczenia</span>
        </button>}
        <button className="icon-btn icon-lbl-btn" title="Dane i ustawienia" onClick={() => setModal({ kind: 'data' })}>
          <Icon name="settings" />
          <span className="icon-lbl show-mobile">Ustawienia</span>
          <span className="sr-only hide-mobile">Dane i ustawienia</span>
        </button>
      </nav>

      <StaffBar />
      {running.length > 0 && !staff && (
        <div className="live-banner">
          {running.length > 1 && (
            <button onClick={() => setBannerOpen(!bannerOpen)} aria-expanded={bannerOpen}>
              <span className="live-dot" />
              <b>W toku: {running.length} {plural(running.length, 'trening', 'treningi', 'treningów')}</b>
              <span className="muted small">{running.map(({ c }) => c.name.split(' ')[0]).join(', ')}</span>
              <span className="grow" />
              <span className="live-go">{bannerOpen ? 'Zwiń' : 'Pokaż'} <Icon name={bannerOpen ? 'chevU' : 'chevD'} size={14} /></span>
            </button>
          )}
          {(running.length === 1 || bannerOpen) &&
            running.map(({ c, run }) => (
              <button
                key={c.id}
                className={running.length > 1 ? 'live-sub' : ''}
                onClick={() => {
                  // trening w parze wraca razem z partnerami, którzy dalej mają trening w toku
                  const others = (run!.pairWith ?? []).filter((id) => loadRun(id, 'live'));
                  setLive(others.length ? { clientId: c.id, pair: [c.id, ...others].map((id) => ({ clientId: id, appointmentId: loadRun(id, 'live')?.appointmentId })) } : { clientId: c.id });
                }}
              >
                <span className="live-dot" />
                <span className="live-label">{run!.pairWith?.length ? 'W parze:' : 'Trening w toku:'}</span>
                <b>{c.name}</b>
                <span className="muted small">
                  {run!.ex.reduce((a, e) => a + e.sets.filter((s) => !s.warmup && s.done).length, 0)}/{run!.ex.reduce((a, e) => a + e.sets.filter((s) => !s.warmup).length, 0)} serii
                </span>
                <span className="grow" />
                <span className="live-go">Wróć</span>
              </button>
            ))}
        </div>
      )}
      <main className="main" key={day}>
        {/* błąd w jednej sekcji nie zasłania menu ani Ustawień (np. kopii zapasowej) */}
        <ErrorBoundary key={section + (clientId ?? '')}>
          {section === 'Pulpit' && (staff ? <StaffDashboard /> : <Dashboard />)}
          {section === 'Kalendarz' && show('Kalendarz') && <CalendarView />}
          {section === 'Klienci' && <ClientsView />}
          {section === 'Płatności' && show('Płatności') && <PaymentsView />}
          {section === 'Ćwiczenia' && show('Ćwiczenia') && <LibraryView />}
          {section === 'Wiadomości' && show('Wiadomości') && <Inbox />}
        </ErrorBoundary>
      </main>

      <nav className="bottombar" aria-label="Menu">
        {SECTIONS.slice(0, 2).filter(show).map((s) => (
          <button key={s} className={section === s ? 'active' : ''} aria-current={section === s ? 'page' : undefined} onClick={() => go(s)}>
            <span className="bb-ic">
              {section === s && <TabPill bar="trener" />}
              <Icon name={ICON[s]} size={20} />
              {s === 'Kalendarz' && visitsLeft && section !== s && <span className="tab-dot is-sky" role="img" aria-label="są jeszcze wizyty na dziś" />}
            </span>
            <span>{sectionLabel(s)}</span>
          </button>
        ))}
        {addAppt && (
          <button className="fab" aria-label="Dodaj" aria-haspopup="dialog" onClick={() => setQuickAdd(true)}>
            <Icon name="plus" size={26} />
          </button>
        )}
        {(['Klienci', 'Wiadomości'] as const).filter(show).map((s) => (
          <button key={s} className={`${section === s ? 'active' : ''} bb-${s === 'Wiadomości' ? 'msg' : 'cl'}`} aria-current={section === s ? 'page' : undefined} onClick={() => go(s)}>
            <span className="bb-ic">
              {section === s && <TabPill bar="trener" />}
              <Icon name={ICON[s]} size={20} />
              {s === 'Wiadomości' && <UnreadBadge n={unreadAll} />}
            </span>
            <span>{sectionLabel(s)}</span>
          </button>
        ))}
      </nav>

      {modal && <ModalHost modal={modal} />}
      {searchOpen && <SearchSheet onClose={() => setSearchOpen(false)} />}
      {quickAdd && <QuickAddSheet clientId={section === 'Klienci' ? (clientId ?? undefined) : undefined} onClose={() => setQuickAdd(false)} canPay={!staff} canAddClient={!staff} />}
      {!staff && <TrashPurge />}
    </NavCtx.Provider>
  );
}
