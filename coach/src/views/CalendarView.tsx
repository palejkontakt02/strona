import { onIntent, takeIntent } from "../lib/shortcuts";
import { apptReplyState } from "../lib/appts";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
} from "react";
import { Icon, Modal, Seg, Tag } from "../components/ui";
import type {
  Appointment,
  AppointmentStatus,
  ISODate,
  Plan,
  PlanWorkout,
  TrainingSession,
} from "../domain";
import {
  clientById,
  extraState,
  groupOf,
  isSolo,
  type ExtraState,
  undoChanges,
} from "../data/ops";
import { useStore } from "../data/store";
import { fmtMonth, fmtShort, fmtWeekday, plural } from "../format";
import { clashes, clientHue } from "../lib/calendar";
import { addDays, todayISO, weekStart } from "../lib/dates";
import { useNav } from "../nav";
import {
  currentPlan,
  doneInPass,
  nextDate,
  nextWorkout,
  planSequence,
  workoutDate,
} from "../lib/plan";
import {
  sessionKind,
  SESSION_KIND_LABEL,
  type SessionKind,
} from "../lib/dataColors";
import type { Change, Db } from "../data/db";
import { LocationTag, locStyle } from "../components/location";
import { canMove, moveVisit } from "../lib/calendarMove";
import { useCan } from "../data/access";
import {
  axisRange,
  freeSlots,
  hhmm,
  hourLabel,
  hoursOn,
  lanes,
} from "../lib/freeSlots";
import { useTrainerProfile } from "../data/trainerProfile";
import { useMedia } from "./Dashboard";

/** Przeciąganie wizyt (komputer, mysz): typ danych przeciągania i czy urządzenie ma precyzyjny wskaźnik. */
import { BlockTile, CalendarExtras, HolidayTag, isBlockAppt } from "./calendar/CalendarExtras";
import { DragBar, DragLayer, useVisitDrag, type VisitDrag } from "./calendar/DragVisit";
import { DayNoteLine } from "./calendar/DayNote";
import { clearCalendarDay, wantedCalendarDay } from "../lib/calendarDay";
import { blockAppts } from "../lib/timeBlocks";
import { isStanding } from "../lib/standing";

const DRAG_TYPE = "application/x-fitowa-appt";
const finePointer = () =>
  typeof matchMedia === "function" && matchMedia("(pointer: fine)").matches;

export const APPT_STATUS: Record<
  AppointmentStatus,
  { label: string; tone: "neutral" | "ok" | "muted" | "warn" }
> = {
  planned: { label: "Zaplanowana", tone: "neutral" },
  done: { label: "Odbyta", tone: "ok" },
  cancel: { label: "Odwołana", tone: "muted" },
  noshow: { label: "Nieobecność", tone: "warn" },
};

export function ApptStatusTag({ status }: { status: AppointmentStatus }) {
  const s = APPT_STATUS[status];
  return <Tag tone={s.tone}>{s.label}</Tag>;
}

export const hueStyle = (clientId: string) =>
  ({ "--hue": clientHue(clientId) }) as React.CSSProperties;

type Mode = "Dzień" | "Tydzień" | "Miesiąc";
const WHO = ["Wszyscy", "Ze mną", "Samodzielnie"] as const;
type Who = (typeof WHO)[number];

export function CalendarView() {
  const { db, apply: applyAll, choose, toast } = useStore();
  const { profile: calProfile } = useTrainerProfile();
  const [dropDay, setDropDay] = useState<ISODate | null>(null);
  const { openModal } = useNav();
  // współpracownik bez edycji kalendarza: sam podgląd (bez dodawania i przesuwania wizyt)
  const can = useCan();
  const staff = can.staff;
  const canAdd = can.edit("calendar");
  // współpracownik zapisuje same wizyty (i plan, gdy ma plany); resztę danych podopiecznego zmienia trener (jak w oknie wizyty)
  const apply = (changes: Change[], msg?: string) =>
    applyAll(can.staff ? changes.filter((c) => c.col === "appointments" || (c.col === "plans" && can.edit("plans"))) : changes, msg);
  const today = todayISO();
  // telefon: domyślnie jeden dzień (tydzień przy wielu podopiecznych to bardzo długa strona)
  const [wantedDay] = useState(wantedCalendarDay);
  useEffect(clearCalendarDay, []);
  const [mode, setMode] = useState<Mode>(() =>
    // skrót z ikony aplikacji (lib/shortcuts.ts): „Kalendarz na dziś” / „tydzień”
    wantedDay || takeIntent("cal-day")
      ? "Dzień"
      : takeIntent("cal-week")
        ? "Tydzień"
        : typeof matchMedia === "function" && matchMedia("(max-width: 720px)").matches
          ? "Dzień"
          : "Tydzień",
  );
  const [anchor, setAnchor] = useState<ISODate>(wantedDay ?? today);
  const [locSel, setLoc] = useState("");
  // skrót użyty, gdy Kalendarz jest już otwarty: przełącza widok i wraca do dziś
  useEffect(() => {
    const day = onIntent("cal-day", () => {
      setMode("Dzień");
      setAnchor(todayISO());
    });
    const week = onIntent("cal-week", () => {
      setMode("Tydzień");
      setAnchor(todayISO());
    });
    return () => {
      day();
      week();
    };
  }, []);
  // telefon: „kto trenuje” i miejsca w arkuszu „Filtr (N)” zamiast dwóch dodatkowych rzędów przełączników
  const phone = useMedia("(max-width: 720px)");
  const [filterOpen, setFilterOpen] = useState(false);
  // kto: wszyscy / treningi ze mną (wizyty) / samodzielne — wybór zapamiętany na tym urządzeniu
  const [who, setWhoState] = useState<Who>(() => {
    try {
      const v = localStorage.getItem("fitowa-cal-who");
      return v === "Ze mną" || v === "Samodzielnie" ? v : "Wszyscy";
    } catch {
      return "Wszyscy";
    }
  });
  const setWho = (v: Who) => {
    setWhoState(v);
    try {
      localStorage.setItem("fitowa-cal-who", v);
    } catch {
      // bez zapamiętania
    }
  };
  // telefon: tydzień przewija się do wybranego dnia (domyślnie dziś), a nie od poniedziałku
  useEffect(() => {
    if (mode !== "Tydzień" || !matchMedia("(max-width: 720px)").matches) return;
    const el =
      document.querySelector<HTMLElement>(`.week-day[data-date="${anchor}"]`) ??
      document.querySelector<HTMLElement>(".week-day.is-today");
    if (el && el.previousElementSibling) el.scrollIntoView({ block: "start" });
  }, [mode, anchor]);
  // Filtr usuniętego miejsca nie może dalej ukrywać wizyt.
  const loc = db.locations.some((l) => l.id === locSel) ? locSel : "";

  const shift = (dir: number) => {
    if (mode === "Dzień") setAnchor(addDays(anchor, dir));
    else if (mode === "Tydzień") setAnchor(addDays(anchor, 7 * dir));
    else {
      const d = new Date(anchor + "T12:00:00");
      d.setDate(1);
      d.setMonth(d.getMonth() + dir);
      setAnchor(
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`,
      );
    }
  };

  const inLoc = (id?: string) => !loc || id === loc;
  // para / grupa = jeden kafelek (pierwsza wizyta z grupy, pozostałe osoby w nim)
  const apptsOn = (date: ISODate) => {
    if (who === "Samodzielnie") return [];
    const list = db.appointments.filter(
      (a) => a.date === date && inLoc(a.locationId),
    );
    const rep = (a: Appointment) => {
      if (!a.groupId) return true;
      const g = list.filter((x) => x.groupId === a.groupId);
      return (g.find((x) => x.status !== "cancel") ?? g[0]).id === a.id;
    };
    // przerwy i czas prywatny trenera (lib/timeBlocks.ts): bloki tylko w pamięci, rysowane jak zajęty czas
    return [...list.filter(rep), ...(loc ? [] : blockAppts(calProfile.blocks, date, date))].sort((a, b) => a.time.localeCompare(b.time));
  };
  const linked = new Set(
    db.appointments.map((a) => a.sessionId).filter(Boolean),
  );
  const looseOn = (date: ISODate) =>
    db.sessions.filter(
      (s) =>
        s.date === date &&
        !linked.has(s.id) &&
        inLoc(s.locationId) &&
        (who === "Wszyscy" || (who === "Samodzielnie") === isSolo(db, s)),
    );
  // treningi zadane na dzień (poza planem), jeszcze niewykonane — przerywana ramka
  const assigned: Assigned[] = db.plans
    .filter(
      (p) =>
        p.extra &&
        db.clients.some(
          (c) =>
            c.id === p.clientId &&
            c.status === "aktywny" &&
            inLoc(c.locationId),
        ),
    )
    .flatMap((p) =>
      p.weeks
        .flatMap((w) => w.workouts)
        .filter((k) => k.date)
        .map((k) => ({
          plan: p,
          workout: k,
          state: extraState(
            k,
            p.id,
            db.sessions.filter((s) => s.clientId === p.clientId),
            today,
          ).state,
        })),
    )
    .filter((x) => x.state !== "done");
  // treningi z aktywnego planu na dni ustawione przez trenera — do zrobienia (bez wizyty tego dnia)
  for (const p of db.plans.filter(
    (x) =>
      x.active &&
      !x.extra &&
      db.clients.some(
        (c) =>
          c.id === x.clientId && c.status === "aktywny" && inLoc(c.locationId),
      ),
  )) {
    // jak w zakładce Plan: liczy się bieżące przejście planu; następny trening na jego najbliższej dacie
    // (zaległy termin przechodzi na najbliższy dzień tygodnia), jednostki przed następnym i inne minione daty — pomijane
    const ss = db.sessions.filter((x) => x.clientId === p.clientId);
    const done = doneInPass(p, ss);
    const nx = nextWorkout(p, ss);
    const seqIds = planSequence(p).map((x) => x.workout.id);
    const ni = nx ? seqIds.indexOf(nx.workout.id) : 0;
    const nxD = nx ? nextDate(p, nx, today) : undefined;
    p.weeks.forEach((w, wi) =>
      w.workouts.forEach((k) => {
        const planned = workoutDate(p, wi, k);
        const isNext = nx?.workout.id === k.id;
        const d = isNext ? (nextDate(p, nx, today) ?? planned) : planned;
        if (
          !d ||
          (!isNext && done.has(k.id)) ||
          !k.exercises.some((e) => e.name.trim())
        )
          return;
        if (
          !isNext &&
          (seqIds.indexOf(k.id) < ni || d < today || (nxD && d <= nxD))
        )
          return;
        if (
          db.appointments.some(
            (a) =>
              !a.kind &&
              a.clientId === p.clientId &&
              a.date === d &&
              a.status !== "cancel",
          )
        )
          return;
        assigned.push({
          plan: p,
          workout: { ...k, date: d },
          state: d < today ? "overdue" : "due",
          fromPlan: true,
        });
      }),
    );
  }
  // zadane poza planem robi się samodzielnie — nie w widoku „Ze mną”
  const assignedOn = (date: ISODate) =>
    who === "Ze mną" ? [] : assigned.filter((x) => x.workout.date === date);

  /** Upuszczenie wizyty na inny dzień albo inną godzinę (bez `time` ta sama godzina); para razem; seria — pytanie „Ta i następne?”. */
  const moveTo = async (id: string, date: ISODate, time?: string) => {
    const a = db.appointments.find((x) => x.id === id);
    const at = time ?? a?.time ?? "";
    if (!canAdd || !a || !canMove(a) || (a.date === date && a.time === at)) return;
    const later =
      !!a.seriesId &&
      db.appointments.some(
        (x) =>
          x.seriesId === a.seriesId &&
          x.date > a.date &&
          x.status === "planned",
      );
    // Escape / zamknięcie pytania = wizyta zostaje na miejscu
    const pick = later
      ? await choose(
          a.time === at
            ? "To wizyta cykliczna. Przesunąć też kolejne zaplanowane wizyty z tej serii o tyle samo dni?"
            : a.date === date
              ? "To wizyta cykliczna. Przesunąć też kolejne zaplanowane wizyty z tej serii na tę godzinę?"
              : "To wizyta cykliczna. Przesunąć też kolejne zaplanowane wizyty z tej serii o tyle samo dni i na tę godzinę?",
          { confirm: "Ta i następne", alt: "Tylko ta", danger: false },
        )
      : "alt";
    if (!pick) return;
    const all = pick === "confirm";
    const changes = moveVisit(db, a, date, at, all);
    const ids = changes.filter((c) => c.col === 'appointments').map((c) => (c as { item: Appointment }).item.id);
    const undo = undoChanges(db, changes);
    const moved = changes.filter((c) => c.col === 'appointments' && (c as { item: Appointment }).item.seriesId === a.seriesId).length;
    const clash = clashes(
      { ...a, date, time: at },
      db.appointments.filter((x) => !ids.includes(x.id)),
    );
    if (!(await apply(changes))) return;
    const who = clientById(db, a.clientId)?.name.split(" ")[0] ?? "Wizyta";
    toast(
      `${who}: przeniesiono na ${fmtWeekday(date)} ${fmtShort(date)}, ${at}${all ? ` (i ${moved - 1} ${plural(moved - 1, "kolejną", "kolejne", "kolejnych")})` : ""}.${clash.length ? ` Uwaga: kolizja z ${clash.map((c) => `${clientById(db, c.clientId)?.name.split(" ")[0] ?? "—"} ${c.time}`).join(", ")}.` : ""}`,
      {
        label: "Cofnij",
        run: () =>
          void apply(
            undo,
            "Cofnięto przeniesienie.",
          ),
      },
    );
  };
  const vd = useVisitDrag({ can: (a) => canAdd && can.edit("calendar", a.clientId), onDrop: (a, date, time) => void moveTo(a.id, date, time) });
  const dropProps = (date: ISODate) => ({
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (dropDay !== date) setDropDay(date);
    },
    onDragLeave: (e: DragEvent) => {
      if (
        !(e.currentTarget as HTMLElement).contains(
          e.relatedTarget as Node | null,
        )
      )
        setDropDay((d) => (d === date ? null : d));
    },
    onDrop: (e: DragEvent) => {
      const id = e.dataTransfer.getData(DRAG_TYPE);
      setDropDay(null);
      if (!id) return;
      e.preventDefault();
      void moveTo(id, date);
    },
  });

  const nFilters = (who !== "Wszyscy" ? 1 : 0) + (loc ? 1 : 0);
  const locFilter = (
    <div className="loc-filter" role="radiogroup" aria-label="Miejsce">
      <button
        type="button"
        role="radio"
        aria-checked={!loc}
        className={!loc ? "active" : ""}
        onClick={() => setLoc("")}
      >
        Wszystkie
      </button>
      {db.locations.map((l) => (
        <button
          key={l.id}
          type="button"
          role="radio"
          aria-checked={loc === l.id}
          className={loc === l.id ? "active" : ""}
          style={locStyle(l)}
          onClick={() => setLoc(loc === l.id ? "" : l.id)}
        >
          <i /> {l.name.replace(/\s*\(.*?\)/, "")}
        </button>
      ))}
    </div>
  );

  const ws = weekStart(anchor);
  const title =
    mode === "Dzień"
      ? `${fmtWeekday(anchor)} ${fmtShort(anchor)}`
      : mode === "Tydzień"
        ? `${fmtShort(ws)} – ${fmtShort(addDays(ws, 6))}`
        : fmtMonth(anchor.slice(0, 7));

  return (
    <div className="page page-wide fade">
      <div className="page-head">
        <h2>Kalendarz</h2>
        <div className="cal-controls">
          <Seg
            options={["Dzień", "Tydzień", "Miesiąc"] as const}
            value={mode}
            onChange={setMode}
            label="Widok"
          />
          {!phone && (
            // filtr „kto trenuje” wygląda inaczej niż przełącznik widoku (to filtr, nie widok)
            <div className="cal-who">
              <span className="cal-who-l">Pokaż</span>
              <Seg
                options={WHO}
                value={who}
                onChange={setWho}
                label="Kto trenuje"
              />
            </div>
          )}
          <div className="cal-nav">
            <button
              className="icon-btn"
              aria-label="Poprzedni"
              onClick={() => shift(-1)}
            >
              <Icon name="chevL" />
            </button>
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => setAnchor(today)}
            >
              Dziś
            </button>
            <button
              className="icon-btn"
              aria-label="Następny"
              onClick={() => shift(1)}
            >
              <Icon name="chevR" />
            </button>
            <strong className="cal-title first-cap">{title}</strong>
          </div>
          {phone ? (
            <button
              type="button"
              className={`btn btn-secondary btn-sm cal-filter-btn ${nFilters ? "is-on" : ""}`}
              onClick={() => setFilterOpen(true)}
              aria-haspopup="dialog"
            >
              <Icon name="settings" size={14} /> Filtr
              {nFilters ? ` (${nFilters})` : ""}
            </button>
          ) : (
            db.locations.length > 1 && locFilter
          )}
        </div>
      </div>

      {phone && filterOpen && (
        <Modal
          title="Filtr kalendarza"
          onClose={() => setFilterOpen(false)}
          onSubmit={() => setFilterOpen(false)}
          submitLabel="Gotowe"
        >
          <div className="cal-filter-sheet">
            <p className="eyebrow">Kto trenuje</p>
            <Seg
              options={WHO}
              value={who}
              onChange={setWho}
              label="Kto trenuje"
            />
            {db.locations.length > 1 && (
              <>
                <p className="eyebrow">Miejsce</p>
                {locFilter}
              </>
            )}
            {nFilters > 0 && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => (setWho("Wszyscy"), setLoc(""))}
              >
                Wyczyść filtr
              </button>
            )}
          </div>
        </Modal>
      )}
      <CalendarExtras ws={ws} anchor={anchor} canEdit={canAdd} />
      {mode === "Dzień" && (
        // pasek tygodnia: szybki wybór dnia, kropka = coś zaplanowane
        <div className="day-strip" role="tablist" aria-label="Dzień tygodnia">
          {Array.from({ length: 7 }, (_, i) => addDays(ws, i)).map((date) => {
            const n =
              apptsOn(date).filter((a) => !isBlockAppt(a)).length +
              looseOn(date).length +
              assignedOn(date).length;
            return (
              <button
                key={date}
                type="button"
                role="tab"
                aria-selected={date === anchor}
                className={`day-strip-btn ${date === anchor ? "active" : ""} ${date === today ? "is-today" : ""}`}
                onClick={() => setAnchor(date)}
                aria-label={`${fmtWeekday(date)} ${fmtShort(date)}${n ? `, ${n}` : ""}`}
              >
                <span>{fmtWeekday(date).slice(0, 2)}</span>
                <b>{Number(date.slice(8))}</b>
                <i>{n || ""}</i>
              </button>
            );
          })}
        </div>
      )}
      {mode === "Dzień" ? (
        <div className="week week-one week-axis">
          <section
            data-date={anchor}
            className={`week-day ${anchor === today ? "is-today" : ""} ${dropDay === anchor ? "drop-over" : ""}`}
            {...dropProps(anchor)}
          >
            <header>
              <span className="first-cap">{fmtWeekday(anchor)}</span>{" "}
              <strong>{fmtShort(anchor)}</strong> <HolidayTag date={anchor} full />
              {canAdd && (
                <button
                  className="icon-btn icon-btn-sm"
                  aria-label={`Dodaj wizytę ${fmtShort(anchor)}`}
                  onClick={() => openModal({ kind: "appt", date: anchor })}
                >
                  <Icon name="plus" size={14} />
                </button>
              )}
            </header>
            {!staff && <DayNoteLine date={anchor} />}
            {looseOn(anchor).length + assignedOn(anchor).length > 0 && (
              <div
                className="week-items day-allday"
                aria-label="Bez godziny / samodzielne"
              >
                {looseOn(anchor).map((s) => (
                  <SessionTile key={s.id} s={s} />
                ))}
                {assignedOn(anchor).map((x) => (
                  <AssignedTile key={x.workout.id} x={x} />
                ))}
              </div>
            )}
            <DayAxis
              date={anchor}
              today={today}
              appts={apptsOn(anchor)}
              vd={vd}
            />
          </section>
          <DragBar vd={vd} />
        </div>
      ) : mode !== "Miesiąc" && !phone ? (
        <WeekAxis
          days={Array.from({ length: 7 }, (_, i) => addDays(ws, i))}
          today={today}
          dropDay={dropDay}
          dropProps={dropProps}
          apptsOn={apptsOn}
          looseOn={looseOn}
          assignedOn={assignedOn}
          vd={vd}
        />
      ) : mode !== "Miesiąc" ? (
        <div className="week">
          {Array.from({ length: 7 }, (_, i) => addDays(ws, i)).map((date) => (
            <section
              key={date}
              data-date={date}
              className={`week-day ${date === today ? "is-today" : ""} ${dropDay === date ? "drop-over" : ""}`}
              {...dropProps(date)}
            >
              <header>
                <span className="first-cap">{fmtWeekday(date)}</span>{" "}
                <strong>{fmtShort(date)}</strong> <HolidayTag date={date} />
                {canAdd && (
                  <button
                    className="icon-btn icon-btn-sm"
                    aria-label={`Dodaj wizytę ${fmtShort(date)}`}
                    onClick={() => openModal({ kind: "appt", date })}
                  >
                    <Icon name="plus" size={14} />
                  </button>
                )}
              </header>
              {!staff && <DayNoteLine date={date} />}
              <div className="week-items">
                {apptsOn(date).map((a) => (
                  <ApptTile
                    key={a.id}
                    a={a}
                    onDragEnd={() => setDropDay(null)}
                  />
                ))}
                {looseOn(date).map((s) => (
                  <SessionTile key={s.id} s={s} />
                ))}
                {assignedOn(date).map((x) => (
                  <AssignedTile key={x.workout.id} x={x} />
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <MonthGrid
          anchor={anchor}
          today={today}
          apptsOn={apptsOn}
          looseOn={looseOn}
          assignedOn={assignedOn}
          onPickDay={(d) => {
            setAnchor(d);
            setMode(
              matchMedia("(max-width: 720px)").matches ? "Dzień" : "Tydzień",
            );
          }}
        />
      )}
      {mode !== "Miesiąc" && (
        <p className="r5-cal-legend" aria-label="Legenda rodzajów wizyt">
          <span><i /> indywidualna</span>
          <span><i data-vk="para" /> para</span>
          <span><i data-vk="grupa" /> grupa</span>
          <span><i data-vk="inna" /> inna wizyta</span>
          <span>wyblakłe: odbyte</span>
        </p>
      )}
      <p className="muted small legend-note">
        „sam”: trening samodzielny · przerywana ramka: zadany do zrobienia
      </p>
    </div>
  );
}

function ApptTile(p: { a: Appointment; onDragEnd?: () => void; lift?: React.HTMLAttributes<HTMLElement>; style?: React.CSSProperties; className?: string }) {
  return isBlockAppt(p.a) ? <BlockTile a={p.a} style={p.style} className={p.className} /> : <ApptTileInner {...p} />;
}

function ApptTileInner({
  a,
  onDragEnd,
  lift,
  style,
  className = "",
}: {
  a: Appointment;
  /** Oś godzin: unoszenie wizyty palcem, myszą i klawiaturą (calendar/DragVisit.tsx). */
  lift?: React.HTMLAttributes<HTMLElement>;
  onDragEnd?: () => void;
  style?: React.CSSProperties;
  className?: string;
}) {
  const { db } = useStore();
  const { openModal } = useNav();
  const can = useCan();
  const c = clientById(db, a.clientId);
  const partners = groupOf(db.appointments, a).filter(
    (x) => x.id !== a.id && x.status !== "cancel",
  );
  // para: status każdej osoby osobno (nieobecność jednej nie wyszarza całej wizyty)
  const all = [a, ...partners];
  const mixed = partners.length > 0 && all.some((x) => x.status !== a.status);
  const status =
    mixed && all.some((x) => x.status === "planned") ? "planned" : a.status;
  const first = (id: string) => clientById(db, id)?.name.split(" ")[0] ?? "—";
  const unit = apptUnit(db, a);
  const clash =
    a.status === "planned" && clashes(a, db.appointments).length > 0;
  // komputer: wizytę zaplanowaną można przeciągnąć na inny dzień (godzina zostaje)
  const drag = !!onDragEnd && canMove(a) && finePointer() && can.edit("calendar", a.clientId);
  const [dragging, setDragging] = useState(false);
  return (
    <button
      {...lift}
      className={`tile tile-${status} ${lift?.onPointerDown ? "is-movable" : ""} ${className} ${clash ? "tile-clash" : ""} ${a.status === "planned" && a.date < todayISO() ? "tile-overdue" : ""} ${drag ? "tile-draggable" : ""} ${dragging ? "is-dragging" : ""}`}
      data-vk={partners.length > 1 ? "grupa" : partners.length === 1 ? "para" : a.kind ? "inna" : undefined}
      style={{ ...hueStyle(a.clientId), ...style }}
      title={
        clash
          ? "Kolizja z inną wizytą o tej porze"
          : drag
            ? "Przeciągnij na inny dzień, by przesunąć wizytę"
            : lift?.onPointerDown && finePointer()
              ? "Przeciągnij, by przesunąć wizytę (albo Alt i strzałki)"
              : undefined
      }
      draggable={drag || undefined}
      onDragStart={
        drag
          ? (e) => {
              e.dataTransfer.setData(DRAG_TYPE, a.id);
              e.dataTransfer.setData(
                "text/plain",
                `${c?.name ?? ""} ${a.time}`,
              );
              e.dataTransfer.effectAllowed = "move";
              setDragging(true);
            }
          : undefined
      }
      onDragEnd={
        drag
          ? () => {
              setDragging(false);
              onDragEnd?.();
            }
          : undefined
      }
      onClick={() => openModal({ kind: "appt", appt: a, quick: true })}
    >
      <span className="tile-time">
        {clash && (
          <span className="clash-mark" aria-label="Kolizja">
            <Icon name="alert" size={13} />{" "}
          </span>
        )}
        {a.time}
      </span>
      <span className="tile-name">
        {partners.length ? (
          <>
            <Icon name="users" size={13} />{" "}
            {[c, ...partners.map((x) => clientById(db, x.clientId))]
              .map((x) => x?.name.split(" ")[0] ?? "—")
              .join(" + ")}
          </>
        ) : (
          (c?.name ?? "—")
        )}
        {a.kind && <span className="tile-kind"> · {a.kind}</span>}
      </span>
      {unit && !a.kind && (
        <span
          className="tile-unit"
          data-kind={unit.kind}
          title={`${SESSION_KIND_LABEL[unit.kind]}: ${unit.name}`}
        >
          {unit.name}
        </span>
      )}
      <span className="tile-meta">
        <LocationTag id={a.locationId} short />
        {isStanding(a) && (
          <span className="tile-status b5-standing-mark" title="Stały termin: wizyty dopisują się same">
            <Icon name="repeat" size={11} /> stały
          </span>
        )}
        {mixed ? (
          <span className="tile-status">
            {all
              .filter((x) => x.status !== "planned")
              .map(
                (x) =>
                  `${first(x.clientId)}: ${APPT_STATUS[x.status].label.toLowerCase()}`,
              )
              .join(", ")}
          </span>
        ) : (
          <>
            {a.status !== "planned" && (
              <span className="tile-status">{APPT_STATUS[a.status].label}</span>
            )}
            {apptReplyState(a) === "confirmed" && a.status === "planned" && (
              <span className="tile-status reply-ok">potwierdzona</span>
            )}
            {apptReplyState(a)?.startsWith("cancelled") && (
              <span className="tile-status reply-warn" title={a.reply?.reason}>
                {apptReplyState(a) === "cancelled-late"
                  ? "późne odwołanie"
                  : "odwołał(a)"}
              </span>
            )}
          </>
        )}
      </span>
    </button>
  );
}

function SessionTile({ s }: { s: TrainingSession }) {
  const { db } = useStore();
  const { openModal, openClient } = useNav();
  const staff = useCan().staff;
  const c = clientById(db, s.clientId);
  // ten sam wygląd co odbyta wizyta: godzina zapisu, podopieczny, miejsce, nazwa treningu
  const time = s.createdAt
    ? new Date(s.createdAt).toLocaleTimeString("pl-PL", {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
  const solo = isSolo(db, s);
  return (
    <button
      className={`tile tile-done ${solo ? "tile-solo" : ""}`}
      style={hueStyle(s.clientId)}
      onClick={() => (staff ? openClient(s.clientId, "Treningi") : openModal({ kind: "session", session: s }))}
    >
      <span className="tile-time">
        {time || "Trening"}{" "}
        <span className={`who-badge ${solo ? "solo" : "with"}`}>
          {solo ? "sam" : "ze mną"}
        </span>
      </span>
      <span className="tile-name">{c?.name ?? "—"}</span>
      <span
        className="tile-unit"
        data-kind={sessionKind({ name: s.workoutName, exercises: s.exercises })}
      >
        {s.workoutName || "Trening"}
      </span>
      <span className="tile-meta">
        <LocationTag id={s.locationId} short />
      </span>
    </button>
  );
}

/**
 * Jednostka treningu przy wizycie: zapisany trening, jednostka planu powiązana z wizytą („Termin”),
 * a bez powiązania następna jednostka planu, jeśli wypada tego samego dnia.
 */
function apptUnit(
  db: Db,
  a: Appointment,
): { name: string; kind: SessionKind } | null {
  if (a.status === "cancel") return null;
  if (a.sessionId) {
    const s = db.sessions.find((x) => x.id === a.sessionId);
    if (s)
      return {
        name: s.workoutName || "Trening",
        kind: sessionKind({ name: s.workoutName, exercises: s.exercises }),
      };
  }
  if (a.planRef) {
    const p = db.plans.find((x) => x.id === a.planRef!.planId);
    const k = p?.weeks
      .flatMap((w) => w.workouts)
      .find((x) => x.id === a.planRef!.workoutId);
    if (k) return { name: k.name, kind: sessionKind(k) };
  }
  if (a.repeatOf) {
    const s = db.sessions.find((x) => x.id === a.repeatOf);
    if (s)
      return {
        name: `Powtórka: ${s.workoutName || "Trening"}`,
        kind: sessionKind({ name: s.workoutName, exercises: s.exercises }),
      };
  }
  if (a.status !== "planned") return null;
  const plan = currentPlan(
    db.plans.filter(
      (p) => p.clientId === a.clientId && !p.extra && !p.parallel,
    ),
  );
  if (!plan) return null;
  const ss = db.sessions.filter((s) => s.clientId === a.clientId);
  const nx = nextWorkout(plan, ss);
  if (!nx || nextDate(plan, nx, todayISO()) !== a.date) return null;
  return { name: nx.workout.name, kind: sessionKind(nx.workout) };
}

/**
 * Tydzień na komputerze: oś godzin jak w widoku Dzień, siedem kolumn ze wspólnym zakresem godzin,
 * godziny w lewej kolumnie, nad osią rząd „bez godziny” (samodzielne, zadane, z planu).
 */
function WeekAxis({
  days,
  today,
  dropDay,
  dropProps,
  apptsOn,
  looseOn,
  assignedOn,
  vd,
}: {
  days: ISODate[];
  today: ISODate;
  dropDay: ISODate | null;
  dropProps: (d: ISODate) => Record<string, unknown>;
  apptsOn: (d: ISODate) => Appointment[];
  looseOn: (d: ISODate) => TrainingSession[];
  assignedOn: (d: ISODate) => Assigned[];
  vd: VisitDrag;
}) {
  const { openModal } = useNav();
  const canAdd = useCan().edit("calendar");
  const canNote = !useCan().staff;
  const { profile } = useTrainerProfile();
  let from = Infinity;
  let to = -Infinity;
  for (const d of days) {
    const timed = apptsOn(d).filter((a) => a.time);
    if (!timed.length && !hoursOn(d, profile.workHours)) continue;
    const r = axisRange(timed, d, profile.workHours);
    from = Math.min(from, r.from);
    to = Math.max(to, r.to);
  }
  const range = from < to ? { from, to } : { from: 8 * 60, to: 18 * 60 };
  const hours: number[] = [];
  for (let m = range.from; m <= range.to; m += 60) hours.push(m);
  const anyLoose = days.some(
    (d) => looseOn(d).length + assignedOn(d).length > 0,
  );
  const hoursRef = useRef<HTMLDivElement>(null);
  const PX = useFitPx(hoursRef, range.to - range.from);
  return (
    <div className={`week-axis-grid ${anyLoose ? "has-loose" : ""} ${canNote ? "has-notes" : ""}`}>
      <div className="wk-gutter" aria-hidden>
        <div className="wk-head" />
        {canNote && <div className="wk-note" />}
        {anyLoose && <div className="wk-loose wk-loose-l">bez godziny</div>}
        <div
          ref={hoursRef}
          className="wk-hours"
          style={{ height: `${(range.to - range.from) * PX}px` }}
        >
          {hours.map((m) => (
            <span key={m} style={{ top: `${(m - range.from) * PX}px` }}>
              {hourLabel(m)}
            </span>
          ))}
        </div>
      </div>
      {days.map((date) => (
        <section
          key={date}
          data-date={date}
          className={`week-day wk-day ${date === today ? "is-today" : ""} ${dropDay === date ? "drop-over" : ""}`}
          {...dropProps(date)}
        >
          <header className="wk-head">
            <span className="first-cap">{fmtWeekday(date)}</span>{" "}
            <strong>{fmtShort(date)}</strong> <HolidayTag date={date} />
            {canAdd && (
              <button
                className="icon-btn icon-btn-sm"
                aria-label={`Dodaj wizytę ${fmtShort(date)}`}
                onClick={() => openModal({ kind: "appt", date })}
              >
                <Icon name="plus" size={14} />
              </button>
            )}
          </header>
          {canNote && (
            <div className="wk-note">
              <DayNoteLine date={date} />
            </div>
          )}
          {anyLoose && (
            <div className="wk-loose" aria-label="Bez godziny / samodzielne">
              {looseOn(date).map((s) => (
                <SessionTile key={s.id} s={s} />
              ))}
              {assignedOn(date).map((x) => (
                <AssignedTile key={x.workout.id} x={x} />
              ))}
            </div>
          )}
          <DayAxis
            date={date}
            today={today}
            appts={apptsOn(date)}
            vd={vd}
            shared={range}
            px={PX}
          />
        </section>
      ))}
      <DragBar vd={vd} />
    </div>
  );
}

/** Minuty → piksele na osi godzin (godzina najwyżej 64 px). */
const PX = 64 / 60;
/** Najmniej ~24 px na godzinę — niżej kafelki przestają być czytelne. */
const MIN_PX = 24 / 60;

/**
 * Oś godzin dopasowana do ekranu: wysokość godziny tak, żeby cały zakres zmieścił się od górnej krawędzi osi
 * do dołu okna (z miejscem na legendę), między 24 a 64 px na godzinę.
 */
function useFitPx(
  ref: React.RefObject<HTMLElement | null>,
  minutes: number,
  reserve = 80,
): number {
  const [px, setPx] = useState(PX);
  useLayoutEffect(() => {
    const calc = () => {
      const el = ref.current;
      if (!el || minutes <= 0) return;
      const top = el.getBoundingClientRect().top + window.scrollY;
      const avail = window.innerHeight - top - reserve;
      const next = Math.min(PX, Math.max(MIN_PX, avail / minutes));
      setPx((cur) => (Math.abs(cur - next) > 0.001 ? next : cur));
    };
    calc();
    window.addEventListener("resize", calc);
    return () => window.removeEventListener("resize", calc);
  }, [ref, minutes, reserve]);
  return px;
}

/**
 * Widok Dzień: oś godzin (godziny pracy z profilu trenera, poszerzone o wizyty spoza nich), kafelki wizyt
 * proporcjonalne do długości (kolizje obok siebie), wolne okienka ≥ 60 min — stuknięcie dodaje wizytę.
 */
function DayAxis({
  date,
  today,
  appts,
  vd,
  shared,
  px,
}: {
  date: ISODate;
  today: ISODate;
  appts: Appointment[];
  /** Przenoszenie wizyt palcem (calendar/DragVisit.tsx). */
  vd: VisitDrag;
  /** Widok tygodnia: wysokość minuty wspólna dla wszystkich dni (dopasowana do ekranu). */
  px?: number;
  /** Widok tygodnia: wspólny zakres osi dla wszystkich dni, godziny opisane w osobnej kolumnie. */
  shared?: { from: number; to: number };
}) {
  const { db } = useStore();
  const { openModal } = useNav();
  const canAdd = useCan().edit("calendar");
  const { profile } = useTrainerProfile();
  const [nowMin, setNowMin] = useState(
    () => new Date().getHours() * 60 + new Date().getMinutes(),
  );
  useEffect(() => {
    if (date !== today) return;
    const t = setInterval(
      () => setNowMin(new Date().getHours() * 60 + new Date().getMinutes()),
      60_000,
    );
    return () => clearInterval(t);
  }, [date, today]);
  const timed = appts.filter((a) => a.time);
  // dzień poza godzinami pracy i bez wizyt — bez pustej osi
  const off = !hoursOn(date, profile.workHours);
  const axisRef = useRef<HTMLDivElement>(null);
  const fitRange = shared ?? axisRange(timed, date, profile.workHours);
  const fitPx = useFitPx(axisRef, px ? 0 : fitRange.to - fitRange.from);
  const PX = px ?? fitPx;
  if (!timed.length && off && !shared)
    return (
      <p className="muted small day-off">
        Dzień wolny. Wizytę dodasz przyciskiem „+”.
      </p>
    );
  const range = shared ?? axisRange(timed, date, profile.workHours);
  // wolne okienka wg wszystkich wizyt (niezależnie od filtra), tylko od dziś
  const free =
    date < today
      ? []
      : freeSlots([...db.appointments, ...blockAppts(profile.blocks, date, date)], date, profile.workHours, {
          notBefore: date === today ? nowMin : undefined,
          off: profile.vacation,
        });
  const hours: number[] = [];
  for (let m = range.from; m <= range.to; m += 60) hours.push(m);
  const y = (m: number) => (m - range.from) * PX;
  return (
    <div
      ref={axisRef}
      className={`day-axis ${shared ? "day-axis-week" : ""} ${off ? "is-off" : ""} ${vd.drag ? "is-dragging-day" : ""}`}
      data-date={date}
      data-from={range.from}
      data-to={range.to}
      data-px={PX}
      style={{ height: `${y(range.to)}px` }}
    >
      {hours.map((m) => (
        <div key={m} className="day-hour" style={{ top: `${y(m)}px` }}>
          {!shared && <span>{hourLabel(m)}</span>}
        </div>
      ))}
      {(canAdd ? free : []).map((f) => (
        <button
          key={f.from}
          type="button"
          className="free-slot"
          style={{
            top: `${y(f.from) + 1}px`,
            height: `${(f.to - f.from) * PX - 2}px`,
          }}
          onClick={() => openModal({ kind: "appt", date, time: hhmm(f.from) })}
          aria-label={`Wolne ${hhmm(f.from)}–${hhmm(f.to)}: dodaj wizytę o ${hhmm(f.from)}`}
        >
          <span className="free-slot-range">
            wolne {hourLabel(f.from)}–{hourLabel(f.to)}
          </span>
          <span className="free-slot-add">+ wizyta o {hhmm(f.from)}</span>
        </button>
      ))}
      {date === today && nowMin >= range.from && nowMin <= range.to && (
        <div
          className="day-now"
          style={{ top: `${y(nowMin)}px` }}
          aria-hidden
        />
      )}
      {lanes(timed).map(({ item, from, to, lane, of }) => {
        const h = Math.max((to - from) * PX - 2, 30);
        return (
          <ApptTile
            key={item.id}
            a={item}
            lift={vd.tile(item)}
            className={`tile-axis ${h < 56 ? "tile-short" : ""} ${vd.drag?.a.id === item.id ? "is-away" : ""} ${vd.drag?.date === date && vd.info?.hits.includes(item.id) ? "is-hit" : ""}`}
            style={
              {
                top: `${y(from) + 1}px`,
                height: `${h}px`,
                "--lane": lane,
                "--of": of,
              } as React.CSSProperties
            }
          />
        );
      })}
      {!timed.length && !free.length && !shared && (
        <p className="muted small day-axis-empty">Brak wizyt.</p>
      )}
      <DragLayer vd={vd} date={date} range={range} px={PX} />
    </div>
  );
}

interface Assigned {
  plan: Plan;
  workout: PlanWorkout;
  state: ExtraState["state"];
  /** Jednostka z planu (dzień ustawiony w planie), nie trening poza planem. */
  fromPlan?: boolean;
}

/** Trening zadany na ten dzień (jeszcze niewykonany) — otwiera jego edycję. */
function AssignedTile({ x }: { x: Assigned }) {
  const { db } = useStore();
  const { openModal, openClient } = useNav();
  const planEdit = useCan().edit("plans", x.plan.clientId);
  const c = clientById(db, x.plan.clientId);
  return (
    <button
      className={`tile tile-loose ${x.state === "overdue" ? "tile-loose-overdue" : ""}`}
      style={hueStyle(x.plan.clientId)}
      onClick={() =>
        planEdit ? openModal({ kind: "plan", plan: x.plan, focusWorkoutId: x.workout.id }) : openClient(x.plan.clientId, "Plan")
      }
      title={
        x.fromPlan
          ? "Trening z planu na ten dzień. Kliknij, by zmienić plan"
          : "Trening zadany poza planem. Kliknij, by zmienić"
      }
    >
      <span className="tile-time">
        {x.fromPlan ? "z planu · " : ""}
        {x.state === "overdue" ? "zaległy" : "do zrobienia"}
      </span>
      <span className="tile-name">{c?.name ?? "—"}</span>
      <span className="tile-unit" data-kind={sessionKind(x.workout)}>
        {x.workout.name}
      </span>
    </button>
  );
}

function MonthGrid({
  anchor,
  today,
  apptsOn,
  looseOn,
  assignedOn,
  onPickDay,
}: {
  anchor: ISODate;
  today: ISODate;
  apptsOn: (d: ISODate) => Appointment[];
  looseOn: (d: ISODate) => TrainingSession[];
  assignedOn: (d: ISODate) => Assigned[];
  onPickDay: (d: ISODate) => void;
}) {
  const { db } = useStore();
  const phone = useMedia("(max-width: 720px)");
  const first = anchor.slice(0, 7) + "-01";
  const start = weekStart(first);
  const days: ISODate[] = [];
  for (let d = start; days.length < 42; d = addDays(d, 1)) days.push(d);
  while (
    days.length > 35 &&
    days[days.length - 7].slice(0, 7) !== first.slice(0, 7)
  )
    days.splice(-7);
  // wysokość wiersza dopasowana do ekranu; w komórce tyle wizyt, ile się zmieści (reszta jako „+N”)
  const monthRef = useRef<HTMLDivElement>(null);
  const rows = days.length / 7;
  const [rowH, setRowH] = useState(112);
  useLayoutEffect(() => {
    if (phone) return;
    const calc = () => {
      const el = monthRef.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY;
      const avail = window.innerHeight - top - 68 - 24 - 6 * rows;
      const next = Math.round(Math.min(160, Math.max(48, avail / rows)));
      setRowH((cur) => (cur !== next ? next : cur));
    };
    calc();
    window.addEventListener("resize", calc);
    return () => window.removeEventListener("resize", calc);
  }, [rows, phone]);
  // numer dnia ~24 px, wpis ~21 px
  const slots = Math.max(1, Math.floor((rowH - 30) / 21));
  return (
    <div
      ref={monthRef}
      className="month"
      style={
        phone
          ? undefined
          : ({ "--month-row": `${rowH}px` } as React.CSSProperties)
      }
    >
      {["pon", "wt", "śr", "czw", "pt", "sob", "nd"].map((d) => (
        <div key={d} className="month-dow">
          {d}
        </div>
      ))}
      {days.map((d) => {
        const items = apptsOn(d).filter((a) => a.status !== "cancel");
        const loose = [...looseOn(d), ...assignedOn(d)];
        const cls = `month-cell ${d.slice(0, 7) !== first.slice(0, 7) ? "other" : ""} ${d === today ? "is-today" : ""} ${d < today ? "is-past" : ""}`;
        if (phone || slots < 2) {
          // telefon albo niski ekran: cyfra dnia i liczba wizyt (zamiast pasków bez treści)
          const n = items.length;
          return (
            <button
              key={d}
              className={`${cls} month-cell-count`}
              onClick={() => onPickDay(d)}
              aria-label={`${fmtShort(d)}: ${n ? `${n} ${n === 1 ? "wizyta" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? "wizyty" : "wizyt"}` : "brak wizyt"}${loose.length ? `, ${loose.length} samodzielnie / zadane` : ""}`}
            >
              <span className="month-num">{Number(d.slice(8))}</span>
              {n > 0 && <span className="month-count">{n}</span>}
              {loose.length > 0 && <span className="month-loose" aria-hidden />}
            </button>
          );
        }
        return (
          <button key={d} className={cls} onClick={() => onPickDay(d)}>
            <span className="month-num">{Number(d.slice(8))}</span>
            {(() => {
              const total = items.length + loose.length;
              const room = total > slots ? slots - 1 : slots;
              const showItems = items.slice(0, room);
              const showLoose = loose.slice(
                0,
                Math.max(0, room - showItems.length),
              );
              const more = total - showItems.length - showLoose.length;
              return (
                <>
                  {showItems.map((a) => (
                    <span
                      key={a.id}
                      className={`month-item tile-${a.status}`}
                      style={hueStyle(a.clientId)}
                    >
                      <span className="hide-mobile">{a.time} </span>
                      {clientById(db, a.clientId)?.name.split(" ")[0]}
                    </span>
                  ))}
                  {showLoose.map((s) =>
                    "workout" in s ? (
                      <span
                        key={s.workout.id}
                        className="month-item tile-loose"
                        style={hueStyle(s.plan.clientId)}
                      >
                        {clientById(db, s.plan.clientId)?.name.split(" ")[0]}
                      </span>
                    ) : (
                      <span
                        key={s.id}
                        className={`month-item tile-done ${isSolo(db, s) ? "tile-solo" : ""}`}
                        style={hueStyle(s.clientId)}
                      >
                        {clientById(db, s.clientId)?.name.split(" ")[0]}
                      </span>
                    ),
                  )}
                  {more > 0 && <span className="month-more">+{more}</span>}
                </>
              );
            })()}
          </button>
        );
      })}
    </div>
  );
}
