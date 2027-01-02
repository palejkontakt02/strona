import { HideWeightSwitch, WeightSaved } from "./progress/NoWeight";
import { DayTagsRow } from "./DayTags";
import { IllnessCard } from "./IllnessCard";
import { weightHidden } from "../lib/athletePrefs";
import { hideWeightDb } from "../lib/hideWeight";
import { illnessReturn } from "../lib/illnessReturn";
import { unseenMaterials } from './../components/Materials';
import { ATH_GO, dayHint, habitsHint, KarnetCard, NoPlanEmpty, NotifBell, SimpleFoodCard, StepsSleepCard, SundayCard, TodayRow, usePlanDot } from "./b5/TodayExtras";
import { LookSettings, useAthleteLook } from "./b5/LookSettings";
import { FirstRunTour, tourSeen } from "./b5/FirstRun";
import { ReferSheet } from "./b5/Refer";
import { VacationInfo } from "./VacationInfo";
import { CycleAxis } from "../components/CycleAxis";
import { SetGroup } from "../components/SetGroup";
import { GlossaryButton } from "../components/Term";
import { CycleSettings, CycleToday } from "./Cycle";
import { WelcomeTodayCard } from "./WelcomeVideo";
import { StrengthNormsCard } from "./progress/StrengthNorms";
import { isFemale } from "../lib/gender";
import { consumeGo, onIntent, setIntent, takeIntent } from "../lib/shortcuts";
import { setsText } from '../lib/lighterWeek';
import { PlanWeek, type PlanDayItem } from "./PlanWeek";
import { useBack } from "../lib/backStack";
import { downloadXlsx } from "../lib/xlsxWrite";
import { planWorkbook, xlsxName } from "../lib/excelExport";
import { liveMarkActive, markNeedsUpdate, wantedMark } from "../lib/liveMark";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { LineChart, WeightTrendChart } from "../components/charts";
import { weightTrend, weightTrendText } from "../lib/progress";
import { Icon, Seg } from "../components/ui";
import { Sheet } from "../components/Sheet";
import { ArrivalLink, FirstVisitCard } from "./Arrival";
import { PalettePicker } from "../components/PalettePicker";
import { PushSettings } from "../components/PushSettings";
import { PushPrefs } from "../components/PushPrefs";
import { BadDayCard, BadDayEntry } from "./BadDay";
import { waitingToday } from "../lib/chatOps";
import { PlanTable } from "../components/PlanTable";
import { refreshPush } from "../data/push";
import { OfflinePackButton, usePackCleanup } from "./OfflinePack";
import { OfflineBadge } from "../components/OfflineBadge";
import { hasPause } from "../lib/pause";
import { readOwnSimple, simpleOn, writeOwnSimple } from "../lib/simpleScreen";
import { PauseScreen } from "./PauseScreen";
import { SimpleHome } from "./SimpleHome";
import type {
  Checkin,
  Client,
  Measurement,
  Plan,
  PlanWorkout,
  TrainingSession,
  Wellness,
} from "../domain";
import { dropUnsavedVideos } from "../data/videos";
import {
  allMeasurements,
  clientById,
  dupText,
  savedSameDay,
  deleteSession,
  extraPlanOf,
  extraState,
  undoSession,
  paymentLabel,
  parallelPlansOf,
  plansOf,
  sessionPayment,
  sessionsOf,
} from "../data/ops";
import { MappedStore, useStore } from "../data/store";
import { del, put } from "../data/db";
import {
  fmtDay,
  fmtLong,
  fmtMonth,
  fnum,
  fx,
  plural,
  nEx,
  uid,
} from "../format";
import { addDays, todayISO, weekStart } from "../lib/dates";
import { num, numIn, repsN } from "../lib/parse";
import {
  currentPlan,
  doneInPass,
  skippedInPass,
  inPlanPass,
  madeInPass,
  skipDay,
  nextDate,
  nextWorkout,
  planCompleted,
  planSequence,
  planStatus,
  workoutDate,
} from "../lib/plan";
import { fmtWeekdayDate } from "../lib/planGrid";
import { tabKind, withTransition } from "../lib/vt";
import { TabPill } from "../components/TabPill";
import { useStartName } from "../lib/startName";
import { isShowcase } from "../lib/showcaseBoot";
import { currentGoal, WhatsNew } from "./WhatsNew";
import { kgPl } from "../lib/progressBase";
import type { LiveName } from "../components/LiveIcon";
import { cardioByName, emptyRun, sessionToRun, type Run } from "../lib/run";
import { fmtDur, fmtKm, planRunTotals, runVolume } from "../lib/running";
import { e1Series, exerciseE1, records } from "../lib/strength";
import { activeAbsence, streakWithAbsences } from "../lib/absence";
import { AbsenceLink, AbsenceSheet, AbsenceToday } from "./Absence";
import { CantSheet } from "./CantSheet";
import { readiness, readinessNorm, WELLNESS_ENDS, WELLNESS_ITEMS } from "../lib/wellness";
import { hasConsent } from "../lib/rodo";
import { painMorningDue } from "../lib/painModel";
import {
  checkinAdvice,
  firstOpenWeek,
  planDue,
  weekStrip,
} from "../lib/athleteToday";
import { Player } from "./Player";
import { IntakeWizard } from "./Intake";
import { WorkoutPreview } from "./WorkoutPreview";
import { WorkoutName, WorkoutOpen } from "./ruch/WorkoutOpen";
import { saveSetStack, setStackOn } from "./ruch/motion";
import { TodayHabits } from "./TodayHabits";
import { ReturnCard } from "./ReturnCard";
import { NutritionCard } from "./Nutrition";
import { TrainerTab } from "./TrainerTab";
import { ClassLiveCard } from "./ClassLive";
import { MyData } from "./MyData";
import { ProgressExtra } from "./progress/ProgressExtra";
import { ProgressHub } from "./progress/ProgressHub";
import { YearRecapLink } from "./progress/YearRecap";
import { usePlanStreak } from "./progress/WeekHub";
import { CountUp } from "../components/CountUp";
import { ClientMonitoring } from "../views/client/Monitoring";
import { useAthleteUnread } from "../components/Chat";
import { WeeklyReportCard } from "../components/WeeklyReport";
import { DayLogCard } from "../components/DayLog";
import { AthletePhotos } from "../components/ProgressPhotos";
import { useProgressDot } from "./progress/useProgressDot";
import { MaxTryCard, MaxTryScreen, maxTryRunning } from "./MaxTry";
import { tryDone } from "../lib/maxTry";
import { hasShort, shortMinutes, shortNames, shortVersion, starred } from "../lib/shortWorkout";
import { runFromStart, type RunStart } from "./start";
import { AthleteRunCards, isRunner } from "../components/RunVolume"; // funkcje: bieg
import { History, SessionSheet, upcomingVisits } from "./History";
import { TrainerTop, VacationBanner } from "./TrainerInfo";
import { StaffConsentCard } from "./StaffConsent";
import { OwnApp } from "./ownApp";
import { QuickRun } from "./QuickRun";
import { ResumeCard } from "./ResumeCard";
import { PlanNoticeCard } from "./plan7/PlanNoticeCard";
import { openNotice } from "../lib/planNotice";
import { uiPref } from "../lib/uiPrefs";
import { workoutMinutes } from "./estimate";
import { WeekRing } from "./WeekRing";
import { weekIndexAt } from "../lib/lighterWeek";
import { useTrainerProfile } from "../data/trainerProfile";
import { isUnchangedEdit } from "../lib/editRun";
import { intakeFullDue, readLater, storeLater } from "../lib/intakeLater";

/** Trening w toku: `run` — zawodnik, `live` — trener prowadzi 1:1. */
export type RunKind = "run" | "live";
const RUN_KEY = (id: string, kind: RunKind) => `panel-${kind}-v1-${id}`;

export function loadRun(id: string, kind: RunKind = "run"): Run | null {
  try {
    return JSON.parse(
      localStorage.getItem(RUN_KEY(id, kind)) || "null",
    ) as Run | null;
  } catch {
    return null;
  }
}
export function storeRun(id: string, run: Run | null, kind: RunKind = "run") {
  try {
    if (run) localStorage.setItem(RUN_KEY(id, kind), JSON.stringify(run));
    else localStorage.removeItem(RUN_KEY(id, kind));
  } catch {
    // brak localStorage — trening trzymany tylko w pamięci
  }
}

/** Dolne zakładki panelu podopiecznego. */
type Tab = "today" | "progress" | "history" | "trainer";
const TABS: [Tab, string][] = [
  ["today", "Dziś"],
  ["progress", "Postępy"],
  ["history", "Plan"],
  ["trainer", "Trener"],
];
const TAB_KEY = (id: string) => `fitowa-ath-tab:${id}`;
function loadTab(id: string): Tab {
  try {
    const t = sessionStorage.getItem(TAB_KEY(id));
    return TABS.some(([k]) => k === t) ? (t as Tab) : "today";
  } catch {
    return "today";
  }
}

/** Ikony zakładek i drobne piktogramy (ten sam rysunek co `Icon`: obrys 2px, 24×24). */
function Glyph({ name, size = 22 }: { name: Tab | "repeat"; size?: number }) {
  const d: Record<string, ReactNode> = {
    today: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
      </>
    ),
    progress: <path d="M3 17l6-6 4 4 8-8M15 7h6v6" />,
    history: (
      <>
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M3 10h18M8 3v4M16 3v4M8 14h3M8 17h6" />
      </>
    ),
    trainer: <path d="M4 5h16v11H9l-5 4z" />,
    repeat: (
      <path d="M17 2l3 3-3 3M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 0 1-4 4H4" />
    ),
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      style={{ flexShrink: 0 }}
    >
      {d[name]}
    </svg>
  );
}

/** Jeden styl nagłówka arkusza: tytuł po lewej, „×” (Zamknij) po prawej. */
/** Zaległy trening: data (do 60 dni wstecz) i jednostka z planu albo trening własny. */
function LateWorkoutSheet({
  plans,
  sessions,
  onClose,
  onStart,
}: {
  plans: Plan[];
  sessions: TrainingSession[];
  onClose: () => void;
  onStart: (date: string, st: RunStart | null) => void;
}) {
  const today = todayISO();
  const [date, setDate] = useState(addDays(today, -1));
  const opts = plans.flatMap((p) => {
    const done = doneInPass(p, sessions);
    const nx = nextWorkout(p, sessions);
    return p.weeks.flatMap((w) =>
      w.workouts
        .filter((k) => k.exercises.some((e) => e.name.trim()))
        .map((k) => ({
          value: `${p.id}|${k.id}`,
          label: `${k.name} · ${w.name}${k.date ? ` · ${fmtDay(k.date)}` : ""}${done.has(k.id) ? " ✓" : nx?.workout.id === k.id ? " (następny)" : ""}`,
          group: p.name,
          next: nx?.workout.id === k.id,
        })),
    );
  });
  const [pick, setPick] = useState(() => opts.find((o) => o.next)?.value ?? opts[0]?.value ?? "own");
  const ok = /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today && date >= addDays(today, -60);
  return (
    <Sheet label="Zaległy trening" onClose={onClose}>
      <SheetTop title="Zaległy trening" onClose={onClose} />
      <p className="muted small">Trening, który się odbył, ale nie został zapisany tego dnia. Zapisze się z wybraną datą, a plan przesunie się dalej.</p>
      <label className="field">
        <span>Kiedy był trening</span>
        <input className="input" type="date" value={date} min={addDays(today, -60)} max={today} onChange={(e) => setDate(e.target.value)} />
      </label>
      <label className="field">
        <span>Jaki to był trening</span>
        <select className="input" value={pick} onChange={(e) => setPick(e.target.value)}>
          {[...new Set(opts.map((o) => o.group))].map((g) => (
            <optgroup key={g} label={g}>
              {opts
                .filter((o) => o.group === g)
                .map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
            </optgroup>
          ))}
          <option value="own">Trening własny (dodam ćwiczenia)</option>
        </select>
      </label>
      <div className="actions">
        <button
          className="btn btn-primary btn-lg"
          disabled={!ok}
          onClick={() => {
            if (pick === "own") return onStart(date, null);
            const [planId, workoutId] = pick.split("|");
            onStart(date, { planId, workoutId });
          }}
        >
          Uzupełnij serie
        </button>
      </div>
    </Sheet>
  );
}

/** Dzień po treningu z bólem: „jak ból dziś rano?” (model monitorowania bólu — czy ustąpił do rana). */
function PainMorningCard({ sessions }: { sessions: TrainingSession[] }) {
  const { apply } = useStore();
  const due = painMorningDue(sessions, todayISO());
  const [level, setLevel] = useState<number | null>(null);
  const [stiff, setStiff] = useState(false);
  if (!due) return null;
  const save = (v: number) =>
    void apply([put("sessions", { ...due, painNext: { level: v, ...(stiff ? { stiff: true } : {}), at: new Date().toISOString() } })], v > Math.max(2, due.pain ?? 0) || v > 5 ? "Zapisane. Trener zobaczy, że ból nie ustąpił." : "Zapisane, dzięki.");
  return (
    <section className="acard pain-morning">
      <span className="eyebrow">Ból po treningu {fmtDay(due.date)}</span>
      <h3>Jak ból dziś rano?</h3>
      <p className="muted small">Na treningu było {due.pain}/10. 0 = nic nie boli, 10 = najgorszy ból.</p>
      <div className="pm-scale" role="group" aria-label="Ból rano 0–10">
        {Array.from({ length: 11 }, (_x, i) => (
          <button key={i} type="button" className={`pm-n ${level === i ? "active" : ""} ${i > 5 ? "hi" : i >= 3 ? "mid" : ""}`} aria-pressed={level === i} onClick={() => setLevel(i)}>
            {i}
          </button>
        ))}
      </div>
      <label className="check small">
        <input type="checkbox" checked={stiff} onChange={(e) => setStiff(e.target.checked)} /> Sztywność rano dłużej niż 30 min
      </label>
      <button className="btn btn-primary" disabled={level == null} onClick={() => level != null && save(level)}>
        Zapisz
      </button>
    </section>
  );
}

function SheetTop({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="between sheet-top">
      <h2>{title}</h2>
      <button className="icon-btn" aria-label="Zamknij" onClick={onClose}>
        <Icon name="x" />
      </button>
    </div>
  );
}

const READ_ONLY_RUN = "To tylko podgląd. Trening zaczyna podopieczny w swojej aplikacji.";

type AthleteAppProps = {
  clientId: string;
  onExit: () => void;
  mode?: "preview" | "client";
  /** „Zobacz jako {imię}” (athlete/ViewAsAthlete.tsx): widok podopiecznego bez zapisu i bez rozpoczynania treningu. */
  readOnly?: boolean;
  /** Od razu rozpocznij wybrany trening. */
  start?: RunStart;
  /** Podgląd trenera: „Prowadź jako trener” przełącza do treningu na żywo. */
  onTrainer?: (st: RunStart) => void;
};

export function AthleteApp(p: AthleteAppProps) {
  return (
    <OwnApp.Provider value={p.mode === "client" && !p.readOnly}>
      {/* 197: podopieczny, który ukrył wagę, dostaje ekrany z danymi bez masy ciała */}
      {p.mode === "client" ? (
        <MappedStore map={hideWeightDb}>
          <AthleteScreens {...p} />
        </MappedStore>
      ) : (
        <AthleteScreens {...p} />
      )}
    </OwnApp.Provider>
  );
}

function AthleteScreens({
  clientId,
  onExit,
  mode = "preview",
  start: initial,
  onTrainer,
  readOnly,
}: AthleteAppProps) {
  const { db, toast, ask, apply, saveCheckin, movePlanWorkout, skipPlanWorkout } = useStore();
  usePackCleanup(clientId);
  const client = clientById(db, clientId);
  const [run, setRun] = useState<Run | null>(() => (readOnly ? null : loadRun(clientId)));
  // „Zapisz zrobione” z karty przerwanego treningu: odtwarzacz otwiera od razu podsumowanie
  const [finishNow, setFinishNow] = useState(false);
  // ankieta startowa: przy pierwszym wejściu podopiecznego; „Uzupełnię później” odkłada pełny ekran o 3 dni
  // (data na urządzeniu), w międzyczasie przypomina karta na Dziś. Bez zgody na dane o zdrowiu — nie otwieramy
  // jej sama (zgody były już pytane na ekranie zgód; drugi raz pod rząd nie pytamy).
  const [screen, setScreen] = useState<"home" | "run" | "intake">(() => {
    const c = db.clients.find((x) => x.id === clientId);
    if (
      mode === "client" &&
      !readOnly &&
      c &&
      !c.intake?.completedAt &&
      hasConsent(c, "health") &&
      intakeFullDue(readLater(clientId))
    )
      return "intake";
    // „Źle się czuję” w trakcie treningu: po odświeżeniu od razu ten sam ekran, nie „Dziś”
    if (!readOnly && loadRun(clientId)?.unwell) return "run";
    return "home";
  });
  // próba maksa (włączona przez trenera): rozpoczęta otwiera się sama po odświeżeniu
  const [maxOpen, setMaxOpen] = useState(() => !readOnly && maxTryRunning(client));
  const [tab, setTabState] = useState<Tab>(() => loadTab(clientId));
  const [planId, setPlanId] = useState<string | null>(null);
  // po północy (aplikacja otwarta albo wraca z tła) ekran przelicza się na nowy dzień
  const [, setDay] = useState(todayISO());
  useEffect(() => {
    const tick = () => setDay(todayISO());
    const t = window.setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  const [look, setLook] = useState(false);
  // prosty ekran (215): wybór z tego telefonu i trenera (liczy się późniejszy); `full` = „Więcej”, cała aplikacja
  const [stack, setStack] = useState(setStackOn);
  const [ownSimple, setOwnSimple] = useState(() => readOwnSimple(clientId));
  const [full, setFull] = useState(false);
  const simple = !!client && simpleOn(client, ownSimple);
  const [refer, setRefer] = useState(false);
  const [tour, setTour] = useState(() => mode === "client" && !readOnly && !tourSeen(clientId));
  useAthleteLook(mode === "client");
  const [absOpen, setAbsOpen] = useState(false);
  const [lateOpen, setLateOpen] = useState(false);
  const [moveItem, setMoveItem] = useState<{ it: PlanDayItem; from: string } | null>(null);
  const [cantItem, setCantItem] = useState<{ it: PlanDayItem; from: string } | null>(null);
  /** Trening czekający na krótki check-in samopoczucia (krok przed Start). */
  const [pre, setPre] = useState<Run | null>(null);

  // systemowy „Wstecz”: podgląd trenera → panel; trening → pytanie; ankieta i zakładki → Dziś
  useBack(mode !== "client" || !!readOnly, onExit);
  useBack(screen === "home" && tab !== "today", () => {
    setTabState("today");
    window.scrollTo(0, 0);
  });
  useBack(simple && full && screen === "home" && tab === "today", () => setFull(false));
  useBack(screen === "intake", () => setScreen("home"));
  useBack(screen === "run" && !!run, () => {
    void ask("Wyjść z treningu? Zaliczone serie zostają, wrócisz do niego z ekranu Dziś.", { confirm: "Wyjdź", cancel: "Zostaję", danger: false }).then((ok) => {
      if (ok) setScreen("home");
    });
    return false;
  });

  useEffect(() => {
    if (!readOnly) storeRun(clientId, run);
  }, [clientId, run, readOnly]);
  // pusty „Trening własny” (otwarty i zostawiony bez ćwiczeń) nie wisi na „Dziś” zamiast planu
  useEffect(() => {
    if (run && !run.editSessionId && run.ex.length === 0 && screen !== "run")
      setRun(null);
  }, [run, screen]);
  // trening w toku na telefonie podopiecznego — znacznik w bazie, żeby trener nie poprowadził go drugi raz u siebie
  const { setAthleteLive, cloud } = useStore();
  // powiadomienia: odnowienie subskrypcji przy otwarciu (zgubiona przez telefon / usunięta jako wygasła)
  useEffect(() => {
    if (mode === "client" && cloud && !readOnly) void refreshPush();
  }, [mode, cloud]);
  const runKey =
    run && !run.editSessionId ? `${run.workoutId}|${run.name}` : "";
  const athleteLive = client?.athleteLive;
  useEffect(() => {
    if (mode !== "client") return;
    const want = wantedMark(run);
    if (markNeedsUpdate({ liveBy: athleteLive }, want))
      void setAthleteLive(clientId, want);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, clientId, runKey, athleteLive?.at]);
  const started = useRef(false);
  useEffect(() => {
    if (!initial || !client || started.current) return;
    started.current = true;
    startFrom(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    document.body.classList.add("athlete-mode");
    return () => document.body.classList.remove("athlete-mode");
  }, []);
  // poprawki zapisanego treningu bez żadnej zmiany (np. aplikacja zamknięta na ekranie „Trening zakończony”) —
  // odrzucamy po cichu, żeby na Dziś nie wisiała karta „Poprawki zapisanego treningu”
  const editSaved = run?.editSessionId
    ? db.sessions.find((x) => x.id === run.editSessionId)
    : undefined;
  useStartName(client?.name, mode === "client" && !readOnly && !isShowcase());
  useEffect(() => {
    if (
      screen !== "run" &&
      run?.editSessionId &&
      isUnchangedEdit(run, editSaved)
    )
      setRun(null);
  }, [screen, run, editSaved]);
  // powiadomienie „Twój tydzień” (niedziela wieczorem): /app/?tydzien=1 → Dziś z paskiem tygodnia
  useEffect(() => {
    const showWeek = () => {
      setScreen((s) => (s === "intake" ? "home" : s));
      setFull(true);
      setTabState("today");
      setTimeout(
        () =>
          document
            .getElementById("ath-week")
            ?.scrollIntoView({ block: "center" }),
        150,
      );
    };
    const q = new URLSearchParams(location.search);
    if (q.get("tydzien")) {
      q.delete("tydzien");
      const rest = q.toString();
      history.replaceState(
        null,
        "",
        location.pathname + (rest ? `?${rest}` : ""),
      );
      showWeek();
    }
    const onMsg = (e: MessageEvent) => {
      const d = e.data as { type?: string; url?: string } | null;
      if (
        d?.type === "fitowa-open" &&
        typeof d.url === "string" &&
        d.url.includes("tydzien=")
      )
        showWeek();
    };
    navigator.serviceWorker?.addEventListener("message", onMsg);
    return () => navigator.serviceWorker?.removeEventListener("message", onMsg);
  }, []);

  // skrót z ikony aplikacji (manifest, /app/?go=…): start treningu, waga, rozmowa, plan, wizyty
  const goDone = useRef(false);
  useEffect(() => {
    if (mode !== "client" || !client || goDone.current) return;
    goDone.current = true;
    const a = consumeGo();
    if (!a) return;
    setScreen((s) => (s === "intake" ? "home" : s));
    if (a !== "start") setFull(true);
    if (a === "start") {
      setTabState("today");
      if (run) setScreen("run");
      else if (plan && nextWorkout(plan, sessions)) void start();
    } else if (a === "waga") {
      setIntent("weight");
      setTab("progress");
    } else if (a === "plan") setTab("history");
    else {
      setTab("trainer");
      if (a === "wiadomosci")
        window.setTimeout(() => {
          const el = document.getElementById("trainer-chat");
          el?.scrollIntoView({ block: "start" });
          el?.querySelector<HTMLTextAreaElement>("textarea")?.focus({ preventScroll: true });
        }, 400);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, !!client]);

  useEffect(() => {
    const f = (e: Event) => {
      const go = (e as CustomEvent<string>).detail;
      setFull(true);
      setTab(go === "plan" ? "history" : go === "trainer" || go === "progress" ? go : "today");
    };
    window.addEventListener(ATH_GO, f);
    return () => window.removeEventListener(ATH_GO, f);
  });

  // dopiero po ostatnim haku: gdy profil zniknie z danych (usunięty w chmurze), liczba haków się nie zmienia
  if (!client)
    return (
      <div className="ath">
        <section className="acard" role="status">
          <h3>Nie ma tu już tego profilu</h3>
          <p className="muted">{mode === "client" && !readOnly ? "Trener usunął albo odłączył Twój profil. Napisz do niego, jeśli to pomyłka." : "Profil został usunięty z listy podopiecznych."}</p>
          <button type="button" className="btn btn-secondary btn-block" onClick={onExit}>
            {mode === "client" && !readOnly ? "Wyloguj" : "Zamknij"}
          </button>
        </section>
      </div>
    );
  const plans = plansOf(db, clientId);
  const plan = currentPlan(plans);
  // plan oglądany w zakładce Plan (lista wyboru) — „Dziś”, Start i liczniki zostają przy planie aktywnym
  const viewedPlan = plans.find((p) => p.id === planId) ?? plan;
  const sessions = sessionsOf(db, clientId);

  const setTab = (t: Tab) => {
    if (t !== tab) withTransition(() => setTabState(t), tabKind(TABS.map(([k]) => k), tab, t));
    try {
      sessionStorage.setItem(TAB_KEY(clientId), t);
    } catch {
      // brak sessionStorage — zakładka tylko w pamięci
    }
    window.scrollTo(0, 0);
  };
  /** 222: kafel „Co u Ciebie” prowadzi tam, gdzie leży to, o czym mówi. */
  const shortcut = (k: LiveName) => {
    const scrollTo = (sel: string) =>
      window.setTimeout(() => document.querySelector(sel)?.scrollIntoView({ block: "start" }), 450);
    if (k === "training") {
      if (run) return onResume();
      const hero = document.querySelector<HTMLElement>(".ath .today-hero, .ath .b5-noplan");
      if (hero) return hero.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      return setTab("history");
    }
    if (k === "messages") {
      setTab("trainer");
      return void scrollTo("#trainer-chat");
    }
    if (k === "calendar") {
      setTab("trainer");
      return void scrollTo(".acard.visits, .visits-empty");
    }
    if (k === "plan") return setTab("history");
    if (k === "records") setIntent("records");
    if (k === "goal") setIntent("goals");
    if (k === "measures") setIntent("body");
    setTab("progress");
  };
  const go = (r: Run) => {
    if (readOnly) return toast(READ_ONLY_RUN);
    setRun(r);
    setScreen("run");
    window.scrollTo(0, 0);
  };
  // check-in przed treningiem: tylko podopieczny (trener w podglądzie nie wpisuje cudzego samopoczucia) i tylko raz dziennie
  const begin = async (r: Run) => {
    if (readOnly) return toast(READ_ONLY_RUN);
    if (
      mode === "client" &&
      !r.editSessionId &&
      liveMarkActive(client.liveBy)
    ) {
      const ok = await ask(
        `Trener prowadzi teraz Twój trening „${client.liveBy.name}” i zapisze go u siebie. Jeśli zaczniesz tutaj, powstaną dwa zapisy tego samego treningu.`,
        { confirm: "Zacznij mimo to" },
      );
      if (!ok) return;
    }
    if (
      mode === "client" &&
      !r.editSessionId &&
      r.date === todayISO() &&
      !client.checkins.some((c) => c.date === todayISO())
    )
      return setPre(r);
    go(r);
  };
  /** Zastępuje trening w toku tylko po potwierdzeniu. */
  const replaceRun = async (r: Run) => {
    if (
      run &&
      run.ex.some((e) => e.sets.some((x) => x.done)) &&
      !(await ask("Masz rozpoczęty trening. Porzucić go i otworzyć ten?", {
        confirm: "Tak",
      }))
    )
      return;
    begin(r);
  };
  const startOwn = () =>
    void replaceRun(emptyRun("Trening własny", todayISO()));
  const editSession = (s: TrainingSession) => void replaceRun(sessionToRun(s));

  const startFrom = async (st: RunStart) => {
    const r = runFromStart(db, clientId, st, todayISO());
    if (typeof r === "string") return toast(r);
    // ten sam trening z planu zapisany już dziś (sam albo z trenerem) — pytamy przed drugim zapisem
    const dup =
      !st.repeatSessionId &&
      savedSameDay(db, clientId, r.planId, r.workoutId, todayISO());
    if (
      dup &&
      !(await ask(dupText(dup), { confirm: "Zapisz drugi raz", danger: false }))
    )
      return;
    void replaceRun(r);
  };
  /** Zaległy trening: zapis z wcześniejszą datą (z planu albo własny), bez porannej ankiety. */
  const startLate = async (date: string, st: RunStart | null) => {
    if (!st) return void replaceRun(emptyRun("Trening własny", date));
    const r = runFromStart(db, clientId, st, date);
    if (typeof r === "string") return toast(r);
    const dup = savedSameDay(db, clientId, r.planId, r.workoutId, date);
    if (dup && !(await ask(dupText(dup), { confirm: "Zapisz drugi raz", danger: false }))) return;
    void replaceRun(r);
  };
  const start = async (workoutId?: string, short?: boolean) => {
    if (!plan) return startOwn();
    const nx = nextWorkout(plan, sessions);
    const id = workoutId ?? nx?.workout.id;
    if (!id) return toast("Nie znaleziono treningu w planie.");
    // trening spoza kolejki przesuwa „następny” — pytamy, żeby plan nie przeskoczył przez pomyłkę
    const today = todayISO();
    const sameDay = savedSameDay(db, clientId, plan.id, id, today);
    if (
      nx &&
      id !== nx.workout.id &&
      !sameDay &&
      !(await ask(
        madeInPass(plan, sessions).has(id)
          ? `Ten trening jest już zrobiony w tym przejściu planu (następny: ${nx.workout.name}). Zrobić go jeszcze raz? Plan się nie przesunie.`
          : `To nie jest następny trening z planu (następny: ${nx.workout.name}). Po zapisie plan pójdzie dalej od wybranego. Zacząć mimo to?`,
        { confirm: "Zacznij ten" },
      ))
    )
      return;
    startFrom({ planId: plan.id, workoutId: id, ...(short ? { short } : {}) });
  };
  const undo = async (s: TrainingSession) => {
    if (
      !(await ask(
        `Oznaczyć trening z ${fmtDay(s.date)} jako niewykonany? Zapis ćwiczeń, serii i ciężarów zostanie usunięty, a trening wróci na listę do zrobienia.`,
        { confirm: "Usuń zapis" },
      ))
    )
      return;
    const sp = sessionPayment(db, s);
    const removePayment =
      !!sp &&
      mode === "preview" &&
      (await ask(
        `Usunąć też płatność „${paymentLabel(sp.payment)}” za ten trening?`,
        { confirm: "Usuń płatność" },
      ));
    const appts = db.appointments.filter((a) => a.sessionId === s.id);
    const prevExtra = extraPlanOf(db, s.clientId);
    // konto podopiecznego może zapisać tylko treningi — bez zmian wizyt i planów (inaczej znikałyby po cichu)
    const changes =
      mode === "preview"
        ? undoSession(db, s.id, removePayment)
        : deleteSession(db, s.id, false).filter((c) => c.col === "sessions");
    if (!(await apply(changes))) return;
    const extraChange = changes.find(
      (c) => c.op === "put" && c.col === "plans",
    );
    // „Cofnij” przywraca zapis (i powiązaną wizytę) — na wypadek pomyłki
    toast("Trening oznaczony jako niewykonany.", {
      label: "Cofnij",
      run: () =>
        void apply(
          [
            put("sessions", s),
            ...appts.map((a) => put("appointments", a)),
            ...(extraChange
              ? [
                  prevExtra
                    ? put("plans", prevExtra)
                    : del(
                        "plans",
                        (extraChange as { item: { id: string } }).item.id,
                      ),
                ]
              : []),
            // usunięta płatność wraca razem z treningiem
            ...(removePayment && sp
              ? [
                  put("clients", {
                    ...(db.clients.find((c) => c.id === sp.client.id) ??
                      sp.client),
                    payments: [
                      ...(
                        db.clients.find((c) => c.id === sp.client.id) ??
                        sp.client
                      ).payments.filter((p) => p.id !== sp.payment.id),
                      sp.payment,
                    ],
                  }),
                ]
              : []),
          ],
          "Przywrócono trening.",
        ),
    });
  };
  // Podopieczny cofa tylko swoje treningi (bez rozliczenia, wizyty i komentarza trenera); trener w podglądzie — każdy.
  const canUndo = (s: TrainingSession) =>
    mode === "preview" ||
    (s.charge === "brak" &&
      !s.reviewedAt &&
      !s.coachNote &&
      !db.appointments.some((a) => a.sessionId === s.id));
  const openIntake = () => {
    setLook(false);
    setScreen("intake");
    window.scrollTo(0, 0);
  };
  const home = screen === "home" || (screen === "run" && !run);
  const simpleHome = simple && !full && home;
  const onResume = async () => {
    if (mode === "client" && !run?.editSessionId && liveMarkActive(client.liveBy)) {
      const ok = await ask(
        `Trener prowadzi teraz Twój trening „${client.liveBy.name}” i zapisze go u siebie. Jeśli dokończysz tutaj, powstaną dwa zapisy tego samego treningu.`,
        { confirm: "Kontynuuj mimo to" },
      );
      if (!ok) return;
    }
    if (readOnly) return toast(READ_ONLY_RUN);
    setFinishNow(false);
    setScreen("run");
  };
  const toTrainer = (chat: boolean) => {
    setFull(true);
    setTab("trainer");
    if (chat)
      window.setTimeout(() => {
        const el = document.getElementById("trainer-chat");
        el?.scrollIntoView({ block: "start" });
        el?.querySelector<HTMLTextAreaElement>("textarea")?.focus({ preventScroll: true });
      }, 400);
  };

  return (
    <div className={`ath ${home && !simpleHome ? "ath-tabbed" : ""}${simpleHome ? " ath-simple" : ""}${readOnly ? " ath-readonly" : ""}`}>
      {readOnly && (
        <div className="ath-viewas" role="status">
          <span className="ath-viewas-dot" aria-hidden="true" />
          <span className="grow">
            Tak widzi to <b>{client.name.split(" ")[0]}</b>
            <span className="muted small hide-mobile"> · tylko podgląd, nic się nie zapisuje</span>
          </span>
          <button className="btn btn-secondary btn-sm" onClick={onExit}>
            Zamknij
          </button>
        </div>
      )}
      {mode === "client" ? (
        <div className="ath-top">
          <TrainerTop />
          <span className="row-inline">
            <OfflineBadge />
            <button
              className="icon-btn ath-gear"
              onClick={() => setLook(true)}
              aria-label="Ustawienia: powiadomienia i kolory"
            >
              <Icon name="settings" size={20} />
            </button>
          </span>
        </div>
      ) : (
        <div className="ath-preview">
          <span>Podgląd trybu podopiecznego · {client.name}</span>
          <span className="row-inline">
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => setLook(true)}
              aria-label="Ustawienia: powiadomienia i kolory"
            >
              <Icon name="settings" size={16} />
            </button>
            <button className="btn btn-ghost btn-sm" onClick={onExit}>
              Wróć do panelu
            </button>
          </span>
        </div>
      )}
      {look && (
        <Sheet label="Ustawienia" onClose={() => setLook(false)}>
          <SheetTop title="Ustawienia" onClose={() => setLook(false)} />
          <div className="set-groups">
            <SetGroup icon="eye" title="Wygląd i powiadomienia" hint="Kolory, powiadomienia na telefonie" open>
              {mode === "client" && !readOnly && <PushSettings role="client" />}
              {mode === "client" && !readOnly && <PushPrefs role="client" />}
              {/* podgląd trenera: wybór kolorów zmieniłby wygląd panelu trenera, nie aplikacji podopiecznego */}
              {!readOnly && <LookSettings />}
              {!readOnly && (
                <label className="tp-check sm-switch">
                  <input
                    type="checkbox"
                    checked={simple}
                    onChange={(e) => {
                      const v = { on: e.target.checked, at: new Date().toISOString() };
                      // podgląd trenera w jego aplikacji: zmiana tylko do zamknięcia, nie zapisuje się na tym telefonie
                      if (mode === "client") writeOwnSimple(clientId, v);
                      setOwnSimple(v);
                      setFull(false);
                    }}
                  />
                  <span>
                    <b>Prosty ekran</b>
                    <span className="muted small f-block">Trzy duże przyciski, reszta pod „Więcej”.</span>
                  </span>
                </label>
              )}
              {!readOnly && mode === "client" && (
                <label className="tp-check sm-switch">
                  <input
                    type="checkbox"
                    checked={stack}
                    onChange={(e) => {
                      saveSetStack(e.target.checked);
                      setStack(e.target.checked);
                    }}
                  />
                  <span>
                    <b>Zrobiona seria odjeżdża</b>
                    <span className="muted small f-block">W treningu na środku stoi tylko ta seria, którą robisz. Zrobione zwijają się u góry.</span>
                  </span>
                </label>
              )}
              {readOnly ? <p className="muted small">Kolory i wygląd podopieczny wybiera u siebie. W podglądzie nic się nie zmienia.</p> : <PalettePicker />}
            </SetGroup>
            <SetGroup icon="users" title="Poleć znajomego" hint="Twój link dla znajomych">
              <button className="btn btn-secondary btn-block ath-set-row" onClick={() => (setLook(false), setRefer(true))}>
                <Icon name="link" size={18} /> Poleć znajomego
              </button>
              <button className="btn btn-ghost btn-block ath-set-row" onClick={() => (setLook(false), setTour(true))}>
                <Icon name="play" size={18} /> Pokaż krótki przewodnik
              </button>
            </SetGroup>
            <SetGroup icon="cal" title="Plan" hint="Urlop, choroba, przerwa w treningach">
              <button
                className="btn btn-secondary btn-block ath-set-row"
                onClick={() => {
                  setLook(false);
                  setAbsOpen(true);
                }}
              >
                <Icon name="cal" size={18} /> Wypadam z planu
              </button>
              {mode === "client" && !readOnly && <BadDayEntry client={client} />}
            </SetGroup>
            <SetGroup icon="heart" title="Waga" hint="Możesz się ważyć i nie widzieć liczby">
              <HideWeightSwitch client={client} disabled={readOnly} />
            </SetGroup>
            {isFemale(client) && (
              <SetGroup icon="heart" title="Cykl miesiączkowy" hint="Dobrowolnie: dzień cyklu i orientacyjna faza">
                <CycleSettings client={client} preview={mode === "preview" || readOnly} />
              </SetGroup>
            )}
            <SetGroup icon="lib" title="Słowniczek" hint="RPE, tempo, superseria i inne pojęcia">
              <GlossaryButton />
            </SetGroup>
            <SetGroup icon="user" title="Dane i konto" hint="Ankieta, zgody, pobranie danych, wylogowanie">
              <button className="btn btn-secondary btn-block ath-set-row" onClick={openIntake}>
                <Icon name="clipboard" size={18} /> {mode === "preview" ? "Ankieta podopiecznego" : "Moja ankieta"}
              </button>
              <h4 className="form-section">Specjaliści</h4>
              <StaffConsentCard clientId={clientId} />
              {mode === "client" && <MyData client={client} readOnly={readOnly} />}
              {mode === "client" && (
                <button className="btn btn-ghost btn-block ath-logout" onClick={onExit}>
                  Wyloguj
                </button>
              )}
            </SetGroup>
          </div>
        </Sheet>
      )}
      {refer && <ReferSheet client={client} onClose={() => setRefer(false)} />}
      {tour && screen === "home" && !run && <FirstRunTour clientId={clientId} name={client.name} onDone={() => setTour(false)} />}
      {lateOpen && (
        <LateWorkoutSheet
          plans={[...(plan ? [plan] : []), ...parallelPlansOf(db, clientId)]}
          sessions={sessions}
          onClose={() => setLateOpen(false)}
          onStart={(date, st) => {
            setLateOpen(false);
            void startLate(date, st);
          }}
        />
      )}
      {absOpen && (
        <AbsenceSheet
          client={client}
          notify={mode === "client"}
          onClose={() => setAbsOpen(false)}
        />
      )}
      {maxOpen && !readOnly && <MaxTryScreen client={client} onClose={() => setMaxOpen(false)} />}
      {pre && (
        <PreCheckin
          client={client}
          onCancel={() => setPre(null)}
          onGo={(w) => {
            const r = pre;
            setPre(null);
            if (w) {
              // bez czekania na sieć: przy słabym zasięgu trening zaczyna się od razu, zapis idzie w tle (albo do kolejki)
              void saveCheckin(client.id, { date: todayISO(), ...w });
              const a = checkinAdvice(
                readiness(w),
                readinessNorm(client.checkins, sessions, todayISO()),
              );
              if (a?.lighter)
                toast(`Samopoczucie ${fx(readiness(w)!, 1)}/5. ${a.text}`);
            }
            go(r);
          }}
        />
      )}
      {screen === "intake" ? (
        <IntakeWizard
          client={client}
          first={!client.intake?.completedAt}
          asTrainer={mode === "preview"}
          onClose={() => {
            if (
              mode === "client" &&
              !clientById(db, clientId)?.intake?.completedAt
            )
              storeLater(clientId);
            setScreen("home");
            window.scrollTo(0, 0);
          }}
        />
      ) : screen === "run" && run ? (
        <Player
          client={client}
          run={run}
          setRun={setRun}
          startFinish={finishNow}
          onHome={() => {
            setScreen("home");
            window.scrollTo(0, 0);
          }}
          onSaved={() => {
            setRun(null);
            setScreen("home");
            window.scrollTo(0, 0);
          }}
          onCancel={() => {
            if (!run.editSessionId)
              dropUnsavedVideos(
                run.ex.flatMap((e) => e.sets.map((x) => x.video)),
                db.sessions,
              );
            setRun(null);
            setScreen("home");
            window.scrollTo(0, 0);
            toast(
              run.editSessionId ? "Poprawki anulowane." : "Trening anulowany.",
            );
          }}
        />
      ) : simpleHome ? (
        <>
          <ClassLiveCard client={client} />
          <SimpleHome
            client={client}
            plan={plan}
            sessions={sessions}
            run={run}
            onTrain={() => void (run ? onResume() : start())}
            onVisits={() => toTrainer(false)}
            onWrite={() => toTrainer(true)}
            onMore={() => (setFull(true), window.scrollTo(0, 0))}
          />
        </>
        ) : (
        <>
          {simple && (
            <button type="button" className="sm-back" onClick={() => (setFull(false), setTab("today"))}>
              <Icon name="chevL" size={18} /> Prosty ekran
            </button>
          )}
          {/* trwające zajęcia grupowe: wspólny stoper i własna stacja (athlete/ClassLive.tsx) */}
          {tab === "today" && <ClassLiveCard client={client} />}
          {tab === "today" && !run && hasPause(client) && <PauseScreen client={client} readOnly={readOnly} />}
          {tab === "today" && (run || !hasPause(client)) && (
            <TodayTab
              clientId={clientId}
              plan={plan}
              run={run}
              onStart={start}
              onOwn={startOwn}
              onRepeat={(s) => startFrom({ repeatSessionId: s.id })}
              onStartFrom={startFrom}
              onResume={onResume}
              onSaveDone={() => {
                if (readOnly) return toast(READ_ONLY_RUN);
                setFinishNow(true);
                setScreen("run");
              }}
              onRestart={() => {
                if (readOnly) return toast(READ_ONLY_RUN);
                if (!run) return;
                // ten sam trening od pierwszej serii: wpisane wartości zostają jako podpowiedź, zaliczenia i nagrania znikają
                dropUnsavedVideos(
                  run.ex.flatMap((e) => e.sets.map((x) => x.video)),
                  db.sessions,
                );
                setRun({ ...run, idx: 0, startedAt: Date.now(), ex: run.ex.map((e) => ({ ...e, sets: e.sets.map((x) => ({ ...x, done: false, pr: undefined, video: undefined })) })) });
                setFinishNow(false);
                setScreen("run");
              }}
              onMaxTry={() => (readOnly ? toast("To tylko podgląd. Próbę zaczyna podopieczny w swojej aplikacji.") : setMaxOpen(true))}
              onIntake={openIntake}
              onAbsence={() => setAbsOpen(true)}
              onLate={() => setLateOpen(true)}
              onShortcut={shortcut}
              notify={mode === "client"}
              viewOnly={readOnly}
              onDiscard={() => {
                if (run)
                  dropUnsavedVideos(
                    run.ex.flatMap((e) => e.sets.map((x) => x.video)),
                    db.sessions,
                  );
                setRun(null);
              }}
            />
          )}
          {tab === "progress" && (
            <ProgressTab client={client} canImport={!run} onGo={setTab} />
          )}
          {tab === "history" && (
            <div className="ath-page fade">
              <h1 className="ath-page-title">Plan</h1>
              {!plan && <NoPlanEmpty client={client} onOwn={() => void startOwn()} onTrainer={() => setTab("trainer")} />}
              {[...(plan ? [plan] : []), ...parallelPlansOf(db, clientId)].map((p) => <PlanNoticeCard key={p.id} client={client} plan={p} />)}
              <CycleAxis plan={plan} />
              <PlanWeek
                today={todayISO()}
                canStart={!run}
                done={sessions.reduce((m, s) => m.set(s.date, [...(m.get(s.date) ?? []), s.workoutName || "Trening"]), new Map<string, string[]>())}
                planned={plannedByDay(db, clientId, plan, extraPlanOf(db, clientId), sessions, todayISO(), true)}
                onStart={(it) => (it.planId === plan?.id ? void start(it.workoutId) : void startFrom({ planId: it.planId!, workoutId: it.workoutId! }))}
                onCant={(it, from) => setCantItem({ it, from })}
                onUnskip={async (it) => {
                  if (await skipPlanWorkout(it.planId!, it.workoutId!, undefined, true)) toast("Trening wraca do planu. Trener to zobaczy.");
                }}
                onAbsence={() => setAbsOpen(true)}
              />
              {cantItem && (
                <CantSheet
                  name={cantItem.it.text}
                  onClose={() => setCantItem(null)}
                  onMove={() => {
                    setMoveItem(cantItem);
                    setCantItem(null);
                  }}
                  onSkip={async (reason) => {
                    const c = cantItem;
                    setCantItem(null);
                    if (await skipPlanWorkout(c.it.planId!, c.it.workoutId!, reason)) toast("Trening odpuszczony. Plan idzie dalej, trener dostał informację.");
                  }}
                  onAbsence={() => {
                    setCantItem(null);
                    setAbsOpen(true);
                  }}
                />
              )}
              {moveItem && plan && (
                <MoveWorkoutSheet
                  name={moveItem.it.text}
                  current={moveItem.from}
                  today={todayISO()}
                  onClose={() => setMoveItem(null)}
                  onPick={async (date) => {
                    const m = moveItem;
                    setMoveItem(null);
                    if (await movePlanWorkout(plan.id, m.it.workoutId!, date, m.from)) toast(`Trening przeniesiony na ${dayWord(date, todayISO())}. Trener to zobaczy.`);
                  }}
                />
              )}
              <h2 className="pw-section">Zrobione treningi</h2>
              {!run && (
                <button type="button" className="link small ath-late-link" onClick={() => setLateOpen(true)}>
                  + Dodaj zaległy trening
                </button>
              )}
              <MonthCalendar
                done={sessions.reduce(
                  (m, s) =>
                    m.set(s.date, [
                      ...(m.get(s.date) ?? []),
                      s.workoutName || "Trening",
                    ]),
                  new Map<string, string[]>(),
                )}
                today={todayISO()}
                planned={plannedByDay(
                  db,
                  clientId,
                  plan,
                  extraPlanOf(db, clientId),
                  sessions,
                  todayISO(),
                )}
                client={client}
              />
              <History
                plain={!onTrainer}
                clientId={clientId}
                onEdit={editSession}
                onRepeat={(s) => startFrom({ repeatSessionId: s.id })}
                onTrainer={
                  onTrainer && ((s) => onTrainer({ repeatSessionId: s.id }))
                }
                onUndo={undo}
                canUndo={canUndo}
              />
              <Workouts
                client={client}
                plan={viewedPlan}
                extra={extraPlanOf(db, clientId)}
                plans={plans}
                onPlan={setPlanId}
                sessions={sessions}
                nextId={nextWorkout(viewedPlan, sessions)?.workout.id}
                onStart={(id, pid) =>
                  pid === plan?.id
                    ? void start(id)
                    : startFrom({ planId: pid, workoutId: id })
                }
                onTrainer={onTrainer}
              />
              {parallelPlansOf(db, clientId).map((pp) => (
                <Workouts
                  client={client}
                  key={pp.id}
                  plan={pp}
                  sessions={sessions}
                  nextId={nextWorkout(pp, sessions)?.workout.id}
                  onStart={(id) =>
                    void startFrom({ planId: pp.id, workoutId: id })
                  }
                  onTrainer={onTrainer}
                />
              ))}
            </div>
          )}
          {tab === "trainer" && (
            <div className="ath-page fade">
              <h1 className="ath-page-title">Trener</h1>
              <TrainerTab client={client} mode={mode} />
            </div>
          )}
          <TabBar client={client} tab={tab} onTab={setTab} badge={!onTrainer} />
        </>
      )}
    </div>
  );
}

/** Ćwiczenia z otwartej karty „Co się zmieniło w planie” (niebieskie kropki, dopóki karta jest). */
const changedIds = (client: Client, plan: Plan | null | undefined): Set<string> => new Set(openNotice(plan, uiPref(client, "planNotice"))?.rows.flatMap((r) => r.ids) ?? []);

/** Dolny pasek zakładek (styl jak menu trenera: ikona w „pigułce” + podpis). */
function TabBar({
  client,
  tab,
  onTab,
  badge,
}: {
  client: Client;
  tab: Tab;
  onTab: (t: Tab) => void;
  badge: boolean;
}) {
  const unread = useAthleteUnread(client) + unseenMaterials(client);
  const planDot = usePlanDot(client.id, tab === "history");
  const progressDot = useProgressDot(client, tab === "progress");
  return (
    <nav className="ath-tabbar b5-tabbar" aria-label="Zakładki">
      {TABS.map(([k, label]) => (
        <button
          key={k}
          type="button"
          className={tab === k ? "active" : ""}
          aria-current={tab === k ? "page" : undefined}
          onClick={() => onTab(k)}
        >
          <span className="ath-tab-ic">
            {tab === k && <TabPill bar={`ath:${client.id}`} />}
            <Glyph name={k} />
            {k === "trainer" && badge && unread > 0 && (
              <span className="ath-tab-badge" aria-label={`${unread} nowe`}>
                {unread}
              </span>
            )}
            {k === "history" && planDot && tab !== "history" && <span className="tab-dot is-sky" role="img" aria-label="nowy plan" />}
            {k === "progress" && progressDot && <span className={`tab-dot ${progressDot === "raport" ? "is-sky" : "is-plum"}`} role="img" aria-label={progressDot === "raport" ? "nowy raport od trenera" : "nowy rekord"} />}
          </span>
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}

/** „dziś”, „jutro”, „pon. 20.10”. */
function dayWord(d: string, today: string): string {
  return d === today
    ? "dziś"
    : d === addDays(today, 1)
      ? "jutro"
      : fmtWeekdayDate(d);
}

/** Krótki opis jednostki: bieg — dystans / czas z odcinków, inaczej liczba ćwiczeń. */
function workoutSummary(
  k: PlanWorkout,
  client: { run?: Client["run"] },
): string {
  const ex = k.exercises.filter((e) => e.name);
  if (ex.length && ex.every((e) => e.cardio ?? cardioByName(e.name))) {
    const t = planRunTotals(
      ex.flatMap((e) => e.groups),
      client.run,
    );
    const parts = [
      t.km > 0 && `${t.approx ? "~" : ""}${fmtKm(t.km)}`,
      t.min > 0 && `${t.approx ? "~" : ""}${fmtDur(t.min)}`,
    ].filter(Boolean);
    return parts.length ? `bieg · ${parts.join(" · ")}` : "bieg";
  }
  return nEx(ex.length);
}

const nf1 = new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 1 });

function TodayTab({
  clientId,
  plan,
  run,
  onStart,
  onOwn,
  onRepeat,
  onStartFrom,
  onResume,
  onSaveDone,
  onRestart,
  onDiscard,
  onIntake,
  onAbsence,
  onLate,
  onShortcut,
  onMaxTry,
  notify,
  viewOnly,
}: {
  /** Karta „Próba maksa” (widoczna tylko po włączeniu przez trenera). */
  onMaxTry: () => void;
  onAbsence: () => void;
  onLate: () => void;
  /** Kafel „Co u Ciebie”. */
  onShortcut: (k: LiveName) => void;
  notify: boolean;
  /** „Zobacz jako…” u trenera: dane o cyklu jak dla trenera (tylko po zgodzie podopiecznej, bez objawów i bez zapisu). */
  viewOnly?: boolean;
  clientId: string;
  plan: ReturnType<typeof currentPlan>;
  run: Run | null;
  onStart: (workoutId?: string, short?: boolean) => void;
  onOwn: () => void;
  onRepeat: (s: TrainingSession) => void;
  onStartFrom: (st: RunStart) => void;
  onResume: () => void;
  /** Karta przerwanego treningu: „Zapisz zrobione” (podsumowanie od razu) i „Zacznij od nowa”. */
  onSaveDone?: () => void;
  onRestart?: () => void;
  onDiscard: () => void;
  onIntake: () => void;
}) {
  const {
    db,
    ask,
    saveCheckin,
    movePlanWorkout,
    skipPlanWorkout,
    toast: notifyToast,
  } = useStore();
  const [moving, setMoving] = useState(false);
  const [cant, setCant] = useState(false);
  const { profile } = useTrainerProfile();
  const client = clientById(db, clientId)!;
  const today = todayISO();
  // „open”: karta rozwinięta w trening (228), „table”: pełna tabela planu
  const [peek, setPeek] = useState<false | "open" | "table">(false);
  const heroRef = useRef<HTMLElement>(null);
  const [shown, setShown] = useState<TrainingSession | null>(null);
  const intakeLater = readLater(clientId);
  const sessions = sessionsOf(db, clientId);
  const nx = nextWorkout(plan, sessions);
  const extra = extraPlanOf(db, clientId);

  const upcoming = upcomingVisits(db.appointments, clientId);
  // trening z trenerem (wizyta treningowa) osobno od innych terminów: konsultacja, masaż…
  const visit = upcoming.find((a) => !a.kind);
  const otherVisit = upcoming.find((a) => !!a.kind);
  const visitText =
    visit &&
    `${visit.date === today ? "dziś" : fmtLong(visit.date)}, ${visit.time}`;
  const loc =
    visit && db.locations.find((l) => l.id === visit.locationId)?.name;
  // wizyta dziś albo jutro → ten trening zwykle robi się z trenerem (wizyta pokazana raz: w karcie treningu)
  const withTrainer = !!visit && visit.date <= addDays(today, 1);
  // …ale tylko gdy wizyta wypada w dniu tego treningu (trening w środę, wizyta w czwartek = dwie osobne rzeczy)
  const nxPlanned = plan && nx ? workoutDate(plan, plan.weeks.indexOf(nx.week), nx.workout) : undefined;
  const nxWhen =
    nxPlanned && nxPlanned < today && planDue(nxPlanned, today, sessions, plan?.id) !== "overdue"
      ? plan && nx
        ? nextDate(plan, nx, today)
        : undefined
      : nxPlanned;
  const visitInHero =
    withTrainer &&
    !run &&
    !!nx &&
    (!nxWhen || nxWhen === visit.date || (nxWhen < today && visit.date === today));

  const ci = client.checkins.find((c) => c.date === today);
  const advice = checkinAdvice(
    readiness(ci),
    readinessNorm(client.checkins, sessions, today),
  );

  // tydzień: zrobione / zaplanowane / odpoczynek + najwyżej 3 liczby
  const planned = plannedByDay(db, clientId, plan, extra, sessions, today);
  const strip = weekStrip(
    today,
    sessions.map((s) => s.date),
    [...planned].filter(([, its]) => its.some((it) => !it.other)).map(([d]) => d),
  );
  const thisWeek = sessions.filter((s) => s.date >= weekStart(today)).length;
  // cel tygodnia: tyle treningów, ile ma tydzień planu (następnej jednostki), inaczej z profilu
  const planWeek = nx
    ? nx.week.workouts.filter((k) => k.exercises.some((e) => e.name.trim()))
        .length
    : 0;
  const goal = planWeek || client.daysPerWeek || 2;
  // seria tygodni: tydzień w całości na zgłoszonej nieobecności jej nie przerywa
  const st = streakWithAbsences(sessions, today, client.absences);
  // seria tygodni z wykonanym planem (gdy plan ma daty); bez niej zostaje licznik „tydzień z treningiem”
  const planStreak = usePlanStreak(client);
  const streakWeeks = planStreak ? planStreak.current : st.weeks;
  const away = activeAbsence(client.absences, today);
  const lastWeight = allMeasurements(client)
    .filter((m) => m.weight != null)
    .sort((a, b) => b.date.localeCompare(a.date))[0];

  // 200: po zakończonej nieobecności „choroba” trzy spokojniejsze treningi; dziś już ćwiczone = karta wraca jutro
  const ill = nx && !run && !away ? illnessReturn(client, sessions, today) : null;
  const illNow = ill && !ill.trainedToday ? ill : null;
  const [illMore, setIllMore] = useState(false);

  // „Zrób dziś”: najbliższy trening z planu wypada dopiero w kolejnym dniu
  const packDay = (() => {
    if (!nx || !plan) return undefined;
    const d = workoutDate(plan, plan.weeks.indexOf(nx.week), nx.workout);
    return d && d < today && planDue(d, today, sessions, plan.id) !== "overdue" ? nextDate(plan, nx, today) : d;
  })();
  const heroLater = !!packDay && packDay > today;
  // 224: cel tygodnia z kalendarza planu (po ostatnim treningu następna jednostka jest już w kolejnym tygodniu)
  const ringGoal = planStreak?.thisWeek.planned || goal;
  const calWeek = plan ? weekIndexAt(plan, today) : null;
  const trainedToday = sessions.some((s) => s.date === today);
  const ringNext = [...planned]
    .filter(([d]) => d > today)
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([date, its]) => its.filter((it) => it.kind !== "visit").map((it) => ({ date, name: it.text.replace(/ \([^()]*\)$/, "") })))[0];
  const weekCard = (
    <section
      className="acard ath-week"
      id="ath-week"
      aria-label="Ten tydzień"
    >
      <div className="tr224-head">
        <span>Ten tydzień</span>
        {calWeek != null && plan && <span>tydzień {calWeek + 1} z {plan.weeks.length}</span>}
      </div>
      <WeekRing key={client.id} clientId={client.id} today={today} goal={ringGoal} done={thisWeek} strip={strip} next={ringNext} />
      <dl className="ath-stats">
        <div>
          <dt>
            {planStreak ? "Seria z planem (tyg.)" : `${plural(streakWeeks, "Tydzień", "Tygodnie", "Tygodni")} z rzędu`}
          </dt>
          <dd>
            <CountUp
              value={streakWeeks}
              format={(n) => String(Math.round(n))}
            />
          </dd>
        </div>
        {lastWeight && (
          <div>
            <dt>Waga · {fmtDay(lastWeight.date)}</dt>
            <dd>
              {nf1.format(lastWeight.weight!)}
              <small> kg</small>
            </dd>
          </div>
        )}
      </dl>
    </section>
  );
  return (
    <div className="ath-home fade">
      {(() => {
        const k = !run && !away ? waitingToday(db.plans.filter((p) => p.clientId === clientId), sessions, today) : undefined;
        return <BadDayCard client={client} waiting={!!k} min={k && workoutMinutes({ ...k, exercises: k.exercises.filter((e) => e.name.trim()).slice(0, 2) }, [], client.run, plan)} />;
      })()}
      {/* bez powitania: ekran zaczyna się od dzisiejszej jednostki (data nad nią, mała) */}
      <header className="ath-hello today-date b5-today-head">
        <p className="muted first-cap">{fmtLong(today)}</p>
        <NotifBell client={client} onGo={(go) => window.dispatchEvent(new CustomEvent(ATH_GO, { detail: go }))} />
      </header>

      {/* po dzisiejszym treningu tydzień jest na górze: widać, że odcinek się domknął */}
      {trainedToday && weekCard}

      {liveMarkActive(client.liveBy) && (
        <div className="live-by-trainer" role="status">
          <Icon name="play" size={18} />
          <div>
            <b>Trener prowadzi teraz Twój trening</b>
            <span>
              „{client.liveBy.name}” od{" "}
              {new Date(client.liveBy.at).toLocaleTimeString("pl-PL", {
                hour: "2-digit",
                minute: "2-digit",
              })}
              . Trener zapisze go u siebie. Nie zaczynaj go tutaj, bo powstaną
              dwa zapisy.
            </span>
          </div>
        </div>
      )}

      {(() => {
        // treningi zadane przez trenera na konkretny dzień (poza planem), niezrobione: zaległe do 7 dni wstecz i do 7 dni naprzód
        const due = (extra?.weeks.flatMap((w) => w.workouts) ?? [])
          .filter(
            (k) =>
              k.date &&
              k.date >= addDays(today, -7) &&
              k.date <= addDays(today, 7) &&
              k.exercises.some((e) => e.name),
          )
          .filter(
            (k) => extraState(k, extra!.id, sessions, today).state !== "done",
          )
          .sort((a, b) => a.date!.localeCompare(b.date!));
        if (!due.length || run || away) return null;
        const when = (d: string) =>
          d === today
            ? "na dziś"
            : d === addDays(today, 1)
              ? "na jutro"
              : d < today
                ? `zaległy z ${fmtDay(d)}`
                : `na ${fmtDay(d)}`;
        return due.map((k) => (
          <section
            key={k.id}
            className={`acard ${k.date! <= today ? "acard-hero" : "acard-extra"}`}
          >
            <span className={`eyebrow ${k.date! < today ? "warn-text" : ""}`}>
              Od trenera · {when(k.date!)}
            </span>
            <h2>{k.name}</h2>
            <p className="muted small">
              {workoutSummary(k, client)} · poza planem
            </p>
            <button
              className={`btn ${k.date! <= today ? "btn-primary btn-lg" : "btn-secondary"}`}
              onClick={() =>
                onStartFrom({ planId: extra!.id, workoutId: k.id })
              }
            >
              <Icon name="play" /> Start
            </button>
          </section>
        ));
      })()}
      {!run &&
        !away &&
        parallelPlansOf(db, clientId).map((pp) => {
          // plan równoległy (np. bieganie): jego następna jednostka obok głównego planu
          const pnx = nextWorkout(pp, sessions);
          if (!pnx || !pnx.workout.exercises.some((e) => e.name.trim()))
            return null;
          const d = nextDate(pp, pnx, today);
          if (d && d > addDays(today, 7)) return null;
          const hero = !d || d <= today;
          const when = !d
            ? "następny"
            : d === today
              ? "dziś"
              : d === addDays(today, 1)
                ? "jutro"
                : d < today
                  ? `zaległy z ${fmtDay(d)}`
                  : fmtDay(d);
          return (
            <section
              key={pp.id}
              className={`acard ${hero ? "acard-hero" : "acard-extra"}`}
            >
              <span className="eyebrow">
                {pp.name} · {when}
              </span>
              <h2>{pnx.workout.name}</h2>
              <p className="muted small">
                {workoutSummary(pnx.workout, client)} · {pnx.week.name}
              </p>
              <button
                className={`btn ${hero ? "btn-primary btn-lg" : "btn-secondary"}`}
                onClick={() =>
                  onStartFrom({ planId: pp.id, workoutId: pnx.workout.id })
                }
              >
                <Icon name="play" /> Start
              </button>
            </section>
          );
        })}
      {run?.editSessionId && (
        <section className="acard">
          <span className="eyebrow">Poprawki zapisanego treningu</span>
          <h3>
            {run.name} · {fmtDay(run.date)}
          </h3>
          <div className="actions">
            <button className="btn btn-secondary" onClick={onResume}>
              Wróć do poprawek
            </button>
            <button
              className="btn btn-ghost"
              onClick={async () => {
                if (
                  await ask(
                    "Anulować poprawki? Zapisany trening (z nagraniami) zostanie bez zmian.",
                    { confirm: "Anuluj poprawki" },
                  )
                )
                  onDiscard();
              }}
            >
              Anuluj poprawki
            </button>
          </div>
        </section>
      )}
      {illNow && nx && (
        <IllnessCard
          key={today}
          client={client}
          state={illNow}
          planned={[...planned.keys()]}
          workout={nx.workout.name}
          onStart={() => onStart(nx.workout.id)}
          more={illMore}
          onMore={() => setIllMore(!illMore)}
        />
      )}
      {run && !run.editSessionId ? (
        <section className="acard acard-hero">
          <span className="eyebrow">W trakcie</span>
          <h2>{run.name}</h2>
          {run.workoutId &&
            sessions.some(
              (x) =>
                x.planId === run.planId &&
                x.workoutId === run.workoutId &&
                x.date === run.date,
            ) && (
              <p className="small warn-text">
                Ten trening jest już zapisany dziś (np. z trenerem). Jeśli to
                ten sam, porzuć ten, żeby nie było dwóch zapisów.
              </p>
            )}
          {(() => {
            // trener zmienił ten trening w planie po rozpoczęciu (nazwa, ćwiczenia, kolejność) — rozpoczęty jest w starej wersji
            const pw = run.workoutId
              ? plansOf(db, clientId)
                  .find((p) => p.id === run.planId)
                  ?.weeks.flatMap((w) => w.workouts)
                  .find((k) => k.id === run.workoutId)
              : undefined;
            if (!pw) return null;
            const now = (run.short ? shortVersion(pw) : pw).exercises
              .filter((e) => e.name.trim())
              .map((e) => e.name.trim())
              .join("|");
            const then = run.ex
              .filter((e) => e.planExId)
              .map((e) => e.name.trim())
              .join("|");
            if (pw.name === run.name && now === then) return null;
            return (
              <p className="small warn-text">
                Trener zmienił ten trening w planie
                {pw.name !== run.name ? ` (teraz „${pw.name}”)` : ""}.
                Rozpoczęty jest w poprzedniej wersji.{" "}
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  // otwiera nową wersję (przy wpisanych seriach pyta „Porzucić go i otworzyć ten?”)
                  onClick={() =>
                    onStartFrom({
                      planId: run.planId,
                      workoutId: run.workoutId,
                      ...(run.short ? { short: true } : {}),
                    })
                  }
                >
                  Zacznij nową wersję
                </button>
              </p>
            );
          })()}
          <ResumeCard
            clientId={clientId}
            run={run}
            onResume={onResume}
            onSaveDone={onSaveDone ?? onResume}
            onRestart={onRestart}
            onDiscard={onDiscard}
          />
        </section>
      ) : away && !run ? (
        <>
          <AbsenceToday
            client={client}
            absence={away}
            onOwn={onOwn}
            notify={notify}
          />
          <VacationInfo client={client} absence={away} canStart={!run} onStart={(planId, workoutId) => onStartFrom({ planId, workoutId })} />
        </>
      ) : illNow && !illMore ? null : nx ? (
        <section ref={heroRef} className="acard acard-hero today-hero">
          {(() => {
            // jedna wielka rzecz: kiedy (dziś albo dzień następnej jednostki), nazwa, szacowany czas
            const d =
              plan &&
              workoutDate(plan, plan.weeks.indexOf(nx.week), nx.workout);
            // termin minął i od tego czasu był trening z planu: liczy się najbliższy kolejny termin
            const when =
              d &&
              d < today &&
              planDue(d, today, sessions, plan?.id) !== "overdue"
                ? plan
                  ? nextDate(plan, nx, today)
                  : undefined
                : d;
            const text = !when
              ? "Następny trening"
              : when > today
                ? `Następny trening: ${dayWord(when, today)}`
                : visitInHero && visit?.date === today
                  ? `Dziś, ${visit.time} z trenerem`
                  : "Dziś";
            return <span className="eyebrow today-when">{text}</span>;
          })()}
          {/* kółko postępu planu (widoczne w wyglądzie „Sportowy”): ile treningów z tego przejścia planu już za Tobą */}
          <div
            className="hero-ring"
            style={{ "--p": `${Math.round((nx.index / Math.max(1, nx.total)) * 100)}` } as CSSProperties}
            aria-label={`Postęp planu: ${nx.index} z ${nx.total} treningów`}
          >
            <b>
              {nx.index}
              <small>/{nx.total}</small>
            </b>
          </div>
          {/* stuknięcie w nazwę / opis → podgląd ćwiczeń; Start bez zmian */}
          <button
            type="button"
            className="r7-hero-open"
            onClick={() => setPeek("open")}
            aria-label={`Zobacz ćwiczenia: ${nx.workout.name}`}
          >
            <h1 className="today-name">
              <WorkoutName name={nx.workout.name} />
            </h1>
            <p className="today-meta">
              {(() => {
                const m = workoutMinutes(nx.workout, sessions, client.run, plan);
                return m ? <b className="today-min">ok. {m} min</b> : null;
              })()}
              <span className="muted">
                {nEx(nx.workout.exercises.filter((e) => e.name).length)} ·{" "}
                {nx.week.name} · trening {nx.index + 1} z {nx.total}
              </span>
              <span className="r7-hero-more">Zobacz ćwiczenia</span>
            </p>
          </button>
          {(() => {
            // dzień z planu (ustawiony przez trenera); „zaległy” tylko gdy od terminu nie było treningu z tego planu
            const d =
              plan &&
              workoutDate(plan, plan.weeks.indexOf(nx.week), nx.workout);
            // termin sprzed startu planu (start w środku tygodnia) nie jest „zaległy” — pokazujemy najbliższy termin
            const due =
              d && plan?.startDate && d < plan.startDate
                ? null
                : planDue(d, today, sessions, plan?.id);
            // plan przerobiony / po dacie końca: podopieczny wie, co się dzieje (trener widzi to samo w swoim panelu)
            const st = plan ? planStatus(plan, today) : null;
            // „robisz go od nowa” tylko, gdy plan faktycznie przerobiony albo po dacie końca następny jest znów pierwszy
            // (po dacie końca, ale z zaległymi treningami — np. po urlopie — podopieczny po prostu robi resztę)
            const ended =
              !!plan &&
              (planCompleted(plan, sessions) ||
                (!!st?.ended && nx.index === 0));
            const soon = !due && plan ? nextDate(plan, nx, today) : undefined;
            return (
              <>
                {ended && (
                  <p className="small muted">
                    Plan{" "}
                    {st?.endDate && st.ended
                      ? `skończył się ${fmtDay(st.endDate)}`
                      : "jest przerobiony do końca"}
                    . Trener przygotuje kolejny blok, do tego czasu robisz go od
                    nowa.
                  </p>
                )}
                {/* termin w przyszłości mówi już nagłówek („Dziś” / „Następny trening: …”); tu tylko zaległy */}
                {d && due === "overdue" && (
                  <p className="small warn-text">{`Zaległy z ${fmtDay(d)}.${plan && nextDate(plan, nx, today) ? ` Najbliżej: ${dayWord(nextDate(plan, nx, today)!, today)}.` : ""}`}</p>
                )}
                {nx.workout.moved?.by === "client" && nx.workout.moved.from && (
                  <p className="small muted">
                    Przeniesiony przez Ciebie z {fmtDay(nx.workout.moved.from)}.
                  </p>
                )}
                {cant && plan && (
                  <CantSheet
                    name={nx.workout.name}
                    onClose={() => setCant(false)}
                    onMove={() => {
                      setCant(false);
                      setMoving(true);
                    }}
                    onSkip={async (reason) => {
                      setCant(false);
                      if (await skipPlanWorkout(plan.id, nx.workout.id, reason))
                        notifyToast(`„${nx.workout.name}” odpuszczony. Plan idzie dalej, trener dostał informację.`);
                    }}
                    onAbsence={() => {
                      setCant(false);
                      onAbsence();
                    }}
                  />
                )}
                {moving && plan && (
                  <MoveWorkoutSheet
                    name={nx.workout.name}
                    current={
                      (d && due === "upcoming" ? d : soon) ?? d ?? undefined
                    }
                    today={today}
                    onClose={() => setMoving(false)}
                    onPick={async (date) => {
                      setMoving(false);
                      const from =
                        (d && due === "upcoming" ? d : soon) ?? d ?? undefined;
                      if (
                        await movePlanWorkout(
                          plan.id,
                          nx.workout.id,
                          date,
                          from ?? undefined,
                        )
                      )
                        notifyToast(
                          `„${nx.workout.name}” przeniesiony na ${dayWord(date, today)}. Trener to zobaczy.`,
                        );
                    }}
                  />
                )}
              </>
            );
          })()}
          {visitInHero && (
            <p className="small ath-hero-visit">
              <Icon name="cal" size={16} tone="sky" />
              <span>
                <b>Wizyta z trenerem: {visitText}</b>
                {loc ? ` · ${loc}` : ""}. Robicie ten trening razem. Start
                tylko, jeśli ćwiczysz sam(a).{" "}
                <ArrivalLink a={visit!} />
              </span>
            </p>
          )}
          {advice?.lighter && (
            <p className="small warn-text">
              Samopoczucie {fx(readiness(ci)!, 1)}/5. {advice.text}
            </p>
          )}
          <button
            className="btn btn-primary btn-lg"
            onClick={() => onStart(nx.workout.id)}
          >
            <Icon name="play" /> {visitInHero ? "Start samodzielnie" : heroLater ? "Zrób dziś" : "Zacznij trening"}
          </button>
          <div className="td-hero-acts">
            <button type="button" className="btn btn-secondary" onClick={() => setPeek("open")}>
              Zobacz ćwiczenia
            </button>
            {plan && !visitInHero && (
              <button type="button" className="btn btn-secondary" onClick={() => setCant(true)}>
                Nie mogę dziś
              </button>
            )}
          </div>
          {hasShort(nx.workout) &&
            (() => {
              const m = shortMinutes(nx.workout, client.run);
              return (
                <div className="a7-minv">
                  <div>
                    <span className="a7-disp">{m || starred(nx.workout).length}</span>
                    <p>
                      <b>{m ? "minut, najważniejsze" : "najważniejsze"}</b>
                      <span>{shortNames(nx.workout)}</span>
                    </p>
                  </div>
                  <button type="button" className="btn btn-secondary" onClick={() => onStart(nx.workout.id, true)}>
                    {m ? `Mam ${m} minut` : "Krótka wersja"}
                  </button>
                  <small>Krótszy też się liczy do tygodnia.</small>
                </div>
              );
            })()}
          <OfflinePackButton key={nx.workout.id} clientId={client.id} planId={plan?.id} workout={nx.workout} when={packDay && packDay > today ? fmtLong(packDay) : "Następny trening"} />
          {peek === "open" && (
            <WorkoutOpen
              workout={nx.workout}
              meta={[nEx(nx.workout.exercises.filter((e) => e.name).length), (() => {
                const m = workoutMinutes(nx.workout, sessions, client.run, plan);
                return m ? `ok. ${m} min` : "";
              })()].filter(Boolean).join(" · ")}
              from={() => heroRef.current}
              changed={changedIds(client, plan)}
              startLabel={visitInHero ? "Start samodzielnie" : heroLater ? "Zrób dziś" : "Zacznij trening"}
              onStart={() => {
                setPeek(false);
                onStart(nx.workout.id);
              }}
              onTable={() => setPeek("table")}
              onClose={() => setPeek((p) => (p === "open" ? false : p))}
            />
          )}
          {peek === "table" &&
            (() => {
              const last = sessions.find(
                (x) => x.planId === plan?.id && x.workoutId === nx.workout.id,
              );
              return (
                <WorkoutPreview
                  client={client}
                  changed={changedIds(client, plan)}
                  workout={nx.workout}
                  done={last?.date}
                  session={last}
                  onClose={() => setPeek(false)}
                  onShowDone={last ? () => setShown(last) : undefined}
                  onStart={() => {
                    setPeek(false);
                    onStart(nx.workout.id);
                  }}
                />
              );
            })()}
          {shown && <SessionSheet s={shown} onClose={() => setShown(null)} />}
        </section>
      ) : (
        <section className="acard acard-hero">
          <span className="eyebrow">Trening własny</span>
          <h2>Zacznij trening</h2>
          <p className="muted small">
            {extra?.weeks.some((w) =>
              w.workouts.some((k) => k.exercises.some((e) => e.name)),
            )
              ? "Dodawaj ćwiczenia w trakcie. Trener zobaczy zapis."
              : "Plan od trenera jeszcze się przygotowuje. Dodawaj ćwiczenia w trakcie, trener zobaczy zapis."}
          </p>
          {advice?.lighter && (
            <p className="small warn-text">
              Samopoczucie {fx(readiness(ci)!, 1)}/5. {advice.text}
            </p>
          )}
          <button className="btn btn-primary btn-lg" onClick={onOwn}>
            <Icon name="play" /> Zacznij trening
          </button>
        </section>
      )}

      {!run &&
        (isRunner(
          client,
          runVolume(
            [
              ...plansOf(db, clientId),
              ...parallelPlansOf(db, clientId),
              ...(extra ? [extra] : []),
            ],
            sessions,
            client.run,
            8,
          ),
        ) ||
          /bieg/i.test(client.sport ?? "")) && <QuickRun client={client} />}

      {!client.intake?.completedAt && (
        // drugi poziom: ankieta nie konkuruje ze Startem (przycisk drugorzędny, bez koloru uwagi)
        <section className="acard ath-intake today-second">
          <span className="ath-intake-tx">
            <b>Ankieta startowa</b>
            <span className="muted small">Zdrowie i cele. 5 minut.</span>
            {intakeLater && (
              <span className="muted small">
                Odłożona {fmtDay(todayISO(new Date(intakeLater)))}. Zapisane odpowiedzi
                czekają.
              </span>
            )}
          </span>
          <button className="btn btn-secondary" onClick={onIntake}>
            Wypełnij ankietę
          </button>
        </section>
      )}

      {!run && !away && client.maxTry && !tryDone(sessions, client.maxTry) && <MaxTryCard grant={client.maxTry} onOpen={onMaxTry} />}

      <FirstVisitCard a={upcoming[0]} clientId={clientId} />
      {otherVisit && (
        <section className="acard next-visit" aria-label={`Następna wizyta: ${otherVisit.kind}`}>
          <Icon name="cal" size={20} tone="sky" />
          <span>
            <span className="eyebrow">{otherVisit.kind}</span>
            <strong className="next-visit-when first-cap">
              {otherVisit.date === today ? "dziś" : fmtLong(otherVisit.date)}, {otherVisit.time}
            </strong>
            {db.locations.find((l) => l.id === otherVisit.locationId)?.name && (
              <span className="muted small"> · {db.locations.find((l) => l.id === otherVisit.locationId)?.name}</span>
            )}{" "}
            <ArrivalLink a={otherVisit} />
          </span>
        </section>
      )}

      {visit && !visitInHero && (
        <section className="acard next-visit" aria-label="Następna wizyta">
          <Icon name="cal" size={20} tone="sky" />
          <span>
            <span className="eyebrow">Wizyta z trenerem</span>
            <strong className="next-visit-when first-cap">{visitText}</strong>
            {loc && <span className="muted small"> · {loc}</span>}{" "}
            <ArrivalLink a={visit} />
          </span>
        </section>
      )}

      {!trainedToday && weekCard}

      {/* prostszy „Dziś”: trening zawsze pierwszy, karty informacyjne pod nim, reszta w zwiniętych wierszach */}
      {!run && <SundayCard client={client} />}
      <KarnetCard client={client} />
      <VacationBanner profile={profile} />
      {!run && <WelcomeTodayCard clientId={clientId} />}
      {!run && <StaffConsentCard clientId={client.id} pendingOnly />}
      {!run && <PainMorningCard sessions={sessions} />}
      {!run && <CycleToday client={client} preview={!notify || viewOnly} />}
      <ReturnCard client={client} />
      <div className="td-rows">
        <TodayRow title="Samopoczucie" hint={client.checkins.some((c) => c.date === today) ? "zapisane" : "uzupełnij"}>
          {/* jedna ankieta samopoczucia dziennie: codziennie (gdy trener włączył) albo w dni treningowe; przed treningiem pyta i tak */}
          {(client.checkinDaily ||
            planned.has(today) ||
            sessions.some((s) => s.date === today) ||
            client.checkins.some((c) => c.date === today)) && (
            <CheckinCard key={today} client={client} onSave={(c) => saveCheckin(client.id, c)} />
          )}
        </TodayRow>
        <DayTagsRow client={client} readOnly={!!viewOnly || !notify} />
        <TodayRow title="Nawyki" hint={habitsHint(client, today)}>
          <TodayHabits client={client} />
        </TodayRow>
        <TodayRow title="Raport tygodniowy" hint="raz w tygodniu">
          {/* raport tygodnia (pt–pn) i odpowiedź trenera — na Dziś, nie na dole Postępów */}
          {!run && <WeeklyReportCard client={client} />}
        </TodayRow>
        <TodayRow title="Kroki, sen i jedzenie" hint={dayHint(client, today)}>
          <SimpleFoodCard key={`f${today}`} client={client} readOnly={viewOnly} />
          <StepsSleepCard key={`s${today}`} client={client} readOnly={viewOnly} />
          <NutritionCard client={client} />
          {/* kroki wpisuje się suwakiem wyżej (z celem od trenera); tu zostaje woda */}
          <DayLogCard client={client} skip={["steps"]} />
        </TodayRow>
        <TodayRow title="Inny trening" hint="własny, powtórka, zaległy">
      {!run && !away && (nx || sessions[0]) && (
        <div className={`ath-quick ${nx && sessions[0] ? "two" : ""}`}>
          {nx && (
            <button
              className="btn btn-secondary own-btn"
              onClick={onOwn}
              title="Trening poza planem: dodajesz ćwiczenia w trakcie"
            >
              <Icon name="plus" size={18} /> Trening własny
            </button>
          )}
          {sessions[0] && (
            <button
              className="btn btn-secondary repeat-btn"
              onClick={() => onRepeat(sessions[0])}
              title={`${sessions[0].workoutName || "Trening"} z ${fmtDay(sessions[0].date)}: te same ćwiczenia, ciężary z ostatniego razu`}
            >
              <Glyph name="repeat" size={18} /> Powtórz ostatni
            </button>
          )}
        </div>
      )}
      {!run && (
        <button type="button" className="link small ath-late-link" onClick={onLate}>
          + Dodaj zaległy trening (z wcześniejszą datą)
        </button>
      )}

      {!away && !run && <AbsenceLink client={client} onOpen={onAbsence} />}
        </TodayRow>
      </div>
      {/* 222: osiem skrótów; szczegół ikony zapala się tylko, gdy coś w niej czeka */}
      <WhatsNew client={client} plan={plan} runName={run ? run.name : null} nextDay={nxWhen} planned={planned} onGo={onShortcut} />
    </div>
  );
}

/** Kompaktowe 5 skal 1–5: jeden opis skali u góry, wiersz = etykieta + 5 przycisków. */
function CheckinScales({
  w,
  onChange,
}: {
  w: Wellness;
  onChange: (w: Wellness) => void;
}) {
  return (
    <div className="ci-compact">
      <p className="ci-legend muted small">1 = źle · 5 = świetnie</p>
      {WELLNESS_ITEMS.map(([k, label]) => (
        <div key={k} className="checkin-row ci-row">
          <span className="ci-label">
            {label}
            <span className="muted small ci-ends">
              1 {WELLNESS_ENDS[k][0]} · 5 {WELLNESS_ENDS[k][1]}
            </span>
          </span>
          <div className="scale scale-5" role="radiogroup" aria-label={label}>
            {[1, 2, 3, 4, 5].map((v) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={w[k] === v}
                className={w[k] === v ? "active" : ""}
                onClick={() => onChange({ ...w, [k]: v })}
                aria-label={`${label} ${v}`}
              >
                {v}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
const isComplete = (w: Wellness) => WELLNESS_ITEMS.every(([k]) => w[k] != null);

/** Krok przed Start: krótki check-in (jeden ekran), „Zapisz i zacznij” albo „Pomiń”. */
function PreCheckin({
  client,
  onGo,
  onCancel,
}: {
  client: Client;
  onGo: (w: Wellness | null) => void;
  onCancel: () => void;
}) {
  const [w, setW] = useState<Wellness>({});
  const [busy, setBusy] = useState(false);
  void client;
  return (
    <Sheet label="Samopoczucie przed treningiem" onClose={onCancel}>
      <div className="ci-sheet">
        <SheetTop title="Jak się dziś czujesz?" onClose={onCancel} />
        <CheckinScales w={w} onChange={setW} />
        <div className="ci-actions">
          <button
            className="btn btn-primary btn-lg"
            disabled={!isComplete(w) || busy}
            onClick={() => {
              setBusy(true);
              onGo(w);
            }}
          >
            <Icon name="play" /> Zapisz i zacznij
          </button>
          <button className="btn btn-ghost" onClick={() => onGo(null)}>
            Pomiń
          </button>
        </div>
      </div>
    </Sheet>
  );
}

function CheckinCard({
  client,
  onSave,
}: {
  client: Client;
  onSave: (c: Checkin) => void;
}) {
  const { db } = useStore();
  const today = todayISO();
  const existing = client.checkins.find((c) => c.date === today);
  const [w, setW] = useState<Wellness>(existing ?? {});
  const [editing, setEditing] = useState(!existing);
  const norm = readinessNorm(client.checkins, sessionsOf(db, client.id), today);
  const r = readiness(existing);

  if (!editing && existing && r != null) {
    const a = checkinAdvice(r, norm)!;
    return (
      <section className="acard ci-done" aria-label="Samopoczucie dziś">
        <div className="ci-done-head">
          <span className="eyebrow">Samopoczucie dziś</span>
          <button className="link small" onClick={() => setEditing(true)}>
            zmień
          </button>
        </div>
        <div className="readiness">
          <strong className="big">{fx(r, 1)}</strong>
          <span className="muted">/ 5</span>
          <span className={`tag tag-${a.tone}`}>{a.tag}</span>
        </div>
        <p className="muted small">{a.text}</p>
      </section>
    );
  }

  return (
    <section className="acard" aria-label="Samopoczucie">
      <h3>Jak się dziś czujesz?</h3>
      <CheckinScales w={w} onChange={setW} />
      <button
        className="btn btn-primary btn-block"
        disabled={!isComplete(w)}
        onClick={() => {
          onSave({ date: today, ...w });
          setEditing(false);
        }}
      >
        Zapisz
      </button>
    </section>
  );
}

/** Zakładka „Postępy”: podsumowania (ProgressExtra), siła, rekordy, ciało, bieg, raport tygodnia. */
const PROGRESS_VIEWS = ["Postępy", "Monitoring"] as const;

function ProgressTab({
  client,
  canImport,
  onGo,
}: {
  client: Client;
  canImport: boolean;
  onGo: (t: Tab) => void;
}) {
  const { db } = useStore();
  const [view, setView] = useState<(typeof PROGRESS_VIEWS)[number]>("Postępy");
  const [measure, setMeasure] = useState(false);
  const sessions = sessionsOf(db, client.id);
  const recs = records(sessions).slice(0, 5);
  const extra = extraPlanOf(db, client.id);
  const runner = isRunner(
    client,
    runVolume(
      [
        ...plansOf(db, client.id),
        ...parallelPlansOf(db, client.id),
        ...(extra ? [extra] : []),
      ],
      sessions,
      client.run,
      8,
    ),
  );
  // monitoring włączony przez trenera: druga podzakładka obok postępów
  if (client.monitoring && view === "Monitoring")
    return (
      <div className="ath-page fade">
        <h1 className="ath-page-title">Postępy</h1>
        <Seg options={PROGRESS_VIEWS} value={view} onChange={setView} label="Widok" />
        <div className="ath-monitoring">
          <ClientMonitoring client={client} athlete />
        </div>
      </div>
    );
  return (
    <div className="ath-page fade">
      {/* „Mój postęp” jako pierwszy ekran; podekrany (rekordy, mapa siły, cele…) zastępują widok zakładki */}
      <ProgressHub
        client={client}
        onMeasure={() => setMeasure(true)}
        onGo={onGo}
        head={
          <>
            <h1 className="ath-page-title">Postępy</h1>
            {client.monitoring && <Seg options={PROGRESS_VIEWS} value={view} onChange={setView} label="Widok" />}
          </>
        }
      >
      <ProgressExtra client={client} />
      {recs.length > 0 && (
        <>
          <h2 className="ath-sec">Ostatnie rekordy</h2>
          <section className="acard ath-recs">
            <ul className="rows">
              {recs.map((r, i) => (
                <li key={i} className="row">
                  <span className="text-green">
                    <Icon name="star" size={16} tone="plum" />
                  </span>
                  <span className="grow">
                    {r.name}
                    <span className="muted small"> · {fmtDay(r.date)}</span>
                  </span>
                  <span className="small rec-val">
                    {String(r.reps)} × {fnum(num(r.load))} kg
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
      <StrengthNormsCard client={client} sessions={sessions} />
      <h2 className="ath-sec">Ciało</h2>
      <BodyProgress client={client} />
      {/* zdjęcia sylwetki tylko za zgodą na wizerunek (RODO) */}
      {hasConsent(client, "media") && <AthletePhotos client={client} />}
      {runner && <h2 className="ath-sec">Bieganie</h2>}
      <AthleteRunCards client={client} canImport={canImport} />
      {/* wykresy siły, e1RM i serie na partię — dla chętnych, zwinięte */}
      <details className="ath-adv">
        <summary className="ath-sec">Dla zaawansowanych: siła, e1RM, serie na partię</summary>
        <ProgressExtra client={client} part="advanced" />
        <Progress clientId={client.id} />
      </details>
      <YearRecapLink client={client} />
      </ProgressHub>
      {measure && <AddMeasurement client={client} onClose={() => setMeasure(false)} />}
    </div>
  );
}

type DayItem = PlanDayItem;
const isRunWorkout = (k: PlanWorkout) =>
  k.exercises.some((e) => e.name) &&
  k.exercises
    .filter((e) => e.name)
    .every((e) => e.cardio ?? cardioByName(e.name));

/** Co jest zaplanowane na dni: treningi z planu (dzień od trenera), zadane poza planem, wizyty z trenerem. */
function plannedByDay(
  db: ReturnType<typeof useStore>["db"],
  clientId: string,
  plan0: Plan | null | undefined,
  extra: Plan | undefined,
  sessions: TrainingSession[],
  today: string,
  withSkipped = false,
): Map<string, DayItem[]> {
  const out = new Map<string, DayItem[]>();
  const add = (d: string, it: DayItem) =>
    out.set(d, [...(out.get(d) ?? []), it]);
  // główny plan i plany równoległe (np. bieganie) — każdy z własną kolejką
  for (const plan of [
    ...(plan0 ? [plan0] : []),
    ...parallelPlansOf(db, clientId),
  ]) {
    // jak u trenera (zakładka Plan, kalendarz): bieżące przejście planu, następny trening na najbliższej dacie,
    // jednostki przed następnym i inne minione daty pominięte; dni nieobecności („Wypadam z planu”) bez treningów
    const done = doneInPass(plan, sessions);
    const skippedIds = skippedInPass(plan, sessions);
    const nx = nextWorkout(plan, sessions);
    const seq = planSequence(plan).map((x) => x.workout.id);
    const ni = nx ? seq.indexOf(nx.workout.id) : 0;
    const nxD = nx ? nextDate(plan, nx, today) : undefined;
    const absences = clientById(db, clientId)?.absences ?? [];
    const away = (d: string) =>
      absences.some((a) => a.from && a.to && d >= a.from && d <= a.to);
    plan.weeks.forEach((w, wi) =>
      w.workouts.forEach((k) => {
        const isNext = nx?.workout.id === k.id;
        // odpuszczony („Nie dam rady”): widać go w dniu, na który przypadał (nie wcześniej niż dzień odpuszczenia)
        if (skippedIds.has(k.id) && k.skipped) {
          if (!withSkipped) return;
          const at = skipDay(k);
          const od = workoutDate(plan, wi, k);
          add(od && od >= at ? od : at, {
            kind: "plan",
            text: `${k.name} (${w.name})`,
            run: isRunWorkout(k),
            planId: plan.id,
            workoutId: k.id,
            skipped: { reason: k.skipped.reason },
          });
          return;
        }
        const d = isNext ? nextDate(plan, nx, today) : workoutDate(plan, wi, k);
        // następny liczy się zawsze (po przerobieniu planu jest „zrobiony” z poprzedniego przejścia)
        if (
          !d ||
          (!isNext && done.has(k.id)) ||
          !k.exercises.some((e) => e.name) ||
          away(d)
        )
          return;
        // dalsze jednostki dopiero po terminie następnej (zaległa przeniesiona na najbliższy dzień nie dubluje się z kolejną);
        // następny przeniesiony ręcznie na późniejszy dzień: kolejne zostają na swoich dniach
        if (
          !isNext &&
          (seq.indexOf(k.id) < ni || d < today || (nxD && d <= nxD && !nx?.workout.moved))
        )
          return;
        add(d, {
          kind: "plan",
          text: `${k.name} (${w.name})`,
          run: isRunWorkout(k),
          planId: plan.id,
          workoutId: k.id,
          exercises: k.exercises.filter((e) => e.name).map((e) => e.name),
          exSets: k.exercises.filter((e) => e.name).map(setsText),
          movable: plan.id === plan0?.id,
          lighter: !!w.lighter || undefined,
        });
      }),
    );
    // kolejne przejście planu: jednostki po następnym nie mają już dat w przyszłości —
    // kładziemy je w kolejności planu na najbliższe ich dni tygodnia (do ~5 tygodni naprzód)
    if (nx && nxD) {
      const steps = planSequence(plan);
      let cur = nxD;
      for (let j = 1; j < steps.length && cur < addDays(today, 35); j++) {
        const k = steps[(ni + j) % steps.length].workout;
        const wi = plan.weeks.findIndex((w) => w.workouts.includes(k));
        const own = workoutDate(plan, wi, k);
        if (own && own > cur) {
          cur = own;
          continue;
        }
        if (own && own >= today && nx.workout.moved) continue;
        if (!k.day || k.date || skippedIds.has(k.id) || done.has(k.id) || !k.exercises.some((e) => e.name)) continue;
        let d = addDays(weekStart(cur), k.day - 1);
        if (d <= cur) d = addDays(d, 7);
        cur = d;
        if (away(d)) continue;
        add(d, {
          kind: "plan",
          text: `${k.name} (${plan.weeks[wi]?.name ?? ""})`,
          run: isRunWorkout(k),
          planId: plan.id,
          workoutId: k.id,
          exercises: k.exercises.filter((e) => e.name).map((e) => e.name),
          exSets: k.exercises.filter((e) => e.name).map(setsText),
          movable: plan.id === plan0?.id,
        });
      }
    }
  }
  for (const k of extra?.weeks.flatMap((w) => w.workouts) ?? [])
    if (
      k.date &&
      k.exercises.some((e) => e.name) &&
      extraState(k, extra!.id, sessions, today).state !== "done"
    )
      add(k.date, {
        kind: "extra",
        text: `${k.name} (od trenera)`,
        run: isRunWorkout(k),
        planId: extra!.id,
        workoutId: k.id,
        exercises: k.exercises.filter((e) => e.name).map((e) => e.name),
          exSets: k.exercises.filter((e) => e.name).map(setsText),
      });
  for (const a of db.appointments.filter(
    (x) => x.clientId === clientId && x.status === "planned",
  ))
    add(a.date, { kind: "visit", text: `${a.kind || "Wizyta z trenerem"} ${a.time}`, other: !!a.kind });
  return out;
}

function MonthCalendar({
  done,
  today,
  planned,
  client,
}: {
  done: Map<string, string[]>;
  today: string;
  planned: Map<string, DayItem[]>;
  client: Client;
}) {
  const { db } = useStore();
  // 221: błękit = plan i termin, śliwka = rekord i cel, czarna kropka = zrobione
  const recs = useMemo(() => records(sessionsOf(db, client.id)), [db.sessions, client.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const recDays = new Set(recs.map((r) => r.date));
  const goal = currentGoal(db, client, today);
  const nextVisit = upcomingVisits(db.appointments, client.id)[0];
  const lastRec = recs[0];
  const dates = new Set(done.keys());
  const [month, setMonth] = useState(today.slice(0, 7));
  const [sel, setSel] = useState<string | null>(null);
  const first = month + "-01";
  const start = weekStart(first);
  const days: string[] = [];
  for (let d = start; days.length < 42; d = addDays(d, 1)) days.push(d);
  while (
    days.length > 35 &&
    days[days.length - 7].slice(0, 7) !== first.slice(0, 7)
  )
    days.splice(-7);
  const n = [...done].reduce((a, [d, l]) => a + (d.startsWith(month) ? l.length : 0), 0);
  const shift = (dir: number) => {
    const d = new Date(`${first}T12:00:00`);
    d.setMonth(d.getMonth() + dir);
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
    setSel(null);
  };
  const pick = sel ?? (month === today.slice(0, 7) ? today : null);
  const items = pick ? (planned.get(pick) ?? []) : [];
  return (
    <section className="acard">
      <div className="between">
        <span className="row-inline mini-cal-nav">
          <button
            className="icon-btn icon-btn-sm"
            aria-label="Poprzedni miesiąc"
            onClick={() => shift(-1)}
          >
            <Icon name="chevL" size={16} />
          </button>
          <h3 className="first-cap">{fmtMonth(month)}</h3>
          <button
            className="icon-btn icon-btn-sm"
            aria-label="Następny miesiąc"
            onClick={() => shift(1)}
          >
            <Icon name="chevR" size={16} />
          </button>
        </span>
        <span className="muted small">
          {n} {plural(n, "trening", "treningi", "treningów")}
        </span>
      </div>
      <div className="mini-cal">
        {["pn", "wt", "śr", "cz", "pt", "sb", "nd"].map((d) => (
          <span key={d} className="mini-dow">
            {d}
          </span>
        ))}
        {days.map((d) => {
          const its = planned.get(d) ?? [];
          const visit = its.some((x) => x.kind === "visit");
          const todo = its.some((x) => x.kind !== "visit");
          return (
            <button
              type="button"
              key={d}
              className={`mini-day ${d.slice(0, 7) !== first.slice(0, 7) ? "other" : ""} ${d === today ? "is-today" : ""} ${dates.has(d) ? "has" : ""} ${todo ? "todo" : ""} ${visit ? "visit" : ""} ${pick === d ? "sel" : ""} ${todo && d < today && !dates.has(d) ? "late" : ""}`}
              onClick={() => setSel(d)}
              aria-label={`${fmtLong(d)}${dates.has(d) ? ", trening zrobiony" : ""}${recDays.has(d) ? ", rekord" : ""}${goal?.goal.due === d ? ", termin celu" : ""}${its.length ? `, ${its.map((x) => x.text).join(", ")}` : ""}`}
            >
              <span className="mini-num">{Number(d.slice(8))}</span>
              <span className="mini-dots" aria-hidden>
                {recDays.has(d) ? <i className="is-rec" /> : dates.has(d) && <i />}
                {(visit || todo) && <i className={todo && d < today && !dates.has(d) ? "is-late" : "is-plan"} />}
                {goal?.goal.due === d && <i className="is-goal" />}
              </span>
            </button>
          );
        })}
      </div>
      <p className="mini-legend muted small">
        <span className="mini-dots"><i /></span> zrobiony{" "}
        <span className="mini-dots"><i className="is-plan" /></span> w planie{" "}
        <span className="mini-dots"><i className="is-rec" /></span> rekord
        {goal && (
          <>
            {" "}
            <span className="mini-dots"><i className="is-goal" /></span> termin celu
          </>
        )}
      </p>
      {pick && (items.length > 0 || dates.has(pick)) && (
        <ul className="mini-day-list">
          <li className="muted small first-cap">{fmtLong(pick)}</li>
          {done.get(pick)?.map((name, i) => (
            <li key={`d${i}`} className="done">
              <Icon name="check" size={14} /> {name}, zrobiony
            </li>
          ))}
          {items.map((x, i) => (
            <li key={i} className={x.kind}>
              <Icon
                name={
                  x.kind === "visit"
                    ? "cal"
                    : pick < today
                      ? "alert"
                      : x.run
                        ? "run"
                        : "dumbbell"
                }
                size={15}
              />{" "}
              {x.text}
              {x.kind !== "visit" && pick < today ? ", zaległy" : ""}
            </li>
          ))}
        </ul>
      )}
      {(nextVisit || lastRec || goal) && (
        <ul className="mini-key">
          {nextVisit && (
            <li>
              <Icon name="cal" size={20} tone="sky" />
              <span>
                <b className="first-cap">{fmtLong(nextVisit.date)}, {nextVisit.time}</b>
                <small>{nextVisit.kind ?? "trening z trenerem"}</small>
              </span>
            </li>
          )}
          {lastRec && (
            <li>
              <Icon name="trophy" size={20} tone="plum" />
              <span>
                <b>{lastRec.name}{num(lastRec.load) ? ` ${kgPl(num(lastRec.load)!)} kg` : ""}</b>
                <small>ostatni rekord, {fmtDay(lastRec.date)}</small>
              </span>
            </li>
          )}
          {goal && (
            <li>
              <Icon name="star" size={20} tone="plum" />
              <span>
                <b>{goal.title}</b>
                <small>cel, {goal.text}</small>
              </span>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}

/** Pomiary ciała dla podopiecznego: waga i obwody — zmiana od pierwszego pomiaru, przebieg i własny wpis. */
function BodyProgress({ client }: { client: Client }) {
  // skrót „Zapisz wagę” z ikony aplikacji otwiera od razu arkusz pomiaru
  const [adding, setAdding] = useState(() => takeIntent("weight"));
  // zakładka Postępy była już otwarta (zapamiętana), gdy przyszedł skrót: arkusz otwiera się mimo to
  useEffect(() => onIntent("weight", () => setAdding(true)), []);
  const ms = allMeasurements(client).sort((a, b) =>
    a.date.localeCompare(b.date),
  );
  const field = ms.some((m) => m.weight != null)
    ? "weight"
    : ms.some((m) => m.waist != null)
      ? "waist"
      : null;
  const vals = field ? ms.filter((m) => m[field] != null) : [];
  const waist = ms.filter((m) => m.waist != null);
  const wd =
    waist.length >= 2 ? waist[waist.length - 1].waist! - waist[0].waist! : null;
  return (
    <section className="acard ath-body" aria-label="Pomiary">
      {!field || !vals.length ? (
        <p className="muted small">
          Waga i obwody raz w tygodniu, rano na czczo.
        </p>
      ) : (
        <>
          <div className="body-kpis">
            <div>
              <span className="muted small">
                {field === "weight" ? "Waga" : "Talia"}
              </span>
              <strong className="big">
                {fnum(vals[vals.length - 1][field]!)}{" "}
                {field === "weight" ? "kg" : "cm"}
              </strong>
              {vals.length >= 2 &&
                (() => {
                  const d = vals[vals.length - 1][field]! - vals[0][field]!;
                  return (
                    <span className={`small ${d < 0 ? "ok-text" : ""}`}>
                      {d === 0
                        ? `bez zmian od ${fmtDay(vals[0].date)}`
                        : `${d > 0 ? "+" : ""}${fnum(d)} ${field === "weight" ? "kg" : "cm"} od ${fmtDay(vals[0].date)}`}
                    </span>
                  );
                })()}
            </div>
            {field === "weight" && wd != null && (
              <div>
                <span className="muted small">Talia</span>
                <strong className="big">
                  {fnum(waist[waist.length - 1].waist!)} cm
                </strong>
                <span className={`small ${wd < 0 ? "ok-text" : ""}`}>
                  {wd === 0
                    ? `bez zmian od ${fmtDay(waist[0].date)}`
                    : `${wd > 0 ? "+" : ""}${fnum(wd)} cm od ${fmtDay(waist[0].date)}`}
                </span>
              </div>
            )}
          </div>
          {field === "weight" && vals.length >= 2
            ? (() => {
                const t = weightTrend(ms);
                return (
                  <>
                    <p className="wt-summary">{weightTrendText(t)}</p>
                    <WeightTrendChart daily={t.daily} avg={t.avg} />
                    <p className="muted small wt-help">
                      Dzienne wahania 1–2 kg to woda i jedzenie. Patrz na
                      średnią z 7 dni.
                    </p>
                  </>
                );
              })()
            : vals.length >= 2 && (
                <LineChart
                  label={field === "weight" ? "Waga" : "Talia"}
                  series={[
                    {
                      label: field === "weight" ? "Waga (kg)" : "Talia (cm)",
                      pts: vals.map((m) => ({ x: m.date, y: m[field]! })),
                    },
                  ]}
                />
              )}
        </>
      )}
      <button
        className="btn btn-secondary btn-block"
        onClick={() => setAdding(true)}
      >
        <Icon name="plus" size={18} /> Dodaj pomiar
      </button>
      {adding && (
        <AddMeasurement client={client} onClose={() => setAdding(false)} />
      )}
    </section>
  );
}

const SELF_FIELDS: [
  "weight" | "waist" | "hips" | "chest" | "arm" | "thigh",
  string,
  string,
  number,
  number,
][] = [
  ["weight", "Waga", "kg", 25, 300],
  ["waist", "Talia (w pępku)", "cm", 40, 200],
  ["hips", "Biodra", "cm", 50, 200],
  ["chest", "Klatka", "cm", 50, 200],
  ["arm", "Ramię", "cm", 15, 70],
  ["thigh", "Udo", "cm", 30, 100],
];

function AddMeasurement({
  client,
  onClose,
}: {
  client: Client;
  onClose: () => void;
}) {
  const { addMeasurement, toast } = useStore();
  const [date, setDate] = useState(todayISO());
  const [v, setV] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  // 197: po zapisaniu ukrytej wagi zamiast liczby trzy kropki
  const [saved, setSaved] = useState<number | null>(null);
  const save = async () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
      return toast("Wybierz datę pomiaru.");
    if (date > todayISO())
      return toast("Data pomiaru nie może być w przyszłości.");
    const m: Measurement = { id: uid(), date, note: note.trim() || undefined };
    for (const [k, label, , min, max] of SELF_FIELDS) {
      if (!v[k]?.trim()) continue;
      const n = numIn(v[k], min, max);
      if (n == null)
        return toast(`${label}: wpisz liczbę od ${min} do ${max}.`);
      (m as unknown as Record<string, number>)[k] = n;
    }
    if (!SELF_FIELDS.some(([k]) => m[k] != null))
      return toast("Wpisz przynajmniej wagę albo jeden obwód.");
    setBusy(true);
    if (await addMeasurement(client.id, m)) {
      if (weightHidden(client) && m.weight != null) setSaved(m.weight);
      else onClose();
    }
    setBusy(false);
  };
  if (saved != null)
    return (
      <Sheet label="Waga zapisana" onClose={onClose}>
        <WeightSaved value={saved} onClose={onClose} />
      </Sheet>
    );
  return (
    <Sheet label="Nowy pomiar" onClose={onClose}>
      <SheetTop title="Nowy pomiar" onClose={onClose} />
      <div className="meas-form">
        <label className="field">
          <span>Data</span>
          <input
            className="input"
            type="date"
            value={date}
            max={todayISO()}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
        <p className="muted small meas-hint">Wypełnij tylko to, co mierzysz.</p>
        <div className="meas-grid">
          {SELF_FIELDS.map(([k, label, unit]) => (
            <label key={k} className="field">
              <span>{label}</span>
              <span className="unit-input">
                <input
                  className="input"
                  inputMode="decimal"
                  value={v[k] ?? ""}
                  placeholder="—"
                  onChange={(e) => setV({ ...v, [k]: e.target.value })}
                  aria-label={`${label} (${unit})`}
                />
                <i>{unit}</i>
              </span>
            </label>
          ))}
        </div>
        <label className="field">
          <span>Notatka (opcjonalnie)</span>
          <input
            className="input"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="np. rano, na czczo"
          />
        </label>
      </div>
      <button
        className="btn btn-primary btn-block"
        disabled={busy}
        onClick={() => void save()}
      >
        {busy ? "Zapisuję…" : "Zapisz pomiar"}
      </button>
    </Sheet>
  );
}

function Progress({ clientId }: { clientId: string }) {
  const { db } = useStore();
  const sessions = sessionsOf(db, clientId);
  const [tab, setTab] = useState<"est" | "dist">("est");
  const [showAll, setShowAll] = useState(false);
  const names = (() => {
    const cnt: Record<string, number> = {};
    for (const s of sessions)
      for (const e of s.exercises)
        if (exerciseE1(e) != null) cnt[e.name] = (cnt[e.name] || 0) + 1;
    return Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a]);
  })();
  const [ex, setEx] = useState<string | null>(null);
  const chosen = ex && names.includes(ex) ? ex : names[0];
  const series = chosen ? e1Series(sessions, chosen) : [];

  // Dystrybucja: RPE serii vs RPE sesji (ostatnie 4 tygodnie).
  const from = addDays(todayISO(), -27);
  const recent = sessions.filter((s) => s.date >= from);
  const setRpes: number[] = [];
  for (const s of recent)
    for (const e of s.exercises) {
      if (e.setsLog?.length)
        e.setsLog
          .filter((x) => !x.warmup && x.rpe != null)
          .forEach((x) => setRpes.push(x.rpe!));
      else if (num(e.rpe) != null)
        for (let i = 0; i < (repsN(e.sets) || 1); i++)
          setRpes.push(num(e.rpe)!);
    }
  const srpes = recent.map((s) => s.srpe).filter((x): x is number => x != null);
  const avg = (a: number[]) =>
    a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  const buckets = [
    ["≤6", (v: number) => v <= 6],
    ["7", (v: number) => v > 6 && v <= 7],
    ["8", (v: number) => v > 7 && v <= 8],
    ["9", (v: number) => v > 8 && v <= 9],
    ["10", (v: number) => v > 9],
  ] as const;
  const counts = buckets.map(
    ([l, f]) => [l, setRpes.filter(f).length] as const,
  );
  const maxC = Math.max(1, ...counts.map((c) => c[1]));

  return (
    <section className="acard">
      <div className="seg seg-sm">
        <button
          className={tab === "est" ? "active" : ""}
          aria-pressed={tab === "est"}
          onClick={() => setTab("est")}
        >
          Siła
        </button>
        <button
          className={tab === "dist" ? "active" : ""}
          aria-pressed={tab === "dist"}
          onClick={() => setTab("dist")}
        >
          Wysiłek
        </button>
      </div>
      {tab === "est" ? (
        names.length === 0 ? (
          <p className="muted small">
            Wykres pojawi się po pierwszych treningach z ciężarem.
          </p>
        ) : (
          <>
            <div className="between">
              <span
                className="muted small"
                title="Szacowany ciężar na 1 powtórzenie (e1RM), liczony z Twoich serii"
              >
                Szacowany maks. ciężar (1 powt.)
              </span>
              <strong className="text-cyan">
                {fnum(series[series.length - 1]?.y)} kg
              </strong>
            </div>
            <LineChart
              label={`e1RM ${chosen}`}
              series={[{ label: chosen, pts: series, tone: "cyan" }]}
              height={170}
            />
            <div className="chips">
              {(showAll ? names : names.slice(0, 6)).map((n) => (
                <button
                  key={n}
                  className={`chip ${n === chosen ? "active" : ""}`}
                  aria-pressed={n === chosen}
                  onClick={() => setEx(n)}
                >
                  {n}
                </button>
              ))}
              {names.length > 6 && (
                <button className="chip" onClick={() => setShowAll(!showAll)}>
                  {showAll ? "Mniej" : `+${names.length - 6} więcej`}
                </button>
              )}
            </div>
          </>
        )
      ) : (
        <>
          <div className="dist-cmp">
            <div>
              <span className="muted small">Średnie RPE serii</span>
              <strong className="big">
                {avg(setRpes) != null ? fx(avg(setRpes)!, 1) : "—"}
              </strong>
            </div>
            <div>
              <span className="muted small">Średnie RPE treningu</span>
              <strong className="big">
                {avg(srpes) != null ? fx(avg(srpes)!, 1) : "—"}
              </strong>
            </div>
          </div>
          <p className="muted small">
            Ostatnie 4 tygodnie · rozkład RPE serii roboczych
          </p>
          <div className="dist-bars">
            {counts.map(([l, c]) => (
              <div key={l} className="dist-col">
                <span className="small">{c}</span>
                <i style={{ height: `${(c / maxC) * 100}%` }} />
                <span className="muted small">{l}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function Workouts({
  plan,
  extra,
  plans,
  onPlan,
  sessions,
  nextId,
  onStart,
  onTrainer,
  client,
}: {
  plan: ReturnType<typeof currentPlan> | undefined;
  /** Dodatkowe treningi poza planem — w tej samej sekcji, osobną grupą. */
  extra?: Plan;
  plans?: ReturnType<typeof plansOf>;
  onPlan?: (id: string) => void;
  sessions: ReturnType<typeof sessionsOf>;
  nextId?: string;
  onStart: (workoutId: string, planId: string) => void;
  onTrainer?: (st: RunStart) => void;
  client: Client;
}) {
  const changed = changedIds(client, plan);
  const [preview, setPreview] = useState<{
    workout: PlanWorkout;
    planId: string;
  } | null>(null);
  const [shown, setShown] = useState<TrainingSession | null>(null);
  const [past, setPast] = useState(false);
  // porównanie tygodni: każdy trening z tygodniami obok siebie (plan i to, co zrobione) — jak u trenera
  const [cmp, setCmp] = useState(false);
  // lista zwinięta do nagłówka (nazwa planu); rozwinięcie zapamiętane na tym urządzeniu
  const openKey = `fitowa-ath-plan-open-${plan?.id ?? "extra"}`;
  const [open, setOpenState] = useState(() => {
    try {
      return localStorage.getItem(openKey) === "1";
    } catch {
      return false;
    }
  });
  const setOpen = (v: boolean) => {
    setOpenState(v);
    try {
      localStorage.setItem(openKey, v ? "1" : "0");
    } catch {
      // brak pamięci przeglądarki
    }
  };
  // zadane na dzień i już zrobione są w historii — z listy znikają; bez terminu zostają (do powtarzania)
  const extraWorkouts = (extra?.weeks.flatMap((w) => w.workouts) ?? []).filter(
    (k) => extraState(k, extra?.id, sessions, todayISO()).state !== "done",
  );
  if (!plan && extraWorkouts.length === 0) return null;
  // sesje od najnowszej; po „Ustaw daty od nowa” liczą się tylko treningi z nowego przejścia
  const done = (planId: string, id: string) =>
    sessions.find(
      (s) =>
        s.planId === planId &&
        s.workoutId === id &&
        (planId !== plan?.id || !plan || inPlanPass(plan, s)),
    )?.date;
  // Plan idzie po kolei: ✓ tylko dla jednostek przed „następną” (bieżące przejście planu); dalsze to poprzednie przejście.
  // plan przerobiony do końca — wszystkie ✓ zostają (nowe przejście ruszy od pierwszego treningu)
  const passDone = madeInPass(plan ?? null, sessions);
  // minione tygodnie (przed tygodniem następnej jednostki) — zwinięte
  const openWk = plan ? firstOpenWeek(plan.weeks, nextId) : 0;
  const item = (k: PlanWorkout, planId: string, isNext: boolean) => {
    const n = k.exercises.filter((e) => e.name).length;
    const dn = done(planId, k.id);
    // plan: ✓ tylko w bieżącym przejściu (jak u trenera); poza planem — dowolne wykonanie
    const doneNow =
      !!dn && !isNext && (planId !== plan?.id || passDone.has(k.id));
    const wk = plan?.weeks.find((w) => w.workouts.some((x) => x.id === k.id));
    const raw =
      planId === plan?.id && plan && wk
        ? workoutDate(plan, plan.weeks.indexOf(wk), k)
        : undefined;
    // następny: najbliższy realny termin (jak na „Dziś”); dalsze: data planu, o ile nie minęła (stare daty z poprzedniego przejścia — bez daty)
    const planned =
      isNext && plan && wk
        ? nextDate(plan, { week: wk, workout: k }, todayISO())
        : raw && (doneNow || raw >= todayISO())
          ? raw
          : undefined;
    return (
      <button
        key={k.id}
        className={`wo-item ${isNext ? "next" : ""} ${doneNow ? "done" : ""}`}
        disabled={!n}
        onClick={() => setPreview({ workout: k, planId })}
      >
        <span className="wo-st">
          {isNext ? (
            <Icon name="play" size={14} />
          ) : doneNow ? (
            <Icon name="check" size={16} />
          ) : (
            ""
          )}
        </span>
        <span className="wo-tx">
          <b>
            {k.name}
            {!doneNow && k.exercises.some((e) => changed.has(e.id)) && <i className="p7-sky" role="img" aria-label="zmienione" title="Zmienione w planie" />}
          </b>
          <span className="muted small">
            {n
              ? `${n} ${plural(n, "ćwiczenie", "ćwiczenia", "ćwiczeń")}`
              : "brak ćwiczeń"}
            {planned ? ` · ${fmtWeekdayDate(planned)}` : ""}
            {isNext
              ? ` · następny${dn ? ` (ostatnio ${fmtDay(dn)})` : ""}`
              : dn
                ? ` · ${doneNow && planId !== extra?.id ? "zrobione" : "ostatnio"} ${fmtDay(dn)}`
                : ""}
          </span>
        </span>
        <span className="wo-go">{n ? "Zobacz" : ""}</span>
      </button>
    );
  };
  return (
    <section className="acard ath-plan">
      <div className="between">
        <button
          type="button"
          className="ath-plan-toggle"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <Icon name={open ? "chevU" : "chevD"} size={16} />
          <h3>{plan?.name ?? "Treningi"}</h3>
        </button>
        {!open && nextId && plan ? (
          <span className="muted small">
            następny:{" "}
            {
              plan.weeks.flatMap((w) => w.workouts).find((k) => k.id === nextId)
                ?.name
            }
          </span>
        ) : null}
      </div>
      {open && plan && plans && onPlan && plans.length > 1 && (
        <select
          className="input input-sm ath-sel"
          value={plan.id}
          onChange={(e) => onPlan(e.target.value)}
          aria-label="Wybierz plan"
        >
          {plans.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
              {p.active ? " (aktywny)" : ""}
            </option>
          ))}
        </select>
      )}
      {open && plan && (
        <button
          type="button"
          className="btn btn-ghost btn-sm ath-plan-xlsx"
          onClick={() =>
            void downloadXlsx(
              xlsxName("plan", plan.name),
              planWorkbook(plan, undefined, sessions),
            )
          }
          title="Plan do Excela: każdy trening z tygodniami obok siebie, plan i to, co już zrobione"
        >
          <Icon name="download" size={16} /> Pobierz plan (Excel)
        </button>
      )}
      {open && plan && (
        <div className="ath-plan-view">
          <Seg
            options={["Lista", "Porównaj tygodnie"] as const}
            value={cmp ? "Porównaj tygodnie" : "Lista"}
            onChange={(v) => setCmp(v === "Porównaj tygodnie")}
            label="Widok planu"
          />
        </div>
      )}
      {open && plan && cmp && (
        <PlanTable
          plan={plan}
          done={madeInPass(plan, sessions)}
          sessions={sessions}
          nextId={nextId}
          nextDate={
            nextId
              ? nextDate(plan, nextWorkout(plan, sessions), todayISO())
              : undefined
          }
        />
      )}
      {open && plan && !cmp && openWk > 0 && (
        <button
          type="button"
          className="wk-past-toggle"
          aria-expanded={past}
          onClick={() => setPast(!past)}
        >
          <span>
            {past ? "Ukryj" : "Pokaż"} minione tygodnie ({openWk})
          </span>
          <Icon name={past ? "chevU" : "chevD"} size={16} />
        </button>
      )}
      {open &&
        !cmp &&
        plan?.weeks.map((w, wi) =>
          wi < openWk && !past ? null : (
            <div key={w.id} className={wi < openWk ? "wk-past" : ""}>
              <div className="wk-label">{w.name}</div>
              {w.workouts.map((k) => item(k, plan.id, nextId === k.id))}
            </div>
          ),
        )}
      {open && extra && extraWorkouts.length > 0 && (
        <div>
          <div className="wk-label">Poza planem</div>
          {extraWorkouts.map((k) => (
            <div key={k.id}>
              {item(k, extra.id, false)}
              {k.date && (
                <span
                  className={`muted small wo-due ${k.date < todayISO() ? "warn-text" : ""}`}
                >
                  {k.date < todayISO()
                    ? `zaległy, był na ${fmtDay(k.date)}`
                    : `na ${fmtDay(k.date)}`}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
      {preview && (
        <WorkoutPreview
          client={client}
          changed={changed}
          workout={preview.workout}
          done={done(preview.planId, preview.workout.id)}
          extra={preview.planId === extra?.id}
          session={sessions.find(
            (x) =>
              x.planId === preview.planId && x.workoutId === preview.workout.id,
          )}
          onClose={() => setPreview(null)}
          onShowDone={() => {
            const last = sessions.find(
              (x) =>
                x.planId === preview.planId &&
                x.workoutId === preview.workout.id,
            );
            if (last) setShown(last);
          }}
          onStart={() => {
            setPreview(null);
            onStart(preview.workout.id, preview.planId);
          }}
          onTrainer={
            onTrainer &&
            (() => {
              setPreview(null);
              onTrainer({
                planId: preview.planId,
                workoutId: preview.workout.id,
              });
            })
          }
        />
      )}
      {shown && <SessionSheet s={shown} onClose={() => setShown(null)} />}
    </section>
  );
}

/** Wybór dnia, na który podopieczny przenosi trening z planu (dziś + 13 dni). */
function MoveWorkoutSheet({
  name,
  current,
  today,
  onClose,
  onPick,
}: {
  name: string;
  current?: string;
  today: string;
  onClose: () => void;
  onPick: (date: string) => void;
}) {
  const days = Array.from({ length: 14 }, (_, i) => addDays(today, i));
  return (
    <Sheet label={`Przenieś „${name}”`} onClose={onClose}>
      <p className="muted small">
        Wybierz dzień na ten trening. Kolejne treningi zostają na swoich dniach.
      </p>
      <div className="move-days">
        {days.map((d) => (
          <button
            key={d}
            type="button"
            className={`btn btn-secondary move-day ${d === current ? "is-current" : ""}`}
            disabled={d === current}
            onClick={() => onPick(d)}
          >
            {dayWord(d, today)}
          </button>
        ))}
      </div>
    </Sheet>
  );
}
