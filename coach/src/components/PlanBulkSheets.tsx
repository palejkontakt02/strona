/**
 * Narzędzia całego planu (karta podopiecznego → Plan → „Narzędzia”): zamiana ćwiczenia, zmiana ciężarów o procent
 * z dokładnym zakresem, porównanie dwóch tygodni i historia zmian z przywróceniem wersji. Logika: lib/planBulk.ts,
 * lib/planCompare.ts, lib/planHistory.ts.
 */
import { useMemo, useRef, useState } from 'react';
import type { Client, Plan, TrainingSession } from '../domain';
import { put } from '../data/db';
import { savePlan } from '../data/ops';
import { useStore } from '../data/store';
import { plural } from '../format';
import { todayISO } from '../lib/dates';
import { weekIndexAt } from '../lib/lighterWeek';
import { ALL_SCOPE, DAY_SHORT, exerciseNames, lastWorkKg, planDays, sameExercise, scaleLoads, scopeText, swapExercise, unitNames, type PlanScope, type SwapLoad, type SwapPlace } from '../lib/planBulk';
import { compareWeeks, unitTitle } from '../lib/planCompare';
import { isCurrentVersion, recordVersion, restoredPlan, undonePlan, versionDiff, versionsOf } from '../lib/planHistory';
import { Icon, Modal, Tag } from './ui';
import '../styles/r10-plany.css';

/**
 * Zapis planu z wpisem do historii zmian i komunikatem z „Cofnij” (cofnięcie też zostaje w historii).
 * Zwraca funkcję: (plan przed, plan po, opis zmiany, komunikat) → czy zapisano.
 */
export function usePlanSave() {
  const { db, apply, toast } = useStore();
  const ref = useRef(db);
  ref.current = db;
  return async (before: Plan, after: Plan, label: string, message: string, extra: import('../data/db').Change[] = []): Promise<boolean> => {
    const d = ref.current;
    if (!(await apply([...savePlan(d, after), ...recordVersion(d, before, after, label), ...extra]))) return false;
    toast(message, {
      label: 'Cofnij',
      run: () => {
        const now = ref.current;
        const cur = now.plans.find((p) => p.id === before.id) ?? after;
        const back = undonePlan(before, after, cur);
        void apply([put('plans', { ...back, updatedAt: new Date().toISOString() }), ...recordVersion(now, cur, back, `Cofnięto: ${label.charAt(0).toLowerCase()}${label.slice(1)}`)], 'Cofnięto. Poprzednia wersja jest też w historii planu.');
      },
    });
    return true;
  };
}

function Chips<T extends string | number>({ label, all, options, value, onChange }: { label: string; all: string; options: { value: T; label: string }[]; value: T[] | null; onChange: (v: T[] | null) => void }) {
  if (options.length < 2) return null;
  const toggle = (v: T) => {
    const cur = value ?? [];
    const next = cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v];
    onChange(next.length === 0 || next.length === options.length ? null : options.filter((o) => next.includes(o.value)).map((o) => o.value));
  };
  return (
    <div className="r10-scope-row" role="group" aria-label={label}>
      <span className="r10-scope-label">{label}</span>
      <div className="r10-chips">
        <button type="button" className={`chip ${value == null ? 'active' : ''}`} aria-pressed={value == null} onClick={() => onChange(null)}>
          {all}
        </button>
        {options.map((o) => (
          <button key={String(o.value)} type="button" className={`chip ${value?.includes(o.value) ? 'active' : ''}`} aria-pressed={!!value?.includes(o.value)} onClick={() => toggle(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Wybór zakresu: tygodnie, dni tygodnia, jednostki (i ćwiczenia przy zmianie ciężarów). */
export function ScopePicker({ plan, scope, onChange, withExercises }: { plan: Plan; scope: PlanScope; onChange: (s: PlanScope) => void; withExercises?: boolean }) {
  const cur = weekIndexAt(plan, todayISO());
  const weeks = plan.weeks.map((w, i) => ({ value: i, label: /^tydzień \d+$/i.test(w.name.trim()) ? `T${i + 1}` : w.name || `T${i + 1}` }));
  const fromNow = cur != null && cur > 0 ? plan.weeks.map((_, i) => i).filter((i) => i >= cur) : null;
  const isFromNow = !!fromNow && !!scope.weeks && scope.weeks.length === fromNow.length && fromNow.every((i) => scope.weeks!.includes(i));
  return (
    <div className="r10-scope">
      <Chips label="Tygodnie" all="wszystkie" options={weeks} value={scope.weeks} onChange={(v) => onChange({ ...scope, weeks: v })} />
      {fromNow && fromNow.length < plan.weeks.length && (
        <div className="r10-scope-row r10-scope-quick">
          <span className="r10-scope-label" aria-hidden="true" />
          <div className="r10-chips">
            <button type="button" className={`chip ${isFromNow ? 'active' : ''}`} aria-pressed={isFromNow} onClick={() => onChange({ ...scope, weeks: fromNow })}>
              od bieżącego tygodnia ({cur! + 1}) do końca
            </button>
          </div>
        </div>
      )}
      <Chips label="Dni" all="wszystkie" options={planDays(plan).map((d) => ({ value: d, label: DAY_SHORT[d - 1] }))} value={scope.days} onChange={(v) => onChange({ ...scope, days: v })} />
      <Chips label="Jednostki" all="wszystkie" options={unitNames(plan).map((u) => ({ value: u, label: u }))} value={scope.units} onChange={(v) => onChange({ ...scope, units: v })} />
      {withExercises && <Chips label="Ćwiczenia" all="wszystkie" options={exerciseNames(plan).map((u) => ({ value: u, label: u }))} value={scope.exercises ?? null} onChange={(v) => onChange({ ...scope, exercises: v })} />}
    </div>
  );
}

/** Kolejne tygodnie z tym samym wierszem razem: „Tydz. 1–2 · A”. */
function groupPlaces(places: SwapPlace[]): { where: string; p: SwapPlace }[] {
  const out: { from: number; to: number; p: SwapPlace }[] = [];
  for (const p of places) {
    const last = out[out.length - 1];
    if (last && last.to === p.wi - 1 && last.p.unit === p.unit && last.p.sets === p.sets && last.p.before === p.before && last.p.after === p.after && last.p.lighter === p.lighter) last.to = p.wi;
    else out.push({ from: p.wi, to: p.wi, p });
  }
  return out.map((g) => ({ where: `Tydz. ${g.from + 1}${g.to > g.from ? `–${g.to + 1}` : ''} · ${g.p.unit}`, p: g.p }));
}

const LOADS: [SwapLoad, string][] = [
  ['history', 'przelicz z historii'],
  ['empty', 'zostaw puste'],
  ['keep', 'bez zmian'],
];

/** 19. Zamiana ćwiczenia w całym planie. */
export function SwapModal({ plan, sessions, onClose }: { plan: Plan; sessions: TrainingSession[]; onClose: () => void }) {
  const { db, toast } = useStore();
  const save = usePlanSave();
  const names = useMemo(() => exerciseNames(plan), [plan]);
  const [from, setFrom] = useState(names[0] ?? '');
  const [to, setTo] = useState('');
  const [scope, setScope] = useState<PlanScope>(ALL_SCOPE);
  const [load, setLoad] = useState<SwapLoad>('history');
  const res = useMemo(() => swapExercise(plan, from, to, scope, load, sessions), [plan, from, to, scope, load, sessions]);
  const lib = db.library.find((e) => sameExercise(e.name, to));
  const srcLib = db.library.find((e) => sameExercise(e.name, from));
  const sameMuscles = !!lib && !!srcLib && (lib.muscles ?? []).some((m) => (srcLib.muscles ?? []).includes(m));
  const n = to.trim() && !sameExercise(from, to) ? res.places.length : 0;
  const doneWeeks = [...new Set(sessions.filter((s) => s.planId === plan.id && s.exercises.some((e) => sameExercise(e.name, from))).map((s) => plan.weeks.findIndex((w) => w.workouts.some((k) => k.id === s.workoutId))).filter((i) => i >= 0))].sort((a, b) => a - b);
  const run = async () => {
    if (!to.trim()) return toast('Wpisz ćwiczenie, na które zamieniasz.');
    if (sameExercise(from, to)) return toast('To jest to samo ćwiczenie.');
    if (!n) return toast('W wybranym zakresie nie ma tego ćwiczenia.');
    const ok = await save(plan, res.plan, `Zamiana: ${from} na ${to.trim()}, ${n} ${plural(n, 'miejsce', 'miejsca', 'miejsc')}`, `Zamieniono „${from}” na „${to.trim()}” w ${n} ${plural(n, 'miejscu', 'miejscach', 'miejscach')}.`);
    if (ok) onClose();
  };
  return (
    <Modal title="Zamień ćwiczenie" onClose={onClose} onSubmit={run} submitLabel={n ? `Zamień (${n} ${plural(n, 'miejsce', 'miejsca', 'miejsc')})` : 'Zamień'} wide>
      <datalist id="r10-lib-ex">
        {db.library.map((e) => (
          <option key={e.id} value={e.name} />
        ))}
      </datalist>
      <div className="r10-two">
        <label className="field">
          <span>Zamień</span>
          <select className="input" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Ćwiczenie do zamiany">
            {names.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Na</span>
          <input className="input" value={to} onChange={(e) => setTo(e.target.value)} list="r10-lib-ex" placeholder="np. Hack przysiad" aria-label="Nowe ćwiczenie" autoFocus />
          {to.trim() && <small className="muted">{lib ? [lib.cat, sameMuscles ? 'te same mięśnie' : (lib.muscles ?? []).slice(0, 2).join(', ')].filter(Boolean).join(' · ') : 'spoza biblioteki, zostanie wpisane tak, jak tutaj'}</small>}
        </label>
      </div>
      <p className="eyebrow r10-eyebrow">Gdzie</p>
      <ScopePicker plan={plan} scope={scope} onChange={setScope} />
      <p className="eyebrow r10-eyebrow">Ciężar</p>
      <div className="r10-chips" role="group" aria-label="Co z ciężarem">
        {LOADS.map(([k, t]) => (
          <button key={k} type="button" className={`chip ${load === k ? 'active' : ''}`} aria-pressed={load === k} onClick={() => setLoad(k)}>
            {t}
          </button>
        ))}
      </div>
      <p className="muted small">
        Serie, powtórzenia i przerwy zostają bez zmian.
        {load === 'history' && to.trim() && res.noHistory && n > 0 && lastWorkKg(sessions, to.trim()) == null ? ' Nowe ćwiczenie nie ma jeszcze zapisanych treningów, więc ciężar zostanie pusty.' : ''}
      </p>
      <div className="r10-preview" aria-live="polite">
        <div className="r10-preview-head">
          <strong>Podgląd</strong>
          <span className="muted small">{n ? `${n} ${plural(n, 'miejsce', 'miejsca', 'miejsc')} w ${res.weeks} ${plural(res.weeks, 'tygodniu', 'tygodniach', 'tygodniach')}` : to.trim() ? 'brak miejsc w tym zakresie' : 'wpisz nowe ćwiczenie'}</span>
        </div>
        {n > 0 && (
          <ul className="r10-rows">
            {groupPlaces(res.places).map((g, i) => (
              <li key={i} className="r10-row">
                <span className="r10-row-main">
                  {g.where}
                  {g.p.lighter && <span className="muted small"> · lżejszy</span>}
                </span>
                <span className="r10-row-mid pt-num">{g.p.sets}</span>
                <span className="r10-ba">
                  <span className="pt-num muted">{g.p.before}</span>
                  <span aria-hidden="true">→</span>
                  <span className="pt-num">{g.p.after}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
        {n > 0 && doneWeeks.length > 0 && (
          <p className="muted small">
            Wykonane treningi ({doneWeeks.length === 1 ? `tydz. ${doneWeeks[0] + 1}` : `tydz. ${doneWeeks[0] + 1}–${doneWeeks[doneWeeks.length - 1] + 1}`}) zostają w historii z ćwiczeniem „{from}”.
          </p>
        )}
      </div>
    </Modal>
  );
}

const PCTS = [-10, -5, 2.5, 5];
const pctText = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${String(Math.abs(v)).replace('.', ',')}%`;

/** 20. Masowa zmiana ciężarów o procent. */
export function ScaleModal({ plan, client, onClose }: { plan: Plan; client: Client; onClose: () => void }) {
  const { toast } = useStore();
  const save = usePlanSave();
  const cur = weekIndexAt(plan, todayISO());
  const [scope, setScope] = useState<PlanScope>({ ...ALL_SCOPE, weeks: cur != null ? [cur] : plan.weeks.length > 1 ? [0] : null });
  const [pct, setPct] = useState(-10);
  const res = useMemo(() => scaleLoads(plan, scope, pct), [plan, scope, pct]);
  const changed = res.rows.filter((r) => r.changed);
  const same = [...new Set(res.rows.filter((r) => !r.changed).map((r) => r.name))];
  const weeks = [...new Set(changed.map((r) => r.wi))];
  const first = client.name.split(' ')[0];
  const run = async () => {
    if (!pct) return toast('Ustaw, o ile procent zmienić ciężary.');
    if (!changed.length) return toast('W wybranym zakresie nie ma ciężarów wpisanych w kg.');
    const where = scopeText(plan, scope);
    const ok = await save(plan, res.plan, `Ciężary (${where}) ${pct < 0 ? 'zmniejszone' : 'zwiększone'} o ${String(Math.abs(pct)).replace('.', ',')}%`, `Zmieniono ciężary o ${pctText(pct)} w ${changed.length} ${plural(changed.length, 'miejscu', 'miejscach', 'miejscach')}.`);
    if (ok) onClose();
  };
  return (
    <Modal title="Zmień ciężary" onClose={onClose} onSubmit={run} submitLabel="Zastosuj zmianę" wide>
      <p className="eyebrow r10-eyebrow">Zakres</p>
      <ScopePicker plan={plan} scope={scope} onChange={setScope} withExercises />
      <p className="eyebrow r10-eyebrow">O ile</p>
      <div className="r10-pct">
        <div className="r10-stepper">
          <button type="button" className="icon-btn" aria-label="Mniej o 2,5%" onClick={() => setPct((v) => Math.max(-50, v - 2.5))}>
            <Icon name="minus" />
          </button>
          <output className="pt-num r10-pct-val" aria-label="Zmiana w procentach">
            {pctText(pct)}
          </output>
          <button type="button" className="icon-btn" aria-label="Więcej o 2,5%" onClick={() => setPct((v) => Math.min(50, v + 2.5))}>
            <Icon name="plus" />
          </button>
        </div>
        <div className="r10-chips" role="group" aria-label="Szybki wybór procentu">
          {PCTS.map((v) => (
            <button key={v} type="button" className={`chip ${pct === v ? 'active' : ''}`} aria-pressed={pct === v} onClick={() => setPct(v)}>
              {pctText(v)}
            </button>
          ))}
        </div>
      </div>
      <p className="muted small">
        Zaokrąglenie do tego, co da się założyć: sztanga co 2,5 kg, hantle co 1–2 kg. {first} zobaczy nowe ciężary od razu. Zmianę cofniesz w historii planu.
      </p>
      <div className="r10-preview" aria-live="polite">
        <div className="r10-preview-head">
          <strong>Przed i po</strong>
          <span className="muted small">{changed.length ? `${changed.length} ${plural(changed.length, 'zmiana', 'zmiany', 'zmian')} · ${scopeText(plan, scope)}` : 'brak ciężarów w kg w tym zakresie'}</span>
        </div>
        {weeks.map((wi) => (
          <div key={wi} className="r10-group">
            {weeks.length > 1 && <p className="r10-group-head">{plan.weeks[wi].name || `Tydzień ${wi + 1}`}</p>}
            <ul className="r10-rows">
              {changed.filter((r) => r.wi === wi).map((r, i) => (
                <li key={i} className="r10-row">
                  <span className="r10-row-main">
                    {r.name}
                    <span className="muted small"> · {r.unit}</span>
                  </span>
                  <span className="r10-ba">
                    <span className="pt-num muted">{r.before}</span>
                    <span aria-hidden="true">→</span>
                    <span className="pt-num">{r.after}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {same.length > 0 && <p className="muted small">Bez zmian (bez ciężaru w kg albo zmiana mniejsza niż najmniejszy krok): {same.slice(0, 6).join(', ')}{same.length > 6 ? ` i ${same.length - 6} więcej` : ''}.</p>}
      </div>
    </Modal>
  );
}

/** 114. Porównanie dwóch tygodni planu. */
export function CompareModal({ plan, onClose }: { plan: Plan; onClose: () => void }) {
  const cur = weekIndexAt(plan, todayISO());
  const defB = Math.min(plan.weeks.length - 1, Math.max(1, cur ?? 1));
  const [a, setA] = useState(Math.max(0, defB - 1));
  const [b, setB] = useState(defB);
  const [onlyDiff, setOnlyDiff] = useState(true);
  const cmp = useMemo(() => (plan.weeks[a] && plan.weeks[b] ? compareWeeks(plan.weeks[a], plan.weeks[b]) : null), [plan, a, b]);
  const wn = (i: number) => plan.weeks[i]?.name || `Tydzień ${i + 1}`;
  const pick = (v: number, set: (n: number) => void, label: string) => (
    <label className="field">
      <span>{label}</span>
      <select className="input" value={v} onChange={(e) => set(Number(e.target.value))} aria-label={label}>
        {plan.weeks.map((w, i) => (
          <option key={w.id} value={i}>
            {wn(i)}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <Modal title={`${plan.name} · porównanie`} onClose={onClose} wide>
      {plan.weeks.length < 2 ? (
        <p className="muted">Plan ma jeden tydzień, nie ma czego porównać.</p>
      ) : (
        <>
          <div className="r10-two">
            {pick(a, setA, 'Tydzień wcześniejszy')}
            {pick(b, setB, 'Tydzień późniejszy')}
          </div>
          {cmp && (
            <>
              <div className="seg seg-sm r10-seg" role="tablist" aria-label="Co pokazać">
                <button type="button" role="tab" aria-selected={onlyDiff} className={onlyDiff ? 'active' : ''} onClick={() => setOnlyDiff(true)}>
                  tylko różnice: {cmp.diffs}
                </button>
                <button type="button" role="tab" aria-selected={!onlyDiff} className={!onlyDiff ? 'active' : ''} onClick={() => setOnlyDiff(false)}>
                  wszystko: {cmp.total}
                </button>
              </div>
              {a === b && <p className="muted small">Wybrano dwa razy ten sam tydzień.</p>}
              {onlyDiff && cmp.diffs === 0 && a !== b && <p className="muted">Te tygodnie niczym się nie różnią.</p>}
              <div className="r10-cmp">
                <div className="r10-cmp-head" aria-hidden="true">
                  <span>Ćwiczenie</span>
                  <span>{wn(a)}</span>
                  <span>{wn(b)}</span>
                  <span>Zmiana</span>
                </div>
                {cmp.groups.map((g) => {
                  const rows = g.rows.filter((r) => !onlyDiff || r.kind !== 'same');
                  if (!rows.length) return null;
                  return (
                    <div key={g.unit} className="r10-group">
                      <p className="r10-group-head">{unitTitle(g)}</p>
                      {rows.map((r, i) => (
                        <div key={i} className={`r10-cmp-row r10-k-${r.kind}`}>
                          <span className="r10-cmp-name">{r.name}</span>
                          <span className="pt-num r10-cmp-a" data-label={wn(a)}>{r.a}</span>
                          <span className="pt-num r10-cmp-b" data-label={wn(b)}>{r.b}</span>
                          <span className="r10-cmp-change">{r.change}</span>
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
              {cmp.warnings.map((w) => (
                <p key={w} className="warn-box r10-warn">
                  <Icon name="alert" size={16} /> Uwaga: {w.charAt(0).toLowerCase() + w.slice(1)}
                </p>
              ))}
              {cmp.volumePct != null && a !== b && (
                <p className="muted small">
                  Łączna objętość w późniejszym tygodniu: {cmp.volumePct > 0 ? '+' : cmp.volumePct < 0 ? '−' : ''}
                  {Math.abs(cmp.volumePct)}%.
                </p>
              )}
            </>
          )}
        </>
      )}
    </Modal>
  );
}

const WD = ['niedz', 'pon', 'wt', 'śr', 'czw', 'pt', 'sob'];
/** „Dziś 9:12”, „Pon 21 gru, 18:40”. */
function whenText(iso: string, today: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString('pl-PL', { hour: 'numeric', minute: '2-digit' });
  if (todayISO(d) === today) return `Dziś ${time}`;
  const wd = WD[d.getDay()];
  return `${wd.charAt(0).toUpperCase()}${wd.slice(1)} ${d.toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' })}, ${time}`;
}

/** 23. Historia zmian planu z przywróceniem wersji. */
export function HistoryModal({ plan, onClose }: { plan: Plan; onClose: () => void }) {
  const { db, apply } = useStore();
  const versions = versionsOf(db, plan.id);
  // najnowszy wpis to obecna wersja, chyba że plan zmienił się potem poza historią: wtedy też da się do niego wrócić
  const topIsNow = !!versions[0] && isCurrentVersion(plan, versions[0]);
  const isNow = (id: string) => topIsNow && id === versions[0].id;
  const [sel, setSel] = useState<string | null>(versions[topIsNow ? 1 : 0]?.id ?? null);
  const today = todayISO();
  const v = versions.find((x) => x.id === sel && !isNow(x.id));
  const diff = useMemo(() => (v ? versionDiff(plan, v) : null), [plan, v]);
  const restore = async () => {
    if (!v) return;
    const next = restoredPlan(plan, v);
    const day = new Date(v.at).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' });
    if (await apply([...savePlan(db, next), ...recordVersion(db, plan, next, `Przywrócono wersję z ${day}`)], `Przywrócono wersję z ${day}. Poprzednia zostaje w historii.`)) onClose();
  };
  return (
    <Modal title="Historia zmian" onClose={onClose} onSubmit={v ? restore : undefined} submitLabel="Przywróć wersję" wide>
      {versions.length === 0 ? (
        <p className="muted">
          Historia zacznie się od pierwszej większej zmiany planu: zamiany ćwiczenia, zmiany ciężarów, progresji, przesunięcia albo zapisu w edytorze. Każdą taką zmianę będzie można tu cofnąć.
        </p>
      ) : (
        <>
          {!topIsNow && <p className="muted small">Plan zmienił się po ostatnim wpisie. Przy przywracaniu obecny stan też trafi do historii.</p>}
          <ul className="r10-hist" aria-label="Wersje planu">
            {versions.map((x) => (
              <li key={x.id}>
                <button type="button" className={`r10-hist-row ${x.id === sel && !isNow(x.id) ? 'on' : ''}`} disabled={isNow(x.id)} aria-pressed={x.id === sel && !isNow(x.id)} onClick={() => setSel(x.id)}>
                  <span className="r10-hist-dot" aria-hidden="true" />
                  <span className="r10-hist-body">
                    <span className="muted small">
                      {whenText(x.at, today)}
                      {isNow(x.id) ? ' · obecna wersja' : ''}
                    </span>
                    <span className="r10-hist-label">{x.label}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {v && diff && (
            <div className="r10-preview" aria-live="polite">
              <div className="r10-preview-head">
                <strong>Wersja z {new Date(v.at).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' })}</strong>
                <Tag tone="muted">podgląd</Tag>
              </div>
              {diff.rows.length === 0 && diff.notes.length === 0 ? (
                <p className="muted small">Ta wersja nie różni się od obecnej w ćwiczeniach, seriach ani ciężarach.</p>
              ) : (
                <>
                  <p className="small">Po przywróceniu zmieni się:</p>
                  <ul className="r10-rows">
                    {diff.rows.map((r, i) => (
                      <li key={i} className="r10-row">
                        <span className="r10-row-main">
                          {r.where}
                          <span className="muted small"> · {r.name}</span>
                        </span>
                        <span className="r10-ba">
                          <span className="pt-num muted">{r.from}</span>
                          <span aria-hidden="true">→</span>
                          <span className="pt-num">{r.to}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                  {diff.more > 0 && <p className="muted small">i {diff.more} {plural(diff.more, 'kolejna zmiana', 'kolejne zmiany', 'kolejnych zmian')}.</p>}
                  {diff.notes.map((t) => (
                    <p key={t} className="muted small">{t}</p>
                  ))}
                </>
              )}
              <p className="muted small">Obecna wersja zostaje w historii, nic nie przepada. Wykonane treningi są nietknięte.</p>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
