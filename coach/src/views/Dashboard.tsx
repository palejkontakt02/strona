import { LimitQuestions } from "../components/HealthLimits";
import { useEffect, useState, type ReactNode } from "react";
import { BackupReminder } from "../components/MoneyExtras";
import { AttentionCard, DaySpanLine, VisitBriefLine, WeekReviewCard } from "./dash/DashExtras";
import {
  Avatar,
  Card,
  Dot,
  Empty,
  Icon,
  IconBtn,
  Kpi,
  Modal,
  Tag,
} from "../components/ui";
import {
  allPayments,
  apptStart,
  clientById,
  groupOf,
  lastSessionDate,
  paymentLabel,
  parallelPlansOf,
  plansOf,
  sessionsOf,
  type PaymentRow,
} from "../data/ops";
import { put } from "../data/db";
import { needsReview, sessionVideos } from "../data/videos";
import { markPaid } from "../data/payActions";
import { useStore } from "../data/store";
import { ago, fmtDate, fmtDay, fmtLong, plural, pln } from "../format";
import { clientAlerts } from "../lib/alerts";
import { skipAlerts } from "../lib/plan";
import { dropReasons } from "../lib/adherence";
import { healthFlags, trainerNotesOf } from "./client/Health";
import { isOverdue, packageStatus, PACKAGE_WARN_AT } from "../lib/billing";
import { addDays, daysBetween, todayISO, weekStart } from "../lib/dates";
import { useNav } from "../nav";
import { SwipeRow } from "../components/SwipeRow";
import { ApptStatusTag } from "./CalendarView";
import { LocationTag, locStyle } from "../components/location";
import { clubAmount, clubOutstanding, clubSessions } from "../lib/club";
import { weekLabel } from "../lib/comms";
import { useSendMessage } from "../components/Chat";
import type { Appointment, Client } from "../domain";
import { openInbox } from "./Inbox";
import { PromisedCard } from "./dash/PromisedCard";
import { REVIEW_LABEL, reviewQueue } from "../lib/reviewQueue";
import { dm, dueBuckets, plansToRenew, weekReports } from "../lib/dashboard";
import { ReportRow } from "../components/WeeklyReport";
import { SheetPendingCard } from "../components/GoogleSheets";
import { MoveApptBar } from "../components/MoveAppt";
import { nextAppointment } from "../lib/moveAppt";
import { reportsDesc } from "../lib/comms";
import { weekSummary } from "../lib/freeSlots";
import { useTrainerProfile } from "../data/trainerProfile";
import { openLeads } from "./Leads";
import { ReviewAskBody, useReviewAsk } from "./ReviewAsk";
import { UrgentDashCard } from "./UrgentList";
import { StartPendingCard } from "../components/StartChecklist";
import { PauseDashCards } from './client/Pause';
import { RecontactDashCards } from './client/Recontact';
import { First90DashCard } from './client/First90';
import { ShowcaseButton } from '../components/Showcase';
import { ProgressDashCard } from "./ProgressBoard";
import { MonthGoalsCard } from "./MonthGoals";
import { CloseDayCard } from "./dash/CloseDay";
import { DayPocketCard } from "./dash/DayPocket";
import { DayNoteHero } from "./calendar/DayNote";

/** Zgodność z zapytaniem CSS (np. telefon) — aktualizowana przy zmianie rozmiaru okna. */
export function useMedia(query: string): boolean {
  const get = () =>
    typeof matchMedia === "function" && matchMedia(query).matches;
  const [on, setOn] = useState(get);
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const m = matchMedia(query);
    const fn = () => setOn(m.matches);
    m.addEventListener?.("change", fn);
    return () => m.removeEventListener?.("change", fn);
  }, [query]);
  return on;
}

const FOLD_KEY = "fitowa-dash-folds";
/** Rozwinięte sekcje Pulpitu (telefon: „Więcej”, „Jutro”) — zapamiętane na tym urządzeniu. */
function useFolds(): [
  Record<string, boolean>,
  (id: string) => void,
  (id: string, v: boolean) => void,
] {
  const [open, setOpen] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem(FOLD_KEY) || "{}") as Record<
        string,
        boolean
      >;
    } catch {
      return {};
    }
  });
  const set = (id: string, v: boolean) =>
    setOpen((o) => {
      const n = { ...o, [id]: v };
      try {
        localStorage.setItem(FOLD_KEY, JSON.stringify(n));
      } catch {
        // bez zapamiętania
      }
      return n;
    });
  const toggle = (id: string) =>
    setOpen((o) => {
      const n = { ...o, [id]: !o[id] };
      try {
        localStorage.setItem(FOLD_KEY, JSON.stringify(n));
      } catch {
        // bez zapamiętania
      }
      return n;
    });
  return [open, toggle, set];
}

/** Zwijana sekcja (telefon): nagłówek z liczbą, treść po rozwinięciu. */
function Fold({
  id,
  title,
  badge,
  tone,
  open,
  onToggle,
  className = "",
  children,
}: {
  id: string;
  title: string;
  badge?: ReactNode;
  tone?: "danger" | "warn";
  open: boolean;
  onToggle: (id: string) => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`card dash-fold ${open ? "is-open" : ""} ${className}`}>
      <button
        type="button"
        className="dash-fold-head"
        aria-expanded={open}
        onClick={() => onToggle(id)}
      >
        <span className="dash-fold-title">{title}</span>
        {badge != null && badge !== "" && (
          <span className={`dash-fold-badge${tone ? ` tone-${tone}` : ""}`}>
            {badge}
          </span>
        )}
        <span className="dash-fold-chev" aria-hidden>
          <Icon name="chevD" size={16} />
        </span>
      </button>
      {open && <div className="dash-fold-body">{children}</div>}
    </section>
  );
}

interface Sec {
  id: string;
  title: string;
  className: string;
  body: ReactNode;
  action?: ReactNode;
  /** Krótka informacja w zwiniętym nagłówku (telefon). */
  badge?: ReactNode;
  tone?: "danger" | "warn";
}

export function Dashboard() {
  const { db, apply, toast, leads } = useStore();
  const { openClient, openModal, startLive, go } = useNav();
  // nowe zgłoszenia ze strony / wpisy w „Zainteresowani” (Podopieczni)
  const newLeads = (leads ?? []).filter((l) => l.status === "nowe");
  // „Dobry moment na opinię”: jedna osoba (rekord, pół roku współpracy, koniec pakietu)
  const reviewAsk = useReviewAsk();
  const { profile } = useTrainerProfile();
  const phone = useMedia("(max-width: 1000px)");
  const [folds, toggleFold, setFold] = useFolds();
  const clubs = db.locations.filter((l) => l.kind === "klub");
  const today = todayISO();
  const [showAllAlerts, setShowAllAlerts] = useState(false);
  // telefon: kafle pod „Dziś” (jak na stronie głównej); stuknięty kafel rozwija swoją sekcję pod spodem
  const [tile, setTile] = useState<"alerts" | "msgs" | "review" | null>(null);
  const pickTile = (t: "alerts" | "msgs" | "review") => {
    setTile((cur) => (cur === t ? null : t));
    setTimeout(() => document.getElementById("dash-tile-body")?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 60);
  };
  const [showAllToday, setShowAllToday] = useState(false);
  const [showAllRenew, setShowAllRenew] = useState(false);
  // raport tygodniowy otwarty z pulpitu: od razu z odpowiedzią i „Przeczytany”
  const [reportView, setReportView] = useState<{ cid: string; rid: string } | null>(null);
  const active = db.clients.filter((c) => c.status === "aktywny");

  const todayAppts = db.appointments
    .filter((a) => a.date === today && a.status !== "cancel")
    .sort((a, b) => a.time.localeCompare(b.time));
  const tomorrow = addDays(today, 1);
  const tomorrowAppts = db.appointments
    .filter((a) => a.date === tomorrow && a.status !== "cancel")
    .sort((a, b) => a.time.localeCompare(b.time));
  const now = new Date();
  const wk = weekSummary(
    db.appointments,
    today,
    now.getHours() * 60 + now.getMinutes(),
    profile.workHours,
    profile.vacation,
  );
  const week = db.sessions.filter(
    (s) => s.date > addDays(today, -7) && s.date <= today,
  ).length;
  const payments = allPayments(db);
  const month = today.slice(0, 7);
  const paidThisMonth = payments
    .filter(
      (p) => p.status === "paid" && (p.paidDate || p.date).startsWith(month),
    )
    .reduce((a, p) => a + p.amount, 0);
  const overdue = payments.filter((p) => isOverdue(p, today));
  const dues = dueBuckets(payments, today);

  const alerts = active.flatMap((c) =>
    clientAlerts(
      c,
      sessionsOf(db, c.id),
      today,
      [...healthFlags(trainerNotesOf(db.trainer_notes, c.id).health, c.intake), ...skipAlerts(plansOf(db, c.id), today, sessionsOf(db, c.id))],
    ).map((a) => ({ ...a, client: c })),
  );
  alerts.sort((a, b) => (a.level === b.level ? 0 : a.level === "red" ? -1 : 1));

  const packages = active
    .map((c) => ({ c, pk: packageStatus(c, sessionsOf(db, c.id)) }))
    .filter(
      (x) =>
        x.pk &&
        x.pk.left <= PACKAGE_WARN_AT &&
        (x.c.billing === "pakiet" || !x.c.billing),
    )
    .sort((a, b) => a.pk!.left - b.pk!.left);

  // „Odpada”: plan (opuszczone zaplanowane treningi), bez planu 10+ dni bez treningu, 2 raporty z rzędu
  const idle = active
    .map((c) => {
      const last = lastSessionDate(db, c.id);
      const fresh =
        !last &&
        !db.appointments.some((a) => a.clientId === c.id && a.status === "planned" && a.date >= today);
      const reasons = dropReasons(c, [...plansOf(db, c.id), ...parallelPlansOf(db, c.id)], sessionsOf(db, c.id), today, last ?? undefined);
      if (fresh) reasons.push({ level: "yellow", text: "Jeszcze bez treningu i bez wizyty" });
      return { c, last, reasons };
    })
    .filter((x) => x.reasons.length > 0)
    .sort((a, b) => Number(b.reasons.some((r) => r.level === "red")) - Number(a.reasons.some((r) => r.level === "red")) || (a.last || "").localeCompare(b.last || ""));

  const recent = [...db.sessions]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 6);
  const renew = plansToRenew(db.clients, db.plans, today, 7, db.sessions);

  const kpis = (
    <div className="kpi-grid kpi-strip">
      <Kpi
        label="Aktywni podopieczni"
        value={active.length}
        sub={`${db.clients.length} łącznie`}
      />
      <Kpi
        label="Treningi, 7 dni"
        value={week}
        sub={plural(week, "trening", "treningi", "treningów")}
      />
      <Kpi label="Wpłaty w tym miesiącu" value={pln(paidThisMonth)} />
      <Kpi
        onClick={() => {
          try {
            sessionStorage.setItem("payments-filter", "Zaległe");
          } catch {
            /* bez sessionStorage — zwykłe przejście */
          }
          go("Płatności");
        }}
        label="Zaległości"
        value={pln(overdue.reduce((a, p) => a + p.amount, 0))}
        sub={
          overdue.length
            ? `${overdue.length} ${plural(overdue.length, "płatność", "płatności", "płatności")} po terminie`
            : "brak"
        }
        tone={overdue.length ? "danger" : undefined}
      />
    </div>
  );

  const shortName = (id: string) => clientById(db, id)?.name ?? "—";
  // najbliższa wizyta (trwa albo przed Tobą) — tylko ona ma czarne „Prowadź”; pozostałe wiersze otwierają szczegóły
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const toMin = (t: string) => {
    const [h, m] = t.split(":").map(Number);
    return (h || 0) * 60 + (m || 0);
  };
  const nearestId = (
    todayAppts.find(
      (a) =>
        !a.kind &&
        a.status === "planned" &&
        toMin(a.time) + (a.duration || 60) > nowMin,
    )
  )?.id;

  // notatka na dziś, a pod nią: zamknięcie dnia i „cały dzień w kieszeni”
  const dayTop = (
    <>
      <DayNoteHero date={today} appts={todayAppts} nowMin={nowMin} />
      <CloseDayCard nowMin={nowMin} />
      <DayPocketCard />
    </>
  );

  const todayCard = (
    <Card
      title={`Dziś w kalendarzu${todayAppts.length > 6 ? ` (${todayAppts.length})` : ""}`}
      className="span-2 dash-today"
    >
      {todayAppts.length === 0 ? (
        <Empty>Brak wizyt na dziś.</Empty>
      ) : (
        <>
        <DaySpanLine appts={todayAppts} />
        <ul className="rows">
          {/* dużo wizyt: najpierw te, które jeszcze przed Tobą (reszta po rozwinięciu) */}
          {(showAllToday || todayAppts.length <= 8
            ? todayAppts
            : (todayAppts.filter((a) => a.status === "planned").length
                ? todayAppts.filter((a) => a.status === "planned")
                : todayAppts
              ).slice(0, 6)
          ).map((a) => {
            const c = clientById(db, a.clientId);
            const nearest = a.id === nearestId;
            const pr = groupOf(db.appointments, a).filter(
              (x) => x.id !== a.id && x.status !== "cancel",
            );
            const saved =
              a.sessionId && db.sessions.find((x) => x.id === a.sessionId);
            // po czasie i bez zapisu — „Zapisz trening po fakcie”
            const late =
              (a.status === "planned" &&
                !nearest &&
                toMin(a.time) + (a.duration || 60) <= nowMin) ||
              (a.status === "done" && !a.sessionId);
            // zaplanowana wizyta: przesunięcie w lewo odsłania „Przenieś” i „Odwołaj” (jak w Poczcie na iPhonie)
            const swipeable = a.status === "planned";
            const Row = swipeable ? "div" : "li";
            const row = (
              <Row
                key={a.id}
                className={`row dash-visit ${nearest && !a.kind ? "is-nearest" : ""}`}
                data-status={a.status}
              >
                <button
                  type="button"
                  className="dash-visit-main"
                  onClick={() => openModal({ kind: "appt", appt: a })}
                  aria-label={`${a.time} ${c?.name ?? ""}: szczegóły wizyty`}
                >
                  <span className="row-time">{a.time}</span>
                  <span className="grow row-main">
                    <span className="dash-visit-name ellipsis">
                      {c?.name ?? "—"}
                    </span>
                    {pr.length > 0 && (
                      <span
                        className="muted small nowrap"
                        title="Trening w parze, „Prowadź” otwiera obie osoby"
                      >
                        <Icon name="users" size={13} /> +{" "}
                        {pr
                          .map(
                            (x) =>
                              clientById(db, x.clientId)?.name.split(" ")[0] ??
                              "—",
                          )
                          .join(", ")}
                      </span>
                    )}
                    {a.kind && <span className="visit-kind-tag">{a.kind}</span>}
                    <LocationTag id={a.locationId} short />
                    <VisitBriefLine a={a} />
                  </span>
                  {a.status !== "planned" && <ApptStatusTag status={a.status} />}
                </button>
                {nearest && !a.kind && (
                  <button
                    className="btn btn-primary btn-sm"
                    onClick={() => startLive(a.clientId, a.id, undefined, apptStart(a))}
                    title="Prowadź trening na żywo, seria po serii"
                    aria-label="Prowadź trening"
                  >
                    <Icon name="play" size={14} />{" "}
                    <span className="hide-xs">Prowadź trening</span>
                  </button>
                )}
                {(nearest || late) && !a.kind && (
                  <IconBtn
                    icon="edit"
                    label="Wpisz wykonany trening"
                    onClick={() =>
                      openModal({
                        kind: "session",
                        appt: a,
                        clientId: a.clientId,
                        date: a.date,
                      })
                    }
                  />
                )}
                {saved && (
                  <IconBtn
                    icon="eye"
                    label="Pokaż zapisany trening"
                    onClick={() =>
                      openModal({ kind: "session", session: saved })
                    }
                  />
                )}
              </Row>
            );
            return swipeable ? (
              <SwipeRow
                key={a.id}
                label={`Akcje wizyty: ${c?.name ?? ""}`}
                actions={[
                  {
                    label: "Przenieś",
                    run: () => openModal({ kind: "appt", appt: a }),
                  },
                  {
                    label: "Odwołaj",
                    tone: "danger",
                    run: () =>
                      void apply(
                        [put("appointments", { ...a, status: "cancel" })],
                      ).then((ok) => {
                        if (ok)
                          toast(
                            `Odwołano wizytę ${a.time}: ${c?.name ?? ""}.`,
                            {
                              label: "Cofnij",
                              run: () =>
                                void apply(
                                  [put("appointments", a)],
                                  "Przywrócono wizytę.",
                                ),
                            },
                          );
                      }),
                  },
                ]}
              >
                {row}
              </SwipeRow>
            ) : (
              row
            );
          })}
        </ul>
        </>
      )}
      {todayAppts.length > 8 && (
        <button
          className="btn btn-ghost btn-sm"
          onClick={() => setShowAllToday(!showAllToday)}
        >
          {showAllToday
            ? "Pokaż mniej"
            : `Pokaż wszystkie wizyty (${todayAppts.length})`}
        </button>
      )}
      <div className="dash-ahead">
        <button
          type="button"
          className="dash-ahead-head"
          aria-expanded={!!folds.tomorrow}
          onClick={() => toggleFold("tomorrow")}
        >
          <span className="dash-ahead-title">Jutro</span>
          <span className="muted small">
            {tomorrowAppts.length
              ? `${tomorrowAppts.length} ${plural(tomorrowAppts.length, "wizyta", "wizyty", "wizyt")}${tomorrowAppts.length ? ` · od ${tomorrowAppts[0].time}` : ""}`
              : "brak wizyt"}
          </span>
          <span className="dash-fold-chev" aria-hidden>
            <Icon name="chevD" size={16} />
          </span>
        </button>
        {folds.tomorrow && tomorrowAppts.length > 0 && (
          <ul className="rows dash-tomorrow">
            {tomorrowAppts.map((a: Appointment) => (
              <li key={a.id} className="row">
                <span className="row-time">{a.time}</span>
                <button
                  className="link grow ellipsis"
                  onClick={() => openClient(a.clientId)}
                >
                  {shortName(a.clientId)}
                </button>
                <LocationTag id={a.locationId} short />
                <IconBtn
                  icon="cal"
                  label="Szczegóły wizyty"
                  onClick={() => openModal({ kind: "appt", appt: a })}
                />
              </li>
            ))}
          </ul>
        )}
        <button
          type="button"
          className="dash-week-line"
          onClick={() => go("Kalendarz")}
          title="Otwórz kalendarz"
        >
          <Icon name="cal" size={14} /> <span>{wk.label}</span>
        </button>
      </div>
    </Card>
  );

  const msgsCard = (() => {
    const notes = db.clients
      .flatMap((c) =>
        (c.inbox ?? [])
          .filter((n) => !n.read && !n.hidden)
          .map((n) => ({ c, n })),
      )
      .sort((a, b) => (b.n.at || "").localeCompare(a.n.at || ""));
    if (!notes.length) return null;
    // jedna pozycja na podopiecznego (najnowsza wiadomość na górze), szybka odpowiedź w wierszu
    const groups = [...new Map(notes.map((x) => [x.c.id, x.c])).values()].map(
      (c) => ({ c, ns: notes.filter((x) => x.c.id === c.id).map((x) => x.n) }),
    );
    return (
      <Card
        title={`Wiadomości od podopiecznych (${notes.length})`}
        className="span-2 dash-msgs"
        action={
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => openInbox(go)}
          >
            Wszystkie
          </button>
        }
      >
        <ul className="rows dash-msg-groups">
          {groups.slice(0, 5).map(({ c, ns }) => (
            <li key={c.id} className="row row-top dash-msg-group">
              <div className="grow">
                <div className="dash-msg-who">
                  <button
                    className="link"
                    onClick={() => openInbox(go, { clientId: c.id })}
                  >
                    {c.name}
                  </button>
                  {ns.length > 1 && (
                    <span className="nav-badge">{ns.length}</span>
                  )}
                  <span className="muted small">
                    {" "}
                    ·{" "}
                    {new Date(ns[0].at).toLocaleString("pl-PL", {
                      day: "numeric",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </div>
                {ns.slice(0, 2).map((n) => (
                  <div key={n.id} className="dash-msg-line">
                    {(n.ref?.sessionId || n.sessionId) && (
                      <Icon name="dumbbell" size={13} />
                    )}
                    {n.media?.length ? (
                      <Icon
                        name={
                          n.media[0].kind === "video"
                            ? "cam"
                            : n.media[0].kind === "audio"
                              ? "mic"
                              : "image"
                        }
                        size={13}
                      />
                    ) : null}
                    <span className="small ellipsis-2">{n.text}</span>
                  </div>
                ))}
                {ns.length > 2 && (
                  <div className="muted small">
                    + {ns.length - 2} {plural(ns.length - 2, "wcześniejsza", "wcześniejsze", "wcześniejszych")}
                  </div>
                )}
                <QuickReply client={c} />
                <div className="row-links">
                  <button
                    className="link small"
                    onClick={() => openInbox(go, { clientId: c.id })}
                  >
                    Rozmowa
                  </button>
                  {(() => {
                    const hit = ns.find((n) => {
                      const id = n.ref?.sessionId ?? n.sessionId;
                      return id && db.sessions.some((x) => x.id === id);
                    });
                    const sid = hit
                      ? (hit.ref?.sessionId ?? hit.sessionId)
                      : undefined;
                    return sid ? (
                      <button
                        className="link small"
                        onClick={() =>
                          openModal({
                            kind: "review",
                            sessionId: sid,
                            exIndex: hit?.ref?.exIndex,
                          })
                        }
                      >
                        Zobacz trening
                      </button>
                    ) : null;
                  })()}
                  <button
                    className="link small muted"
                    onClick={() =>
                      apply([
                        put("clients", {
                          ...c,
                          inbox: (c.inbox ?? []).map((x) => ({
                            ...x,
                            read: true,
                          })),
                        }),
                      ])
                    }
                  >
                    <Icon name="check" size={14} /> Przeczytane
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
        {groups.length > 5 && (
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => openInbox(go)}
          >
            I jeszcze {groups.length - 5}: wszystkie rozmowy
          </button>
        )}
      </Card>
    );
  })();

  const videosCard = (() => {
    // nagrania serii, których trener jeszcze nie obejrzał (ostatnie 30 dni)
    const from = addDays(today, -30);
    const todo = db.sessions
      .filter((x) => x.date >= from && needsReview(x))
      .sort(
        (a, b) =>
          b.date.localeCompare(a.date) ||
          (b.createdAt ?? "").localeCompare(a.createdAt ?? ""),
      );
    if (!todo.length) return null;
    return (
      <Card
        title={`Nagrania do obejrzenia (${todo.length})`}
        className="span-2 dash-videos"
      >
        <ul className="rows">
          {todo.slice(0, 8).map((x) => {
            const c = clientById(db, x.clientId);
            const n = sessionVideos(x).length;
            return (
              <li key={x.id} className="row">
                <span className="row-time">{fmtDay(x.date)}</span>
                <div className="grow row-main">
                  <b className="ellipsis">{c?.name ?? "—"}</b>
                  <span className="muted small ellipsis">
                    {x.workoutName || "Trening"} · <Icon name="cam" size={13} />{" "}
                    {n}
                    {x.notes ? " · ma notatkę" : ""}
                  </span>
                </div>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => openModal({ kind: "review", sessionId: x.id })}
                >
                  <Icon name="play" size={14} />{" "}
                  <span className="hide-xs">Obejrzyj</span>
                </button>
              </li>
            );
          })}
        </ul>
      </Card>
    );
  })();

  const overdueApptsCard = (() => {
    // zaplanowane wizyty z ostatnich 2 tygodni, które nie zostały rozliczone
    const from = addDays(today, -14);
    const overdueAppts = db.appointments
      .filter((a) => a.status === "planned" && a.date < today && a.date >= from)
      .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
    if (!overdueAppts.length) return null;
    return (
      <Card
        title={`Do uzupełnienia (${overdueAppts.length})`}
        className="span-2 dash-overdue"
      >
        <p className="muted small">
          Zapisz trening albo oznacz odwołanie.
        </p>
        <ul className="rows">
          {overdueAppts.slice(0, 8).map((a) => {
            const c = clientById(db, a.clientId);
            return (
              <li key={a.id} className="row">
                <span className="row-time">
                  {fmtDay(a.date)} {a.time}
                </span>
                <button
                  className="link grow"
                  onClick={() => c && openClient(c.id)}
                >
                  {c?.name ?? "—"}
                </button>
                {a.kind ? (
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => void apply([put("appointments", { ...a, status: "done" })], `${a.kind}: odbyta.`)}
                  >
                    {a.kind}: odbyta
                  </button>
                ) : (
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() =>
                    openModal({
                      kind: "session",
                      appt: a,
                      clientId: a.clientId,
                      date: a.date,
                    })
                  }
                >
                  Wpisz jako odbyty
                </button>
                )}
                <IconBtn
                  icon="cal"
                  label="Szczegóły wizyty"
                  onClick={() => openModal({ kind: "appt", appt: a })}
                />
              </li>
            );
          })}
        </ul>
      </Card>
    );
  })();

  const reviewCard = (() => {
    const q = reviewQueue(db.clients, db.sessions, today);
    if (!q.length) return null;
    const kinds = [...new Set(q.map((x) => x.kind))];
    return (
      <Card
        title={`Do przejrzenia (${q.length})`}
        className="dash-review"
        action={
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => openInbox(go, { tab: "Do przejrzenia" })}
          >
            Przejrzyj
          </button>
        }
      >
        <p className="small muted">
          Z ostatnich 7 dni:{" "}
          {kinds.map((k) => REVIEW_LABEL[k].toLowerCase()).join(", ")}.
        </p>
      </Card>
    );
  })();

  // sygnały: jedna pozycja na osobę (kilka sygnałów w jednej linii), czerwone najpierw
  const alertGroups = [
    ...new Map(alerts.map((a) => [a.client.id, a.client])).values(),
  ]
    .map((client) => ({
      client,
      items: alerts.filter((a) => a.client.id === client.id),
    }))
    .sort(
      (a, b) =>
        Number(b.items.some((x) => x.level === "red")) -
        Number(a.items.some((x) => x.level === "red")),
    );
  // przy sygnale: od razu „Napisz” i „Umów”, bez wchodzenia w kartę
  const alertActs = (cid: string) => (
    <span className="row-actions dash-alert-acts">
      <IconBtn icon="mail" label="Napisz" onClick={() => openInbox(go, { clientId: cid })} />
      <IconBtn icon="cal" label="Umów wizytę" onClick={() => openModal({ kind: "appt", clientId: cid })} />
    </span>
  );
  const alertList = (
    <>
      <ul className="rows">
        {(showAllAlerts ? alertGroups : alertGroups.slice(0, 5)).map(
          ({ client, items }) => (
            <li key={client.id} className="row row-top">
              <Dot
                tone={items.some((a) => a.level === "red") ? "danger" : "warn"}
              />
              <div className="grow">
                <button
                  className="link"
                  onClick={() => openClient(client.id, "Monitoring")}
                >
                  {client.name}
                </button>
                <div className="small muted ellipsis-2">
                  {items.map((a) => a.text).join(" · ")}
                </div>
              </div>
              {alertActs(client.id)}
            </li>
          ),
        )}
      </ul>
      {alertGroups.length > 5 && (
        <button
          className="btn btn-ghost btn-sm"
          onClick={() => setShowAllAlerts(!showAllAlerts)}
        >
          {showAllAlerts
            ? "Pokaż mniej"
            : `Pokaż wszystkie (${alertGroups.length})`}
        </button>
      )}
    </>
  );

  const alertsCard = (() => {
    // jedna pozycja na osobę (kilka sygnałów w jednej linii), czerwone najpierw
    const groups = [
      ...new Map(alerts.map((a) => [a.client.id, a.client])).values(),
    ]
      .map((client) => ({
        client,
        items: alerts.filter((a) => a.client.id === client.id),
      }))
      .sort(
        (a, b) =>
          Number(b.items.some((x) => x.level === "red")) -
          Number(a.items.some((x) => x.level === "red")),
      );
    return (
      <Card
        title={`Sygnały ostrzegawcze${groups.length ? ` (${groups.length})` : ""}`}
        className="dash-alerts"
      >
        {groups.length === 0 ? (
          <Empty>Wszystko w normie.</Empty>
        ) : (
          <ul className="rows">
            {(showAllAlerts ? groups : groups.slice(0, 5)).map(
              ({ client, items }) => (
                <li key={client.id} className="row row-top">
                  <Dot
                    tone={
                      items.some((a) => a.level === "red") ? "danger" : "warn"
                    }
                  />
                  <div className="grow">
                    <button
                      className="link"
                      onClick={() => openClient(client.id, "Monitoring")}
                    >
                      {client.name}
                    </button>
                    <div className="small muted ellipsis-2">
                      {items.map((a) => a.text).join(" · ")}
                    </div>
                  </div>
                  {alertActs(client.id)}
                </li>
              ),
            )}
          </ul>
        )}
        {groups.length > 5 && (
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => setShowAllAlerts(!showAllAlerts)}
          >
            {showAllAlerts
              ? "Pokaż mniej"
              : `Pokaż wszystkie (${groups.length})`}
          </button>
        )}
      </Card>
    );
  })();

  /* ---- sekcje „Więcej” (telefon: zwijane) ---- */
  const secs: Sec[] = [];

  if (renew.length)
    secs.push({
      id: "renew",
      title: `Plany do odnowienia (${renew.length})`,
      className: "dash-renew",
      badge: renew.some((r) => r.ended)
        ? (() => { const n = renew.filter((r) => r.ended).length; return `${n} ${plural(n, "zakończony", "zakończone", "zakończonych")}`; })()
        : `${renew.length}`,
      tone: renew.some((r) => r.ended) ? "warn" : undefined,
      body: (
        <>
          <ul className="rows">
            {(showAllRenew ? renew : renew.slice(0, 6)).map((r) => (
              <li key={r.client.id} className="row">
                <div className="grow row-main">
                  <button
                    className="link ellipsis"
                    onClick={() => openClient(r.client.id, "Plan")}
                  >
                    {r.client.name}
                  </button>
                  <span
                    className={`small ellipsis ${r.ended ? "dash-renew-ended" : "muted"}`}
                  >
                    {r.plan.name} ·{" "}
                    {r.late
                      ? `po terminie, w toku · tydz. ${r.late.week}/${r.late.total}`
                      : r.ended
                      ? `zakończony ${dm(r.end)}`
                      : r.daysLeft === 0
                        ? "kończy się dziś"
                        : `do ${dm(r.end)} (za ${r.daysLeft} ${plural(r.daysLeft, "dzień", "dni", "dni")})`}
                  </span>
                </div>
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => openClient(r.client.id, "Plan")}
                  title="Karta podopiecznego, zakładka Plan: przycisk „Następny blok”"
                >
                  Następny blok
                </button>
              </li>
            ))}
          </ul>
          {renew.length > 6 && (
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => setShowAllRenew(!showAllRenew)}
            >
              {showAllRenew
                ? "Pokaż mniej"
                : `Pokaż wszystkie (${renew.length})`}
            </button>
          )}
        </>
      ),
    });

  {
    // raporty: liczone za poprzedni pełny tydzień (wymagany od poniedziałku); bieżący — osobno, jako „wcześniej”
    const rs = weekReports(db.clients, today);
    if (rs.expected.length || rs.unread.length || rs.earlyUnread.length)
      secs.push({
        id: "reports",
        title: `Raporty tygodnia: ${rs.sent.length} z ${rs.expected.length} przysłało`,
        className: "span-2 dash-reports",
        badge:
          rs.unread.length + rs.earlyUnread.length
            ? `${rs.unread.length + rs.earlyUnread.length} ${plural(rs.unread.length + rs.earlyUnread.length, "nowy", "nowe", "nowych")}`
            : rs.missing.length
              ? `brak: ${rs.missing.length}`
              : "",
        tone: rs.missing.length ? "warn" : undefined,
        body: (
          <>
            <p className="muted small">Tydzień {weekLabel(rs.week)}</p>
            {rs.unread.length > 0 && (
              <ul className="rows">
                {rs.unread.slice(0, 5).map(({ c, r }) => (
                  <li key={r.id} className="row">
                    <Tag tone="warn">nowy</Tag>
                    <button
                      className="link grow ellipsis"
                      onClick={() => setReportView({ cid: c.id, rid: r.id })}
                    >
                      {c.name}
                    </button>
                    <span className="small muted nowrap">
                      {weekLabel(r.week)}
                      {r.weight != null
                        ? ` · ${String(r.weight).replace(".", ",")} kg`
                        : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {rs.missing.length > 0 && (
              <p className="small dash-missing">
                <span className="muted">Nie przysłali: </span>
                {rs.missing.map((c, i) => (
                  <span key={c.id}>
                    {i > 0 && ", "}
                    <button
                      className="link"
                      onClick={() => openClient(c.id, "Przegląd")}
                    >
                      {c.name}
                    </button>
                  </span>
                ))}
              </p>
            )}
            {rs.early.length > 0 && (
              <p className="small dash-early">
                <span className="muted">
                  Za bieżący tydzień ({weekLabel(rs.current)}) już
                  przysłali:{" "}
                </span>
                {rs.early.map((c, i) => (
                  <span key={c.id}>
                    {i > 0 && ", "}
                    <button
                      className="link"
                      onClick={() => {
                        const eu = rs.earlyUnread.find((x) => x.c.id === c.id);
                        if (eu) setReportView({ cid: c.id, rid: eu.r.id });
                        else openClient(c.id, "Przegląd");
                      }}
                    >
                      {c.name}
                    </button>
                    {rs.earlyUnread.some((x) => x.c.id === c.id) && (
                      <span className="dash-new-mark"> (nowy)</span>
                    )}
                  </span>
                ))}
              </p>
            )}
          </>
        ),
      });
  }

  const dueRow = (p: PaymentRow, late: boolean) => (
    <li key={p.id} className="row">
      <div className="grow">
        <button
          className="link"
          onClick={() => openClient(p.client.id, "Płatności")}
        >
          {p.client.name}
        </button>
        <div className={`small ${late ? "dash-due-late" : "muted"}`}>
          {paymentLabel(p)} ·{" "}
          {p.dueDate ? `termin ${fmtDate(p.dueDate)}` : "bez terminu"}
          {late && p.dueDate
            ? ` · ${daysBetween(p.dueDate, today)} ${plural(daysBetween(p.dueDate, today), "dzień", "dni", "dni")} po`
            : ""}
        </div>
      </div>
      <strong className="nowrap">{pln(p.amount)}</strong>
      <IconBtn
        icon="check"
        label="Oznacz opłacone"
        onClick={() => void markPaid({ apply, toast }, p.client, p.id, today)}
      />
    </li>
  );
  secs.push({
    id: "due",
    title: "Do zapłaty",
    className: "dash-due",
    badge: dues.overdue.length
      ? `${pln(dues.overdueSum)} po terminie`
      : dues.thisWeek.length
        ? pln(dues.thisWeekSum)
        : "",
    tone: dues.overdue.length ? "danger" : undefined,
    body:
      !dues.overdue.length && !dues.thisWeek.length && !dues.later.length ? (
        <Empty>Wszystko opłacone.</Empty>
      ) : (
        <>
          {dues.overdue.length > 0 && (
            <div className="dash-due-group dash-due-overdue">
              <h5 className="dash-due-h">
                Po terminie ({dues.overdue.length}){" "}
                <span className="nowrap">· {pln(dues.overdueSum)}</span>
              </h5>
              <ul className="rows">
                {dues.overdue.slice(0, 6).map((p) => dueRow(p, true))}
              </ul>
              {dues.overdue.length > 6 && (
                <p className="small muted">
                  i jeszcze {dues.overdue.length - 6}…
                </p>
              )}
            </div>
          )}
          <div className="dash-due-group">
            <h5 className="dash-due-h">
              Do zapłaty w tym tygodniu ({dues.thisWeek.length})
              {dues.thisWeek.length > 0 && (
                <span className="nowrap"> · {pln(dues.thisWeekSum)}</span>
              )}
            </h5>
            {dues.thisWeek.length ? (
              <ul className="rows">
                {dues.thisWeek.slice(0, 6).map((p) => dueRow(p, false))}
              </ul>
            ) : (
              <p className="small muted">Nic w tym tygodniu.</p>
            )}
          </div>
          {dues.later.length > 0 && (
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => go("Płatności")}
            >
              Później: {dues.later.length}{" "}
              {plural(dues.later.length, "płatność", "płatności", "płatności")}{" "}
              · {pln(dues.laterSum)}
            </button>
          )}
        </>
      ),
  });

  secs.push({
    id: "packages",
    title: "Kończące się pakiety",
    className: "dash-packages",
    badge: packages.length || "",
    tone: packages.some((x) => x.pk!.left <= 0)
      ? "danger"
      : packages.length
        ? "warn"
        : undefined,
    body:
      packages.length === 0 ? (
        <Empty>Brak.</Empty>
      ) : (
        <ul className="rows">
          {packages.map(({ c, pk }) => (
            <li key={c.id} className="row">
              <Avatar name={c.name} size={30} />
              <button
                className="link grow"
                onClick={() => openClient(c.id, "Płatności")}
              >
                {c.name}
              </button>
              <Tag tone={pk!.left <= 0 ? "danger" : "warn"}>
                {pk!.left < 0
                  ? `${-pk!.left} ponad pakiet`
                  : `zostało ${pk!.left}`}
              </Tag>
            </li>
          ))}
        </ul>
      ),
  });

  secs.push({
    id: "idle",
    title: "Odpada z planu",
    className: "dash-idle",
    badge: idle.length || "",
    body:
      idle.length === 0 ? (
        <Empty>Wszyscy trzymają plan.</Empty>
      ) : (
        <ul className="rows">
          {idle.map(({ c, last, reasons }) => (
            <li key={c.id} className="row">
              <Avatar name={c.name} size={30} />
              <span className="grow">
                <button className="link" onClick={() => openClient(c.id)}>
                  {c.name}
                </button>
                <span className="small muted"> · {last ? `ostatni trening ${ago(last)}` : 'jeszcze bez treningu'}</span>
                <span className="small" style={{ display: "block" }}>
                  {reasons.map((r) => r.text).join(" · ")}
                </span>
              </span>
              <Tag tone={reasons.some((r) => r.level === "red") ? "danger" : "warn"}>{reasons.some((r) => r.level === "red") ? "pilne" : "sprawdź"}</Tag>
            </li>
          ))}
        </ul>
      ),
  });

  if (clubs.length > 0) {
    const outs = clubs
      .map((c) => clubOutstanding(c, db.sessions, today).amount)
      .reduce((a, b) => a + b, 0);
    secs.push({
      id: "clubs",
      title: "Rozliczenia z klubami",
      className: "dash-clubs",
      badge: outs > 0 ? `do wypłaty ${pln(outs)}` : "",
      tone: outs > 0 ? "warn" : undefined,
      action: (
        <button
          className="btn btn-ghost btn-sm"
          onClick={() => go("Płatności")}
        >
          Szczegóły
        </button>
      ),
      body: (
        <ul className="rows">
          {clubs.map((c) => {
            const out = clubOutstanding(c, db.sessions, today);
            const curList = clubSessions(db.sessions, c.id, today.slice(0, 7));
            const cur = curList.length;
            return (
              <li key={c.id} className="row row-top">
                <span className="loc-dot" style={locStyle(c)} />
                <div className="grow">
                  <strong>{c.name}</strong>
                  <div className="small muted">
                    w tym miesiącu {cur}{" "}
                    {plural(cur, "trening", "treningi", "treningów")} ·{" "}
                    {pln(clubAmount(c, curList))}
                  </div>
                </div>
                {out.amount > 0 ? (
                  <Tag tone="warn">do wypłaty {pln(out.amount)}</Tag>
                ) : (
                  <Tag tone="ok">rozliczone</Tag>
                )}
              </li>
            );
          })}
        </ul>
      ),
    });
  }

  secs.push({
    id: "recent",
    title: "Ostatnie treningi",
    className: "span-2 dash-recent",
    body:
      recent.length === 0 ? (
        <Empty>Brak zapisanych treningów.</Empty>
      ) : (
        <ul className="rows">
          {recent.map((s) => {
            const c = clientById(db, s.clientId);
            return (
              <li key={s.id} className="row">
                <span className="row-time">{fmtDay(s.date)}</span>
                <div className="grow">
                  <button
                    className="link"
                    onClick={() => c && openClient(c.id, "Treningi")}
                  >
                    {c?.name}
                  </button>
                  <div className="small muted">
                    {s.workoutName || "Trening"}
                  </div>
                </div>
                {s.srpe != null && s.duration != null && (
                  <span
                    className="small muted nowrap"
                    title="Obciążenie treningu = RPE × minuty (AU, jednostki umowne)"
                  >
                    {s.srpe * s.duration} AU
                  </span>
                )}
                <IconBtn
                  icon="edit"
                  label="Edytuj trening"
                  onClick={() => openModal({ kind: "session", session: s })}
                />
              </li>
            );
          })}
        </ul>
      ),
  });

  const card = (x: Sec | undefined) =>
    x ? (
      <Card
        key={x.id}
        title={x.title}
        className={x.className}
        action={x.action}
      >
        {x.body}
      </Card>
    ) : null;
  const byId = (id: string) => secs.find((x) => x.id === id);

  /* ---- komputer: jedna sekcja „Wymaga uwagi” z grupami (wzór: mobilne akordeony) ---- */
  const rq = reviewQueue(db.clients, db.sessions, today);
  const reviewN = rq.length;
  const dueSec = byId("due");
  type Group = {
    id: string;
    title: string;
    n: number;
    badge?: ReactNode;
    tone?: "danger" | "warn";
    open: boolean;
    body: ReactNode;
  };
  const allGroups: Group[] = [
    {
      id: "alerts",
      title: "Sygnały",
      n: alertGroups.length,
      tone: alertGroups.some((g) => g.items.some((x) => x.level === "red"))
        ? ("danger" as const)
        : ("warn" as const),
      badge: alertGroups.length ? `${alertGroups.length}` : "",
      open: true,
      body: alertList,
    },
    {
      id: "review",
      title: "Do przejrzenia",
      n: reviewN,
      badge: reviewN ? `${reviewN}` : "",
      open: true,
      body: (
        <div className="dash-attn-line">
          <span className="small muted first-cap">
            {[...new Set(rq.map((x) => x.kind))]
              .map((k) => REVIEW_LABEL[k].toLowerCase())
              .join(", ")}
          </span>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => openInbox(go, { tab: "Do przejrzenia" })}
          >
            Przejrzyj
          </button>
        </div>
      ),
    },
    {
      id: "leads",
      title: "Nowe zgłoszenia",
      n: newLeads.length,
      badge: newLeads.length ? `${newLeads.length}` : "",
      open: true,
      body: (
        <div className="dash-attn-line">
          <span className="small muted ellipsis">
            {newLeads.slice(0, 3).map((l) => l.name.split(" ")[0]).join(", ")}
            {newLeads.length > 3 ? ` i ${newLeads.length - 3} więcej` : ""}
          </span>
          <button className="btn btn-secondary btn-sm" onClick={() => openLeads(go)}>
            Zobacz
          </button>
        </div>
      ),
    },
    {
      id: "opinion",
      title: "Dobry moment na opinię",
      n: reviewAsk.cand ? 1 : 0,
      open: true,
      body: reviewAsk.cand && <ReviewAskBody key={reviewAsk.cand.client.id} cand={reviewAsk.cand} onLater={() => reviewAsk.snooze(reviewAsk.cand!.client.id)} />,
    },
    {
      id: "due",
      title: "Płatności",
      n: dues.overdue.length + dues.thisWeek.length,
      badge: dueSec?.badge,
      tone: dueSec?.tone,
      open: dues.overdue.length > 0,
      body: dueSec?.body,
    },
    {
      id: "renew",
      title: "Plany do odnowienia",
      n: renew.length,
      badge: byId("renew")?.badge,
      tone: byId("renew")?.tone,
      open: false,
      body: byId("renew")?.body,
    },
    {
      id: "packages",
      title: "Kończące się pakiety",
      n: packages.length,
      badge: packages.length || "",
      tone: byId("packages")?.tone,
      open: packages.some((x) => x.pk!.left <= 0),
      body: byId("packages")?.body,
    },
    {
      id: "idle",
      title: "Odpada z planu",
      n: idle.length,
      badge: idle.length || "",
      open: false,
      body: byId("idle")?.body,
    },
  ];
  const groups = allGroups.filter((g) => g.n > 0);
  const attention = (
    <section className="card dash-attn">
      <div className="card-head">
        <h4>Wymaga uwagi</h4>
      </div>
      {groups.length === 0 ? (
        <Empty>Nic pilnego.</Empty>
      ) : (
        groups.map((g) => {
          const key = `d-${g.id}`;
          const isOpen = folds[key] ?? g.open;
          return (
            <div
              key={g.id}
              className={`dash-attn-group dash-attn-${g.id} ${isOpen ? "is-open" : ""}`}
            >
              <button
                type="button"
                className="dash-attn-head"
                aria-expanded={isOpen}
                onClick={() => setFold(key, !isOpen)}
              >
                {g.id === "alerts" && (
                  <span
                    className={`dash-attn-mark tone-${g.tone}`}
                    aria-hidden
                  />
                )}
                <span className="dash-attn-title">{g.title}</span>
                {g.badge != null && g.badge !== "" && (
                  <span
                    className={`dash-fold-badge${g.tone ? ` tone-${g.tone}` : ""}`}
                  >
                    {g.badge}
                  </span>
                )}
                <span className="dash-fold-chev" aria-hidden>
                  <Icon name="chevD" size={16} />
                </span>
              </button>
              {isOpen && <div className="dash-attn-body">{g.body}</div>}
            </div>
          );
        })
      )}
    </section>
  );

  return (
    <div className={`page fade page-dash ${phone ? "dash-phone" : ""}`}>
      <div className="page-head">
        <div>
          <h2>Pulpit</h2>
          <p className="muted first-cap">{fmtLong(today)}</p>
        </div>
      </div>

      {phone ? (
        // telefon: Dziś → Sygnały → Wiadomości → Do przejrzenia, reszta pod „Więcej” (zwijana, stan zapamiętany)
        <div className="dash-stack">
          <BackupReminder onOpen={() => openModal({ kind: "data" })} />
          <WeekReviewCard />
          {dayTop}
          <LimitQuestions />
          {todayCard}
          <PromisedCard />
          <AttentionCard limit={4} />
          <SheetPendingCard />
          <UrgentDashCard />
          <PauseDashCards />
          <RecontactDashCards />
          <First90DashCard />
          <StartPendingCard />
          <ProgressDashCard />
          {(() => {
            const people = new Map(alerts.map((a) => [a.client.id, a.level === "red"] as const));
            for (const a of alerts) if (a.level === "red") people.set(a.client.id, true);
            const red = [...people.values()].filter(Boolean).length;
            const unread = db.clients
              .flatMap((c) => (c.inbox ?? []).filter((n) => !n.read && !n.hidden).map((n) => ({ c, n })))
              .sort((a, b) => (b.n.at || "").localeCompare(a.n.at || ""));
            const q = reviewQueue(db.clients, db.sessions, today).length;
            const weekVisits = db.appointments.filter((a) => a.status !== "cancel" && a.date >= weekStart(today) && a.date <= addDays(weekStart(today), 6)).length;
            return (
              <div className="dash-bento">
                <button type="button" className={`bt bt-silver ${tile === "alerts" ? "is-on" : ""}`} aria-expanded={tile === "alerts"} onClick={() => pickTile("alerts")}>
                  <span className="bt-tag">Wymaga uwagi</span>
                  <b className="bt-num">{people.size}</b>
                  <span className="bt-txt">
                    {people.size === 0 ? "Wszystko w normie." : (
                      <>
                        {red > 0 && <span><i className="bt-dot bt-red" /> {red} pilne</span>}
                        {people.size - red > 0 && <span><i className="bt-dot bt-orange" /> {people.size - red} do obserwacji</span>}
                      </>
                    )}
                  </span>
                  <span className="bt-more">{tile === "alerts" ? "Zwiń" : "Zobacz"} ›</span>
                </button>
                <button type="button" className={`bt bt-paper ${tile === "msgs" ? "is-on" : ""}`} aria-expanded={tile === "msgs"} onClick={() => (unread.length ? pickTile("msgs") : openInbox(go))}>
                  <span className="bt-tag">Wiadomości</span>
                  <b className="bt-num">{unread.length}</b>
                  <span className="bt-txt bt-clamp">
                    {unread[0] ? (
                      <>
                        <b>{unread[0].c.name.split(" ")[0]}:</b> {unread[0].n.text}
                      </>
                    ) : (
                      "Wszystko przeczytane."
                    )}
                  </span>
                  <span className="bt-more">{unread.length ? (tile === "msgs" ? "Zwiń" : "Odpowiedz") : "Otwórz"} ›</span>
                </button>
                <button type="button" className="bt bt-paper" onClick={() => openInbox(go, { tab: "Do przejrzenia" })}>
                  <span className="bt-tag">Do przejrzenia</span>
                  <b className="bt-num">{q}</b>
                  <span className="bt-txt">treningi, raporty, rekordy z 7 dni</span>
                  <span className="bt-more">Przejrzyj ›</span>
                </button>
                <button type="button" className="bt bt-mid" onClick={() => go("Kalendarz")}>
                  <span className="bt-tag">Ten tydzień</span>
                  <b className="bt-num">{weekVisits}</b>
                  <span className="bt-txt bt-clamp">{wk.label.replace(/^Ten tydzień:\s*\d+\s*wizyt\w*,?\s*/i, "") || plural(weekVisits, "wizyta", "wizyty", "wizyt")}</span>
                  <span className="bt-more">Kalendarz ›</span>
                </button>
              </div>
            );
          })()}
          {newLeads.length > 0 && (
            <button type="button" className="card dash-leads-line" onClick={() => openLeads(go)}>
              <span className="dot dot-accent" aria-hidden />
              <span className="grow">
                {plural(newLeads.length, "Nowe zgłoszenie", "Nowe zgłoszenia", "Nowych zgłoszeń")}: <b>{newLeads.length}</b>
                <span className="muted"> · {newLeads.slice(0, 2).map((l) => l.name.split(" ")[0]).join(", ")}</span>
              </span>
              <span className="muted small">Zobacz ›</span>
            </button>
          )}
          {reviewAsk.cand && (
            <section className="card dash-review-ask">
              <div className="card-head">
                <h4>
                  <span className="dot dot-accent" aria-hidden /> Dobry moment na opinię
                </h4>
              </div>
              <ReviewAskBody key={reviewAsk.cand.client.id} cand={reviewAsk.cand} onLater={() => reviewAsk.snooze(reviewAsk.cand!.client.id)} />
            </section>
          )}
          {/* „Do przejrzenia” ma własny kafel (otwiera kolejkę), karta zostaje dla szerokich ekranów */}
          {void reviewCard}
          <div id="dash-tile-body">
            {tile === "alerts" && alertsCard}
            {tile === "msgs" && msgsCard}
          </div>
          {videosCard}
          {overdueApptsCard}
          <MonthGoalsCard compact />
          <h3 className="dash-more-h">Więcej</h3>
          {secs.map((x) => (
            <Fold
              key={x.id}
              id={x.id}
              title={x.title}
              badge={x.badge}
              tone={x.tone}
              open={!!folds[x.id]}
              onToggle={toggleFold}
              className={x.className.replace("span-2", "")}
            >
              {x.action && <div className="dash-fold-action">{x.action}</div>}
              {x.body}
            </Fold>
          ))}
          {kpis}
          <ShowcaseButton />
        </div>
      ) : (
        <div className="dash-grid dash-split">
          <div className="dash-col dash-col-main">
            <BackupReminder onOpen={() => openModal({ kind: "data" })} />
            <WeekReviewCard />
            {dayTop}
            <LimitQuestions />
            {todayCard}
            <PromisedCard />
            <SheetPendingCard />
            <UrgentDashCard />
            <PauseDashCards />
            <RecontactDashCards />
            <First90DashCard />
            <StartPendingCard />
            <ProgressDashCard />
            {kpis}
            {msgsCard}
            {card(byId("reports"))}
            {videosCard}
            {overdueApptsCard}
            {card(byId("recent"))}
          </div>
          <div className="dash-col dash-col-side">
            <AttentionCard limit={6} />
            {attention}
            <MonthGoalsCard compact />
            {card(byId("clubs"))}
            <ShowcaseButton />
          </div>
        </div>
      )}
      {reportView && (() => {
        const c = db.clients.find((x) => x.id === reportView.cid);
        const reps = c ? reportsDesc(c) : [];
        const i = reps.findIndex((x) => x.id === reportView.rid);
        if (!c || i < 0) return null;
        return (
          <Modal
            title={`Raport tygodniowy: ${c.name}`}
            onClose={() => setReportView(null)}
            extraActions={
              <button type="button" className="btn btn-ghost" onClick={() => (setReportView(null), openClient(c.id, "Przegląd"))}>
                Karta podopiecznego
              </button>
            }
          >
            <ul className="wr-list">
              <ReportRow client={c} r={reps[i]} prev={reps[i + 1]} />
            </ul>
          </Modal>
        );
      })()}
    </div>
  );
}

/** Szybka odpowiedź z Pulpitu (bez wchodzenia w kartę podopiecznego) — oznacza jego wiadomości jako przeczytane. */
function QuickReply({ client }: { client: Client }) {
  const { db } = useStore();
  const send = useSendMessage(client, true);
  const [text, setText] = useState("");
  // wizyta w ciągu 48 h — prośba „czy mogę o 18?” załatwiona od razu z pulpitu
  const today = todayISO();
  const na = nextAppointment(db.appointments, client.id, today);
  const soon = !!na && na.date <= addDays(today, 2);
  const [busy, setBusy] = useState(false);
  const first = client.name.split(" ")[0];
  const submit = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    const ok = await send(text, {
      okMessage: 'Wysłane.',
    });
    setBusy(false);
    if (ok) setText("");
  };
  return (
    <>
    {soon && <MoveApptBar client={client} onReply={setText} />}
    <form
      className="quick-reply"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <input
        className="input"
        value={text}
        maxLength={2000}
        placeholder={`Odpowiedz ${first}…`}
        aria-label={`Szybka odpowiedź dla ${client.name}`}
        onChange={(e) => setText(e.target.value)}
      />
      <button
        className="btn btn-primary btn-sm"
        type="submit"
        disabled={!text.trim() || busy}
        aria-label="Wyślij odpowiedź"
      >
        <Icon name="up" size={16} /> <span className="hide-xs">Wyślij</span>
      </button>
    </form>
    </>
  );
}
