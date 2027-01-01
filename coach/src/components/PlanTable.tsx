import { Term } from './Term';
import { ChangedDot } from './plan7/changed';
import { plural } from '../format';
import { SESSION_KIND_LABEL, sessionKind } from '../lib/dataColors';
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Plan, PlanWorkout, RunProfile, TrainingSession } from '../domain';
import { colActuals, type ColActual } from '../lib/planActuals';
import { passState } from '../lib/plan';
import { planGrid, type GridCell, type GridSlot } from '../lib/planGrid';
import { cardioByName } from '../lib/run';
import { NOT_RUN, planRunTotals, targetText, zoneOf } from '../lib/running';
import { Icon, Seg, Tag } from './ui';
import { useMedia } from './MenuButton';
import { rpeLevel } from '../lib/dataColors';
import { fmtWeekdayDate } from '../lib/planGrid';

/** Przerwa zawsze jako m:ss: „90” → „1:30”, „2” (minuty) → „2:00”; inny zapis bez zmian. */
export function fmtRest(rest: string | undefined): string {
  const t = String(rest ?? '').trim();
  const m = t.match(/^(\d+(?:[.,]\d+)?)\s*(s|sek\.?|min)?$/i);
  if (!m) return t;
  const v = parseFloat(m[1].replace(',', '.'));
  const sec = Math.round(/min/i.test(m[2] ?? '') || (!m[2] && v <= 5) ? v * 60 : v);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

/** Tydzień odciążenia: nazwa z „deload”. */
const isDeload = (name: string) => /deload/i.test(name);
/** Tydzień odciążenia: z nazwy albo „Lżejszy tydzień” ustawiony przez trenera. */
const dlw = (w: { name: string; lighter?: unknown }) => !!w.lighter || isDeload(w.name);
const weekLabel = (name: string) => name.replace(/\s*[(–—-]?\s*deload\s*\)?\s*/i, ' ').trim() || name;

/** Szacunek biegu w jednostce: „~8 km · ~50 min” / „~31 km · ~3:10 h”. */
function runText(workouts: PlanWorkout[], profile?: RunProfile): string {
  let km = 0;
  let min = 0;
  for (const k of workouts)
    for (const e of k.exercises) {
      if (!e.name.trim() || !(e.cardio ?? cardioByName(e.name)) || NOT_RUN.test(e.name)) continue;
      const t = planRunTotals(e.groups, profile);
      km += t.km;
      min += t.min;
    }
  if (km < 0.05 && min < 1) return '';
  const kmT = km >= 0.05 ? `~${km >= 10 ? Math.round(km) : String(Math.round(km * 10) / 10).replace('.', ',')} km` : '';
  const h = Math.floor(Math.round(min) / 60);
  const minT = min >= 1 ? (h ? `~${h}:${String(Math.round(min) % 60).padStart(2, '0')} h` : `~${Math.round(min)} min`) : '';
  return [kmT, minT].filter(Boolean).join(' · ');
}

/**
 * Plan jak arkusz: dla każdego treningu (A, B, …) tabela — wiersz na serię, kolumny to tygodnie.
 * Rozgrzewki schowane, widać je po rozwinięciu.
 */
export function PlanTable({
  plan,
  done,
  nextId,
  nextDate,
  profile,
  dob,
  nextExtra,
  onLive,
  onAthlete,
  sessions,
  onSchedule,
  apptTime,
}: {
  plan: Plan;
  /** Trener: „Termin” jednostki (dzień i godzina wizyty) z nagłówka tygodnia. */
  onSchedule?: (k: PlanWorkout, date?: string) => void;
  /** Godzina wizyty umówionej na jednostkę. */
  apptTime?: (workoutId: string) => string | undefined;
  done: Set<string>;
  /** Zapisane treningi — w tygodniach zrobionych wykonanie (pogrubione) zamiast planu. */
  sessions?: TrainingSession[];
  nextId?: string;
  /** Rzeczywista data następnej jednostki (plan cykliczny — daty z tabeli mogą być już przeszłe). */
  nextDate?: string;
  /** Profil biegowy podopiecznego: strefy „Z2” → tętno / tempo, szacunek km. */
  profile?: RunProfile;
  dob?: string;
  /** Dodatek przy „następny” (np. szybkie „Przesuń od dziś”). */
  nextExtra?: ReactNode;
  onLive?: (workoutId: string) => void;
  onAthlete?: (workoutId: string) => void;
}) {
  const [warmOpen, setWarmOpen] = useState<Set<string>>(new Set());
  // wiersze w kolejności tygodnia „następny” (gdy kolejność ćwiczeń zmienia się między tygodniami)
  const refWeek = Math.max(0, plan.weeks.findIndex((w) => w.workouts.some((k) => k.id === nextId)));
  const slots = planGrid(plan, (s) => warmOpen.has(s), false, { refWeek });
  // suma biegu w tygodniu (gdy w tygodniu jest więcej niż jedna jednostka z biegiem)
  const weekRuns = plan.weeks.map((w) => ({ name: w.name, text: runText(w.workouts, profile), units: w.workouts.filter((k) => runText([k], profile)).length }));
  const showWeekRun = weekRuns.some((w) => w.units > 1);
  // widok: wszystkie tygodnie obok siebie (jak arkusz) albo jeden tydzień — plan i wykonanie obok siebie, seria pod serią
  const [view, setViewState] = useState<PlanView>(readView);
  const setView = (v: PlanView) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, v === 'Tydzień osobno' ? 'week' : 'all');
    } catch {
      /* brak pamięci przeglądarki: wybór tylko na tę wizytę */
    }
  };
  // gęstość: trzy kolumny na tydzień z podnagłówkami albo zwięźle „5 × 100 kg @8” (domyślnie zwięźle na telefonie)
  const phone = useMedia('(max-width: 640px)');
  const [denseSaved, setDenseSaved] = useState<Dense | null>(readDense);
  const dense: Dense = denseSaved ?? (phone ? 'Zwięźle' : 'Szczegółowo');
  const setDense = (v: Dense) => {
    setDenseSaved(v);
    try {
      localStorage.setItem(DENSE_KEY, v === 'Zwięźle' ? 'compact' : 'detail');
    } catch {
      /* brak pamięci przeglądarki: wybór tylko na tę wizytę */
    }
  };
  const [wkPick, setWkPick] = useState<number | null>(null);
  const wk = Math.min(plan.weeks.length - 1, wkPick ?? refWeek);
  const byWeek = view === 'Tydzień osobno' && plan.weeks.length > 0;
  const wkId = plan.weeks[wk]?.id;
  const wrap = useRef<HTMLDivElement>(null);
  return (
    <div className={`ptab-wrap ${byWeek ? 'ptab-byweek' : ''}`} ref={wrap}>
      {plan.weeks.length > 1 && (
        <div className="ptab-view">
          <Seg options={VIEWS} value={view} onChange={setView} label="Widok planu" />
          {!byWeek && <Seg options={DENSES} value={dense} onChange={setDense} label="Gęstość tabeli" />}
          {byWeek && (
            <div className="ptab-weeknav">
              <button type="button" className="btn btn-ghost btn-sm" disabled={wk === 0} onClick={() => setWkPick(wk - 1)} aria-label="Poprzedni tydzień">
                ‹
              </button>
              <strong>
                {plan.weeks[wk].name} <span className="muted">· {wk + 1} z {plan.weeks.length}</span>
              </strong>
              <button type="button" className="btn btn-ghost btn-sm" disabled={wk >= plan.weeks.length - 1} onClick={() => setWkPick(wk + 1)} aria-label="Następny tydzień">
                ›
              </button>
            </div>
          )}
        </div>
      )}
      {plan.weeks.length > 1 && slots.length > 0 && (
        <PlanMap
          plan={plan}
          slots={slots}
          done={done}
          sessions={sessions}
          nextId={nextId}
          nextDate={nextDate}
          picked={byWeek ? wkId : undefined}
          onPick={(slot, weekIdx) => {
            setWkPick(weekIdx);
            // po przerysowaniu (widok tygodnia mógł się zmienić) przewiń do tabeli tego treningu
            requestAnimationFrame(() => wrap.current?.querySelector<HTMLElement>(`[data-slot="${CSS.escape(slot)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
          }}
        />
      )}
      {showWeekRun && (
        <p className="muted small ptab-runweek">
          Bieg w tygodniu:{' '}
          {weekRuns
            .filter((w) => w.text)
            .map((w) => `${w.name} ${w.text}`)
            .join(' · ')}
        </p>
      )}
      {slots.map((s) => {
        const { name: slot, cols, hasWarm } = s;
        const wci = byWeek ? cols.findIndex((c) => c.week.id === wkId) : -1;
        if (byWeek && wci < 0) return null;
        const next = cols.find((c) => c.k.id === nextId);
        const showWarm = warmOpen.has(slot);
        return (
          <section key={slot} className="ptab" data-slot={slot}>
            <div className="ptab-head">
              {(() => {
                // typ jednostki: cienki pasek w kolorze danych przy nazwie (siła, dwubój, bieg, rehab, inne)
                const kind = sessionKind({ name: slot, exercises: cols.flatMap((c) => c.k.exercises) });
                return <span className="ptab-kind" data-kind={kind} title={SESSION_KIND_LABEL[kind]} aria-label={`Typ: ${SESSION_KIND_LABEL[kind]}`} role="img" />;
              })()}
              <strong>{slot}</strong>
              {hasWarm && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  aria-expanded={showWarm}
                  onClick={() => setWarmOpen((o) => (o.has(slot) ? new Set([...o].filter((x) => x !== slot)) : new Set([...o, slot])))}
                >
                  {showWarm ? 'Ukryj rozgrzewki' : 'Pokaż rozgrzewki'}
                </button>
              )}
              {next && (
                <span className="plan-workout-actions">
                  <Tag tone="accent">
                    następny: {next.week.name}
                    {nextDate ? ` · ${fmtWeekdayDate(nextDate)}` : ''}
                  </Tag>
                  {nextExtra}
                  {onLive && (
                    <button className="btn btn-secondary btn-sm" title="Prowadzisz trening 1:1 na swoim telefonie, seria po serii" onClick={() => onLive(next.k.id)}>
                      <Icon name="play" size={14} /> Prowadź trening
                    </button>
                  )}
                  {onAthlete && (
                    <button className="btn btn-ghost btn-sm" title="Tryb podopiecznego: oddajesz telefon podopiecznemu, sam wpisuje serie" onClick={() => onAthlete(next.k.id)}>
                      Daj podopiecznemu
                    </button>
                  )}
                </span>
              )}
            </div>
            {byWeek ? (
              <GridTable
                slot={weekSlot(s, wci)}
                nextId={nextId}
                nextDate={nextDate}
                done={done}
                profile={profile}
                dob={dob}
                runTotals
                noRest
                onSchedule={onSchedule}
                apptTime={apptTime}
                side={sessions && done.has(cols[wci].k.id) && cols[wci].k.id !== nextId ? colActuals(plan, [cols[wci]], sessions)[0] : null}
              />
            ) : (
            <GridTable slot={s} stackAll compact={dense === 'Zwięźle'} nextId={nextId} nextDate={nextDate} done={done} profile={profile} dob={dob} runTotals onSchedule={onSchedule} apptTime={apptTime} actuals={sessions ? colActuals(plan, s.cols, sessions).map((a, i) => (done.has(s.cols[i].k.id) && s.cols[i].k.id !== nextId ? a : null)) : undefined} />
            )}
          </section>
        );
      })}
    </div>
  );
}

/**
 * Mapa planu: treningi w wierszach, tygodnie w kolumnach; kafelek mówi, co zrobione, co następne, co odpuszczone.
 * Kliknięcie przewija do tabeli tego treningu (w widoku „Tydzień osobno” ustawia też tydzień).
 */
function PlanMap({
  plan,
  slots,
  done,
  sessions,
  nextId,
  nextDate,
  picked,
  onPick,
}: {
  plan: Plan;
  slots: GridSlot[];
  done: Set<string>;
  sessions?: TrainingSession[];
  nextId?: string;
  nextDate?: string;
  /** Tydzień pokazany w widoku „Tydzień osobno”. */
  picked?: string;
  onPick: (slot: string, weekIdx: number) => void;
}) {
  // odpuszczone liczą się tylko w bieżącym przejściu planu (jak kolejka treningów)
  const skipped = passState(plan, sessions ?? []).skipped;
  const short = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;
  return (
    <div className="pmap-scroll">
      <table className="pmap" aria-label="Mapa planu: treningi w tygodniach" style={{ "--pmap-n": plan.weeks.length } as CSSProperties}>
        <thead>
          <tr>
            <td />
            {plan.weeks.map((w, wi) => (
              <th key={w.id} scope="col" className={`${dlw(w) ? 'pmap-dl' : ''} ${w.id === picked ? 'is-picked' : ''}`}>
                <span className="pmap-wname">{dlw(w) ? weekLabel(w.name) : w.name}</span>
                <span className="pmap-wshort" aria-hidden="true">T{wi + 1}</span>
                {dlw(w) && <span className={`ptab-deload-lbl ${w.lighter ? 'is-lighter' : ''}`}>{w.lighter ? 'lżejszy' : 'deload'}</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {slots.map((s) => {
            const acts = sessions ? colActuals(plan, s.cols, sessions) : [];
            return (
              <tr key={s.name}>
                <th scope="row" title={s.name}>
                  {s.name}
                </th>
                {plan.weeks.map((w, wi) => {
                  const ci = s.cols.findIndex((c) => c.week.id === w.id);
                  if (ci < 0) return <td key={w.id} className="pmap-none">—</td>;
                  const { k, date } = s.cols[ci];
                  // wykonanie liczy się tylko w bieżącym przejściu planu (jak w tabeli niżej)
                  const a = done.has(k.id) ? acts[ci] : null;
                  const isNext = k.id === nextId;
                  const st = isNext ? 'next' : a ? 'done' : done.has(k.id) ? 'done' : skipped.has(k.id) ? 'skip' : 'plan';
                  const late = isNext && !!nextDate && !!date && nextDate !== date && !k.date;
                  const d = isNext && nextDate ? nextDate : a ? a.session.date : date;
                  const label = st === 'next' ? 'następny' : st === 'done' ? 'zrobione' : st === 'skip' ? 'odpuszczony' : 'plan';
                  const mark = st === 'next' ? '▶' : st === 'done' ? '✓' : st === 'skip' ? '✕' : '';
                  return (
                    <td key={w.id}>
                      <button
                        type="button"
                        className={`pmap-tile pmap-${st} ${dlw(w) ? 'pmap-dl' : ''}`}
                        onClick={() => onPick(s.name, wi)}
                        aria-label={`${s.name}, ${w.name}: ${label}${d ? `, ${fmtWeekdayDate(d)}` : ''}${late ? ', zaległy' : ''}`}
                      >
                        <b>
                          {mark} <i>{label}</i>
                        </b>
                        <span>
                          {d ? short(d) : 'bez daty'}
                          {late && <em className="pmap-late"> · zaległy</em>}
                        </span>
                      </button>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Jeden tydzień z tabeli planu: tylko jego kolumna, ćwiczenia i serie, które w nim są. */
function weekSlot(s: GridSlot, ci: number): GridSlot {
  return {
    ...s,
    cols: [s.cols[ci]],
    rows: s.rows
      .filter((r) => r.lines[0]?.cells[ci] !== 'none')
      .map((r) => ({
        ...r,
        label: r.labels[ci] ?? r.label,
        labels: [r.labels[ci]],
        notes: r.weekNotes[ci],
        weekNotes: [r.weekNotes[ci]],
        notesVary: false,
        lines: r.lines.filter((l, i) => i === 0 || l.cells[ci] != null).map((l) => ({ ...l, cells: [l.cells[ci]] })),
      })),
  };
}

const VIEW_KEY = 'fitowa-plan-view';
const VIEWS = ['Wszystkie tygodnie', 'Tydzień osobno'] as const;
type PlanView = (typeof VIEWS)[number];
function readView(): PlanView {
  try {
    return localStorage.getItem(VIEW_KEY) === 'week' ? 'Tydzień osobno' : 'Wszystkie tygodnie';
  } catch {
    return 'Wszystkie tygodnie';
  }
}

const DENSE_KEY = 'fitowa-plan-dense';
const DENSES = ['Szczegółowo', 'Zwięźle'] as const;
type Dense = (typeof DENSES)[number];
function readDense(): Dense | null {
  try {
    const v = localStorage.getItem(DENSE_KEY);
    return v === 'compact' ? 'Zwięźle' : v === 'detail' ? 'Szczegółowo' : null;
  } catch {
    return null;
  }
}

/** Liczba z komórki planu, gdy to czysta liczba („8”, „100 kg”, „92,5”); zakresy, „m.c.”, „-10%” — null (nie porównujemy). */
const cellNum = (v?: string): number | null => {
  const m = (v ?? '').trim().match(/^(\d+(?:[.,]\d+)?)\s*(?:kg)?$/i);
  return m ? parseFloat(m[1].replace(',', '.')) : null;
};
/** Zmiana względem tygodnia wcześniej: znak ▲ / ▼ (tylko gdy obie wartości są liczbami). */
function Trend({ cur, prev }: { cur?: string; prev?: string }) {
  const a = cellNum(cur);
  const b = cellNum(prev);
  if (a == null || b == null || a === b) return null;
  return (
    <span className="ptab-trend" data-t={a > b ? 'up' : 'down'} title={`${a > b ? 'Więcej' : 'Mniej'} niż tydzień wcześniej (${prev})`}>
      {a > b ? '▲' : '▼'}
    </span>
  );
}
/** Porównanie wykonania z planem bez spacji i dopisków („8/str.”, „5 (Top)”). */
const planDiff = (got: string, plan?: string) => {
  const n = (x?: string) => cellNum((x ?? '').replace(/\s*\(.*\)$/, '').replace('/str.', ''));
  const a = n(got);
  const b = n(plan);
  // plan względny („-10%”, „6–8”, „m.c.”) nie jest różnicą — pokazujemy tylko liczbę inną niż w planie
  return a != null && b != null && a !== b;
};
/** „Tydzień 3” → „T3” (wąskie kolumny na telefonie). */
const shortWeek = (name: string) => name.replace(/^Tydzie[nń]\s+(\d+).*$/i, 'T$1');

const WARM_NO: Record<string, string> = { R: 'Rozgrz.', S: 'Schł.', trucht: 'trucht' };

/** Litera bloku („C” dla C1/C2/C3) — tylko ćwiczenia w superserii / obwodzie. */
const blockKey = (r?: { label: string }) => {
  const l = r?.label.split('/')[0] ?? '';
  return /^[A-Z]+\d+$/.test(l) ? l.replace(/\d+$/, '') : null;
};

/** Komórka biegu bez przedrostka „R ” / „S ” / „trucht ” (rodzaj odcinka jest w kolumnie „Seria”). */
const runReps = (c: GridCell & { no?: string }) => (c.no && WARM_NO[c.no] ? c.reps.replace(new RegExp(`^${c.no} `), '') : c.reps);

/** Cel odcinka po ludzku z profilu podopiecznego: „Z5” → „171–180 ud./min · ~4:05–4:25/km”. */
function targetHint(load: string, profile?: RunProfile, dob?: string): { short: string; full: string } | null {
  const first = load.split(' · ')[0]?.trim();
  if (!first || first.startsWith('p. ')) return null;
  const full = targetText(first, profile, dob);
  if (!full || full === first) return null;
  const short = zoneOf(first)
    ? full
        .split(' · ')
        .slice(1)
        .join(' · ')
        .replace(/\s*\(z progu \d+\)/, '')
    : full;
  return short ? { short, full } : null;
}

/**
 * Tabela jednego treningu: wiersz na serię; każdy tydzień ma kolumny Powt. | Ciężar | RPE (bieg: odcinek | cel | RPE).
 * Puste w całej tabeli kolumny Ciężar / RPE są ukryte. Bieg w treningu siłowym (hybryda) — jedna scalona komórka „40 min · Z2”.
 */
function GridTable({
  slot,
  nextId,
  nextDate,
  done,
  noRest: noRestProp,
  profile,
  dob,
  runTotals,
  actuals,
  side,
  onSchedule,
  apptTime,
  compact: compactProp,
  stackAll,
}: {
  slot: GridSlot;
  /** Zwięźle: bez podnagłówków, seria jako „5 × 100 kg @8”. */
  compact?: boolean;
  /** Telefon, wszystkie tygodnie: nazwa ćwiczenia nad seriami (jak w widoku jednego tygodnia). */
  stackAll?: boolean;
  /** Widok jednego tygodnia: wykonanie w osobnych kolumnach obok planu (null — jeszcze niezrobione). */
  side?: ColActual | null;
  onSchedule?: (k: PlanWorkout, date?: string) => void;
  apptTime?: (workoutId: string) => string | undefined;
  /** Wykonanie w kolumnach (tygodniach) — null: jednostka jeszcze niezrobiona. */
  actuals?: (ColActual | null)[];
  nextId?: string;
  nextDate?: string;
  done?: Set<string>;
  /** Przerwa pod nazwą ćwiczenia zamiast osobnej kolumny (węższa tabela). */
  noRest?: boolean;
  profile?: RunProfile;
  dob?: string;
  /** Szacunek km / czasu biegu w nagłówku tygodnia. */
  runTotals?: boolean;
}) {
  const { cols, rows } = slot;
  // telefon, widok jednego tygodnia: nazwa ćwiczenia w osobnym wierszu na całą szerokość, pod nią same serie
  const stack = useMedia('(max-width: 640px)') && (side !== undefined || !!stackAll);
  const compact = !!compactProp && side === undefined;
  const multi = stack && side === undefined && cols.length > 1;
  // skupienie na jednym tygodniu (kliknięcie w nazwę tygodnia): reszta przygaszona
  const [focus, setFocus] = useState<string | null>(null);
  const foc = (weekId: string) => (focus === weekId ? 'is-focus' : '');
  const scroll = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  // cień przy prawej krawędzi, gdy dalej są kolejne tygodnie; cień pod przyklejoną kolumną po przewinięciu
  useLayoutEffect(() => {
    const el = scroll.current;
    const fr = frame.current;
    if (!el || !fr) return;
    const upd = () => {
      fr.classList.toggle('more-right', el.scrollWidth - el.clientWidth - el.scrollLeft > 4);
      fr.classList.toggle('is-scrolled', el.scrollLeft > 2);
      // długi trening na komputerze: tabela przewija się w swojej ramce, a nagłówek tygodni zostaje u góry;
      // tabela niewiele wyższa od ekranu zostaje w całości (bez przewijania w przewijaniu)
      const limit = Math.min(window.innerHeight * 0.78, 900);
      const tall = window.innerWidth > 640 && (el.firstElementChild?.scrollHeight ?? 0) > limit * 1.25;
      el.style.maxHeight = tall ? `${Math.round(limit)}px` : '';
    };
    upd();
    el.addEventListener('scroll', upd, { passive: true });
    window.addEventListener('resize', upd);
    const t = window.setTimeout(upd, 400);
    return () => {
      el.removeEventListener('scroll', upd);
      window.removeEventListener('resize', upd);
      window.clearTimeout(t);
    };
  });
  // telefon / wąsko: przewiń do kolumny „▶ następny” (kolumny ćwiczenia i serii są przyklejone)
  useLayoutEffect(() => {
    const el = scroll.current;
    if (!el) return;
    const go = () => {
      if (el.scrollWidth <= el.clientWidth + 1) return;
      const th = el.querySelector<HTMLElement>('thead th.ptab-week.is-next');
      if (!th) return;
      // prawa krawędź przyklejonych kolumn (Ćwiczenie + Seria) — kolumna „następny” zaczyna się tuż za nią
      const stuck = Math.max(0, ...[...el.querySelectorAll<HTMLElement>('thead tr:first-child th.ptab-ex, thead tr:first-child th.ptab-no')].map((x) => x.getBoundingClientRect().right));
      const edge = stuck || el.getBoundingClientRect().left;
      el.scrollLeft = Math.max(0, el.scrollLeft + th.getBoundingClientRect().left - edge);
    };
    go();
    // po wczytaniu fontów szerokości kolumn się zmieniają
    let live = true;
    void document.fonts?.ready.then(() => live && go());
    return () => {
      live = false;
    };
  }, [nextId, cols.length, stack, compact]);
  if (rows.length === 0) return <p className="muted small">Brak ćwiczeń.</p>;
  // sam bieg: nagłówki biegowe; bieg w treningu siłowym — scalona komórka (nagłówki siłowe go nie opisują)
  const run = rows.every((r) => r.cardio);
  const merged = (r: (typeof rows)[number]) => r.cardio && !run;
  const filled = (f: (c: GridCell) => string) => rows.some((r) => !merged(r) && r.lines.some((l) => l.cells.some((c) => c && c !== 'none' && f(c))));
  const sideHas = (f: (c: GridCell) => string) => !!side && rows.some((r) => [...(side.ex.get(r.name)?.values() ?? [])].some((c) => f(c)));
  const hasLoad = filled((c) => c.load) || sideHas((c) => c.load);
  const hasRpe = filled((c) => c.rpe) || sideHas((c) => c.rpe);
  const span = 1 + Number(hasLoad) + Number(hasRpe);
  // ćwiczenie bez ciężaru w żadnym tygodniu (plan i wykonanie): „m.c.” (masa ciała) zamiast pustej kolumny
  const bodyweight = (r: (typeof rows)[number]) =>
    !r.cardio && r.lines.every((l) => l.cells.every((c) => !c || c === 'none' || !c.load)) && ![...(actuals ?? []), side].some((a) => a && [...(a.ex.get(r.name)?.values() ?? [])].some((x) => x.load));
  // 4+ tygodnie: przerwa pod nazwą ćwiczenia, żeby tygodnie zmieściły się bez przewijania
  const noRest = noRestProp ?? cols.length >= 4;
  const cls = (id: string, deload: boolean) => `${id === nextId ? 'is-next' : ''} ${done?.has(id) && id !== nextId ? 'is-done' : ''} ${deload ? 'ptab-deload' : ''}`;
  return (
    <div className="ptab-frame" ref={frame}>
    <div className="ptab-scroll" ref={scroll}>
      <table
        className={`ptab-table ptab-v2 ${noRest ? 'ptab-norest' : ''} ${span === 1 ? 'ptab-span1' : ''} ${side ? 'ptab-hasside' : ''} ${stack ? 'ptab-stack' : ''} ${compact ? 'ptab-compact' : ''} ${multi ? 'ptab-multi' : ''} ${focus ? 'has-focus' : ''}`}
        style={{ '--pt-n': cols.length, '--pt-span': span } as CSSProperties}
      >
        <thead>
          <tr>
            {!stack && (
              <th className="ptab-ex" rowSpan={compact ? 1 : 2}>
                Ćwiczenie
              </th>
            )}
            <th className="ptab-no" rowSpan={compact ? 1 : 2}>
              {noRestProp || stack ? 'Nr' : 'Seria'}
            </th>
            {!noRest && (
              <th className="ptab-rest" rowSpan={compact ? 1 : 2}>
                Przerwa
              </th>
            )}
            {cols.map(({ week, k, date }) => {
              const dl = dlw(week);
              const rt = runTotals ? runText([k], profile) : '';
              const shown = k.id === nextId && nextDate ? nextDate : date;
              return (
                <th key={week.id} colSpan={span} className={`ptab-week ${cls(k.id, dl)} ${foc(week.id)}`}>
                  {side === undefined && cols.length > 1 ? (
                    <button type="button" className="ptab-wkbtn" aria-pressed={focus === week.id} title="Skup widok na tym tygodniu (kliknij ponownie, żeby wyłączyć)" onClick={() => setFocus(focus === week.id ? null : week.id)}>
                      {multi ? shortWeek(dl ? weekLabel(week.name) : week.name) : dl ? weekLabel(week.name) : week.name}
                    </button>
                  ) : dl ? (
                    weekLabel(week.name)
                  ) : (
                    week.name
                  )}
                  {k.id === nextId ? ' ▶' : done?.has(k.id) || actuals?.[cols.findIndex((c) => c.k.id === k.id)] ? ' ✓' : ''}
                  {dl && <span className="ptab-deload-lbl">{week.lighter ? 'lżejszy' : 'deload'}</span>}
                  {dl && <Term id="deload" athleteOnly />}
                  {(() => {
                    // zrobione: data wykonania zamiast daty z planu (plan mógł być robiony w innym tygodniu / przejściu)
                    const a = actuals?.[cols.findIndex((c) => c.k.id === k.id)];
                    if (a) return <span className="ptab-date">zrobione {fmtWeekdayDate(a.session.date)}</span>;
                    // następna, ale jej dzień z planu minął: „zaległy” (data przesunięta pokazuje się przy „następny”, nie w nagłówku — inaczej dubluje datę kolejnego tygodnia)
                    const late = k.id === nextId && nextDate && date && nextDate !== date && !k.date;
                    const at = apptTime?.(k.id);
                    const text = late ? `zaległy · plan ${fmtWeekdayDate(date!)}` : `${shown ? fmtWeekdayDate(shown) : 'bez daty'}${at ? ` · ${at}` : ''}`;
                    if (onSchedule && !done?.has(k.id))
                      return (
                        <button type="button" className="ptab-date ptab-date-btn" onClick={() => onSchedule(k, late ? nextDate : shown)} title="Ustaw dzień i godzinę tego treningu (wizyta w kalendarzu)">
                          <Icon name="calendar" size={12} /> {text}
                        </button>
                      );
                    return (shown || late) && <span className="ptab-date">{text}</span>;
                  })()}
                  {rt && <span className="ptab-date ptab-runsum">{rt}</span>}
                </th>
              );
            })}
            {side && (
              <th colSpan={span} className="ptab-week ptab-side">
                Wykonanie ✓<span className="ptab-date">{fmtWeekdayDate(side.session.date)}</span>
              </th>
            )}
          </tr>
          {!compact && (
          <tr>
            {cols.map(({ week, k }, wi) => {
              const c = `${cls(k.id, dlw(week))} ${foc(week.id)}`;
              return [
                <th key={`${week.id}-r`} className={`ptab-sub ptab-wk ${c}`}>
                  {run ? 'Odcinek' : 'Powt.'}
                </th>,
                hasLoad && (
                  <th key={`${week.id}-l`} className={`ptab-sub ${c}`}>
                    {run ? 'Cel' : 'Ciężar'}
                  </th>
                ),
                hasRpe && (
                  <th key={`${week.id}-p`} className={`ptab-sub ptab-sub-rpe ${c}`}>
                    RPE{wi === 0 && <Term id="rpe" athleteOnly />}
                  </th>
                ),
              ];
            })}
            {side && [
              <th key="s-r" className="ptab-sub ptab-wk ptab-side">
                {run ? 'Odcinek' : 'Powt.'}
              </th>,
              hasLoad && (
                <th key="s-l" className="ptab-sub ptab-side">
                  {run ? 'Cel' : 'Ciężar'}
                </th>
              ),
              hasRpe && (
                <th key="s-p" className="ptab-sub ptab-sub-rpe ptab-side">
                  RPE
                </th>
              ),
            ]}
          </tr>
          )}
        </thead>
        <tbody>
          {rows.map((r, ri) => {
            // blok (superseria / triseria / obwód): pasek z opisem nad blokiem, ramka z lewej, „przejście” zamiast przerwy
            const bk = blockKey(r);
            const startBlock = !!bk && (ri === 0 || blockKey(rows[ri - 1]) !== bk);
            const endBlock = !!bk && blockKey(rows[ri + 1]) !== bk;
            const size = bk ? rows.filter((x) => blockKey(x) === bk).length : 0;
            const roundRest = bk ? fmtRest([...rows].reverse().find((x) => blockKey(x) === bk)?.rest) : '';
            const inCls = bk ? `ptab-inblock ${endBlock ? 'ptab-blockend' : ''}` : '';
            const restWord = bk && !endBlock ? 'przejście' : bk ? 'po rundzie' : 'przerwa';
            return [
            startBlock && (
              <tr key={`${r.key}-block`} className="ptab-blockhead">
                <th colSpan={(stack ? 1 : 2) + (noRest ? 0 : 1) + (cols.length + (side ? 1 : 0)) * span} scope="rowgroup">
                  <span className="ptab-blockhead-txt">
                    <span className="ex-label">{bk}</span> {size === 2 ? 'Superseria' : size === 3 ? 'Triseria' : `Obwód`}: {size} {plural(size, 'ćwiczenie', 'ćwiczenia', 'ćwiczeń')} na zmianę{roundRest ? ` · przerwa po rundzie ${roundRest}` : ''}
                  </span>
                  <Term id="superseria" athleteOnly />
                </th>
              </tr>
            ),
            stack && (
              <tr key={`${r.key}-ex`} className={`ptab-exrow ${bk ? 'ptab-inblock' : ''}`}>
                <th colSpan={1 + (noRest ? 0 : 1) + (cols.length + (side ? 1 : 0)) * span} scope="rowgroup">
                  <span className="ptab-exname">
                    <span className="ex-label">{r.label}</span> {r.name}
                    <ChangedDot name={r.name} />
                    {(() => {
                      const rest = fmtRest(r.rest);
                      const extra = [r.loadPer && `kg: ${r.loadPer}`, rest && `${restWord} ${rest}`, r.notes && !r.notesVary && r.notes].filter(Boolean).join(' · ');
                      return extra ? <span className="ptab-note">{extra}</span> : null;
                    })()}
                  </span>
                </th>
              </tr>
            ),
            // telefon, wiele tygodni: krótkie oznaczenia tygodni nad seriami każdego kolejnego ćwiczenia (nagłówek zostaje u góry tabeli)
            multi && ri > 0 && (
              <tr key={`${r.key}-wk`} className="ptab-wkrow" aria-hidden="true">
                <td className="ptab-no" />
                {!noRest && <td className="ptab-rest" />}
                {cols.map(({ week, k }) => (
                  <td key={week.id} colSpan={span} className={`ptab-wk ${k.id === nextId ? 'is-next' : ''} ${foc(week.id)}`}>
                    {shortWeek(dlw(week) ? weekLabel(week.name) : week.name)}
                    {k.id === nextId ? ' ▶' : done?.has(k.id) ? ' ✓' : ''}
                  </td>
                ))}
              </tr>
            ),
            ...r.lines.map((line, i) => {
              const bw = bodyweight(r);
              // bieg: „Rozgrz.” / „Schł.” zamiast numeru pozycji
              const first = line.cells.find((c): c is GridCell & { no?: string } => !!c && c !== 'none');
              const no = r.cardio && first?.no && WARM_NO[first.no] ? WARM_NO[first.no] : r.cardio && first?.no ? first.no : line.no;
              const rest = fmtRest(r.rest);
              return (
                <tr key={`${r.key}-${i}`} className={`${inCls} ${i === r.lines.length - 1 && !r.notesVary ? 'ptab-lastline' : ''} ${i === 0 ? 'ptab-first' : ''} ${line.no.startsWith('R') || (r.cardio && first?.warm) ? 'ptab-warmline' : ''} ${r.cardio ? 'ptab-runline' : ''}`}>
                  {i === 0 && !stack && (
                    <th scope="row" className="ptab-ex" rowSpan={r.lines.length}>
                      <span className="ex-label">{r.label}</span> {r.name}
                      <ChangedDot name={r.name} />
                      {r.loadPer && <span className="ptab-note">kg: {r.loadPer}</span>}
                      {noRest && rest && <span className="ptab-note">{restWord} {rest}</span>}
                      {!noRest && rest && <span className="ptab-restnote">{restWord} {rest}</span>}
                      {r.notes && !r.notesVary && <span className="ptab-note">{r.notes}</span>}
                    </th>
                  )}
                  <td className="ptab-no">{no}</td>
                  {i === 0 && !noRest && (
                    <td className="ptab-rest" rowSpan={r.lines.length}>
                      {rest || '—'}
                    </td>
                  )}
                  {line.cells.map((cPlan, ci) => {
                    const { week, k } = cols[ci];
                    const id = k.id;
                    // tydzień zrobiony: wykonanie tej serii (pogrubione), pod spodem plan, gdy wyszło inaczej; seria niezrobiona — plan przekreślony
                    const shown = (x: number) => {
                      const pl = line.cells[x];
                      const a = actuals?.[x];
                      const g = a && !r.cardio ? a.ex.get(r.name)?.get(line.key) : undefined;
                      return { act: a, got: g, c: g && pl !== 'none' ? g : pl };
                    };
                    const { act, got, c } = shown(ci);
                    const miss = !!act && !got && !r.cardio && cPlan && cPlan !== 'none' && !cPlan.warm;
                    const pl = got && cPlan && cPlan !== 'none' ? cPlan : undefined;
                    const missTip = miss ? 'Ta seria nie została zrobiona' : undefined;
                    // zmiana względem tygodnia wcześniej i powtórka poprzedniej serii (tylko plan siłowy, bez rozgrzewek)
                    const cmp = !r.cardio && c && c !== 'none' && !c.warm && !miss;
                    const prevC = cmp && ci > 0 ? shown(ci - 1).c : undefined;
                    const prev = prevC && prevC !== 'none' && !prevC.warm ? prevC : undefined;
                    const up = i > 0 ? r.lines[i - 1].cells[ci] : undefined;
                    const same = cmp && !got && !act && up && up !== 'none' && !up.warm && up.reps === c.reps && up.load === c.load && up.rpe === c.rpe;
                    const base = `${id === nextId ? 'is-next' : ''} ${c && c !== 'none' && c.warm ? 'ptab-warm' : ''} ${dlw(week) ? 'ptab-deload' : ''} ${got ? 'ptab-act' : ''} ${miss ? 'ptab-miss' : ''} ${same ? 'ptab-same' : ''} ${foc(week.id)}`;
                    if (c === 'none')
                      return (
                        <td key={week.id} colSpan={span} className={`ptab-wk ${base} muted`}>
                          —
                        </td>
                      );
                    const hint = r.cardio && c?.load ? targetHint(c.load, profile, dob) : null;
                    const tgt = hint && profile ? <span className="ptab-tgt">{hint.short}</span> : null;
                    if (merged(r))
                      return (
                        <td key={`${week.id}-m`} colSpan={span} className={`ptab-wk ptab-runcell ${base}`} title={hint?.full}>
                          {c && [runReps(c), c.load, c.rpe && `RPE ${c.rpe}`].filter(Boolean).join(' · ')}
                          {tgt}
                        </td>
                      );
                    const planLine = (g: string, p?: string) => (pl && planDiff(g, p) ? <span className="ptab-plan">plan {p}</span> : null);
                    return [
                      <td key={`${week.id}-r`} className={`ptab-wk ${base}`} title={missTip}>
                        {c && (r.cardio ? runReps(c) : c.reps)}
                        {cmp && c && <Trend cur={c.reps} prev={prev?.reps} />}
                        {got && planLine(got.reps, pl?.reps)}
                      </td>,
                      hasLoad && (
                        <td key={`${week.id}-l`} className={`ptab-load ${base} ${r.cardio ? 'ptab-goal' : ''}`} title={hint?.full ?? missTip}>
                          {c?.load || (bw && c ? <span className="ptab-bw">m.c.</span> : null)}
                          {cmp && c && <Trend cur={c.load} prev={prev?.load} />}
                          {tgt}
                          {got && planLine(got.load, pl?.load)}
                        </td>
                      ),
                      hasRpe && (
                        <td key={`${week.id}-p`} className={`ptab-rpe ${base}`} title={missTip} data-rpe={rpeLevel(c?.rpe) ?? undefined}>
                          {c?.rpe && rpeLevel(c.rpe) && <span className="rpe-cue" aria-hidden="true" />}
                          {c?.rpe}
                        </td>
                      ),
                    ];
                  })}
                  {side &&
                    (() => {
                      const got = r.cardio ? undefined : side.ex.get(r.name)?.get(line.key);
                      const pl = line.cells[0];
                      if (!got)
                        return (
                          <td colSpan={span} className={`ptab-wk ptab-side ${r.cardio ? '' : 'ptab-miss'}`} title={r.cardio ? 'Bieg: szczegóły w zapisie treningu' : 'Ta seria nie została zrobiona'}>
                            {r.cardio ? '' : '—'}
                          </td>
                        );
                      const diff = (a: string, b?: string) => (b != null && a && b && a.replace(/\s/g, '') !== b.replace(/\s/g, '') ? 'ptab-diff' : '');
                      const p = pl && pl !== 'none' ? pl : undefined;
                      return [
                        <td key="s-r" className={`ptab-wk ptab-side ptab-act ${diff(got.reps, p?.reps.replace(/\s*\(.*\)$/, '').replace('/str.', ''))}`}>
                          {got.reps}
                        </td>,
                        hasLoad && (
                          <td key="s-l" className={`ptab-load ptab-side ptab-act ${diff(got.load, p?.load)}`}>
                            {got.load}
                          </td>
                        ),
                        hasRpe && (
                          <td key="s-p" className="ptab-rpe ptab-side ptab-act" data-rpe={rpeLevel(got.rpe) ?? undefined}>
                            {got.rpe && rpeLevel(got.rpe) && <span className="rpe-cue" aria-hidden="true" />}
                            {got.rpe}
                          </td>
                        ),
                      ];
                    })()}
                </tr>
              );
            }),
            // uwagi różne w tygodniach (np. % 1RM) — pod seriami, każda w kolumnie swojego tygodnia
            r.notesVary && (
              <tr key={`${r.name}-notes`} className={`ptab-noteline ${inCls} ptab-lastline`}>
                <td className="ptab-ex ptab-note-lbl">uwagi</td>
                <td className="ptab-no" />
                {!noRest && <td className="ptab-rest" />}
                {r.weekNotes.map((n, ci) => (
                  <td key={cols[ci].week.id} colSpan={span} className={`ptab-wknote ${cols[ci].k.id === nextId ? 'is-next' : ''} ${foc(cols[ci].week.id)}`}>
                    {n ?? ''}
                  </td>
                ))}
              </tr>
            ),
          ];
          })}
        </tbody>
      </table>
    </div>
      {(actuals?.some(Boolean) || cols.length > 1) && side === undefined && (
        <p className="muted small ptab-legend">
          {actuals?.some(Boolean) && (
            <>
              Tydzień z ✓: <b>pogrubione</b> zrobione, pod spodem plan, gdy wyszło inaczej; <s>przekreślone</s> niezrobione.{' '}
            </>
          )}
          {cols.length > 1 && '▲ ▼ zmiana względem tygodnia wcześniej.'}
        </p>
      )}
    </div>
  );
}

/** Jeden trening (np. poza planem, podgląd) w tym samym układzie co plan; rozgrzewki po rozwinięciu. */
export function WorkoutTable({ workout, colName = 'Plan', done, doneName = 'Wykonano' }: { workout: PlanWorkout; colName?: string; /** Wykonanie (z zapisu) — druga kolumna obok planu. */ done?: PlanWorkout; doneName?: string }) {
  const [warm, setWarm] = useState(false);
  const name = workout.name || 'Trening';
  const weeks = [{ id: 'w1', name: colName, workouts: [{ ...workout, name }] }, ...(done ? [{ id: 'w2', name: doneName, workouts: [{ ...done, name }] }] : [])];
  const [slot] = planGrid({ id: 'w', clientId: '', name: '', active: false, weeks }, () => warm, !!done);
  if (!slot) return null;
  return (
    <div className={`ptab ptab-one ${done ? 'ptab-two' : ''}`}>
      {slot.hasWarm && (
        <button type="button" className="btn btn-ghost btn-sm ptab-warm-btn" aria-expanded={warm} onClick={() => setWarm(!warm)}>
          {warm ? 'Ukryj rozgrzewki' : 'Pokaż rozgrzewki'}
        </button>
      )}
      <GridTable slot={slot} noRest={done ? true : undefined} />
    </div>
  );
}
