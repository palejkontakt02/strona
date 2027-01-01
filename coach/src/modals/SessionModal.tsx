import { put } from '../data/db';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Field, Icon, IconBtn, Modal, Seg } from '../components/ui';
import { SetVideoButton } from '../components/SetVideo';
import { RefThread } from '../components/RefComment';
import type { Billing, SessionExercise, TrainingSession, Wellness } from '../domain';
import { chargeProblem, clientById, groupOf, isSolo, deleteSession, extraPlanOf, extraState, plansOf, saveSession, sessionPayment, sessionsOf } from '../data/ops';
import { useStore } from '../data/store';
import { sessionVideos } from '../data/videos';
import { useTrash } from '../components/Trash';
import { fmtDay, fnum, plural, pln, uid, nEx, nSets } from '../format';
import { defaultCharge, packageHint, packageStatus } from '../lib/billing';
import { todayISO } from '../lib/dates';
import { matchNoteWorkout, parseWorkoutNote } from '../lib/note';
import { cardioByName, isTimed, loadPerOf, perSideByName, buildRunExercise } from '../lib/run';
import { LoadPerToggle } from '../components/LoadPerToggle';
import { fmtClock, paceText, parseDur, parseKm } from '../lib/running';
import { num, numIn, repsN, secOf, sidesOf, timeUnit } from '../lib/parse';
import { currentPlan, exerciseLabels, exerciseSummary, moveInBlocks, nextWorkout, planSequence, removeFromBlocks } from '../lib/plan';
import { bestE1, resolveLoad } from '../lib/strength';
import { WELLNESS_ITEMS } from '../lib/wellness';
import { useNav, type ModalState } from '../nav';
import { ClientSelect } from './ModalHost';
import { ChargeSelect, LocationSelect } from '../components/location';
import { PainMap } from '../components/PainMap';
import { cleanPainMap, painSummary } from '../lib/painMap';
import type { PainSpot } from '../domain';
import { fillCardioRows, ImportActivity } from '../components/ImportActivity'; // funkcje: bieg
import { importTargetText } from '../lib/importTarget';

interface ExRow {
  key: string;
  name: string;
  sets: string;
  reps: string;
  load: string;
  rpe: string;
  rest: string;
  notes: string;
  /** Serie rozpisane pojedynczo (edycja każdej serii osobno). */
  series?: SetDraft[];
  hint?: string;
  /** W bloku z poprzednim ćwiczeniem (superseria / obwód). */
  linked?: boolean;
  /** Powtórzenia na każdą stronę. */
  perSide?: boolean;
  loadPer?: 'one' | 'sum';
  cardio?: boolean;
  /** Serie na czas (sekundy). */
  timed?: boolean;
}

/** Blok odczytany z oznaczenia: „B2”, „C3” → połączone z poprzednim. */
const linkedFromLabel = (label?: string) => {
  const m = label?.match(/^[A-Z]+(\d+)$/);
  return m && m[1] !== '1' ? true : undefined;
};

/** Usuwa puste wiersze (zachowując bloki) i nadaje oznaczenia A, B1, B2… */
function withBlockLabels(rows: ExRow[]): (ExRow & { label: string })[] {
  let list = rows;
  for (let i = list.length - 1; i >= 0; i--) if (!list[i].name.trim()) list = removeFromBlocks(list, i);
  const labels = exerciseLabels(list);
  return list.map((r, i) => ({ ...r, label: labels[i] }));
}

const s = (v: number | undefined | null) => (v == null ? '' : String(v));
/** Liczba zapisana z kropką („132.5”) → z przecinkiem („132,5”) do pola; inny tekst („70%”, „8–10”) bez zmian. */
const dec = (v: string | undefined) => (v ?? '').replace(/^(-?\d+)\.(\d+)$/, '$1,$2');
/** Seria w formularzu — tekst z pól (przecinek dziesiętny itp.), zamieniany na liczby przy zapisie. */
interface SetDraft {
  key: string;
  load: string;
  reps: string;
  rpe: string;
  warmup?: boolean;
  label?: string;
  /** Docelowe RPE z planu (podpowiedź w polu). */
  tRpe?: string;
  video?: string;
  /** Cardio / bieg: dystans (km) i tętno — tekst z pól. */
  dist?: string;
  hr?: string;
  /** Wartości wczytane z jednostki planu, jeszcze nieruszone (import z zegarka je zastępuje). */
  planned?: boolean;
  /** Bieg: cel intensywności z planu („Z5”, „4:20–4:35”). */
  tPace?: string;
  /** Bieg: czas z zapisu / zegarka (min, z ułamkiem sekundy) — dopóki pole nie zmienione, liczymy z niego, nie z „m:ss”. */
  rawMin?: number;
}
const minText = (v: number) => (Number.isInteger(v) ? String(v) : fmtClock(v));
/** Czas odcinka (min): dokładny z zegarka, gdy pole bez zmian, inaczej z wpisanego tekstu. */
const segMin = (x: SetDraft) => (x.rawMin != null && x.reps === minText(x.rawMin) ? x.rawMin : parseDur(x.reps));
const fromLog = (log: NonNullable<SessionExercise['setsLog']>, cardio?: boolean): SetDraft[] =>
  log.map((x) => ({
    key: uid(),
    load: x.load != null ? fnum(x.load) : '',
    // bieg: czas jako m:ss, gdy są sekundy
    reps: x.reps != null ? cardio && x.unit === 'min' ? minText(x.reps) : `${x.reps}${x.repsR != null ? `/${x.repsR}` : ''}${x.unit ? ` ${x.unit}` : ''}` : '',
    rpe: x.rpe != null ? fnum(x.rpe) : '',
    warmup: x.warmup || undefined,
    label: x.label,
    video: x.video,
    dist: x.dist != null ? fnum(x.dist) : undefined,
    hr: x.hr != null ? String(x.hr) : undefined,
    rawMin: cardio && x.unit === 'min' && x.reps != null ? x.reps : undefined,
  }));
const toLog = (d: SetDraft[], cardio?: boolean, timed?: boolean): NonNullable<SessionExercise['setsLog']> =>
  d
    .filter((x) => x.load.trim() || x.reps.trim() || x.rpe.trim() || x.video || (x.dist ?? '').trim())
    .map((x) => {
      const out: NonNullable<SessionExercise['setsLog']>[number] = {};
      if (cardio) {
        // odcinek: czas (min albo m:ss), dystans, tętno, RPE
        const d = segMin(x);
        if (d != null) out.reps = Math.round(d * 10000) / 10000; // co do sekundy — suma odcinków = czas z zegarka
        out.unit = 'min';
        const km = parseKm(x.dist);
        if (km != null) out.dist = km;
        const hr = numIn(x.hr, 30, 240);
        if (hr != null) out.hr = hr;
        const rpe = numIn(x.rpe, 0, 10);
        if (rpe != null) out.rpe = rpe;
        if (x.warmup) out.warmup = true;
        if (x.label) out.label = x.label;
        if (x.video) out.video = x.video;
        return out;
      }
      const load = num(x.load);
      // „30 s”, „2 min” — seria na czas; „30/20” — lewa/prawa; ćwiczenie „na czas” — sekundy (też „1:30”)
      const unit = timed ? 's' : timeUnit(x.reps);
      const lr = sidesOf(x.reps);
      const reps = lr ? lr[0] : timed ? secOf(x.reps) : unit ? repsN(x.reps) : numIn(x.reps, 0, 10000);
      if (unit) out.unit = unit;
      if (lr && lr[1] !== lr[0]) out.repsR = lr[1];
      const rpe = numIn(x.rpe, 0, 10);
      if (load != null) out.load = load;
      if (reps != null) out.reps = reps;
      if (rpe != null) out.rpe = rpe;
      if (x.warmup) out.warmup = true;
      if (x.label) out.label = x.label;
      if (x.video) out.video = x.video;
      if (parseKm(x.dist) != null) out.dist = parseKm(x.dist)!;
      if (numIn(x.hr, 30, 240) != null) out.hr = numIn(x.hr, 30, 240)!;
      return out;
    });
/** Odcinek główny biegu — bez rozgrzewki, schłodzenia i przerw (truchtu). */
const mainSeg = (x: SetDraft) => !x.warmup && x.label !== 'Schłodzenie' && x.label !== 'Przerwa' && x.label !== 'Rozgrzewka';
/** Bieg: liczba odcinków głównych, ich km (z dystansu) i czas. */
function runSummary(d: SetDraft[]) {
  const main = d.filter((x) => mainSeg(x) && (x.reps.trim() || (x.dist ?? '').trim()));
  return { n: main.length, km: main.reduce((a, x) => a + (parseKm(x.dist) ?? 0), 0), min: main.reduce((a, x) => a + (segMin(x) ?? 0), 0) };
}
/** Czas wszystkich odcinków (z rozgrzewką i przerwami) — domyślny czas trwania biegu. */
const runMinutes = (d: SetDraft[]) => d.reduce((a, x) => a + (segMin(x) ?? 0), 0);
/** Podsumowanie ćwiczenia z serii: liczba serii roboczych, powtórzenia i ciężar pierwszej z nich. */
function seriesSummary(d: SetDraft[], repsText: string, cardio?: boolean) {
  if (cardio) {
    const main = d.filter((x) => mainSeg(x) && (x.reps.trim() || (x.dist ?? '').trim()));
    return { sets: String(main.length), reps: main[0]?.reps ?? '', load: '' };
  }
  const work = d.filter((x) => !x.warmup && (x.load.trim() || x.reps.trim()));
  const first = work[0];
  return { sets: String(work.length), reps: repsText.includes('+') ? repsText : (first?.reps ?? ''), load: first?.load ?? '' };
}
const blankSet = (prev?: SetDraft): SetDraft => ({ key: uid(), load: prev?.load ?? '', reps: prev?.reps ?? '', rpe: '' });
/** Starszy zapis „4 serie × 5 × 100” → cztery osobne serie. */
const splitSummary = (e: SessionExercise): SetDraft[] => {
  const reps = String(e.reps ?? '').includes('+') ? String(String(e.reps).split('+').reduce((a, x) => a + (parseInt(x, 10) || 0), 0)) : (e.reps ?? '');
  return Array.from({ length: Math.min(20, Math.max(1, repsN(e.sets) ?? 1)) }, () => ({ key: uid(), load: dec(e.load), reps, rpe: dec(e.rpe) }));
};
const toRow = (e: SessionExercise): ExRow => ({ key: uid(), name: e.name, sets: e.sets ?? '', reps: e.reps ?? '', load: dec(e.load), rpe: dec(e.rpe), rest: e.rest ?? '', notes: e.notes ?? '', series: e.setsLog?.length ? fromLog(e.setsLog, e.cardio) : splitSummary(e), linked: linkedFromLabel(e.label), perSide: e.perSide, loadPer: e.loadPer, cardio: e.cardio, timed: e.timed || e.setsLog?.some((x) => x.unit === 's') || undefined });
const emptyRow = (): ExRow => ({ key: uid(), name: '', sets: '3', reps: '', load: '', rpe: '', rest: '', notes: '', series: [blankSet(), blankSet(), blankSet()] });

function Scale({ value, onChange, max, min = 0, label }: { value: string; onChange: (v: string) => void; max: number; min?: number; label: string }) {
  return (
    <div className={`scale${max - min === 10 ? ' scale-11 scale-form' : ''}`} role="radiogroup" aria-label={label}>
      {Array.from({ length: max - min + 1 }, (_, i) => String(i + min)).map((v) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? 'active' : ''} onClick={() => onChange(value === v ? '' : v)}>
          {v}
        </button>
      ))}
    </div>
  );
}

export function SessionModal({ m }: { m: Extract<ModalState, { kind: 'session' }> }) {
  const { db, apply, ask, toast } = useStore();
  const trash = useTrash();
  const { closeModal, startLive, openModal } = useNav();
  const newId = useRef(uid());
  const existing = m.session;
  const [clientId, setClientId] = useState(existing?.clientId ?? m.clientId ?? m.appt?.clientId ?? '');
  const client = clientById(db, clientId);
  const history = useMemo(() => (clientId ? sessionsOf(db, clientId).filter((x) => x.id !== existing?.id) : []), [db, clientId, existing?.id]);
  const plan = currentPlan(plansOf(db, clientId));
  const extra = extraPlanOf(db, clientId);
  // Jednostki z planu i dodatkowe treningi (z informacją, z której listy pochodzą).
  const seq = [...(plan ? planSequence(plan).map((x) => ({ ...x, planId: plan.id })) : []), ...(extra ? planSequence(extra).map((x) => ({ ...x, planId: extra.id })) : [])];

  const [date, setDate] = useState(existing?.date ?? m.appt?.date ?? m.date ?? todayISO());
  const [workoutName, setWorkoutName] = useState(existing?.workoutName ?? '');
  const [planRef, setPlanRef] = useState<{ planId?: string; workoutId?: string }>({ planId: existing?.planId, workoutId: existing?.workoutId });
  const [rows, setRows] = useState<ExRow[]>(() => (existing ? existing.exercises.map(toRow) : []));
  const [paste, setPaste] = useState<string | null>(m.paste ? '' : null);
  /** Po wczytaniu notatki: linie nierozpoznane, ostrzeżenia i podpięta jednostka planu — zostają w oknie, aż trener je zamknie. */
  const [noteInfo, setNoteInfo] = useState<{ skipped: string[]; warnings: string[]; plan?: string } | null>(null);
  /** Wczytuje ćwiczenia (seria po serii) z tekstu notatki trenera. */
  const loadNote = async () => {
    const r = parseWorkoutNote(paste ?? '');
    if (r.exercises.length === 0) {
      setNoteInfo({ skipped: r.skipped, warnings: [] });
      return toast('Nie rozpoznano ćwiczeń. Format: nazwa ćwiczenia, pod nią serie, np. „4x100” albo „8x70kg RPE 8”.');
    }
    const keep = rows.filter((x) => x.name.trim());
    if (keep.length && !(await ask(`Zastąpić wpisane ćwiczenia (${keep.length}) tymi z notatki?`, { confirm: 'Zastąp', danger: false }))) return;
    setRows(r.exercises.map(toRow));
    // nazwa treningu albo ćwiczenia z notatki pasują do jednostki planu — podpinamy ją (zaliczy się w planie)
    const hit = matchNoteWorkout(r, seq.map((x) => x.workout));
    // ta sama nazwa w kilku tygodniach — bierzemy najbliższą od następnej jednostki planu
    const hitName = hit ? seq.find((x) => x.workout.id === hit.id)?.workout.name : undefined;
    const same = seq.filter((x) => x.workout.name === hitName);
    const nxIdx = seq.findIndex((x) => x.workout.id === nextWorkout(plan, history)?.workout.id);
    const step = same.find((x) => seq.indexOf(x) >= nxIdx) ?? same[0];
    const skipped = hit?.line ? r.skipped.filter((x) => x !== hit.line) : r.skipped;
    setPlanRef(step ? { planId: step.planId, workoutId: step.workout.id } : {}); // bez dopasowania — trening z notatki, nie jednostka z planu
    if (r.date && !existing) setDate(r.date);
    if (step) setWorkoutName(step.workout.name);
    else if (!workoutName.trim() || keep.length) setWorkoutName(r.exercises.slice(0, 2).map((e) => e.name.replace(/\s*\(.*\)$/, '')).join(' + '));
    setPaste(null);
    setNoteInfo(skipped.length || r.warnings.length || step ? { skipped, warnings: r.warnings, plan: step ? `${step.week.name} · ${step.workout.name}` : undefined } : null);
    toast(`Wczytano ${nEx(r.exercises.length)} (${nSets(r.exercises.reduce((a, e) => a + (e.setsLog?.length ?? 0), 0))})${r.date ? `, data ${r.date.split('-').reverse().join('.')}` : ''}.${skipped.length ? ` Nie rozpoznano: ${skipped.length} ${plural(skipped.length, 'linia', 'linie', 'linii')}.` : ''}`);
  };
  const [w, setW] = useState<Record<keyof Wellness, string>>({
    sleep: s(existing?.wellness?.sleep),
    energy: s(existing?.wellness?.energy),
    muscle: s(existing?.wellness?.muscle),
    stress: s(existing?.wellness?.stress),
    mood: s(existing?.wellness?.mood),
  });
  const [sleepH, setSleepH] = useState(s(existing?.sleepH));
  const [rhr, setRhr] = useState(s(existing?.rhr));
  const [duration, setDurationRaw] = useState(s(existing?.duration ?? m.appt?.duration ?? (existing ? undefined : 60)));
  // bieg: czas trwania = suma odcinków, dopóki trener sam go nie wpisze
  const [durTouched, setDurTouched] = useState(!!existing?.duration);
  const setDuration = (v: string) => {
    setDurTouched(true);
    setDurationRaw(v);
  };
  const [srpe, setSrpe] = useState(s(existing?.srpe));
  const [pain, setPain] = useState(s(existing?.pain));
  const [painMap, setPainMap] = useState<PainSpot[]>(() => existing?.painMap ?? []);
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [charge, setCharge] = useState<Billing | ''>(existing?.charge ?? '');
  const [locationId, setLocationId] = useState(existing?.locationId ?? m.appt?.locationId ?? clientById(db, existing?.clientId ?? m.clientId ?? m.appt?.clientId)?.locationId ?? '');
  const [amount, setAmount] = useState('');
  // poprawka treningu bez płatności: domyślnie „do zapłaty” (zwykle dopisujemy zaległą)
  const [paidNow, setPaidNow] = useState(!existing);
  // trener zapisuje zwykle trening, który prowadził; stary zapis — jak w historii
  const [solo, setSolo] = useState(existing ? isSolo(db, existing) : false);
  // trening w parze: osoby z tej samej wizyty (bez zapisanego treningu) albo dopisane ręcznie
  const apptPartners = m.appt ? groupOf(db.appointments, m.appt).filter((a) => a.id !== m.appt!.id && !a.sessionId && a.status !== 'cancel' && a.status !== 'noshow') : [];
  const [withIds, setWithIds] = useState<string[]>(() => existing?.withIds ?? apptPartners.map((a) => a.clientId));
  const [copyToPartners, setCopyToPartners] = useState(!existing);
  const [addingWith, setAddingWith] = useState(false);
  // ćwiczenia z rozwiniętym wyborem typu (cardio / na czas / na stronę)
  const [optsOpen, setOptsOpen] = useState<Set<string>>(new Set());

  const effCharge: Billing = charge || (client ? defaultCharge(client, history) : 'brak');

  /** Wczytuje jednostkę z planu: ćwiczenia z podsumowaniem serii i podpowiedzią ciężaru z historii. */
  const loadWorkout = (workoutId: string) => {
    const step = seq.find((x) => x.workout.id === workoutId);
    if (!step) return;
    setPlanRef({ planId: step.planId, workoutId });
    setWorkoutName(step.workout.name);
    setRows(
      step.workout.exercises.map((e) => {
        const sum = exerciseSummary(e.groups);
        const top = e.groups.find((g) => g.type !== 'Rozgrzewka');
        const sug = top ? resolveLoad(top.load, bestE1(history, e.name), top.reps, top.rpe, null) : { load: null, why: '' };
        return {
          key: uid(),
          name: e.name,
          sets: sum.sets,
          reps: sum.reps,
          load: dec(sum.load) || (sug.load != null ? fnum(sug.load, 2) : ''),
          rpe: dec(sum.rpe),
          rest: e.rest ?? '',
          notes: e.notes ?? '',
          hint: sug.why || undefined,
          linked: e.linked,
          perSide: e.perSide ?? (perSideByName(e.name) || undefined),
          loadPer: e.loadPer,
          cardio: e.cardio ?? (cardioByName(e.name) || undefined),
          timed: isTimed(e) || undefined,
          // każda seria z planu osobno — ciężary jak w treningu na żywo (%, ±% od poprzedniej, z RPE), cel RPE w podpowiedzi
          series: buildRunExercise(e, history, undefined, client?.tests ?? []).sets.map((x) => ({
            key: uid(),
            load: dec(x.load),
            reps: x.reps,
            rpe: '',
            tRpe: x.tRpe || undefined,
            warmup: x.warmup || undefined,
            label: x.label && x.label !== 'Robocze' ? x.label : undefined,
            dist: x.dist || undefined,
            tPace: x.pace || undefined,
            planned: true,
          })),
        };
      }),
    );
  };

  // Nowy trening: od razu podpowiedz następną jednostkę z planu.
  const [autoLoaded, setAutoLoaded] = useState(!!existing || !!m.paste); // przy wklejaniu z notatki nie wczytujemy jednostki z planu
  if (!autoLoaded && client) {
    setAutoLoaded(true);
    // trening zadany na ten dzień (poza planem) ma pierwszeństwo przed następnym z planu
    const due = extra?.weeks.flatMap((w) => w.workouts).find((k) => k.date === date && k.exercises.some((e) => e.name) && extraState(k, extra.id, history, date).state !== 'done');
    const nx = nextWorkout(plan, history);
    if (due) loadWorkout(due.id);
    else if (nx) loadWorkout(nx.workout.id);
    const rate = withIds.length && client.pairRate ? client.pairRate : client.singleRate;
    if (rate) setAmount(String(rate));
  }

  const setRow = (i: number, patch: Partial<ExRow>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  /** Wybór jednostki z listy: wpisane serie (nie z planu) — najpierw pytamy. */
  const pickWorkout = async (workoutId: string) => {
    const step = seq.find((x) => x.workout.id === workoutId);
    const typed = rows.some((r) => r.name.trim() && (r.series ?? []).some((x) => !x.planned && (x.reps.trim() || x.load.trim() || (x.dist ?? '').trim() || (x.hr ?? '').trim())));
    if (step && typed && !(await ask(`Zastąpić wpisane ćwiczenia i serie ćwiczeniami z jednostki ${step.workout.name}?`, { confirm: 'Zastąp', danger: false }))) return;
    loadWorkout(workoutId);
  };
  const setSeries = (i: number, f: (d: SetDraft[]) => SetDraft[]) => setRows((r) => r.map((x, j) => (j === i ? { ...x, series: f(x.series ?? []) } : x)));
  /** Rozpisuje podsumowanie („4 × 5 × 100”) na osobne serie do edycji. */
  const splitRow = (i: number) => {
    const r = rows[i];
    const n = Math.min(20, Math.max(1, repsN(r.sets) ?? 1));
    setRow(i, { series: Array.from({ length: n }, () => ({ key: uid(), load: r.load, reps: r.reps.includes('+') ? String(r.reps.split('+').reduce((a, x) => a + (parseInt(x, 10) || 0), 0)) : r.reps, rpe: r.rpe })) });
  };
  const moveUp = (i: number) => i > 0 && setRows((r) => moveInBlocks(r, i, -1));

  const named = rows.filter((r) => r.name.trim());
  const runMin = named.length && named.every((r) => r.cardio) ? named.reduce((a, r) => a + runMinutes(r.series ?? []), 0) : 0;
  const durAuto = !durTouched && runMin >= 1 ? String(Math.round(runMin)) : null;
  const durEff = durAuto ?? duration;
  const au = num(srpe) != null && num(durEff) != null ? num(srpe)! * num(durEff)! : null;

  const save = async () => {
    if (!client) return toast('Wybierz podopiecznego.');
    if (!date) return toast('Podaj datę treningu.');
    if (durEff.trim() && numIn(durEff, 1, 600) == null) return toast('Czas trwania: od 1 do 600 minut.');
    const problem = chargeProblem(db, effCharge, locationId);
    if (num(srpe) == null && rows.some((r) => r.name.trim()) && !(await ask('Brak sRPE: trening nie wliczy się do obciążenia (ACWR). Zapisać mimo to?', { confirm: 'Zapisz bez sRPE', danger: false })))
      return;
    if (problem) return toast(problem);
    let wellness: Wellness = {};
    for (const [k] of WELLNESS_ITEMS) {
      const v = num(w[k]);
      if (v != null) wellness[k] = v;
    }
    // jedna ankieta: puste pola — z porannej ankiety podopiecznego z tego dnia
    const ci = client.checkins.find((c) => c.date === date);
    if (!Object.keys(wellness).length && ci) wellness = Object.fromEntries(WELLNESS_ITEMS.filter(([k]) => ci[k] != null).map(([k]) => [k, ci[k]])) as Wellness;
    const session: TrainingSession = {
      // pola spoza formularza (komentarz trenera, obejrzane nagrania, przerwany z bólu, powiązana płatność…) zostają
      ...(existing ?? {}),
      id: existing?.id ?? newId.current,
      clientId: client.id,
      date,
      workoutName: workoutName.trim() || undefined,
      charge: effCharge,
      duration: numIn(durEff, 1, 600) ?? undefined,
      srpe: num(srpe) ?? undefined,
      pain: num(pain) ?? (cleanPainMap(painMap).length ? Math.max(...cleanPainMap(painMap).map((x) => x.level)) : undefined),
      painMap: cleanPainMap(painMap).length ? cleanPainMap(painMap) : undefined,
      notes: notes.trim() || undefined,
      wellness: Object.keys(wellness).length ? wellness : undefined,
      sleepH: num(sleepH) ?? undefined,
      rhr: num(rhr) ?? undefined,
      locationId: locationId || undefined,
      planId: planRef.planId,
      workoutId: planRef.workoutId,
      solo,
      withIds: !solo && withIds.length ? withIds : undefined,
      exercises: withBlockLabels(rows).map((r) => ({
        name: r.name.trim(),
        label: r.label,
        ...(r.series ? { ...seriesSummary(r.series, r.reps, r.cardio), rpe: '' } : { sets: r.sets, reps: r.reps, load: r.load, rpe: r.rpe }),
        rest: r.rest || undefined,
        notes: r.notes || undefined,
        setsLog: r.series ? toLog(r.series, r.cardio, r.timed) : undefined,
        timed: r.timed || undefined,
        perSide: r.perSide || undefined,
        loadPer: r.cardio ? undefined : loadPerOf(r),
        cardio: r.cardio || undefined,
      })),
    };
    const { changes, message } = saveSession(db, { session, isNew: !existing, appointmentId: solo ? undefined : m.appt?.id, amount: num(amount) ?? undefined, paidNow });
    // poprawka daty treningu z wizyty — wizyta przechodzi razem z nim
    const linkedA = existing && existing.date !== session.date ? db.appointments.find((a) => a.sessionId === existing.id) : undefined;
    if (linkedA) changes.push(put('appointments', { ...linkedA, date: session.date }));
    // ten sam trening dla partnerów z pary: ich rozliczenie domyślne, ich wizyta z tego terminu
    const copies = !existing && !solo && copyToPartners
      ? withIds.flatMap((pid) => {
          const pc = clientById(db, pid);
          if (!pc) return [];
          const pAppt = apptPartners.find((a) => a.clientId === pid);
          const ps: TrainingSession = { ...session, id: uid(), clientId: pid, charge: defaultCharge(pc, sessionsOf(db, pid)), withIds: [client.id, ...withIds.filter((x) => x !== pid)], paymentId: undefined, wellness: undefined, sleepH: undefined, rhr: undefined, planId: undefined, workoutId: undefined, locationId: locationId || pc.locationId };
          const rate = pc.pairRate ?? pc.singleRate;
          return saveSession(db, { session: ps, isNew: true, appointmentId: pAppt?.id, matchAppointment: !!pAppt, amount: rate, paidNow: false }).changes;
        })
      : [];
    if (!(await apply([...changes, ...copies], copies.length ? `${message} Zapisano też dla: ${withIds.map((id) => clientById(db, id)?.name.split(' ')[0]).join(', ')}.` : message))) return; // formularz zostaje otwarty — można ponowić
    closeModal();
  };

  const remove = async () => {
    if (!existing) return;
    const vids = sessionVideos(existing);
    const linkedAppt = db.appointments.find((a) => a.sessionId === existing.id);
    const linked = !!linkedAppt;
    if (!(await ask(`Usunąć ten trening? Trafi do Kosza na 30 dni.${linked ? ' Powiązana wizyta wróci do „zaplanowanej”.' : ''}${vids.length ? ` Nagrania (${vids.length}) znikną razem z nim, gdy opuści Kosz.` : ''}`, { confirm: 'Usuń trening', danger: true }))) return;
    const sp = sessionPayment(db, existing);
    const removePayment =
      !!sp &&
      (await ask(
        `Za ten trening jest płatność ${pln(sp.payment.amount)} (${sp.payment.status === 'paid' ? 'opłacona' : 'do zapłaty'}). Usunąć ją też?`,
        { confirm: 'Usuń płatność' },
      ));
    // przez Kosz: komunikat z „Cofnij”, potem 30 dni w Ustawieniach; nagrania zostają, dopóki trening da się przywrócić
    const who = clientById(db, existing.clientId)?.name ?? '';
    const ok = await trash(
      { kind: 'session', title: existing.workoutName || 'Trening', sub: [who, fmtDay(existing.date)].filter(Boolean).join(', '), apptId: linkedAppt?.id ?? null },
      deleteSession(db, existing.id, removePayment),
      removePayment ? 'Trening i płatność przeniesione do Kosza.' : 'Trening przeniesiony do Kosza.',
      removePayment && sp ? [{ clientId: sp.client.id, payment: sp.payment }] : undefined,
    );
    if (!ok) return;
    closeModal();
  };

  // Escape / kliknięcie obok nie wyrzuca wpisanego treningu bez pytania (Escape zamyka też podpowiedzi nazw ćwiczeń)
  const snap = JSON.stringify({ date, workoutName, rows, w, sleepH, rhr, duration, srpe, pain, painMap, notes, withIds });
  const firstSnap = useRef<string | null>(null);
  useEffect(() => {
    firstSnap.current ??= snap;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const closeGuarded = async () => {
    if (snap === firstSnap.current || (await ask(existing ? 'Zamknąć bez zapisywania zmian?' : 'Zamknąć bez zapisywania treningu? Wpisane serie przepadną.', { confirm: 'Zamknij bez zapisu' }))) closeModal();
  };

  return (
    <Modal
      wide
      title={existing ? 'Trening' : 'Wpisz wykonany trening'}
      onClose={() => void closeGuarded()}
      onSubmit={save}
      extraActions={
        existing && (
          <>
            <button type="button" className="btn btn-ghost btn-danger-text" onClick={remove}>
              Usuń trening
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => startLive(existing.clientId, undefined, existing.id)}>
              Popraw seria po serii
            </button>
            {existing.exercises.length > 0 && (
              <button type="button" className="btn btn-secondary" onClick={() => openModal({ kind: 'assign', clientId: existing.clientId, sessionId: existing.id })}>
                <Icon name="repeat" size={16} /> Powtórz / kopiuj
              </button>
            )}
          </>
        )
      }
    >
      <div className="form-grid form-grid-3">
        <Field label="Podopieczny">
          {existing || m.appt ? <input className="input" value={client?.name ?? ''} disabled /> : <ClientSelect value={clientId} onChange={(id) => { setClientId(id); setAutoLoaded(false); setRows([]); setLocationId(clientById(db, id)?.locationId ?? ''); }} />}
        </Field>
        <Field label="Data">
          <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>
        <Field label="Jednostka z planu">
          <select className="input" value={planRef.workoutId ?? ''} onChange={(e) => (e.target.value ? void pickWorkout(e.target.value) : setPlanRef({}))} disabled={!seq.length}>
            <option value="">{seq.length ? '— bez planu —' : 'brak planu'}</option>
            {seq.map((x) => (
              <option key={x.workout.id} value={x.workout.id}>
                {x.week.name} · {x.workout.name}
              </option>
            ))}
          </select>
        </Field>
        {!solo && (
          <div className="field field-wide">
            <span>W parze / grupie z</span>
            <div className="pair-chips">
              {withIds.map((id) => (
                <span key={id} className="pair-chip">
                  <Icon name="users" size={14} /> {clientById(db, id)?.name ?? '—'}
                  <button type="button" className="icon-btn icon-btn-sm" aria-label={`Usuń ${clientById(db, id)?.name ?? ''}`} onClick={() => setWithIds(withIds.filter((x) => x !== id))}>
                    ×
                  </button>
                </span>
              ))}
              {addingWith ? (
                <ClientSelect
                  value=""
                  required={false}
                  onChange={(id) => {
                    if (id && id !== clientId && !withIds.includes(id)) setWithIds([...withIds, id]);
                    setAddingWith(false);
                  }}
                />
              ) : (
                withIds.length < 3 && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAddingWith(true)} disabled={!clientId}>
                    + {withIds.length ? 'kolejna osoba' : 'trening w parze'}
                  </button>
                )
              )}
            </div>
            {!existing && withIds.length > 0 && (
              <label className="check">
                <input type="checkbox" checked={copyToPartners} onChange={(e) => setCopyToPartners(e.target.checked)} /> Zapisz ten sam trening też dla: {withIds.map((id) => clientById(db, id)?.name.split(' ')[0]).join(', ')} (ich rozliczenie, popraw potem ciężary)
              </label>
            )}
          </div>
        )}
        <Field label="Z kim">
          <Seg
            options={['Z trenerem', 'Samodzielnie'] as const}
            value={solo ? 'Samodzielnie' : 'Z trenerem'}
            onChange={(v) => {
              setSolo(v === 'Samodzielnie');
              // samodzielny — bez rozliczenia (pakiet / sesja) i bez łączenia z wizytą; zmienisz niżej, jeśli trzeba
              if (!existing) setCharge(v === 'Samodzielnie' ? 'brak' : '');
              // samodzielnie — nie w miejscu trenera (domyślna sala klienta nie przechodzi); z trenerem — z wizyty / domyślne
              setLocationId(v === 'Samodzielnie' ? '' : existing?.locationId ?? m.appt?.locationId ?? client?.locationId ?? '');
            }}
            label="Z kim był trening"
          />
        </Field>
        <Field label="Nazwa treningu" wide>
          <input className="input" value={workoutName} onChange={(e) => setWorkoutName(e.target.value)} placeholder="np. A – dół ciała" />
        </Field>
        {/* sRPE i czas wysoko — zapis bez przewijania całego formularza (na telefonie ~4000 px) */}
        <Field label="Czas trwania (min)" hint={durAuto ? 'suma odcinków; wpisz, jeśli inny' : undefined}>
          <input className="input" inputMode="numeric" value={durEff} onChange={(e) => setDuration(e.target.value)} />
        </Field>
        <div className="field field-wide-2 sm-srpe">
          <span>sRPE: ciężkość treningu (0–10){au != null && <strong className="text-accent"> · {fnum(au, 0)} AU</strong>}</span>
          <Scale label="sRPE" value={srpe} onChange={setSrpe} max={10} />
        </div>
      </div>


      <div className="between form-section">
        <h4>Ćwiczenia</h4>
        {paste === null && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPaste('')}>
            <Icon name="clipboard" size={16} /> Wklej z notatki
          </button>
        )}
      </div>
      {/* funkcje: bieg — import z zegarka (GPX/TCX/FIT): wstawia odcinki cardio (czas, km, tętno) */}
      <ImportActivity small target={(name, n) => importTargetText(rows, name, n)} onImport={(ex, act) => { setRows((rs) => fillCardioRows(rs, toRow(ex))); if (!workoutName.trim()) setWorkoutName(ex.name); setDuration(String(Math.round(act.elapsedMin || act.movingMin))); if (!existing && act.date) setDate(act.date); }} />
      {paste !== null && (
        <div className="paste-box">
          <textarea
            className="input"
            rows={8}
            autoFocus
            value={paste}
            onChange={(e) => setPaste(e.target.value)}
            placeholder={'Wklej trening z notatek, np.\n\n13.10.2026\nFront Squat\n4x100\n4x105\n8x90\n\nWiosłowanie sztangą\n8x70kg RPE 8'}
            aria-label="Tekst treningu z notatki"
          />
          <div className="actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPaste(null)}>
              Anuluj
            </button>
            <button type="button" className="btn btn-primary btn-sm" disabled={!paste.trim()} onClick={() => void loadNote()}>
              Wczytaj ćwiczenia
            </button>
          </div>
        </div>
      )}
      {noteInfo && (
        <div className={`sm-note-info ${noteInfo.skipped.length || noteInfo.warnings.length ? 'warn' : ''}`} role="status">
          <div className="sm-note-body">
            {noteInfo.plan && (
              <p className="small">
                <Icon name="check" size={14} /> Pasuje do jednostki z planu: <strong>{noteInfo.plan}</strong>. Podpięta, zmienisz wyżej.
              </p>
            )}
            {noteInfo.skipped.length > 0 && (
              <>
                <p className="small"><strong>Nie rozpoznano ({noteInfo.skipped.length}):</strong></p>
                <ul className="sm-note-list">
                  {noteInfo.skipped.map((x, k) => <li key={k}>{x}</li>)}
                </ul>
              </>
            )}
            {noteInfo.warnings.length > 0 && (
              <>
                <p className="small"><strong>Sprawdź:</strong></p>
                <ul className="sm-note-list">
                  {noteInfo.warnings.map((x, k) => <li key={k}>{x}</li>)}
                </ul>
              </>
            )}
          </div>
          <IconBtn icon="x" label="Zamknij informację o notatce" onClick={() => setNoteInfo(null)} />
        </div>
      )}
      {rows.some((r) => r.series && !r.cardio) && <p className="muted small sm-warm-hint">Dotknij numeru serii, by oznaczyć rozgrzewkę (R).</p>}
      <div className="ex-table">
        <div className="ex-head">
          <span>Ćwiczenie</span>
          <span>Serie</span>
          <span>Powt.</span>
          <span>kg</span>
          <span>RPE</span>
          <span>Przerwa</span>
          <span />
        </div>
        {rows.map((r, i) => (
          <div key={r.key} className="ex-row">
            <input className="input" list="lib-exercises" value={r.name} onChange={(e) => setRow(i, { name: e.target.value })} placeholder="Ćwiczenie" aria-label="Ćwiczenie" />
            {(() => {
              // Przy seriach rozpisanych podsumowanie liczy się samo — edytujesz serie poniżej.
              const sum = r.series ? seriesSummary(r.series, r.reps, r.cardio) : null;
              if (sum && r.cardio) {
                // bieg: „6 odcinków · 4,8 km · 22:30” — tylko odcinki główne (bez rozgrzewki, schłodzenia, przerw), km z dystansu
                const rs = runSummary(r.series!);
                const txt = [`${rs.n} ${plural(rs.n, 'odcinek', 'odcinki', 'odcinków')}`, rs.km > 0 && `${fnum(rs.km, 2)} km`, rs.min > 0 && fmtClock(rs.min)].filter(Boolean).join(' · ');
                return (
                  <>
                    <span className="ex-derived ex-derived-run" title="Odcinki główne (bez rozgrzewki, schłodzenia i przerw)">{txt}</span>
                    <span className="ex-derived sm-gap" aria-hidden="true" />
                    <span className="ex-derived sm-gap" aria-hidden="true" />
                    <span className="ex-derived" aria-hidden="true" />
                  </>
                );
              }
              return (
                sum ? (
                  // podsumowanie z serii poniżej — tekst z jednostkami zamiast pól tylko do odczytu (4 elementy: układ siatki bez zmian)
                  <>
                    <span className="ex-derived" title="Serie robocze (liczone z serii poniżej)">{sum.sets} {plural(Number(sum.sets) || 0, 'seria', 'serie', 'serii')}</span>
                    <span className="ex-derived" title="Powtórzenia pierwszej serii roboczej">{sum.reps ? (r.timed || r.cardio || /[a-ząćęłńóśźż:]/i.test(sum.reps) ? sum.reps : `${sum.reps} powt.`) : '—'}</span>
                    <span className="ex-derived" title="Ciężar pierwszej serii roboczej">{sum.load ? `${dec(sum.load)} kg` : '—'}</span>
                    <span className="ex-derived" aria-hidden="true" />
                  </>
                ) : (
                <>
                  <input className="input" value={r.sets} onChange={(e) => setRow(i, { sets: e.target.value })} aria-label="Serie" placeholder="serie" />
                  <input className="input" value={r.reps} onChange={(e) => setRow(i, { reps: e.target.value })} aria-label="Powtórzenia" placeholder="powt." />
                  <input className="input" inputMode="decimal" value={r.load} onChange={(e) => setRow(i, { load: e.target.value })} aria-label="Ciężar" placeholder="kg" />
                  <input className="input" inputMode="decimal" value={r.rpe} onChange={(e) => setRow(i, { rpe: e.target.value })} aria-label="RPE" placeholder="RPE" />
                </>
                )
              );
            })()}
            <input className="input" value={r.rest} onChange={(e) => setRow(i, { rest: e.target.value })} aria-label="Przerwa" placeholder="przerwa" />
            <span className="ex-actions">
              <IconBtn icon="up" label="Przesuń w górę" onClick={() => moveUp(i)} />
              <IconBtn icon="trash" label="Usuń ćwiczenie" danger onClick={() => setRows(removeFromBlocks(rows, i))} />
            </span>
            <input className="input ex-notes" value={r.notes} onChange={(e) => setRow(i, { notes: e.target.value })} placeholder="Uwagi (np. tempo 3-1-X-0)" aria-label="Uwagi" />
            {r.hint && !r.series && <span className="ex-hint">Podpowiedź: {r.hint}</span>}
            {!optsOpen.has(r.key) && (
              <button type="button" className="link small ex-opts-btn" onClick={() => setOptsOpen((o) => new Set([...o, r.key]))}>
                <Icon name="settings" size={14} /> Typ ćwiczenia
              </button>
            )}
            {!r.cardio && (optsOpen.has(r.key) || r.timed) && (
              <button type="button" className={`side-toggle ${r.timed ? 'on' : ''}`} aria-pressed={!!r.timed} onClick={() => setRow(i, { timed: !r.timed || undefined })}>
                <Icon name="timer" size={14} /> {r.timed ? 'Na czas: sekundy zamiast powtórzeń' : 'Na czas?'}
              </button>
            )}
            {!r.cardio && (optsOpen.has(r.key) || r.perSide) && (
              <button type="button" className={`side-toggle ${r.perSide ? 'on' : ''}`} aria-pressed={!!r.perSide} onClick={() => setRow(i, { perSide: !r.perSide || undefined })}>
                ↔ {r.perSide ? 'Na każdą stronę' : 'Na stronę?'}
              </button>
            )}
            {!r.cardio && !r.timed && (optsOpen.has(r.key) || !!loadPerOf(r)) && <LoadPerToggle value={loadPerOf(r)} onChange={(v) => setRow(i, { loadPer: v })} />}
            {(optsOpen.has(r.key) || r.cardio) && <button
              type="button"
              className={`side-toggle ${r.cardio ? 'on' : ''}`}
              aria-pressed={!!r.cardio}
              onClick={async () => {
                // serie siłowe i odcinki cardio mają inne pola — przy zmianie zaczynamy od pustej serii
                const filled = (r.series ?? []).some((x) => x.reps.trim() || x.load.trim() || (x.dist ?? '').trim());
                if (filled && !(await ask(`Zmienić „${r.name || 'ćwiczenie'}” na ${r.cardio ? 'siłowe' : 'cardio / bieg'}? Wpisane serie zostaną wyczyszczone.`, { confirm: 'Zmień' }))) return;
                setRow(i, { cardio: !r.cardio || undefined, perSide: undefined, series: [{ key: uid(), load: '', reps: '', rpe: '' }] });
              }}
            >
              <Icon name="heart" size={14} /> {r.cardio ? 'Cardio / bieg: czas, km, tętno' : 'Cardio / bieg?'}
            </button>}
            {r.series ? (
              <div className="set-edit">
                <div className={`set-edit-head ${r.cardio ? 'cardio' : ''}`}>
                  <span>#</span>
                  <span>{r.cardio || r.timed ? 'czas' : 'powt.'}</span>
                  <span>{r.cardio ? 'km' : 'kg'}</span>
                  {r.cardio && <span>tętno</span>}
                  <span>RPE</span>
                  <span />
                  <span />
                </div>
                {r.series.map((x, k) => {
                  const upd = (patch: Partial<SetDraft>) => setSeries(i, (d) => d.map((y, m) => (m === k ? { ...y, ...patch, planned: undefined } : y)));
                  const workNo = r.series!.slice(0, k + 1).filter((y) => !y.warmup).length;
                  return (
                    r.cardio ? (
                      <div key={x.key} className="sm-seg">
                      <div className={`set-edit-row cardio ${x.warmup ? 'warm' : ''}`}>
                        <button type="button" className="set-no" aria-pressed={!!x.warmup} aria-label={x.warmup ? `Odcinek ${k + 1}: rozgrzewka` : `Odcinek ${k + 1}`} onClick={() => upd({ warmup: !x.warmup || undefined })}>
                          {x.warmup ? 'R' : x.label === 'Schłodzenie' ? 'S' : x.label === 'Przerwa' ? 'P' : r.series!.slice(0, k + 1).filter((y) => !y.warmup && y.label !== 'Schłodzenie' && y.label !== 'Przerwa').length}
                        </button>
                        <input className="input" value={x.reps} onChange={(e) => upd({ reps: e.target.value })} aria-label={`Czas, odcinek ${k + 1}`} placeholder="min / m:ss" />
                        <input className="input" inputMode="decimal" value={x.dist ?? ''} onChange={(e) => upd({ dist: e.target.value })} aria-label={`Dystans (km), odcinek ${k + 1}`} placeholder="km" />
                        <input className="input" inputMode="numeric" value={x.hr ?? ''} onChange={(e) => upd({ hr: e.target.value })} aria-label={`Tętno, odcinek ${k + 1}`} placeholder="tętno" />
                        <input className="input" inputMode="decimal" value={x.rpe} onChange={(e) => upd({ rpe: e.target.value })} aria-label={`RPE, odcinek ${k + 1}`} placeholder="RPE" />
                        <span className="muted small">{paceText(segMin(x), parseKm(x.dist))}</span>
                        <IconBtn icon="trash" label={`Usuń odcinek ${k + 1}`} danger onClick={() => setSeries(i, (d) => d.filter((_, m) => m !== k))} />
                      </div>
                      {x.tPace && <span className="sm-seg-target">cel {/^\d+:\d{2}(\s*[-–]\s*\d+:\d{2})?$/.test(x.tPace.trim()) ? `${x.tPace.trim()}/km` : x.tPace}</span>}
                      </div>
                    ) :
                    <div key={x.key} className={`set-edit-row ${x.warmup ? 'warm' : ''}`}>
                      <button type="button" className="set-no" aria-pressed={!!x.warmup} aria-label={x.warmup ? `Seria ${k + 1}: rozgrzewka` : `Seria ${k + 1}: robocza`} title={x.warmup ? 'Rozgrzewka. Kliknij, by zmienić na roboczą' : 'Seria robocza. Kliknij, by oznaczyć jako rozgrzewkę'} onClick={() => upd({ warmup: !x.warmup || undefined })}>
                        {x.warmup ? 'R' : workNo}
                      </button>
                      <input className="input" inputMode={r.timed ? 'text' : 'numeric'} value={x.reps} onChange={(e) => upd({ reps: e.target.value })} aria-label={`${r.timed ? 'Czas' : 'Powtórzenia'}, seria ${k + 1}`} placeholder={r.timed ? 's' : 'powt.'} />
                      <input className="input" inputMode="decimal" value={x.load} onChange={(e) => upd({ load: e.target.value })} aria-label={`Ciężar, seria ${k + 1}`} placeholder="kg" />
                      <input className="input" inputMode="decimal" value={x.rpe} onChange={(e) => upd({ rpe: e.target.value })} aria-label={`RPE, seria ${k + 1}`} placeholder={x.tRpe ? `cel ${x.tRpe}` : 'RPE'} />
                      {clientId ? <SetVideoButton clientId={clientId} video={x.video} title={`${r.name || 'Ćwiczenie'} · seria ${k + 1}`} onChange={(video) => upd({ video })} /> : <span />}
                      <IconBtn icon="trash" label={`Usuń serię ${k + 1}`} danger onClick={() => setSeries(i, (d) => d.filter((_, m) => m !== k))} />
                    </div>
                  );
                })}
                <div className="between">
                  <button type="button" className="link small set-add" onClick={() => setSeries(i, (d) => [...d, blankSet(d[d.length - 1])])}>
                    {r.cardio ? '+ odcinek' : '+ seria'}
                  </button>
                </div>
              </div>
            ) : (
              <button type="button" className="link small ex-split" onClick={() => splitRow(i)}>
                Rozpisz na serie (każda osobno)
              </button>
            )}
          </div>
        ))}
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRows([...rows, emptyRow()])}>
          + Ćwiczenie
        </button>
      </div>

      <details className="form-section wellness-details" open={Object.values(w).some(Boolean) || !!sleepH || !!rhr}>
        <summary>Samopoczucie przed treningiem (opcjonalnie)</summary>
        {client?.checkins.some((c) => c.date === date) && !Object.values(w).some(Boolean) && <p className="muted small">Podopieczny wypełnił ankietę tego dnia: zostawiając pola puste, zapiszesz jego odpowiedzi.</p>}
      <div className="wellness-grid">
        {WELLNESS_ITEMS.map(([k, label]) => (
          <div key={k} className="field">
            <span>{label} (1–5)</span>
            <Scale label={label} value={w[k]} onChange={(v) => setW({ ...w, [k]: v })} min={1} max={5} />
          </div>
        ))}
        <Field label="Sen (h)">
          <input className="input" inputMode="decimal" value={sleepH} onChange={(e) => setSleepH(e.target.value)} />
        </Field>
        <Field label="Tętno spocz.">
          <input className="input" inputMode="numeric" value={rhr} onChange={(e) => setRhr(e.target.value)} />
        </Field>
      </div>
      </details>

      <h4 className="form-section">Po treningu</h4>
      <div className="form-grid form-grid-3">
        <div className="field field-wide">
          <span>Ból (0–10)</span>
          <Scale label="Ból" value={pain} onChange={setPain} max={10} />
        </div>
        <details className="field field-wide pain-edit" open={painMap.length > 0}>
          <summary>
            Gdzie boli (mapa ciała){painMap.length > 0 && <span className="muted small"> · {painSummary(painMap)}</span>}
          </summary>
          <PainMap
            spots={painMap}
            onChange={(sp) => {
              setPainMap(sp);
              // ogólny ból nie niższy niż najmocniejsze zaznaczone miejsce
              const top = Math.max(0, ...sp.map((x) => x.level));
              if (top > (num(pain) ?? 0)) setPain(String(top));
            }}
          />
        </details>
        <Field label="Notatki" wide>
          <textarea className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        {existing && <RefThread clientId={existing.clientId} sessionId={existing.id} />}
      </div>

      <h4 className="form-section">Rozliczenie</h4>
      <div className="form-grid form-grid-3">
        <Field label="Rozliczenie treningu">
          <ChargeSelect value={effCharge} onChange={setCharge} />
        </Field>
        <Field label="Miejsce">
          <LocationSelect value={locationId} onChange={setLocationId} />
        </Field>
        {effCharge === 'klub' && (
          <p className="muted small self-end">
            {(() => {
              const l = db.locations.find((x) => x.id === locationId);
              return l?.kind === 'klub' ? `${l.name} wypłaci ${l.clubRate ?? 0} zł za ten trening.` : 'Wybierz klub, który rozlicza ten trening.';
            })()}
          </p>
        )}
        {effCharge === 'pakiet' && (
          <p className="muted small field-wide-2 self-end">
            {packageHint(client ? packageStatus(client, sessionsOf(db, clientId))?.left ?? null : null, existing?.charge !== 'pakiet')}
          </p>
        )}
        {effCharge === 'pojedyncza' && existing && sessionPayment(db, existing) && (
          <p className="muted small field-wide-2 self-end">
            {(() => { const sp = sessionPayment(db, existing)!; return `Płatność ${sp.payment.amount} zł, ${sp.payment.status === 'paid' ? 'opłacona' : 'do zapłaty'} (zmiana w zakładce Płatności).`; })()}
          </p>
        )}
        {effCharge === 'pojedyncza' && (!existing || !sessionPayment(db, existing)) && (
          <>
            <Field label="Kwota (zł)">
              <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
            <div className="field check-row self-end">
              <label className="check">
                <input type="checkbox" checked={paidNow} onChange={(e) => setPaidNow(e.target.checked)} /> zapłacone od razu
              </label>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
