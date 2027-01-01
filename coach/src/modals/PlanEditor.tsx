import { limitHits } from '../lib/healthLimits';
import { cardioByName, isTimed, loadPerOf, perSideByName } from '../lib/run';
import { WeekGoalField } from '../components/CycleAxis';
import { recordVersion } from '../lib/planHistory';
import { LoadPerToggle } from '../components/LoadPerToggle';
import { emptyRunExercise, parseDur, parseKm, RUN_TEMPLATES } from '../lib/running';
import { RunBuilder, RunTargetList } from '../components/RunBuilder';
import { keepClientChanges } from '../lib/planMerge';
import { checkPlan, planCheckOn, previousBlock } from '../lib/planCheck';
import { PlanCheckSheet } from '../components/PlanCheckSheet';
import { WarmupBlockEdit } from '../components/WarmupBlockEdit';
import { RuleSheet } from '../components/plan7/RuleSheet';
import { MusclePanel } from '../components/plan7/MusclePanel';
import { WorkoutTime } from '../components/plan7/WorkoutTime';
import { WhySheet } from '../components/plan7/WhySheet';
import { SimpleWordsToggle } from '../components/plan7/SimpleWordsToggle';
import { PlanKeyboard } from '../components/plan7/PlanKeyboard';
import { ruleName } from '../lib/loadRule';
import { timeFactor, visitMinutes, type TimeFix } from '../lib/planTime';
import { nextNotice, planChanges, type NoticeRow } from '../lib/planNotice';
import { uiPref } from '../lib/uiPrefs';
import { firstName } from '../lib/autoMessages';

const CARDIO_TYPES: SetType[] = ['Rozgrzewka', 'Robocze', 'Schłodzenie'];
const PL = new Intl.PluralRules('pl');
/** „1 odcinek”, „3 odcinki”, „22 odcinki”, „5 odcinków” — liczba powtórzeń części głównej (6 × 800 m = 6), nie wierszy. */
function segmentsLabel(groups: SetGroup[]): string {
  const work = groups.filter((g) => g.type !== 'Rozgrzewka' && g.type !== 'Schłodzenie' && g.type !== 'Przerwa');
  const n = (work.length ? work : groups).reduce((a, g) => a + Math.max(1, parseInt(g.sets || '1', 10) || 1), 0);
  const f = PL.select(n);
  return `${n} ${f === 'one' ? 'odcinek' : f === 'few' ? 'odcinki' : 'odcinków'}`;
}
import { useState } from 'react';
import { Field, Icon, IconBtn, Modal } from '../components/ui';
import { SET_TYPES, type Plan, type PlanExercise, type PlanWorkout, type SetGroup, type SetType } from '../domain';
import { cloneWeek, nextWeekName, PROGRESSIONS, savePlan, sessionsOf, type Progression } from '../data/ops';
import { isTemplate, pctOf } from '../lib/analytics';
import { currentMax, rounderFor, type MaxSource } from '../lib/strength';
import { planLoads } from '../lib/planLoads';
import { fnum } from '../format';
import { useStore } from '../data/store';
import { fmtDay, plural, uid } from '../format';
import { addDays, daysBetween, todayISO, weekStart } from '../lib/dates';

/** Pierwsza wolna nazwa „Trening A/B/C…” w tygodniu (po usunięciu jednostki nie powstaje druga o tej samej nazwie). */
const freeName = (taken: string[]) => {
  let i = 0;
  while (taken.includes(`Trening ${String.fromCharCode(65 + i)}`)) i++;
  return `Trening ${String.fromCharCode(65 + i)}`;
};
import { doneInPass, planCompleted, exerciseLabels, moveInBlocks, removeFromBlocks, setCountLabel, undatedWorkouts, WEEKDAYS, workoutDate } from '../lib/plan';
import { useNav, type ModalState } from '../nav';
import { hasShort, shortMinutes, starred } from '../lib/shortWorkout';
import '../styles/budowa7-a.css';

/**
 * Wpis w serii uzupełnia kolejne puste serie tego samego typu („3 × 10” wpisuje się raz):
 * kopiowane jest tylko tam, gdzie pole było puste albo równe poprzedniej wartości.
 */
function fillDown(groups: SetGroup[], gi: number, key: 'reps' | 'load', value: string) {
  const before = groups[gi][key];
  groups[gi][key] = value;
  for (let j = gi + 1; j < groups.length; j++) {
    const g = groups[j];
    if (g.type !== groups[gi].type) break;
    if (g[key] === '' || g[key] === before) g[key] = value;
    else break;
  }
}

const newRow = (type: SetType = 'Robocze', from?: SetGroup): SetGroup => ({ type, sets: '1', reps: from?.reps ?? '', load: from?.load ?? '', rpe: from?.rpe ?? '' });
const newExercise = (): PlanExercise => ({ id: uid(), name: '', rest: '2:00', notes: '', groups: [newRow(), newRow(), newRow()] });

export function PlanEditor({ m }: { m: Extract<ModalState, { kind: 'plan' }> }) {
  const { db, latestDb, apply, ask, toast } = useStore();
  const { closeModal } = useNav();
  const client = db.clients.find((c) => c.id === m.plan.clientId);
  const tpl = isTemplate(m.plan);
  // „75%” → kg dla tego podopiecznego (z testu 1RM albo e1RM z treningów)
  const clientSessions = client ? sessionsOf(db, client.id) : [];
  const maxCache = new Map<string, MaxSource | null>();
  const maxOf = (name: string) => {
    if (!client || !name.trim()) return null;
    if (!maxCache.has(name)) maxCache.set(name, currentMax(clientSessions, client.tests, name.trim()));
    return maxCache.get(name)!;
  };
  /** Ciężary serii po kolei (kg z %, z „-10%” od poprzedniej, z RPE przy pustym polu) — do podpowiedzi „≈ X kg”. */
  const resolved = (e: PlanExercise, mx: MaxSource | null) => planLoads(e.groups, mx?.value ?? null, rounderFor(e.name, loadPerOf(e)), mx?.label);

  // Edytujemy kopię (draft) i zapisujemy całość na końcu.
  const [p, setP] = useState<Plan>(() => structuredClone(m.plan));
  // Rozwinięty tylko pierwszy tydzień — reszta na kliknięcie (długie plany).
  const [open, setOpen] = useState<Set<string>>(() => {
    const focus = m.focusWorkoutId && m.plan.weeks.find((w) => w.workouts.some((k) => k.id === m.focusWorkoutId));
    // bez wskazanego treningu: bieżący tydzień planu (liczony od daty startu), a nie zawsze pierwszy
    const idx = m.plan.startDate && !m.isNew ? Math.min(m.plan.weeks.length - 1, Math.max(0, Math.floor(daysBetween(weekStart(m.plan.startDate), todayISO()) / 7))) : 0;
    return new Set((focus ? [focus] : m.plan.weeks.slice(idx, idx + 1)).map((w) => w.id));
  });
  // poza planem: przy edycji jednego treningu pokazujemy tylko jego (reszta listy na żądanie)
  const [showAll, setShowAll] = useState(false);
  // ćwiczenia z rozwiniętym wyborem typu (cardio / na czas / na stronę)
  const [optsOpen, setOptsOpen] = useState<Set<string>>(new Set());
  const only = !!p.extra && !!m.focusWorkoutId && !showAll && p.weeks.some((w) => w.workouts.some((k) => k.id === m.focusWorkoutId));
  const extraCount = p.extra ? p.weeks.reduce((a, w) => a + w.workouts.length, 0) : 0;
  const isOpen = (id: string) => !!p.extra || open.has(id);
  const toggle = (id: string) => setOpen((o) => (o.has(id) ? new Set([...o].filter((x) => x !== id)) : new Set([...o, id])));

  const upd = (fn: (draft: Plan) => void) =>
    setP((cur) => {
      const next = structuredClone(cur);
      fn(next);
      return next;
    });

  const findWorkout = (d: Plan, wi: number, ki: number): PlanWorkout => d.weeks[wi].workouts[ki];
  // arkusz „Sprawdź przed wysłaniem”: oczyszczony plan gotowy do zapisu (albo podgląd bez zapisu)
  const [checking, setChecking] = useState<Plan | null>(null);
  const [peek, setPeek] = useState(false);
  // „Dlaczego ta zmiana?”: plan gotowy do zapisu i lista zmian, które zobaczy podopieczny
  const [asking, setAsking] = useState<{ plan: Plan; rows: NoticeRow[] } | null>(null);
  // „Kiedy dokładać”: ćwiczenie z otwartym wyborem zasady
  const [ruleFor, setRuleFor] = useState<{ wi: number; ki: number; id: string } | null>(null);
  // jednostki w widoku „z klawiatury”
  const [keys, setKeys] = useState<Set<string>>(new Set());
  const ruleEx = ruleFor && p.weeks[ruleFor.wi]?.workouts[ruleFor.ki]?.exercises.find((e) => e.id === ruleFor.id);
  const clientPlans = client ? db.plans.filter((x) => x.clientId === client.id) : [];
  const fixTime = (wi: number, ki: number, f: TimeFix) => {
    const before = p.weeks[wi].workouts[ki].exercises;
    const wid = p.weeks[wi].workouts[ki].id;
    upd((d) => {
      const k = findWorkout(d, wi, ki);
      if (f.kind === 'rest') for (const e of k.exercises) if (e.id === f.exId) e.rest = f.rest;
      if (f.kind === 'drop') k.exercises = removeFromBlocks(k.exercises, k.exercises.findIndex((e) => e.id === f.exId));
    });
    // „Cofnij” po id: w międzyczasie mógł się zmienić układ tygodni
    toast(f.kind === 'rest' ? 'Przerwa skrócona.' : 'Ćwiczenie zdjęte z tego treningu.', {
      label: 'Cofnij',
      run: () =>
        upd((d) => {
          for (const k of d.weeks.flatMap((w) => w.workouts)) {
            if (k.id !== wid) continue;
            const old = before.find((e) => e.id === f.exId);
            const cur = k.exercises.find((e) => e.id === f.exId);
            if (!old) continue;
            if (f.kind === 'rest') {
              if (cur) cur.rest = old.rest;
            } else if (!cur) k.exercises.splice(Math.min(before.indexOf(old), k.exercises.length), 0, structuredClone(old));
          }
        }),
    });
  };
  /** Zmiana nazwy ćwiczenia: domyślny typ z nazwy i z biblioteki, o ile trener go jeszcze nie ustawił. */
  const rename = (x: PlanExercise, name: string) => {
    x.name = name;
    if (x.cardio == null && cardioByName(x.name) && x.rest === '2:00') x.rest = '';
    const lib = db.library.find((l) => l.name.toLowerCase() === x.name.trim().toLowerCase());
    if (lib?.perSide && x.perSide == null) x.perSide = true;
    if (lib?.timed && x.timed == null) x.timed = true;
  };

  const save = async () => {
    const clean = structuredClone(p);
    // plan: każdy trening musi mieć dzień tygodnia albo datę (inaczej podopieczny nie wie, kiedy go zrobić)
    const missing = undatedWorkouts(clean);
    if (missing.length) {
      setOpen(new Set(clean.weeks.filter((w) => w.workouts.some((k) => !k.day && !k.date && k.exercises.some((e) => e.name.trim()))).map((w) => w.id)));
      return toast(`Ustaw dzień tygodnia albo datę: ${missing.slice(0, 4).join(', ')}${missing.length > 4 ? ` i ${missing.length - 4} więcej` : ''}.`);
    }
    // bieg: czas i dystans odcinków muszą dać się odczytać (inaczej podopieczny utknie w odtwarzaczu)
    for (const w of clean.weeks)
      for (const k of w.workouts)
        for (const e of k.exercises) {
          if (!e.name.trim() || !(e.cardio ?? cardioByName(e.name))) continue;
          if (!e.groups.some((g) => g.reps.trim() || g.load.trim())) {
            setOpen(new Set([w.id]));
            return toast(`${k.name} · ${e.name}: wpisz czas albo dystans przynajmniej jednego odcinka.`);
          }
          const bad = e.groups.findIndex((g) => (g.reps.trim() && parseDur(g.reps) == null) || (g.load.trim() && parseKm(g.load) == null));
          if (bad >= 0) {
            setOpen(new Set([w.id]));
            return toast(`${k.name} · ${e.name}, odcinek ${bad + 1}: czas „${e.groups[bad].reps}” / dystans „${e.groups[bad].load}”. Popraw (czas: 40, 3:05, 1:20:00; dystans: 5, 400 m).`);
          }
        }
    if (!clean.extra && !tpl && !clean.startDate && clean.weeks.some((w) => w.workouts.some((k) => k.day))) return toast('Ustaw datę startu planu. Od niej liczą się dni treningów.');
    // tydzień 1 = tydzień daty startu: start np. w sobotę, a treningi w pon./czw. — wypadłyby przed startem
    // (podopieczny widziałby „zaległy” pierwszego dnia planu). Plan jeszcze nie ruszył → proponujemy start od poniedziałku.
    if (!clean.extra && !tpl && clean.startDate && clean.startDate >= todayISO()) {
      const before = (clean.weeks[0]?.workouts ?? []).filter((k) => !k.date && k.day && k.exercises.some((e) => e.name.trim()) && (workoutDate(clean, 0, k) ?? '') < clean.startDate!);
      if (before.length) {
        const mon = addDays(clean.startDate, (8 - (new Date(`${clean.startDate}T12:00:00`).getDay() || 7)) % 7);
        const ok = await ask(`Start planu: ${fmtDay(clean.startDate)}, a ${before.map((k) => `„${k.name}” (${WEEKDAYS[(k.day ?? 1) - 1]})`).join(', ')} z tygodnia 1 wypada przed startem, więc będzie zaległy. Zacząć plan od poniedziałku ${fmtDay(mon)}?`, { confirm: `Start od ${fmtDay(mon)}`, cancel: 'Zostaw', danger: false });
        if (ok) clean.startDate = mon;
      }
    }
    for (const w of clean.weeks)
      for (const k of w.workouts) {
        for (let i = k.exercises.length - 1; i >= 0; i--) if (!k.exercises[i].name.trim()) k.exercises = removeFromBlocks(k.exercises, i);
        // puste wiersze serii (bez powt., ciężaru, RPE i tempa) — zostają tylko, gdy ćwiczenie nie ma żadnych innych
        for (const e of k.exercises) {
          const filled = e.groups.filter((g) => g.reps.trim() || g.load.trim() || g.rpe.trim() || g.pace?.trim());
          if (filled.length && filled.length < e.groups.length) e.groups = filled;
        }
      }
    // „Sprawdź przed wysłaniem”: uwagi do objętości i rozkładu — arkusz z „Popraw” / „Zapisz mimo to” (da się wyłączyć w Ustawieniach)
    if (!clean.extra && planCheckOn() && checkPlan(clean, previousBlock(clean, db.plans)).issues.length) return setChecking(clean);
    // ćwiczenie z listy ograniczeń podopiecznego: ostrzeżenie zawsze, także dla treningów poza planem
    if (!tpl && limitHits(clean, db.trainer_notes.find((n) => n.clientId === clean.clientId)).length) return setChecking(clean);
    await finish(clean);
  };

  /** Zapis po sprawdzeniu (także „Zapisz mimo to”). Zmiana planu, z którego ktoś już korzysta: najpierw pytanie o powód. */
  const finish = async (clean: Plan) => {
    const before = latestDb().plans.find((x) => x.id === clean.id);
    const rows = before && client && !m.isNew && !tpl && !clean.extra && clean.active && before.active ? planChanges(before, clean, todayISO(), planCompleted(before, clientSessions) ? undefined : doneInPass(before, clientSessions)) : [];
    if (rows.length) return setAsking({ plan: clean, rows });
    await store(clean);
  };

  /** Właściwy zapis; `why` — karta dla podopiecznego, null — bez informowania. */
  const store = async (clean: Plan, rows: NoticeRow[] = [], why: string | null = null) => {
    if (rows.length) {
      const now = latestDb();
      const notice = nextNotice(now.plans.find((x) => x.id === clean.id)?.notice, uiPref(now.clients.find((c) => c.id === clean.clientId), 'planNotice'), rows, why ?? '', todayISO(), why == null);
      clean = { ...clean, notice };
    }
    const focused = clean.weeks.flatMap((w) => w.workouts).find((k) => k.id === m.focusWorkoutId);
    // przy błędzie zapisu edytor zostaje otwarty — zmiany nie przepadają
    // podopieczny w trakcie edycji odpuścił albo przeniósł trening — jego zmiany zostają (trener ich tu nie ruszał)
    const merged = m.isNew ? { plan: clean, kept: 0 } : keepClientChanges(m.plan, db.plans.find((x) => x.id === clean.id), clean);
    const note = merged.kept ? ` Podopieczny w trakcie edycji zmienił ${merged.kept === 1 ? 'jeden trening' : `${merged.kept} ${plural(merged.kept, 'trening', 'treningi', 'treningów')}`} (odpuszczenie lub termin). Jego zmiany zostały.` : '';
    if (await apply([...savePlan(db, merged.plan), ...(m.alsoSave ?? []), ...(m.isNew || tpl ? [] : recordVersion(db, db.plans.find((x) => x.id === clean.id), merged.plan, 'Zmiany w edytorze planu'))], (clean.extra ? (only && focused ? `Zapisano „${focused.name}”${focused.date ? ` na ${fmtDay(focused.date)}` : ''}.` : 'Treningi poza planem zapisane.') : tpl ? 'Szablon zapisany.' : m.isNew ? 'Plan utworzony.' : 'Plan zapisany.') + note)) closeModal();
  };

  const close = async () => {
    if (JSON.stringify(p) === JSON.stringify(m.plan) || (await ask('Zamknąć bez zapisywania zmian w planie?', { confirm: 'Zamknij' }))) closeModal();
  };

  return (
    <Modal wide title={p.extra ? (only ? 'Trening poza planem' : 'Treningi poza planem') : tpl ? 'Szablon planu' : m.isNew ? 'Nowy plan' : 'Edycja planu'} onClose={close} onSubmit={save} submitLabel="Zapisz" extraActions={!p.extra && (
        <button type="button" className="btn btn-ghost" onClick={() => setPeek(true)}>
          Sprawdź plan
        </button>
      )}>
      {checking && <PlanCheckSheet plan={checking} prev={previousBlock(checking, db.plans)} onFix={() => setChecking(null)} onSave={() => { const c = checking; setChecking(null); void finish(c); }} />}
      {asking && client && (
        <WhySheet
          name={firstName(client)}
          rows={asking.rows}
          initial={asking.plan.notice && asking.plan.notice.id !== uiPref(client, 'planNotice') ? asking.plan.notice.why : ''}
          onClose={() => setAsking(null)}
          onSend={(why) => {
            setAsking(null);
            void store(asking.plan, asking.rows, why);
          }}
          onSilent={() => {
            setAsking(null);
            void store(asking.plan, asking.rows);
          }}
        />
      )}
      {ruleFor && ruleEx && (
        <RuleSheet
          exercise={ruleEx}
          onClose={() => setRuleFor(null)}
          onSave={(r) => {
            // zasada działa w tym ćwiczeniu w tej jednostce we wszystkich tygodniach
            const unit = p.weeks[ruleFor.wi].workouts[ruleFor.ki].name;
            upd((d) => {
              for (const k of d.weeks.flatMap((w) => w.workouts)) for (const e of k.exercises) if (e.id === ruleEx.id || (k.name === unit && !!e.name.trim() && e.name === ruleEx.name)) { if (r) e.rule = structuredClone(r); else delete e.rule; }
            });
            setRuleFor(null);
          }}
        />
      )}
      {peek && <PlanCheckSheet plan={p} prev={previousBlock(p, db.plans)} onFix={() => setPeek(false)} />}
      {p.extra && (
        <p className="muted small">
          Plan i jego kolejność bez zmian. Z datą: trening na górze ekranu w tym dniu. Bez daty: na liście „poza planem”.
          {only && extraCount > 1 && (
            <>
              {' '}
              <button type="button" className="link" onClick={() => setShowAll(true)}>
                Pokaż wszystkie ({extraCount})
              </button>
            </>
          )}
        </p>
      )}
      <div className="form-grid form-grid-3" style={p.extra ? { display: 'none' } : undefined}>
        <Field label="Nazwa planu">
          <input className="input" value={p.name} onChange={(e) => upd((d) => void (d.name = e.target.value))} required />
        </Field>
        {!tpl && <Field label="Start">
          <input className="input" type="date" value={p.startDate ?? ''} onChange={(e) => upd((d) => void (d.startDate = e.target.value || undefined))} />
        </Field>}
        {!tpl && <div className="field check-row self-end">
          <label className="check">
            <input type="checkbox" checked={p.active} onChange={(e) => upd((d) => void (d.active = e.target.checked))} /> Plan aktywny
          </label>
        </div>}
        {!tpl && <div className="field check-row self-end">
          <label className="check" title="Np. bieganie obok siłowni: działa razem z głównym planem, ma własną kolejkę treningów i nie wyłącza głównego planu">
            <input type="checkbox" checked={!!p.parallel} onChange={(e) => upd((d) => void (d.parallel = e.target.checked || undefined))} /> Plan równoległy (np. bieganie)
          </label>
        </div>}
        <Field label="Notatki do planu" wide>
          <input className="input" value={p.notes ?? ''} onChange={(e) => upd((d) => void (d.notes = e.target.value || undefined))} />
        </Field>
      </div>
      {client && !tpl && <SimpleWordsToggle client={client} />}
      <details className="pe-help">
        <summary>Jak to działa?</summary>
        <p className="muted small">
          Ciężar w serii: <code>100</code> = kg · <code>75%</code> = % szacowanego 1RM · <code>-10%</code> / <code>+4%</code> = względem poprzedniej serii · puste = dobór z RPE na podstawie historii.
          Tempo wpisz w uwagach, np. <code>3-1-X-0</code>. Superseria / obwód: „+ połącz z poprzednim”: ćwiczenia bloku (A1, A2, A3) na zmianę, przerwa po całej rundzie.
          Bieg: „+ Bieg…”, potem własny (odcinki układasz sam) albo szablon. Odcinek: czas (<code>40</code>, <code>3:00</code>) lub dystans (<code>800 m</code>), × powtórzeń, cel: strefa (<code>Z2</code>, <code>OWB1</code>), tempo (<code>5:30</code>, <code>5:20–5:40</code>), tętno (<code>140–150</code>) albo tempo startowe (<code>10K</code>, <code>HM</code>), przerwa po każdym (<code>2:00 trucht</code>, <code>200 m trucht</code>).
        </p>
      </details>
      <RunTargetList />

      {p.weeks.map((week, wi) => (
        <section key={week.id} className="pe-week">
          {!p.extra && <div className="pe-week-head">
            <button type="button" className="icon-btn" aria-expanded={open.has(week.id)} aria-label={open.has(week.id) ? 'Zwiń tydzień' : 'Rozwiń tydzień'} onClick={() => toggle(week.id)}>
              <Icon name={open.has(week.id) ? 'chevD' : 'chevR'} />
            </button>
            <input className="input pe-title" value={week.name} onChange={(e) => upd((d) => void (d.weeks[wi].name = e.target.value))} aria-label="Nazwa tygodnia" />
            {!open.has(week.id) && (
              <span className="muted small hide-mobile">
                {week.workouts.length} {plural(week.workouts.length, 'trening', 'treningi', 'treningów')}: {week.workouts.map((k) => k.name).join(', ')}
              </span>
            )}
            <span className="grow" />
            {!p.extra && <select
              className="input input-sm dup-week"
              value=""
              aria-label="Duplikuj tydzień"
              onChange={(ev) => {
                const mode = ev.target.value as Progression;
                if (!mode) return;
                const name = nextWeekName(p.weeks, p.weeks[wi].name);
                const copy = cloneWeek(p.weeks[wi], name, mode);
                const same = JSON.stringify(cloneWeek(p.weeks[wi], name, 'none').workouts.map((k) => k.exercises.map((x) => x.groups))) === JSON.stringify(copy.workouts.map((k) => k.exercises.map((x) => x.groups)));
                if (mode !== 'none' && same) toast(mode === 'load2' || mode === 'load5' ? 'Ciężary w tym tygodniu liczą się z RPE / „−10%”, progresja ciężaru nic nie zmieniła. Użyj „+0,5 RPE” albo wpisz kg.' : 'Ta progresja nic nie zmieniła w tym tygodniu.');
                // „Tydzień N+1” na końcu planu; kopia bez numeru — zaraz za oryginałem
                upd((d) => {
                  const at = name.endsWith('(kopia)') ? wi + 1 : d.weeks.length;
                  // data wpisana na sztywno przesuwa się o tyle tygodni, o ile dalej jest kopia
                  for (const k of copy.workouts) if (k.date) k.date = addDays(k.date, 7 * (at - wi));
                  d.weeks.splice(at, 0, copy);
                });
                setOpen((o) => new Set([...o, copy.id]));
              }}
            >
              <option value="">Duplikuj tydzień…</option>
              {PROGRESSIONS.map(([v, l]) => (
                <option key={v} value={v}>
                  {v === 'none' ? 'Kopia bez zmian' : `Kopia: ${l}`}
                </option>
              ))}
            </select>}
            <IconBtn
              icon="trash"
              label="Usuń tydzień"
              danger
              onClick={async () => {
                if (await ask(`Usunąć „${week.name}” z planu?`)) upd((d) => void d.weeks.splice(wi, 1));
              }}
            />
          </div>}
          {!p.extra && !tpl && !only && isOpen(week.id) && <WeekGoalField value={week.goal ?? ''} onChange={(v) => upd((d) => void (v ? (d.weeks[wi].goal = v) : delete d.weeks[wi].goal))} />}

          {client && !p.extra && !tpl && isOpen(week.id) && (
            <MusclePanel client={client} week={week} index={wi} onGroups={(ki, id, groups) => upd((d) => { const e = findWorkout(d, wi, ki).exercises.find((x) => x.id === id); if (e) e.groups = groups; })} />
          )}
          {isOpen(week.id) && week.workouts.map((k, ki) => (only && k.id !== m.focusWorkoutId ? null :
            <div key={k.id} className="pe-workout card">
              <div className="pe-week-head">
                <input className="input pe-title" value={k.name} onChange={(e) => upd((d) => void (findWorkout(d, wi, ki).name = e.target.value))} aria-label="Nazwa jednostki" />
                {!p.extra && (
                  <span className={`pe-date pe-date-row pe-day ${!k.day && !k.date && k.exercises.some((e) => e.name.trim()) ? 'missing' : ''}`}>
                    <select
                      className="input input-sm"
                      value={k.date ? 'date' : String(k.day ?? '')}
                      aria-label={`Dzień tygodnia: ${k.name}`}
                      onChange={(e) =>
                        upd((d) => {
                          const v = e.target.value;
                          const w = findWorkout(d, wi, ki);
                          if (v === 'date') {
                            w.day = undefined;
                            const start = d.startDate && d.startDate > todayISO() ? d.startDate : todayISO();
                            w.date = w.date ?? workoutDate(d, wi, w) ?? start;
                            return;
                          }
                          w.date = undefined;
                          w.day = v ? Number(v) : undefined;
                          // ten sam trening w kolejnych tygodniach bez dnia — ten sam dzień
                          if (w.day) for (const ww of d.weeks.slice(wi + 1)) for (const x of ww.workouts) if (x.name === w.name && !x.day && !x.date) x.day = w.day;
                        })
                      }
                    >
                      <option value="">dzień…</option>
                      {WEEKDAYS.map((n, i) => (
                        <option key={n} value={i + 1}>
                          {n}
                        </option>
                      ))}
                      <option value="date">data…</option>
                    </select>
                    {k.date ? (
                      <>
                        <input className="input input-sm" type="date" value={k.date} onChange={(e) => upd((d) => void (findWorkout(d, wi, ki).date = e.target.value || undefined))} aria-label={`Data: ${k.name}`} />
                        {k.moved?.by === 'client' && <span className="muted small">przeniósł podopieczny{k.moved.from ? ` z ${fmtDay(k.moved.from)}` : ''}</span>}
                      </>
                    ) : (
                      workoutDate(p, wi, k) && (p.startDate && workoutDate(p, wi, k)! < p.startDate ? <span className="small warn-text" title="Dzień wypada przed datą startu planu">{fmtDay(workoutDate(p, wi, k)!)}, przed startem</span> : <span className="muted small">{fmtDay(workoutDate(p, wi, k)!)}</span>)
                    )}
                  </span>
                )}
                {p.extra && (
                  <label className="pe-date pe-date-row" title="Podopieczny zobaczy ten trening na górze ekranu w wybranym dniu">
                    <span className="muted small">{k.date ? 'na dzień' : 'bez terminu · na dzień'}</span>
                    <input className="input input-sm" type="date" value={k.date ?? ''} onChange={(e) =>
                        upd((d) => {
                          const w = findWorkout(d, wi, ki);
                          w.date = e.target.value || undefined;
                          // nowy termin = nowe zadanie (wcześniejsze wykonania tego treningu się nie liczą)
                          w.assignedAt = w.date ? todayISO() : undefined;
                        })
                      } aria-label="Na dzień (puste = bez terminu)" />
                  </label>
                )}
                <IconBtn
                  icon="trash"
                  label="Usuń trening z planu"
                  danger
                  onClick={async () => {
                    if (await ask(`Usunąć „${k.name}” z planu? Zapisane treningi zostaną.`)) upd((d) => void d.weeks[wi].workouts.splice(ki, 1));
                  }}
                />
              </div>

              {(() => {
                const tf = client ? timeFactor(k, clientSessions, clientPlans, client.run) : { factor: 1, from: 0 };
                return <WorkoutTime workout={k} factor={tf.factor} from={tf.from} visit={client ? visitMinutes(db.appointments, client.id, p.id, k.id) : null} run={client?.run} onFix={(f) => fixTime(wi, ki, f)} />;
              })()}
              <button type="button" className="link small pe-kb-toggle" aria-pressed={keys.has(k.id)} onClick={() => setKeys((o) => (o.has(k.id) ? new Set([...o].filter((x) => x !== k.id)) : new Set([...o, k.id])))}>
                <Icon name={keys.has(k.id) ? 'clipboard' : 'edit'} size={14} /> {keys.has(k.id) ? 'Zwykły widok z seriami' : 'Pisz z klawiatury'}
              </button>
              <WarmupBlockEdit mode="block" block={k.warmup} onChange={(b) => upd((d) => void (findWorkout(d, wi, ki).warmup = b))} />
              {keys.has(k.id) && (
                <PlanKeyboard
                  exercises={k.exercises}
                  make={newExercise}
                  onName={rename}
                  onChange={(fn) => upd((d) => fn(findWorkout(d, wi, ki).exercises))}
                />
              )}
              {!keys.has(k.id) && k.exercises.map((e, ei, all) => {
                const setEx = (fn: (x: PlanExercise) => void) => upd((d) => fn(findWorkout(d, wi, ki).exercises[ei]));
                const labels = exerciseLabels(all);
                const inBlock = labels[ei].length > 1 && /\d$/.test(labels[ei]);
                return (
                  <div key={e.id} className="pe-ex-wrap">
                    {ei > 0 && (
                      <button
                        type="button"
                        className={`pe-link ${e.linked ? 'on' : ''}`}
                        aria-pressed={!!e.linked}
                        onClick={() =>
                          upd((d) => {
                            const list = findWorkout(d, wi, ki).exercises;
                            const x = list[ei];
                            const prev = list[ei - 1];
                            x.linked = !x.linked;
                            // połączenie: przerwa poprzedniego staje się „przejściem” w bloku — domyślne 2:00 rozbijałoby superserię;
                            // przerwa po rundzie przechodzi na ostatnie ćwiczenie bloku
                            if (x.linked && prev) {
                              if (prev.rest && !list[ei + 1]?.linked && (!x.rest || x.rest === prev.rest || x.rest === '2:00')) x.rest = prev.rest;
                              prev.rest = '';
                            }
                          })
                        }
                        title="Ćwiczenia w bloku robi się na zmianę (A1 → A2 → A3), przerwa po całej rundzie"
                      >
                        {e.linked ? <><Icon name="link" size={14} /> w bloku z {labels[ei - 1]} · rozłącz</> : '+ połącz z poprzednim (superseria / obwód)'}
                      </button>
                    )}
                  <div className={`pe-ex ${inBlock ? 'in-block' : ''}`}>
                    <div className="pe-ex-head">
                      <span className="ex-label">{labels[ei]}</span>
                      <input className="input" list="lib-exercises" value={e.name} placeholder="Ćwiczenie" onChange={(ev) => setEx((x) => rename(x, ev.target.value))} aria-label="Ćwiczenie" />
                      {!(e.cardio ?? cardioByName(e.name)) || e.rest ? <><span className="muted small pe-rest-lbl">przerwa</span>
                      <input
                        className="input pe-rest"
                        value={e.rest ?? ''}
                        placeholder={inBlock && all[ei + 1]?.linked ? 'Przejście' : 'Przerwa'}
                        title={inBlock ? (all[ei + 1]?.linked ? 'Czas przejścia do następnego ćwiczenia bloku (puste = od razu)' : 'Przerwa po całej rundzie bloku') : 'Przerwa między seriami'}
                        onChange={(ev) => setEx((x) => void (x.rest = ev.target.value))} aria-label="Przerwa" /></> : <span className="grow" />}
                      <span className="muted small nowrap">{(e.cardio ?? cardioByName(e.name)) ? segmentsLabel(e.groups) : setCountLabel(e.groups)}</span>
                      <button
                        type="button"
                        className={`icon-btn a7-star ${e.star ? 'on' : ''}`}
                        aria-pressed={!!e.star}
                        aria-label={`Najważniejsze: ${e.name || 'ćwiczenie'}`}
                        title="Najważniejsze: zostaje w krótkiej wersji treningu (zaznacz 2 albo 3)"
                        onClick={() => setEx((x) => void (x.star = x.star ? undefined : true))}
                      >
                        <Icon name="star" />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label="Przesuń ćwiczenie w górę"
                        title="Przesuń ćwiczenie w górę"
                        disabled={ei === 0}
                        onClick={() =>
                          upd((d) => {
                            const k = findWorkout(d, wi, ki);
                            k.exercises = moveInBlocks(k.exercises, ei, -1);
                          })
                        }
                      >
                        <Icon name="up" size={16} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn pe-down"
                        aria-label="Przesuń ćwiczenie w dół"
                        title="Przesuń ćwiczenie w dół"
                        disabled={ei === all.length - 1}
                        onClick={() =>
                          upd((d) => {
                            const k = findWorkout(d, wi, ki);
                            k.exercises = moveInBlocks(k.exercises, ei, 1);
                          })
                        }
                      >
                        <Icon name="up" size={16} />
                      </button>
                      <IconBtn icon="trash" label="Usuń ćwiczenie" danger onClick={() =>
                          upd((d) => {
                            const k = findWorkout(d, wi, ki);
                            k.exercises = removeFromBlocks(k.exercises, ei);
                          })
                        }
                      />
                    </div>
                    <input className="input pe-notes" value={e.notes ?? ''} placeholder="Uwagi / tempo" onChange={(ev) => setEx((x) => void (x.notes = ev.target.value))} aria-label="Uwagi" />
                    {/* typ ćwiczenia schowany — na wierzchu tylko włączony */}
                    {!optsOpen.has(e.id) && (
                      <button type="button" className="link small ex-opts-btn" onClick={() => setOptsOpen((o) => new Set([...o, e.id]))}>
                        <Icon name="settings" size={14} /> Typ ćwiczenia
                      </button>
                    )}
                    {!!e.name.trim() && !(e.cardio ?? cardioByName(e.name)) && !isTimed(e) && (
                      <button type="button" className="link small p7-rule-link" onClick={() => setRuleFor({ wi, ki, id: e.id })}>
                        <Icon name="up" size={14} /> Kiedy dokładać{e.rule ? `: ${ruleName(e.rule)}${e.rule.step && e.rule.kind !== 'manual' ? `, +${fnum(e.rule.step, 2)} kg` : ''}` : ''}
                      </button>
                    )}
                    {(optsOpen.has(e.id) || !!(e.cardio ?? cardioByName(e.name))) && <button type="button" className={`side-toggle ${e.cardio ?? cardioByName(e.name) ? 'on' : ''}`} aria-pressed={!!(e.cardio ?? cardioByName(e.name))} onClick={() => setEx((x) => {
                      x.cardio = !(x.cardio ?? cardioByName(x.name));
                      // bieg: przerwy są przy odcinkach — domyślne „2:00” siłowe by się wliczało
                      if (x.cardio && x.rest === '2:00') x.rest = '';
                    })}>
                      <Icon name="heart" size={14} /> {e.cardio ?? cardioByName(e.name) ? 'Cardio / bieg: odcinki na czas lub dystans' : 'Cardio / bieg?'}
                    </button>}
{!(e.cardio ?? cardioByName(e.name)) && (optsOpen.has(e.id) || isTimed(e)) && (
                    <button
                      type="button"
                      className={`side-toggle ${isTimed(e) ? 'on' : ''}`}
                      aria-pressed={isTimed(e)}
                      onClick={() => setEx((x) => void (x.timed = !isTimed(x)))}
                      title="Ćwiczenie na czas (deska, wall sit, zwis): w kolumnie „Czas” sekundy, m:ss albo „2 min”"
                    >
                      <Icon name="timer" size={14} /> {isTimed(e) ? 'Na czas (czas zamiast powtórzeń)' : 'Na czas?'}
                    </button>
                    )}
{!(e.cardio ?? cardioByName(e.name)) && (optsOpen.has(e.id) || !!(e.perSide ?? perSideByName(e.name))) && (
                    <button type="button" className={`side-toggle ${e.perSide ?? perSideByName(e.name) ? 'on' : ''}`} aria-pressed={!!(e.perSide ?? perSideByName(e.name))} onClick={() => setEx((x) => void (x.perSide = !(x.perSide ?? perSideByName(x.name))))}>
                      ↔ {e.perSide ?? perSideByName(e.name) ? 'Powtórzenia na każdą stronę' : 'Na stronę? (jednostronne)'}
                    </button>
                    )}
                    {!(e.cardio ?? cardioByName(e.name)) && !isTimed(e) && (optsOpen.has(e.id) || !!loadPerOf(e)) && (
                      <LoadPerToggle value={loadPerOf(e)} onChange={(v) => setEx((x) => void (x.loadPer = v))} />
                    )}
                    {(() => {
                      const cardio = !!(e.cardio ?? cardioByName(e.name));
                      if (cardio) return <RunBuilder groups={e.groups} onChange={(gs) => setEx((x) => void (x.groups = gs))} profile={client?.run} dob={client?.dob} />;
                      return (
                    <div className="pe-sets">
                      <div className={`pe-set pe-set-head ${cardio ? 'cardio' : ''}`}>
                        <span>#</span>
                        <span>Typ</span>
                        <span>{cardio ? 'Czas (min / m:ss)' : isTimed(e) ? 'Czas (s / m:ss)' : 'Powt.'}</span>
                        <span>{cardio ? 'Dystans (km / m)' : 'Ciężar'}</span>
                        {cardio && <span title="Strefa (Z1–Z5, OWB1, BC2…) albo tempo min/km, np. 5:30">Strefa / tempo</span>}
                        <span>RPE</span>
                        <span />
                      </div>
                      {e.groups.map((g, gi) => (
                        <div key={gi} className={`pe-set ${cardio ? 'cardio' : ''} ${g.type === 'Rozgrzewka' || g.type === 'Schłodzenie' ? 'is-warmup' : ''}`}>
                          <span className="muted small">{gi + 1}</span>
                          <select className="input" value={g.type} onChange={(ev) => setEx((x) => void (x.groups[gi].type = ev.target.value as SetType))} aria-label="Typ serii">
                            {(cardio ? CARDIO_TYPES : SET_TYPES.filter((t) => t !== 'Schłodzenie' && t !== 'Przerwa')).map((t) => (
                              <option key={t} value={t}>
                                {cardio && t === 'Robocze' ? 'Odcinek' : t}
                              </option>
                            ))}
                          </select>
                          <input className="input" value={g.reps} placeholder={cardio ? 'np. 40 / 3:00' : isTimed(e) ? 'np. 45' : undefined} onChange={(ev) => setEx((x) => fillDown(x.groups, gi, 'reps', ev.target.value))} aria-label={cardio ? 'Czas' : 'Powtórzenia'} />
                          {(() => {
                            const input = <input className="input" value={g.load} placeholder={cardio ? 'np. 800 m' : undefined} onChange={(ev) => setEx((x) => fillDown(x.groups, gi, 'load', ev.target.value))} aria-label={cardio ? 'Dystans' : 'Ciężar'} />;
                            if (cardio || !client) return input;
                            // ≈ kg: „75%” z maksa, „-10%” od poprzedniej serii, puste — dobór z RPE (gdy znany e1RM)
                            const pct = pctOf(g.load);
                            const rel = /^\s*[+-]\s*\d/.test(g.load);
                            const empty = !g.load.trim() && g.type !== 'Rozgrzewka';
                            if (pct == null && !rel && !empty) return input;
                            const mx = maxOf(e.name);
                            const r = resolved(e, mx)[gi];
                            if (empty && !r?.load) return input;
                            if (rel && !r?.load) return input;
                            return (
                              <span className="pe-load">
                                {input}
                                <small className={`pe-pct ${r?.load ? '' : 'none'} ${empty ? 'pe-auto' : ''}`} title={r?.load ? `${r.why}${mx ? ` · max ${mx.label}` : ''}` : 'Brak testu 1RM i historii tego ćwiczenia. % policzy się po pierwszym treningu albo teście.'}>
                                  {r?.load ? `≈ ${fnum(r.load, 2)} kg` : 'brak 1RM'}
                                </small>
                              </span>
                            );
                          })()}
                          {cardio && <input className="input" list="run-zones" value={g.pace ?? ''} placeholder="Z2 / 5:30" onChange={(ev) => setEx((x) => void (x.groups[gi].pace = ev.target.value || undefined))} aria-label="Strefa albo tempo" />}
                          <input className="input" inputMode="decimal" value={g.rpe} onChange={(ev) => setEx((x) => void (x.groups[gi].rpe = ev.target.value))} aria-label="RPE" />
                          <IconBtn icon="x" label="Usuń serię" onClick={() => setEx((x) => void x.groups.splice(gi, 1))} />
                        </div>
                      ))}
                      {client && !cardio && e.groups.some((g) => pctOf(g.load) != null) && (() => {
                        const mx = maxOf(e.name);
                        return (
                          <p className="muted small pe-max">
                            {mx ? <>% liczone od maksa: {mx.label}</> : `Brak testu 1RM i historii „${e.name || 'ćwiczenia'}”. Kg z % policzy odtwarzacz po pierwszym treningu.`}
                          </p>
                        );
                      })()}
                      <div className="pe-set-actions">
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEx((x) => void x.groups.push(newRow(x.groups.at(-1)?.type === 'Rozgrzewka' ? 'Robocze' : x.groups.at(-1)?.type ?? 'Robocze', x.groups.at(-1))))}>
                          + seria
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEx((x) => void x.groups.unshift(newRow('Rozgrzewka')))}>
                          + rozgrzewkowa
                        </button>
                        {cardio && (
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEx((x) => void x.groups.push({ ...newRow('Schłodzenie'), reps: '10', pace: 'Z1' }))}>
                            + schłodzenie
                          </button>
                        )}
                      </div>
                    </div>
                      );
                    })()}
                  </div>
                  </div>
                );
              })}
              {starred(k).length > 0 && (
                <p className="muted small">
                  {hasShort(k)
                    ? `Krótka wersja: ${starred(k).length} ${plural(starred(k).length, 'ćwiczenie', 'ćwiczenia', 'ćwiczeń')} z gwiazdką${shortMinutes(k, client?.run) ? `, ok. ${shortMinutes(k, client?.run)} min` : ''}. Podopieczny wybierze ją na ekranie Dziś.`
                    : 'Gwiazdkę mają wszystkie ćwiczenia, więc krótkiej wersji nie będzie. Zostaw ją przy dwóch albo trzech.'}
                </p>
              )}
              <div className="actions pe-add-row">
                <button type="button" className="btn pe-add" onClick={() => upd((d) => void findWorkout(d, wi, ki).exercises.push(newExercise()))}>
                  + Ćwiczenie
                </button>
                <WarmupBlockEdit mode="button" block={k.warmup} onChange={(b) => upd((d) => void (findWorkout(d, wi, ki).warmup = b))} />
                <select
                  className="input pe-add pe-add-select run-tpl-select"
                  value=""
                  aria-label="Dodaj bieg z szablonu"
                  onChange={(ev) => {
                    const v = ev.target.value;
                    const t = RUN_TEMPLATES.find((x) => x.id === v);
                    if (t || v === 'custom') upd((d) => void findWorkout(d, wi, ki).exercises.push(t ? t.make() : emptyRunExercise()));
                  }}
                >
                  <option value="">+ Bieg…</option>
                  <option value="custom">Własny: ułożę odcinki</option>
                  {RUN_TEMPLATES.map((t) => (
                    <option key={t.id} value={t.id}>
                      Szablon: {t.name} ({t.hint})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ))}
          {isOpen(week.id) && !only && (
            <button
              type="button"
              className="btn pe-add pe-add-unit"
              onClick={() => upd((d) => void d.weeks[wi].workouts.push({ id: uid(), name: p.extra ? `Trening dodatkowy ${extraCount + 1}` : freeName(d.weeks[wi].workouts.map((k) => k.name)), exercises: [] }))}
            >
              {p.extra ? '+ Trening poza planem' : '+ Trening w tym tygodniu'}
            </button>
          )}
        </section>
      ))}
      {!p.extra && <button
        type="button"
        className="btn pe-add pe-add-week"
        onClick={() => {
          const id = uid();
          upd((d) => {
            // pierwszy wolny numer (po usunięciu tygodnia ze środka nie powstają dwa „Tydzień 4”)
            let n = d.weeks.length + 1;
            while (d.weeks.some((w) => w.name.trim().toLowerCase() === `tydzień ${n}`)) n++;
            d.weeks.push({ id, name: `Tydzień ${n}`, workouts: [] });
          });
          setOpen((o) => new Set([...o, id]));
        }}
      >
        + Tydzień
      </button>}
    </Modal>
  );
}
