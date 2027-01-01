/**
 * Model danych panelu trenera (wg specyfikacji „Panel trenera”, p. 3).
 * W odróżnieniu od prototypu: liczby są typowane, a odwołania do jednostek planu
 * używają stabilnych id zamiast indeksów „tydzień|jednostka”.
 * Daty: ISO „RRRR-MM-DD”, miesiące „RRRR-MM”, godziny „HH:MM”.
 */

export type ISODate = string;
export type YearMonth = string;

export type ClientStatus = 'aktywny' | 'pauza' | 'zakończony';
/** `klub` — klient płaci klubowi fitness, a klub wypłaca trenerowi stawkę za każdy trening. */
export type Billing = 'pakiet' | 'pojedyncza' | 'abonament' | 'klub' | 'brak';
export type DominantSide = 'prawa' | 'lewa' | '';

export interface Wellness {
  sleep?: number;
  energy?: number;
  muscle?: number;
  stress?: number;
  mood?: number;
}

export interface Checkin extends Wellness {
  date: ISODate;
}

/** „inna” — dowolna pozycja z własną nazwą (np. plan dietetyczny, konsultacja online). */
export type PaymentType = 'pakiet' | 'abonament' | 'pojedyncza' | 'inna';

export interface Payment {
  id: string;
  type: PaymentType;
  amount: number;
  date: ISODate;
  dueDate?: ISODate;
  status: 'due' | 'paid';
  paidDate?: ISODate;
  /** Liczba sesji w pakiecie (tylko `pakiet`). */
  sessions?: number;
  /** Miesiąc abonamentu (tylko `abonament`). */
  month?: YearMonth;
  desc?: string;
  /** Forma wpłaty (raport miesięczny, eksport dla księgowej). */
  method?: PayMethod;
  /** Nr paragonu / faktury (opcjonalnie). */
  doc?: string;
  /** Kiedy trener ostatnio przypomniał o tej płatności. */
  remindedAt?: ISODate;
  /** Karnet (tylko `pakiet`): data ważności. Tylko informacja, po terminie nic samo nie znika z pakietu (lib/karnet.ts). */
  validTo?: ISODate;
}

export type PayMethod = 'gotówka' | 'przelew' | 'blik' | 'karta' | 'inna';

export interface Measurement {
  id: string;
  date: ISODate;
  weight?: number;
  waist?: number;
  hips?: number;
  chest?: number;
  arm?: number;
  thigh?: number;
  bf?: number;
  note?: string;
  /** Pomiar wpisany przez podopiecznego; trener może go ukryć. */
  by?: 'client';
  hidden?: boolean;
}

export interface TestResult {
  id: string;
  date: ISODate;
  name: string;
  value?: number | string;
  unit?: string;
  left?: number;
  right?: number;
  lsi?: number;
  involved?: 'L' | 'P';
  note?: string;
}

export interface Injury {
  id: string;
  name: string;
  date: ISODate;
  side?: string;
  /** „przewlekły” — stan stabilny na stałe (np. zwyrodnienie), bez ciągłego alertu. */
  status: 'aktywny' | 'w rehabilitacji' | 'przewlekły' | 'wyleczony';
  returnDate?: ISODate;
  note?: string;
}

/** Dane biegowe do stref: tętno maks. i czas na 5 km (np. „25:00”). */
export interface RunProfile {
  hrMax?: number;
  t5k?: string;
  /** Tętno progowe (LTHR) z testu, np. 30 min biegu — ostatnie 20 min średnio. Strefy liczone od niego (Friel). */
  lthr?: number;
}

/** Cotygodniowy raport podopiecznego (wysyła on sam, np. w niedzielę). */
export interface WeeklyReport {
  id: string;
  /** Poniedziałek tygodnia, którego dotyczy raport. */
  week: ISODate;
  /** Kiedy wysłany (ISO). */
  at: string;
  weight?: number;
  /** 1–5: sen, stres (5 = spokój), energia, trzymanie planu / diety. */
  sleep?: number;
  stress?: number;
  energy?: number;
  adherence?: number;
  /** Średnio kroków dziennie. */
  steps?: number;
  comment?: string;
  /** Odpowiedzi na własne pytania trenera (pytanie zapisane razem z odpowiedzią). */
  answers?: { q: string; a: string }[];
  /** Zdjęcia sylwetki dołączone do raportu — id z `progressPhotos`. */
  photoIds?: string[];
  /** Trener: przeczytany / odpowiedź. */
  seenAt?: string;
  coachNote?: string;
}

/** Zdjęcie sylwetki (plik w magazynie: „sb:…” albo „idb:…”). */
export interface ProgressPhoto {
  id: string;
  date: ISODate;
  ref: string;
  pose: 'przód' | 'bok' | 'tył' | 'inne';
  at: string;
  hidden?: boolean;
}

/** Dzienny zapis makro i kroków (podopieczny). */
export interface DayLog {
  date: ISODate;
  protein?: number;
  kcal?: number;
  steps?: number;
  /** Woda w litrach. */
  water?: number;
  /** Tłuszcze (g) — wpis z aplikacji do liczenia kalorii (np. Fitatu). */
  fat?: number;
  /** Węglowodany (g). */
  carbs?: number;
  /** Zrzut ekranu z aplikacji do liczenia kalorii: odnośnik do pliku („sb:…” / „idb:…”, jak zdjęcia sylwetki). */
  shot?: string;
}

/** Cele dzienne ustawione przez trenera. */
export interface DayTargets {
  protein?: number;
  kcal?: number;
  steps?: number;
  water?: number;
  /** Tłuszcze (g). */
  fat?: number;
  /** Węglowodany (g). */
  carbs?: number;
}

/** Miejsce bólu zaznaczone na sylwetce (przy treningu). */
export interface PainSpot {
  /** Obszar ciała z listy w lib/painMap (np. „kolano”, „odcinek lędźwiowy”). */
  area: string;
  side?: 'L' | 'P';
  /** 0–10 */
  level: number;
}

/** Trener prowadzi teraz trening tego podopiecznego na swoim telefonie (żeby podopieczny nie zaczął drugiego zapisu). */
export interface LiveMark {
  at: string;
  name: string;
  workoutId?: string;
  /** Urządzenie trenera, które ustawiło znacznik (inne urządzenie go nie kasuje). */
  dev?: string;
}

/** Materiał od trenera dla podopiecznego: plik (PDF, zdjęcie) albo odnośnik. */
export interface Material {
  id: string;
  title: string;
  kind: 'file' | 'link';
  /** Plik w magazynie (`sb:…` / `idb:…`). */
  ref?: string;
  url?: string;
  type?: string;
  size?: number;
  note?: string;
  /** Kiedy dodany (ISO). */
  at: string;
}

export interface Client {
  /** Materiały od trenera (zalecenia, dieta, PDF, odnośniki) — pole trenera, podopieczny tylko czyta. */
  materials?: Material[];
  /** Znacznik treningu na żywo prowadzonego przez trenera (pole trenera). */
  liveBy?: LiveMark;
  /** Podopieczny trenuje teraz u siebie (pole podopiecznego, zapis przez funkcję set_athlete_live). */
  athleteLive?: LiveMark;
  id: string;
  /** Bieganie: strefy tętna i tempa liczone z tych danych. */
  run?: RunProfile;
  /** Domyślne miejsce treningów (studio, klub…). */
  locationId?: string;
  name: string;
  phone?: string;
  email?: string;
  goal?: string;
  level?: string;
  status: ClientStatus;
  dob?: ISODate;
  height?: number;
  sport?: string;
  position?: string;
  dominant?: DominantSide;
  experience?: string;
  daysPerWeek?: number;
  targetDate?: ISODate;
  billing?: Billing;
  singleRate?: number;
  /** Stawka za sesję w parze / grupie (zł) — domyślna kwota, gdy trening jest z partnerem. */
  pairRate?: number;
  subRate?: number;
  pkgSize?: number;
  pkgPrice?: number;
  startDate?: ISODate;
  injuries?: string;
  notes?: string;
  createdAt?: string;
  payments: Payment[];
  measurements: Measurement[];
  tests: TestResult[];
  injuryLog: Injury[];
  checkins: Checkin[];
  /** Zadania dzienne ustawione przez trenera (np. „10 000 kroków”, „mobilność bioder”). */
  habits?: Habit[];
  /** Odhaczone zadania dzień po dniu (zapisuje podopieczny). */
  habitLog?: HabitDay[];
  /** Notatki od podopiecznego do trenera (wysyłane też e-mailem). */
  inbox?: ClientNote[];
  /** Ankieta podopiecznego (zdrowie, styl życia, odżywianie, sport, cele) — wypełnia on sam. */
  intake?: import('./lib/intake').Intake;
  /** Pomiary wpisane przez podopiecznego (zapis przez funkcję w bazie). */
  selfMeasurements?: Measurement[];
  /** Wizyty (nieobecność / późne odwołanie) pobrane z pakietu — id wizyt. */
  noShowCharges?: string[];
  /** Odpowiedzi trenera (wątek z wiadomościami podopiecznego). */
  replies?: CoachReply[];
  /** Znacznik ostatniej automatycznej wiadomości (ustawia baza, sekcja 25) — chroni ją przed zapisem z nieaktualnej kopii. */
  autoMsgRev?: string;
  /** Jak autoMsgRev, dla wiadomości zaplanowanych (sekcja 72). */
  schedRev?: string;
  /** „O czym pogadamy?”: wspólne tematy na następny trening (zapis: lib/chatOps.ts). Prywatne trenera są w trainer_notes. */
  talk?: TalkItem[];
  /** „Mój plan na gorszy dzień” (ustawia podopieczny). */
  badDay?: BadDayPlan;
  /** Raporty tygodniowe (zapisuje podopieczny przez funkcję w bazie). */
  weeklyReports?: WeeklyReport[];
  /** Zdjęcia sylwetki w czasie (zapisuje podopieczny przez funkcję w bazie). */
  progressPhotos?: ProgressPhoto[];
  /** Makro i kroki dzień po dniu (zapisuje podopieczny przez funkcję w bazie). */
  dayLog?: DayLog[];
  /** Cele dzienne: białko, kcal, kroki, woda (ustawia trener). */
  targets?: DayTargets;
  /** Trener wymaga raportu tygodniowego (pt–pn karta u podopiecznego). Brak — tylko gdy są już raporty. */
  weeklyReport?: boolean;
  /** Własne pytania trenera w raporcie tygodniowym (najwyżej 10). */
  reportQuestions?: string[];
  /** Monitoring w aplikacji podopiecznego (włącza trener): podstawowy albo podstawowy i zaawansowany. Brak — nie widzi. */
  monitoring?: 'basic' | 'all';
  /** Ankieta samopoczucia codziennie (rehabilitacja, 4+ treningi w tygodniu). Brak — tylko w dni treningowe i przed treningiem. */
  checkinDaily?: boolean;
  /** RODO: zgody podopiecznego (dane o zdrowiu, zdjęcia/nagrania) i prośba o usunięcie konta — zapisuje tylko on sam (lib/rodo.ts). */
  consents?: ConsentEntry[];
  /** Trener: kiedy wysłał zaproszenie do aplikacji (ISO; lib/onboarding.ts). */
  invitedAt?: string;
  /** Trener ukrył checklistę „Pierwsze kroki” w Przeglądzie. */
  onboardingHidden?: boolean;
  /** Trener: klucze elementów kolejki „Do przejrzenia” oznaczonych jako przejrzane (lib/reviewQueue.ts; zwykły zapis trenera). */
  reviewed?: string[];
  /** Zgłoszone nieobecności (urlop, choroba…) — zapisuje podopieczny (save_client_entry, sekcja 26; lib/absence.ts). */
  absences?: Absence[];
  /** Prywatne notatki podopiecznego do ćwiczeń („siedzisko na 4”) — klucz `id` = znormalizowana nazwa ćwiczenia (sekcja 26). */
  exNotes?: ExNote[];
  /** Powrót po przerwie (ustawia trener): od ilu dni bez treningu i o ile % lżej pierwszy trening (lib/comeback.ts). */
  comeback?: ComebackRule;
  /**
   * Podpowiedź trenera dla fazy cyklu, np. „w fazie lutealnej −10% ciężaru” (lib/cycle.ts). Tylko sugestia w odtwarzaczu,
   * gdy podopieczna sama śledzi cykl; plan się nie zmienia. Dane o cyklu są osobno (tabela client_cycle, sekcja 50).
   */
  cycleRule?: import('./lib/cycle').CycleRule;
  /** Skąd przyszedł (polecenie, strona, Instagram…) — opcjonalne, statystyki „Liczby” w Płatnościach (lib/bizStats.ts). */
  source?: ClientSource;
  /** Kiedy trener zakończył współpracę (status „zakończony”) — lib/bizStats.ts. */
  endedAt?: ISODate;
  /**
   * @deprecated Powód zakończenia trzymamy w prywatnych notatkach trenera (TrainerNotes.endReason) —
   * dane klienta może odczytać podopieczny. Pole zostaje tylko do odczytu starszych zapisów (sekcja 44).
   */
  endReason?: string;
  /** Kiedy trener wysłał prośbę o opinię w Google (ISO) — lib/reviewAsk.ts; drugi raz karta nie proponuje tej osoby. */
  reviewAskedAt?: string;
  /** Prędkość sztangi z kamery (VBT beta): przy jakim spadku prędkości (%) od pierwszego powtórzenia podpowiadać koniec serii. Brak — 25%. */
  vbtDrop?: number;
  /** Arkusz Fitowa podopiecznego w Arkuszach Google (synchronizowany automatycznie): id pliku i zakładki planów. */
  sheet?: { id: string; tabs: Record<string, string>; ids?: Record<string, number> };
  /** Plan powrotu po kontuzji etapami (ustawia trener, podopieczny widzi etapy i kryteria) — lib/returnToPlay.ts. */
  returnPlan?: import('./lib/returnToPlay').ReturnPlan;
  /** Stałe terminy bez daty końca (ustawia trener): wizyty dopisują się same — lib/standing.ts. */
  standing?: import('./lib/standing').StandingSlot[];
  /** Na ile tygodni naprzód dopisywać wizyty stałych terminów (4, 6 albo 8; brak = 6). */
  standingWeeks?: number;
  /** Karnet: licznik wejść i data ważności na ekranie Dziś podopiecznego (brak = pokazuj) — lib/karnet.ts. */
  pkgShow?: boolean;
  /** Karnet: przypomnienie 7 dni przed końcem ważności, trenerowi i podopiecznemu (brak = przypominaj). */
  pkgRemind?: boolean;
  /** „Zdanie na niedzielę”: jedno zdanie trenera do podsumowania tygodnia podopiecznego (week = poniedziałek) — lib/athleteWeek.ts. */
  weekNotes?: { week: ISODate; text: string; at: string }[];
  /** Sen i proste cele żywieniowe dzień po dniu (zapisuje podopieczny, funkcja save_day_extra, sekcja 61) — lib/dayExtra.ts. */
  dayExtra?: import('./lib/dayExtra').DayExtra[];
  /** Krótkie wybory podopiecznego: nowy start rekordów, ukryta waga, krok powrotu po chorobie (save_athlete_pref, sekcja 74) — lib/athletePrefs.ts. */
  prefs?: import('./lib/athletePrefs').AthletePref[];
  /** Proste cele żywieniowe do odhaczenia zamiast liczenia (włącza trener dla wybranej osoby) — lib/dayExtra.ts. */
  simpleFood?: import('./lib/dayExtra').SimpleFood;
  /** Cel snu w minutach (ustawia trener; brak = 7 h 30 min) — lib/dayExtra.ts. */
  sleepGoalMin?: number;
  /** Informacja przypięta przez trenera na górze rozmowy — lib/pin.ts. */
  pin?: import('./lib/pin').ChatPin;
  /** Kto polecił tę osobę (id podopiecznego) — lib/referral.ts. */
  referredBy?: string;
  /** Cele z datą, paskiem i prognozą (ustawia trener, podopieczny widzi w Postępach) — lib/goals.ts. */
  goals?: import('./lib/goals').DatedGoal[];
  /** Miesięczne raporty postępów od trenera (podopieczny czyta w Postępach) — lib/monthReport.ts. */
  monthReports?: import('./lib/monthReport').MonthReport[];
  /** Próba maksa włączona przez trenera dla jednego ćwiczenia (brak = podopieczny jej nie widzi) — lib/maxTry.ts. */
  maxTry?: import('./lib/maxTry').MaxTryGrant;
  /** Zastój w ćwiczeniu: decyzje trenera (zmiana w planie albo „nie teraz”) — lib/plateau.ts. */
  plateau?: import('./lib/plateau').PlateauDecision[];
  /** Cel serii na partię w tygodniu, ustawiony przez trenera (lib/muscleTargets.ts). */
  muscleTargets?: import('./lib/muscleTargets').MuscleTargets;
  /** „Bez trudnych słów”: trener włącza prosty opis treningu (lib/simpleWords.ts). */
  simpleWords?: { on: boolean; since?: ISODate };
  /** Drobne ustawienia, które podopieczny zmienia sam (funkcja save_client_ui, sekcja 71): widziana karta zmian planu, pełny zapis. */
  uiPrefs?: import('./lib/uiPrefs').UiPref[];
  /** Przerwa z datą powrotu (status „pauza”), bez powodu: podopieczny czyta tę kartę — lib/pause.ts. */
  pause?: import('./lib/pause').ClientPause;
  /** Prosty ekran włączony albo wyłączony przez trenera — lib/simpleScreen.ts. */
  simpleScreen?: import('./lib/simpleScreen').SimpleChoice;
}

export type ClientSource = 'polecenie' | 'strona' | 'instagram' | 'google' | 'inne';

export type AbsenceReason = 'urlop' | 'choroba' | 'kontuzja' | 'inne';
/** Nieobecność podopiecznego: od–do (włącznie). `to` < `from` = odwołana („Wracam wcześniej” w dniu startu). */
export interface Absence {
  id: string;
  from: ISODate;
  to: ISODate;
  reason: AbsenceReason;
  note?: string;
  /** Kiedy zgłoszona (ISO). */
  at: string;
}

/** Notatka podopiecznego do ćwiczenia (wraca przy każdym treningu z tym ćwiczeniem). */
export interface ExNote {
  /** Znormalizowana nazwa ćwiczenia (`exNoteKey` w lib/exNotes.ts, najwyżej 64 znaki). */
  id: string;
  /** Nazwa ćwiczenia, jak ją widział podopieczny. */
  name: string;
  text: string;
  at: string;
}

/** Powrót po przerwie: `days` — od ilu dni bez treningu, `pct` — o ile % lżejsze podpowiedzi ciężaru; `off` — wyłączone. */
export interface ComebackRule {
  days: number;
  pct: number;
  off?: boolean;
}

/**
 * Zgoda RODO: `health` — dane o zdrowiu (art. 9), `media` — zdjęcia sylwetki i nagrania techniki,
 * `publish` — publikacja wyników przez trenera (grafika z rekordem na Instagram); `erasure` — prośba o usunięcie konta.
 */
export type ConsentKind = 'health' | 'media' | 'publish';
export interface ConsentEntry {
  id: ConsentKind | 'erasure';
  /** Udzielona (prośba wysłana) / wycofana. */
  on: boolean;
  /** Ostatnia zmiana (ISO; w chmurze ustawia baza). */
  at: string;
  /** Kiedy ostatnio udzielona / wycofana. */
  givenAt?: string;
  withdrawnAt?: string;
  /** Wersja klauzuli informacyjnej, którą podopieczny widział. */
  v?: number;
  /** Historia zmian (najwyżej 20 ostatnich). */
  log?: { on: boolean; at: string }[];
}

/** Kiedy zadanie obowiązuje: codziennie, w wybrane dni tygodnia (1 = pn … 7 = nd) albo dni miesiąca (1–31). */
export type HabitSchedule = { kind: 'daily' } | { kind: 'week'; days: number[] } | { kind: 'month'; days: number[] };

export interface Habit {
  id: string;
  title: string;
  schedule: HabitSchedule;
  /** Od kiedy obowiązuje (wcześniejsze dni nie liczą się do statystyk). */
  since?: ISODate;
  archived?: boolean;
  /** Od kiedy usunięte — wcześniejsze dni dalej liczą się w statystykach. */
  archivedAt?: ISODate;
}

export interface HabitDay {
  date: ISODate;
  /** Id odhaczonych zadań. */
  done: string[];
}

/** Temat do omówienia na najbliższym treningu. */
export interface TalkItem {
  id: string;
  text: string;
  by: 'client' | 'trainer';
  at: string;
  /** Omówione (odhacza trener). */
  doneAt?: string;
}

/** „Jeśli do {time} nie zacznę treningu, to zrobię {action} i na tym koniec.” */
export interface BadDayPlan {
  time: string;
  action: string;
  kind: 'two' | 'walk' | 'warmup' | 'own';
  at: string;
}

/** „Obiecane”: zadanie trenera z rozmowy. Prywatne (trainer_notes). */
export interface PromiseTask {
  id: string;
  text: string;
  due: ISODate;
  /** Wiadomość, z której powstało, i jej fragment. */
  msgId?: string;
  quote?: string;
  at: string;
  doneAt?: string;
}

export interface ClientNote {
  id: string;
  /** Data i godzina (ISO). */
  at: string;
  text: string;
  /** Trener przeczytał. */
  read?: boolean;
  /** Dotyczy treningu (np. notatka z podsumowania). */
  sessionId?: string;
  /** Reakcja trenera jednym dotknięciem (👍 💪 🔥). */
  react?: string;
  /** Trener usunął z rozmowy (ukryte u obu stron). */
  hidden?: boolean;
  /** Przypięta do treningu / ćwiczenia (komentarz z odtwarzacza albo historii). */
  ref?: MsgRef;
  /** Zdjęcie, wideo albo wiadomość głosowa (pliki w magazynie podopiecznego). */
  media?: MsgMedia[];
  /** Tekst wstawiony automatycznie (np. „Wiadomość głosowa”) — w dymku nie jest pokazywany. */
  textAuto?: boolean;
  /** Podopieczny oznaczył jako pilne (ból, odwołanie dziś) — lib/urgent.ts, limit 3 na tydzień. */
  urgent?: boolean;
  /** Poprawiona w ciągu 15 minut: kiedy i wcześniejsze treści (ustawia baza, sekcja 72) — lib/chatOps.ts. */
  editedAt?: string;
  prev?: MsgPrev[];
}

/** Wcześniejsza treść poprawionej wiadomości. */
export interface MsgPrev {
  text: string;
  at?: string;
}

/** Odpowiedź trenera na wiadomości podopiecznego (widoczna u podopiecznego). */
export interface CoachReply {
  id: string;
  at: string;
  text: string;
  ref?: MsgRef;
  media?: MsgMedia[];
  textAuto?: boolean;
  /** Odpowiedź na konkretną wiadomość (np. z nagraniem techniki — znaczniki czasu przewijają to wideo). */
  replyTo?: string;  /** Wiadomość automatyczna (reguła z „Automatyczne wiadomości”, lib/autoMessages.ts) — oznaczenie widzi tylko trener. */
  auto?: import('./lib/autoMessages').AutoKind;
  /** Ogłoszenie do stałej grupy (lib/groups.ts): podopieczny widzi nazwę grupy, a odpowiada prywatnie do trenera. */
  group?: { id: string; name: string; ann: string };
  /** Propozycja przełożenia wizyty (lib/moveAnswer.ts): podopieczny ma pod nią „Pasuje” / „Nie pasuje”. */
  move?: { apptId: string; fromDate: ISODate; fromTime: string; date: ISODate; time: string };
  /** Godzina zapisu w bazie (od niej liczy się 15 minut na poprawkę). */
  sat?: string;
  editedAt?: string;
  prev?: MsgPrev[];
  /** Wysłana przez serwer o zaplanowanej godzinie (sekcja 72). */
  sched?: boolean;
  /** Dwa nagrania tego samego ćwiczenia obok siebie (lib/videoPair.ts). */
  compare?: import('./lib/videoPair').VideoPair;
}

/** Kontekst wiadomości: trening (sesja) i ewentualnie ćwiczenie. */
export interface MsgRef {
  sessionId?: string;
  /** Indeks ćwiczenia w treningu. */
  exIndex?: number;
  /** Nazwa ćwiczenia (zostaje, nawet gdy trening zostanie zmieniony). */
  exName?: string;
  /** Nazwa treningu, np. „Trening 1”. */
  workout?: string;
  date?: ISODate;
}

export interface MsgMedia {
  /** `file`: plik PDF od trenera (np. wydruk planu). */
  kind: 'image' | 'video' | 'audio' | 'file';
  /** „sb:<ścieżka>” (Supabase Storage) albo „idb:<id>” (ta przeglądarka). */
  ref: string;
  mime?: string;
  /** Sekundy (wideo, głos). */
  dur?: number;
  /** Nazwa pliku (`file`). */
  name?: string;
}

/* ---------- Plany ---------- */

export const SET_TYPES = ['Rozgrzewka', 'Top set', 'Robocze', 'Back-off', 'Drop set', 'AMRAP', 'Schłodzenie', 'Przerwa'] as const;
export type SetType = (typeof SET_TYPES)[number];

/**
 * Jeden wiersz planu. `sets` domyślnie 1 (każda seria osobno); po scaleniu
 * (`mergeGroups`) może oznaczać liczbę identycznych serii.
 * `reps`, `load`, `rpe` to teksty z formularza: load może być „100”, „75%”, „-10%” lub pusty.
 */
export interface SetGroup {
  type: SetType;
  sets?: string;
  reps: string;
  load: string;
  rpe: string;
  rest?: string;
  /** Cardio / bieg: cel intensywności — strefa („Z2”, „OWB1”, „BC3”) albo tempo („5:30”, „5:20–5:40”). */
  pace?: string;
}

export interface PlanExercise {
  id: string;
  name: string;
  /** Połączone z poprzednim ćwiczeniem w blok (superseria / obwód): A1, A2, A3 i dopiero przerwa. */
  linked?: boolean;
  rest?: string;
  /** Uwagi, w tym tempo, np. „3-1-X-0”. */
  notes?: string;
  /** Ćwiczenie jednostronne: powtórzenia liczone na każdą stronę (rękę/nogę). */
  perSide?: boolean;
  /** Hantle / kettle: ciężar wpisywany za 1 hantel („one”) albo suma obu („sum”). Brak — domyślnie z nazwy (hantle → 1 hantel). */
  loadPer?: 'one' | 'sum';
  /** Ćwiczenie na czas (deska, wall sit, zwis): w seriach zamiast powtórzeń czas (s, m:ss, „2 min”). */
  timed?: boolean;
  /** Cardio: w seriach „powt.” = czas (min), „ciężar” = dystans (km). */
  cardio?: boolean;
  /** Najważniejsze ćwiczenie treningu: wchodzi do wersji minimum, gdy podopieczny ma mało czasu (lib/shortWorkout.ts). */
  star?: boolean;
  /** Zasada dokładania ciężaru w tym ćwiczeniu (lib/loadRule.ts). Brak: domyślna podwójna progresja. */
  rule?: import('./lib/loadRule').LoadRule;
  /** Kiedy trener ostatnio zmienił kg w planie (ISO). Ważne tylko przy `rule`: jego nowszy wpis wygrywa z zasadą. */
  kgAt?: string;
  groups: SetGroup[];
}

export interface PlanWorkout {
  id: string;
  name: string;
  /** Trening dodatkowy zadany na konkretny dzień (podopieczny widzi go „na dziś / jutro”). */
  date?: ISODate;
  /** Kiedy zadano na ten dzień — trening zrobiony od tego dnia (także wcześniej niż termin) liczy się jako wykonany. */
  assignedAt?: ISODate;
  /** Plan: dzień tygodnia tej jednostki (1 = pon … 7 = niedz.); data liczona od startu planu i numeru tygodnia. */
  day?: number;
  /** Przeniesiona na inny dzień (`date`) przez podopiecznego albo trenera: kiedy, z jakiego dnia, kto. */
  moved?: { at: string; from?: ISODate; by: 'client' | 'trainer' };
  /**
   * Odpuszczona („Nie dam rady”): nie jest zaległa i plan idzie dalej, ale nie liczy się jako wykonana.
   * `seen` — trener już to widział (znika z „Wymaga uwagi”).
   */
  skipped?: { at: string; by: 'client' | 'trainer'; reason?: string; seen?: boolean };
  /** Trener przywrócił odpuszczoną jednostkę: znacznik `skipped.at`, który cofnął (ochrona przed zapisem ze starej kopii). */
  unskipped?: string;
  /** „Powtórz tydzień”: jednostka od tego dnia jest od nowa do zrobienia — wcześniejszy termin nie liczy się jako opuszczony. */
  redoFrom?: ISODate;
  /** Rozgrzewka z biblioteki rozgrzewek na początku treningu (nie jest ćwiczeniem: bez tonażu i rekordów) — lib/warmupLibrary.ts. */
  warmup?: import('./lib/warmupLibrary').WarmupBlock;
  /** Lekki trening na wyjazd (urlop): id nieobecności, dla której trener go dodał (lib/vacation.ts). Nie liczy się do progresji. */
  travel?: string;
  exercises: PlanExercise[];
}

export interface PlanWeek {
  id: string;
  name: string;
  /** „Lżejszy tydzień” (deload) ustawiony przez trenera: sposób (−40% serii / −15% ciężaru / oba) i kiedy. Widoczny też u podopiecznego. */
  lighter?: { mode: 'sets' | 'load' | 'both'; at: string };
  /** „Po co ten tydzień”: krótki opis od trenera, widoczny u podopiecznego na osi cyklu (lib/cycleAxis.ts). */
  goal?: string;
  workouts: PlanWorkout[];
}

export interface Plan {
  id: string;
  clientId: string;
  name: string;
  startDate?: ISODate;
  active: boolean;
  /** Dodatkowe treningi poza planem (osobna lista jednostek; nie wchodzi w kolejność planu). */
  extra?: boolean;
  /**
   * Plan równoległy (np. bieganie obok siłowni): aktywny razem z głównym planem, z własną kolejką jednostek.
   * Nie wyłącza głównego planu i nie jest wyłączany przy włączeniu innego.
   */
  parallel?: boolean;
  /** Szablon planu (zapisany z `clientId: '__template__'`) — nie jest planem żadnego podopiecznego. */
  template?: boolean;
  notes?: string;
  updatedAt?: string;
  /** Przygotowany kolejny blok: włącza się sam w dniu startu (nieaktywny do tego dnia). */
  autoStart?: boolean;
  /** „Ustaw daty od nowa”: nowe przejście planu od tego dnia — wcześniejsze treningi zostają w historii, ale nie odhaczają jednostek. */
  passFrom?: ISODate;
  /** Chwila „Ustaw daty od nowa” (ISO): trening zapisany tego samego dnia, ale wcześniej, zostaje w starym przejściu. */
  passFromAt?: string;
  /** Połączony arkusz Google (Arkusze Google ↔ plan): id pliku i czas ostatniej wysyłki / pobrania. */
  gsheet?: { id: string; at?: string };
  /** Decyzje trenera przy urlopie podopiecznego: pauza z przesunięciem albo plan biegnie dalej (lib/vacation.ts). */
  vacations?: import('./lib/vacation').PlanVacation[];
  /** „Co się zmieniło w planie”: jedna karta dla podopiecznego ze zmianami z dnia i powodem (lib/planNotice.ts). */
  notice?: import('./lib/planNotice').PlanNotice;
  weeks: PlanWeek[];
}

/* ---------- Treningi (wykonane sesje) ---------- */

export interface SetLog {
  load?: number;
  reps?: number;
  rpe?: number;
  warmup?: boolean;
  done?: boolean;
  label?: string;
  /** Kompleks, np. „2+1” (reps to suma) — nie liczy się do e1RM. */
  complex?: string;
  /** Nagranie serii: „sb:<ścieżka w Storage>” albo „idb:<id>” (nagranie na tym urządzeniu). */
  video?: string;
  /** Seria na czas: `reps` to sekundy albo minuty (np. deska 30 s). */
  unit?: 's' | 'min';
  /** Ćwiczenie na stronę z różnym wynikiem: `reps` = lewa, `repsR` = prawa. */
  repsR?: number;
  /** Cardio: dystans (km) i średnie tętno (ud./min). */
  dist?: number;
  hr?: number;
  /** Średnia prędkość fazy koncentrycznej z kamery (m/s, VBT beta; lib/barSpeed.ts). */
  vel?: number;
  /** Szybka notatka trenera do serii (etykiety i dopisek, lib/liveCoach.ts); pokazuje się przy tej serii następnym razem. */
  note?: string;
  /** Komentarz trenera do tej serii: podopieczny widzi go przy tym ćwiczeniu na następnym treningu (lib/setComments.ts). */
  /** `img`: stop-klatka z rysunkiem trenera (lib/drawing.ts), plik w folderze podopiecznego. */
  coachNote?: { text: string; at: string; img?: string };
}

export interface SessionExercise {
  name: string;
  /** Oznaczenie w planie, np. „A” albo „B2” (blok). */
  label?: string;
  /** Podsumowanie (zapis trenera): serie, powtórzenia, ciężar, RPE jako tekst z formularza. */
  sets?: string;
  reps?: string;
  load?: string;
  rpe?: string;
  rest?: string;
  notes?: string;
  /** Serie zapisane pojedynczo (tryb zawodnika). */
  setsLog?: SetLog[];
  /** Powtórzenia na każdą stronę (ćwiczenie jednostronne). */
  perSide?: boolean;
  /** Hantle / kettle: ciężar wpisywany za 1 hantel („one”) albo suma obu („sum”). Brak — domyślnie z nazwy (hantle → 1 hantel). */
  loadPer?: 'one' | 'sum';
  /** Serie na czas (sekundy). */
  timed?: boolean;
  /** Cardio: odcinki z czasem, dystansem i tętnem. */
  cardio?: boolean;
}

export interface TrainingSession {
  id: string;
  /** Reakcja trenera na trening jednym dotknięciem (👍 💪 🔥). */
  coachReact?: string;
  /** Trening zadany przez trenera (poza planem), który zaliczył też jednostkę planu — do odhaczenia na liście „poza planem”. */
  extraOf?: { planId: string; workoutId: string };
  /** Powtórka zapisanego treningu (historia: „powtórka z …”). */
  repeatOf?: { sessionId: string; date: string };
  /** Płatność za sesję pojedynczą utworzona przy zapisie tego treningu. */
  paymentId?: string;
  locationId?: string;
  /** Stawka klubu w chwili zapisu (charge = „klub”) — późniejsza zmiana stawki nie przelicza historii. */
  clubRate?: number;
  clientId: string;
  date: ISODate;
  workoutName?: string;
  charge: Billing;
  /** Czas trwania w minutach. */
  duration?: number;
  /** sRPE 0–10. */
  srpe?: number;
  /** Ból 0–10. */
  pain?: number;
  /** Ból następnego ranka (model monitorowania bólu): 0–10, sztywność, kiedy wpisany. */
  painNext?: { level: number; stiff?: boolean; at: string };
  /** Gdzie bolało (mapa ciała) — szczegóły do `pain`. */
  painMap?: PainSpot[];
  notes?: string;
  wellness?: Wellness;
  sleepH?: number;
  rhr?: number;
  planId?: string;
  /** Id jednostki (PlanWorkout) z planu. */
  workoutId?: string;
  exercises: SessionExercise[];
  /** Kiedy zapisano (kolejność kilku treningów jednego dnia). */
  createdAt?: string;
  /** Zrobiony samodzielnie (tryb zawodnika), nie z trenerem. */
  solo?: boolean;
  /** Trener obejrzał trening/nagrania (ISO). */
  reviewedAt?: string;
  /** Komentarz trenera widoczny dla podopiecznego. */
  coachNote?: string;
  /** Trening w parze / grupie: z kim (id podopiecznych). */
  withIds?: string[];
  /** Trening przerwany z powodu bólu w odtwarzaczu („Przerwij, bo boli”) — zapis częściowy, trener dostał wiadomość. */
  stoppedForPain?: { level: number; spots?: PainSpot[]; exName?: string; exIndex?: number };
  /**
   * Trening przerwany przed końcem („Źle się czuję”): godzina i ile ćwiczeń zrobiono. Bez powodu, bo zapis widzą też
   * współpracownicy. Nie zalicza jednostki planu i nie liczy się do rekordów (lib/sessionMarks.ts).
   */
  stopped?: { at: string; done: number; of: number };
  /** Ile serii trener zapisał zbiorczo („Wszystko zgodnie z planem”), a nie seria po serii. */
  bulk?: number;
  /** Trening skrócony w trakcie wizyty: ile minut zostało i co odpadło (plan bez zmian, lib/shortTime.ts). */
  cut?: { min: number; dropped: string[] };
  /** Wersja minimum: ile ćwiczeń z ilu w planie (lib/shortWorkout.ts). Liczy się do tygodnia jak pełny trening. */
  short?: { done: number; of: number };
  /** Próba maksa: id zgody trenera (Client.maxTry) i ćwiczenie (lib/maxTry.ts). */
  maxTry?: { id: string; exercise: string };
  /** Rozgrzewka z planu: ile pozycji odhaczono (lib/warmupLibrary.ts). */
  warmup?: { name: string; done: number; total: number };
  /** Ocena treningu podopiecznego, dodatek do skali wysiłku: co najtrudniejsze, energia 1–5, dopiski (lib/playerFocus.ts). */
  feel?: { hardest?: string; energy?: number; tags?: string[] };
}

/* ---------- Kalendarz ---------- */

export type AppointmentStatus = 'planned' | 'done' | 'cancel' | 'noshow';

export interface Appointment {
  id: string;
  clientId: string;
  date: ISODate;
  time: string;
  /** Minuty, domyślnie 60. */
  duration?: number;
  /** Miejsce z listy miejsc; `location` zostaje jako opis (np. sala). */
  locationId?: string;
  location?: string;
  note?: string;
  status: AppointmentStatus;
  /** Rodzaj wizyty inny niż trening (nazwa z listy trenera: „Konsultacja”, „Masaż”, własne). Brak = trening. */
  kind?: string;
  sessionId?: string;
  seriesId?: string;
  /** Trening w parze / małej grupie: wizyty z tym samym `groupId` i datą to jeden termin (każdy ma swój status i rozliczenie). */
  groupId?: string;
  /**
   * Odpowiedź podopiecznego z aplikacji: potwierdzenie albo odwołanie (z powodem). Przy odwołaniu `status` = 'cancel';
   * `late` — odwołanie krócej niż 24 h przed wizytą (trening może przepaść). Zapis przez funkcję client_respond_appointment.
   */
  reply?: ApptReply;
  /** Wizyta umówiona na konkretną jednostkę planu („Termin” w tabeli planu) — zmiana terminu przesuwa jedno i drugie. */
  planRef?: { planId: string; workoutId: string };
  /** Trening na wizytę: powtórka zapisanego treningu (id sesji) — gdy nie z planu. */
  repeatOf?: string;
  /** Wizyta stałego terminu (lib/standing.ts): dzień, na który została dopisana (po przełożeniu widać wyjątek). */
  stDate?: ISODate;
}

export interface ApptReply {
  kind: 'confirm' | 'cancel';
  /** Kiedy (ISO). */
  at: string;
  reason?: string;
  late?: boolean;
}

/* ---------- Biblioteka ćwiczeń ---------- */

export const EXERCISE_CATEGORIES = [
  'Dół ciała',
  'Góra – pchanie',
  'Góra – przyciąganie',
  'Core',
  'Dwubój',
  'Plyometria',
  'Kondycja',
  'Mobilność i rehab',
] as const;
export type ExerciseCategory = (typeof EXERCISE_CATEGORIES)[number];

export interface LibraryExercise {
  id: string;
  name: string;
  cat: ExerciseCategory;
  video?: string;
  /** Wskazówki techniczne (pokazywane podopiecznemu pod „Jak wykonać”). */
  cues?: string;
  /** Partie mięśniowe (statystyki serii na partię). */
  muscles?: string[];
  /** Domyślny typ przy dodaniu do planu. */
  perSide?: boolean;
  timed?: boolean;
  /** Zamienniki „gdy maszyna zajęta” — podopieczny wybiera na jeden trening. */
  alts?: string[];
  /** Wersja łatwiejsza i trudniejsza (zajęcia grupowe: „łatwiej / trudniej” dla jednej osoby); zapamiętywane przy pierwszym wyborze. */
  easier?: string;
  harder?: string;
  /** Dawne nazwy (po „Zmień wszędzie”): prywatne notatki podopiecznego zapisane pod starą nazwą dalej się pokazują. */
  aka?: string[];
}

export const MUSCLE_GROUPS = ['Klatka', 'Plecy', 'Barki', 'Biceps', 'Triceps', 'Czworogłowe', 'Dwugłowe uda', 'Pośladki', 'Łydki', 'Brzuch', 'Przedramiona'] as const;

/* ---------- Miejsca treningów i kluby ---------- */

export interface ClubPayout {
  id: string;
  /** Miesiąc, za który klub wypłacił. */
  month: YearMonth;
  amount: number;
  sessions: number;
  paidDate: ISODate;
  note?: string;
}

/** Wskazówki dla kogoś, kto jedzie pierwszy raz (widzi je podopieczny) — lib/arrival.ts. */
export interface LocationArrival {
  park?: string;
  door?: string;
  next?: string;
}

export interface Location {
  id: string;
  name: string;
  /** `własne` — klienci płacą trenerowi; `klub` — klub fitness, może wypłacać za treningi. */
  kind: 'własne' | 'klub';
  /** Kolor oznaczenia (odcień 0–360). */
  hue: number;
  address?: string;
  /** Gdzie zaparkować, które wejście, co dalej. */
  arrival?: LocationArrival;
  /** Stawka, którą klub wypłaca trenerowi za jeden trening (zł). */
  clubRate?: number;
  payouts: ClubPayout[];
  /** Stan sprzętu w tym miejscu (zajęcia grupowe: „potrzeba / jest”) — lib/classBlocks.ts. */
  equipment?: EquipItem[];
}

/* ---------- Dane tylko dla trenera (osobna tabela, podopieczny ich nie widzi) ---------- */

/** Wywiad zdrowotny: PAR-Q, choroby, leki, zgoda lekarza, przeciwwskazania. */
export interface HealthIntake {
  /** Odpowiedzi PAR-Q (klucz pytania → tak/nie). */
  parq?: Record<string, boolean>;
  conditions?: string;
  meds?: string;
  /** Ciśnienie spoczynkowe, np. „135/85”. */
  bp?: string;
  /** Zgoda / zalecenia lekarza lub fizjoterapeuty. */
  clearanceBy?: string;
  clearanceDate?: ISODate;
  restrictions?: string;
  /** Czego unikać na treningu (widoczne dla trenera przy prowadzeniu treningu). */
  contraindications?: string;
  /** Kiedy wypełniony / zaktualizowany wywiad. */
  updated?: ISODate;
}

/** Notatka z wizyty (prywatna, np. w formacie S/O/A/P). */
export interface ClinicalNote {
  id: string;
  date: ISODate;
  text: string;
  /** Notatka po treningu (ekran „Trening zapisany” albo karta podopiecznego): trening, którego dotyczy. */
  after?: boolean;
  sessionId?: string;
  /** Nagranie głosowe notatki (do 20 s). */
  audio?: MsgMedia;
  /** Etykiety, np. „technika”, „bark”. */
  tags?: string[];
}

/** Jedna najważniejsza uwaga o osobie, przypięta na karcie i w prowadzeniu treningu (tylko trener). */
export interface PinnedNote {
  /** Krótko, do paska w treningu, np. „Przepuklina L5: osiowo do 60 kg”. */
  title: string;
  text?: string;
  /** Ćwiczenia, których dotyczy: fragmenty nazw po przecinku, np. „martwy ciąg, przysiad”. */
  ex?: string;
  /** Limit ciężaru (kg) przy tych ćwiczeniach. */
  limitKg?: number;
  at?: string;
}

export interface TrainerNotes {
  /** = id podopiecznego. */
  id: string;
  clientId: string;
  health?: HealthIntake;
  /** Prywatne notatki trenera. */
  notes?: string;
  visits?: ClinicalNote[];
  /** Powód zakończenia współpracy (okno „Zakończ współpracę”, statystyki „Liczby” — lib/bizStats.ts). Tylko trener. */
  endReason?: string;
  /** Przypięta notatka (karta podopiecznego i prowadzenie treningu). */
  pinned?: PinnedNote;
  /** Prywatne komentarze trenera do serii (podopieczny ich nie widzi) — lib/setComments.ts. */
  setNotes?: import('./lib/setComments').PrivateSetNote[];
  /** „Odpisz później”: kiedy rozmowa ma wrócić na górę skrzynki (ISO), na którą wiadomość. */
  replyLater?: { at: string; msgId: string; setAt: string };
  /** Prywatne punkty do omówienia na treningu (podopieczny ich nie widzi). */
  talk?: TalkItem[];
  /** „Obiecane” — lib/later.ts. */
  promises?: PromiseTask[];
  /** Odbyte rozmowy z pierwszych 90 dni — lib/first90.ts. */
  talks?: import('./lib/first90').Talk[];
  /** Powód trwającej pauzy — lib/pause.ts. */
  pauseReason?: import('./lib/pause').PauseReason;
  /** Przypomnienie „odezwij się” po zakończeniu współpracy — lib/recontact.ts. */
  recontact?: import('./lib/recontact').Recontact;
  /** Własne etykiety osoby — lib/labels.ts. */
  labels?: string[];
  /** Ograniczenia z datą sprawdzenia (lib/healthLimits.ts). Tylko trener. */
  limits?: import('./lib/healthLimits').HealthLimit[];
  /**
   * Wiersze techniczne (clientId zaczyna się od „__”, nie należą do żadnego podopiecznego):
   * historia zmian planu (id „__planhist__:<id planu>”, lib/planHistory.ts) i Kosz (id „__trash__:<id>”, lib/trash.ts).
   */
  planHistory?: import('./lib/planHistory').PlanVersion[];
  trash?: import('./lib/trash').TrashEntry;
  /** Własne zasady dokładania trenera (wiersz „__rules__”, lib/loadRule.ts). */
  loadRules?: import('./lib/loadRule').LoadRule[];
}

/* ---------- Grupy: stałe grupy i zajęcia grupowe (opis modelu: budowa/GRUPY-model.md; logika: lib/groups.ts) ---------- */

/** Sprzęt w miejscu treningów: nazwa i liczba sztuk. */
export interface EquipItem {
  id: string;
  name: string;
  count: number;
}

/** Stały termin grupy: dzień tygodnia (1 = pon … 7 = nd), godzina „HH:MM”, czas w minutach (domyślnie 60). */
export interface GroupSlot {
  day: number;
  time: string;
  duration?: number;
}

/** Ćwiczenie planu grupy: serie i powtórzenia wspólne, ciężar osobno dla każdej osoby (`loads[clientId]`). */
export interface GroupExercise {
  id: string;
  name: string;
  sets: string;
  reps: string;
  rest?: string;
  /** Na czas (deska): `reps` to sekundy. */
  timed?: boolean;
  /** Bez ciężaru: jedna wartość dla całej grupy. */
  noLoad?: boolean;
  /** Ciężar (kg, tekst z formularza) na osobę: klucz = id podopiecznego. */
  loads?: Record<string, string>;
  notes?: string;
}

export interface GroupWorkout {
  id: string;
  name: string;
  exercises: GroupExercise[];
}

/**
 * Wyjątek jednej osoby w planie grupy: zamiennik (`swapName`, opcjonalnie `swapLoad`) albo pominięcie ćwiczenia
 * (brak `swapName`). Zostaje do odwołania, przechodzi na kolejne tygodnie. `note` może zawierać dane o zdrowiu:
 * widzi je tylko trener i ta osoba.
 */
export interface GroupException {
  id: string;
  clientId: string;
  /** Id ćwiczenia w planie grupy. */
  exId: string;
  swapName?: string;
  swapLoad?: string;
  note?: string;
  at: string;
}

/** Jeden plan dla całej grupy (jednostki A / B…), z własnymi ciężarami i wyjątkami osób. */
export interface GroupPlan {
  name: string;
  /** Ile tygodni trwa blok („tydzień 6 z 8”) i od kiedy. */
  weeks?: number;
  startDate?: ISODate;
  workouts: GroupWorkout[];
  exceptions?: GroupException[];
  updatedAt?: string;
}

/** Ogłoszenie do całej grupy. Treść trafia też do rozmowy każdej osoby (CoachReply.group). */
export interface GroupAnnouncement {
  id: string;
  at: string;
  text: string;
  /** Do kogo wysłano (skład w chwili wysyłki). */
  to: string[];
  /** Kto otworzył i co odpisał (skrót; pełna odpowiedź jest w prywatnej rozmowie). Klucz = id podopiecznego. */
  seen?: Record<string, AnnSeen>;
  /** Kiedy trener przypomniał osobom, które nie otworzyły. */
  remindedAt?: string;
}

export interface AnnSeen {
  at: string;
  reply?: string;
  replyAt?: string;
}

/** Rodzaj bloku zajęć (kreator zajęć z gotowych bloków). */
export type BlockKind = 'warmup' | 'strength' | 'circuit' | 'emom' | 'cooldown' | 'custom';

/**
 * Potrzebny sprzęt w bloku: `per: 'person'` — `qty` sztuk na każdą osobę naraz, `per: 'all'` — `qty` sztuk na całą grupę
 * (stacje). `shifts` — blok robiony na zmiany (potrzeba dzielona), `swap` — u tylu osób zamiennik bez tego sprzętu.
 */
export interface EquipNeed {
  name: string;
  qty: number;
  per: 'person' | 'all';
  shifts?: number;
  swap?: number;
}

export interface ClassBlock {
  id: string;
  kind: BlockKind;
  title: string;
  desc?: string;
  minutes: number;
  needs?: EquipNeed[];
}

/**
 * Stała grupa: nazwa, skład, stałe terminy, miejsce, poziom, limit miejsc, plan, ogłoszenia.
 * Zapis: kolekcja `groups` (tabela groups, sekcja 62 w hardening.sql). Zapisuje tylko trener.
 * Podopieczny dostaje wersję okrojoną (pole `view`, bez nazwisk, cudzych ciężarów i wyjątków) — lib/groups.ts: groupForMember.
 */
export interface Group {
  id: string;
  name: string;
  /** Skład: id podopiecznych. U podopiecznego: tylko jego id (albo pusto, gdy nie należy). */
  memberIds: string[];
  /** Od kiedy dana osoba jest w grupie (frekwencja nie liczy wcześniejszych zajęć). */
  joined?: Record<string, ISODate>;
  slots: GroupSlot[];
  locationId?: string;
  /** Poziom grupy, np. „początkująca”, „średnio zaawansowana”, „każdy poziom”. */
  level?: string;
  /** Limit miejsc na zajęciach (domyślnie 8). */
  capacity?: number;
  /** Zapisy otwarte: osoby spoza grupy widzą terminy w grafiku i mogą zająć wolne miejsce na pojedynczych zajęciach. */
  open?: boolean;
  /** Od kiedy grupa działa (wcześniej nie ma terminów). */
  since?: ISODate;
  plan?: GroupPlan;
  /** Domyślny układ zajęć z bloków (zajęcia mogą mieć własny). */
  blocks?: ClassBlock[];
  announcements?: GroupAnnouncement[];
  archived?: boolean;
  createdAt?: string;
  /** Tylko u podopiecznego: czy należy, imiona uczestników (bez nazwisk) i liczba osób. */
  view?: { member: boolean; names: string[]; count: number };
}

/** Zapis jednej osoby na zajęcia: `in` — ma miejsce, `wait` — lista rezerwowa, `out` — wypisana. Wygrywa nowszy `at`. */
export interface ClassSignup {
  clientId: string;
  status: 'in' | 'wait' | 'out';
  at: string;
  by?: 'client' | 'trainer';
}

/**
 * Zajęcia grupowe: jeden termin z limitem miejsc, listą zapisanych, listą rezerwową i listą obecności.
 * Termin stałej grupy ma `groupId` i id z `classId(groupId, date, time)`; członkowie grupy są zapisani z góry
 * (chyba że się wypisali). Rekord powstaje dopiero, gdy coś się dzieje (zapis, obecność, własny układ) —
 * wcześniej termin jest liczony ze stałych terminów grupy (lib/groups.ts: occurrences).
 * Zapis: kolekcja `group_classes` (tabela group_classes, sekcja 62). Podopieczny zapisuje i wypisuje tylko siebie
 * przez funkcję client_class_signup.
 */
export interface GroupClass {
  id: string;
  groupId?: string;
  name: string;
  date: ISODate;
  time: string;
  duration?: number;
  locationId?: string;
  level?: string;
  capacity?: number;
  /** Zajęcia bez stałej grupy: widoczne dla wszystkich podopiecznych z zapisem. */
  open?: boolean;
  signups: ClassSignup[];
  /** Lista obecności: id podopiecznego → był / nie był. */
  attendance?: Record<string, boolean>;
  attendanceAt?: string;
  /** Własny układ zajęć (gdy inny niż domyślny grupy). */
  blocks?: ClassBlock[];
  /** Jednostka planu grupy robiona na tych zajęciach. */
  workoutId?: string;
  cancelled?: boolean;
  note?: string;
  /** Układ przeniesiony z poprzednich zajęć („Powtórz te zajęcia”): rundy, przerwa i stacje, od których startuje prowadzenie na żywo — lib/repeatClass.ts. */
  format?: import('./lib/repeatClass').ClassFormat;
  /** Zajęcia powtórzone z wcześniejszych. */
  repeatOf?: { classId: string; date: ISODate };
  /** Podsumowanie zajęć prowadzonych na żywo (obecni, wyniki, rekordy): tylko u trenera (lib/groupLive.ts). */
  summary?: import('./lib/groupLive').ClassSummary;
  /** Tylko u podopiecznego: zajęte miejsca, długość listy rezerwowej, imiona zapisanych (gdy sam jest na liście). */
  view?: { taken: number; waiting: number; names?: string[] };
}
