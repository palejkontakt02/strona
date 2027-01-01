import { useState } from 'react';
import { Field, Modal, Seg, Tag } from '../components/ui';
import type { Client, Plan, PlanWorkout } from '../domain';
import { addExtraWorkout, clientById, plansOf, savePlan, sessionsOf } from '../data/ops';
import { useStore } from '../data/store';
import { fmtDate, fmtDay, plural } from '../format';
import { nextMonday } from '../lib/analytics';
import { addDays, todayISO, weekStart } from '../lib/dates';
import { planSequence } from '../lib/plan';
import { COPY_DEFAULTS, copyPlanTo, copyPreview, copyWorkout, type CopyOptions, type MaxFn } from '../lib/planCopy';
import { normName } from '../lib/progressMuscles';
import { currentMax } from '../lib/strength';
import { ClientSelect } from './ModalHost';

const fmt = (v: number) => String(Math.round(v * 10) / 10).replace('.', ',');
const WHAT = ['Cały plan', 'Jedna jednostka'] as const;
const WHEN = ['Kiedy chce', 'Na dzień'] as const;

/**
 * „Kopiuj do…”: plan albo jednostka treningowa podopiecznego dla innej osoby, z ciężarami przeliczonymi
 * na jej maksy (ten sam % maksa). Podgląd ćwiczenie po ćwiczeniu; bez danych: „wpisz ręcznie” (albo wpisz maks.).
 * Zapis: plan jak „od innego podopiecznego” (start w poniedziałek), jednostka jak „Zadaj trening” (poza planem).
 */
export function CopyToModal({ client, plan, workout, onClose }: { client: Client; plan?: Plan; workout?: PlanWorkout; onClose: () => void }) {
  const { db, apply, toast } = useStore();
  const today = todayISO();
  const [target, setTarget] = useState('');
  const [what, setWhat] = useState<(typeof WHAT)[number]>(plan ? 'Cały plan' : 'Jedna jednostka');
  const steps = plan ? planSequence(plan) : [];
  const [pick, setPick] = useState(workout?.id ?? steps[0]?.workout.id ?? '');
  const [opts, setOpts] = useState<CopyOptions>(COPY_DEFAULTS);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [start, setStart] = useState(nextMonday(today));
  const [active, setActive] = useState(false);
  const [when, setWhen] = useState<(typeof WHEN)[number]>('Kiedy chce');
  const [day, setDay] = useState(addDays(today, 1));

  const dst = clientById(db, target);
  const maxFn = (c: Client | undefined): MaxFn => {
    if (!c) return () => null;
    const ss = sessionsOf(db, c.id);
    const cache = new Map<string, number | null>();
    return (name) => {
      if (!cache.has(name)) cache.set(name, currentMax(ss, c.tests ?? [], name.trim())?.value ?? null);
      return cache.get(name)!;
    };
  };
  const src = maxFn(client);
  const dstMax = maxFn(dst);
  const override = Object.fromEntries(
    Object.entries(typed)
      .map(([k, v]) => [k, parseFloat(v.replace(',', '.'))] as const)
      .filter(([, v]) => v > 0),
  );
  const one = what === 'Jedna jednostka' ? (workout ?? steps.find((x) => x.workout.id === pick)?.workout) : undefined;
  const source = one ? [one] : (plan?.weeks.flatMap((w) => w.workouts) ?? []);
  const rows = dst ? copyPreview(source, src, dstMax, opts, override) : [];
  const manual = rows.filter((r) => r.manual).length;
  const first = (dst?.name ?? '').split(' ')[0];
  const from1 = client.name.split(' ')[0];

  const save = async () => {
    if (!dst) return toast('Wybierz, dla kogo kopia.');
    if (dst.id === client.id) return toast('To ta sama osoba. Wybierz kogoś innego.');
    if (one) {
      if (when === 'Na dzień' && (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < today)) return toast('Wybierz dzień od dziś.');
      const date = when === 'Na dzień' ? day : undefined;
      const k = { ...copyWorkout(one, src, dstMax, opts, override), day: undefined, date, assignedAt: date ? today : undefined };
      if (await apply(addExtraWorkout(db, dst.id, k), `Skopiowano „${k.name}”: ${dst.name}${date ? ` na ${fmtDay(date)}` : ''}${manual ? `. Ciężar do wpisania: ${manual} ${plural(manual, 'ćwiczenie', 'ćwiczenia', 'ćwiczeń')}` : ''}.`)) onClose();
      return;
    }
    if (!plan) return;
    const has = plansOf(db, dst.id).length > 0;
    const out = copyPlanTo(plan, dst.id, src, dstMax, opts, today, active || !has, weekStart(start || today), override);
    if (await apply(savePlan(db, out), `Plan „${out.name}” skopiowany: ${dst.name}, start ${fmtDate(out.startDate)}${manual ? `. Ciężar do wpisania: ${manual} ${plural(manual, 'ćwiczenie', 'ćwiczenia', 'ćwiczeń')}` : ''}.`)) onClose();
  };

  return (
    <Modal title="Kopiuj do innej osoby" onClose={onClose} onSubmit={save} submitLabel={one ? 'Kopiuj trening' : 'Kopiuj plan'}>
      <p className="muted small">
        Kilogramy przeliczone na maksy nowej osoby: ten sam procent maksa (test 1RM albo szacowany maks. z treningów). Zapis w % zostaje i liczy się sam.
      </p>
      <Field label="Dla kogo">
        <ClientSelect value={target} onChange={setTarget} searchable />
      </Field>
      {plan && !workout && (
        <div className="field">
          <span>Co kopiujesz</span>
          <Seg options={WHAT} value={what} onChange={setWhat} label="Co kopiujesz" />
          {what === 'Jedna jednostka' && (
            <select className="input" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Jednostka z planu">
              {steps.map((x) => (
                <option key={x.workout.id} value={x.workout.id}>
                  {x.week.name} · {x.workout.name}
                </option>
              ))}
            </select>
          )}
        </div>
      )}
      <div className="cp-opts">
        <label className="check">
          <input type="checkbox" checked={opts.round} onChange={(e) => setOpts({ ...opts, round: e.target.checked })} /> Zaokrąglaj do 2,5 kg
        </label>
        <label className="check">
          <input type="checkbox" checked={opts.keepReps} onChange={(e) => setOpts({ ...opts, keepReps: e.target.checked })} /> Zostaw powtórzenia
        </label>
      </div>
      {dst && (
        <div className="cp-preview">
          <span className="eyebrow">Podgląd · {from1} → {first}</span>
          <ul className="cp-list">
            {rows.map((r) => (
              <li key={r.name} className={`cp-row ${r.manual ? 'is-manual' : ''}`}>
                <div className="cp-row-head">
                  <b>{r.name}</b>
                  {r.manual && <Tag tone="warn">wpisz ręcznie</Tag>}
                </div>
                {r.same ? (
                  <span className="muted small">
                    {r.pct ? `w % maksa, przeliczy się samo${r.dstMax ? ` · maks. ${first} ${fmt(r.dstMax)} kg` : ' · brak maksa, ciężar dobierze się z RPE'}` : 'bez zmian, bez kg do przeliczenia'}
                  </span>
                ) : (
                  <>
                    <span className="small cp-loads">
                      {r.from.join(', ')} kg <span aria-hidden="true">→</span> <b>{r.manual ? 'puste' : `${r.to.join(', ')} kg`}</b>
                    </span>
                    <span className="muted small">
                      maks.: {from1} {r.srcMax ? `${fmt(r.srcMax)} kg` : 'brak danych'} → {first} {r.dstMax ? `${fmt(r.dstMax)} kg${r.ratio ? ` (${Math.round(r.ratio * 100)}%)` : ''}` : 'brak danych'}
                    </span>
                    {(r.manual || typed[normName(r.name)] != null) && r.srcMax != null && (
                      <label className="cp-max small">
                        <span>Maks. nowej osoby (kg)</span>
                        <input className="input" inputMode="decimal" value={typed[normName(r.name)] ?? ''} placeholder="np. 80" onChange={(e) => setTyped({ ...typed, [normName(r.name)]: e.target.value })} aria-label={`Maks. ${first}: ${r.name}`} />
                      </label>
                    )}
                  </>
                )}
              </li>
            ))}
            {rows.length === 0 && <li className="muted small">Brak ćwiczeń do skopiowania.</li>}
          </ul>
        </div>
      )}
      {one ? (
        <div className="field">
          <span>Na kiedy</span>
          <Seg options={WHEN} value={when} onChange={setWhen} label="Na kiedy" />
          {when === 'Na dzień' && <input className="input" type="date" value={day} min={today} onChange={(e) => setDay(e.target.value)} aria-label="Dzień" />}
          <span className="muted small">Trafi do treningów poza planem tej osoby. Plan zostaje bez zmian.</span>
        </div>
      ) : (
        <>
          <Field label="Start (poniedziałek)">
            <input className="input" type="date" value={start} onChange={(e) => setStart(e.target.value)} aria-label="Start planu" />
          </Field>
          <label className="check">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Ustaw jako aktywny plan (dotychczasowy przestanie być aktywny)
          </label>
        </>
      )}
    </Modal>
  );
}
