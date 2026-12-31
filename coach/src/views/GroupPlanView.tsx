import { useMemo, useState } from 'react';
import { Empty, Field, Icon, Modal, Tag } from '../components/ui';
import type { Client, Group, GroupExercise, GroupPlan } from '../domain';
import { put } from '../data/db';
import { useStore } from '../data/store';
import { plural, uid } from '../format';
import { todayISO } from '../lib/dates';
import { addExercise, clearException, exLine, exceptionFor, exceptionText, memberCell, newGroupPlan, planWeek, removeExercise, setException, setLoad, setLoadForAll, stepLoad, updateExercise } from '../lib/groupPlan';
import { firstName } from '../lib/groups';
import { fmtLast, lastExerciseLog } from '../lib/lastResult';
import { GroupTop } from './groupBits';

/* Plan grupy (96): ćwiczenia i serie raz dla wszystkich, w każdym wierszu własny ciężar osoby, wyjątek tylko dla jednej osoby. */

type ExForm = { id?: string; name: string; sets: string; reps: string; rest: string; timed: boolean; noLoad: boolean; start: string };

export function GroupPlanView({ group, onBack }: { group: Group; onBack: () => void }) {
  const { db, apply, ask } = useStore();
  const today = todayISO();
  const [plan, setPlan] = useState<GroupPlan | undefined>(group.plan);
  const [dirty, setDirty] = useState(false);
  const [wid, setWid] = useState(group.plan?.workouts[0]?.id ?? '');
  const [sel, setSel] = useState<{ exId: string; clientId: string } | null>(null);
  const [exc, setExc] = useState<{ swap: string; load: string; note: string } | null>(null);
  const [form, setForm] = useState<ExForm | null>(null);
  const [meta, setMeta] = useState(false);
  const people = group.memberIds.map((id) => db.clients.find((c) => c.id === id)).filter((c): c is Client => !!c);
  const n = people.length;
  const change = (p: GroupPlan) => {
    setPlan(p);
    setDirty(true);
  };
  const save = async () => {
    if (!plan) return;
    if (await apply([put('groups', { ...group, plan: { ...plan, updatedAt: new Date().toISOString() } })], `Plan zapisany dla ${n} ${plural(n, 'osoby', 'osób', 'osób')}.`)) setDirty(false);
  };
  const back = async () => {
    if (dirty && !(await ask('Masz niezapisane zmiany w planie grupy. Wyjść bez zapisu?', { confirm: 'Wyjdź bez zapisu' }))) return;
    onBack();
  };

  if (!plan)
    return (
      <>
        <GroupTop back={group.name} onBack={onBack} title="Plan grupy" />
        <Empty>Grupa nie ma jeszcze planu. Ćwiczenia i serie ustawisz raz dla wszystkich, a każda osoba dostanie w tym samym wierszu swój ciężar.</Empty>
        <button
          type="button"
          className="btn btn-primary btn-block"
          onClick={() => {
            const p = newGroupPlan('Plan grupy', today, uid);
            change(p);
            setWid(p.workouts[0].id);
            setMeta(true);
          }}
        >
          Utwórz plan
        </button>
      </>
    );

  const workout = plan.workouts.find((w) => w.id === wid) ?? plan.workouts[0];
  const week = planWeek(plan, today);
  const selEx = sel ? plan.workouts.flatMap((w) => w.exercises).find((e) => e.id === sel.exId) : undefined;
  const selWho = sel ? people.find((c) => c.id === sel.clientId) : undefined;
  const selCell = sel && selEx ? memberCell(plan, selEx, sel.clientId) : undefined;
  const editor = sel && selEx && selWho && selCell && (
        <div className="grp-editor" role="region" aria-label="Ciężar jednej osoby">
          <div className="between">
            <b>
              {firstName(selWho.name)} · {selEx.name.toLowerCase()}
            </b>
            <LastHint clientId={selWho.id} name={selCell.exception?.swapName ?? selEx.name} />
          </div>
          {selCell.exception && !exc ? (
            <p className="small">
              Wyjątek: {exceptionText(plan, selCell.exception)}{' '}
              <button type="button" className="link" onClick={() => change(clearException(plan, selCell.exception!.id))}>
                usuń wyjątek
              </button>
            </p>
          ) : !exc ? (
            <div className="grp-step">
              <button type="button" className="btn btn-secondary" onClick={() => change(setLoad(plan, selEx.id, selWho.id, stepLoad(selCell.load, -2.5)))} aria-label="Mniej o 2,5 kg">
                −2,5
              </button>
              <label className="grp-step-val">
                <input className="input" inputMode="decimal" value={selCell.load.replace('.', ',')} onChange={(e) => change(setLoad(plan, selEx.id, selWho.id, e.target.value))} aria-label={`Ciężar: ${firstName(selWho.name)}`} placeholder="?" />
                <span>kg</span>
              </label>
              <button type="button" className="btn btn-secondary" onClick={() => change(setLoad(plan, selEx.id, selWho.id, stepLoad(selCell.load, 2.5)))} aria-label="Więcej o 2,5 kg">
                +2,5
              </button>
            </div>
          ) : (
            <div className="grp-excform">
              <Field label="Zamiast tego (puste = pomija ćwiczenie)" wide>
                <input className="input" value={exc.swap} maxLength={80} onChange={(e) => setExc({ ...exc, swap: e.target.value })} placeholder="np. Hip thrust" list="grp-lib" />
              </Field>
              <Field label="Ciężar zamiennika (kg)">
                <input className="input" inputMode="decimal" value={exc.load} maxLength={12} onChange={(e) => setExc({ ...exc, load: e.target.value })} />
              </Field>
              <Field label="Powód (widzi tylko ta osoba i Ty)">
                <input className="input" value={exc.note} maxLength={200} onChange={(e) => setExc({ ...exc, note: e.target.value })} placeholder="np. odcinek lędźwiowy" />
              </Field>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  change(setException(plan, { clientId: selWho.id, exId: selEx.id, swapName: exc.swap, swapLoad: exc.load, note: exc.note }));
                  setExc(null);
                }}
              >
                Ustaw wyjątek: {firstName(selWho.name)}
              </button>
            </div>
          )}
          <div className="chips">
            <button type="button" className={`chip${!exc ? ' active' : ''}`} onClick={() => setExc(null)}>
              tylko {firstName(selWho.name)}
            </button>
            <button
              type="button"
              className={`chip${exc ? ' active' : ''}`}
              onClick={() => {
                const cur = exceptionFor(plan, selEx.id, selWho.id);
                setExc({ swap: cur?.swapName ?? '', load: cur?.swapLoad ?? '', note: cur?.note ?? '' });
              }}
            >
              wyjątek…
            </button>
          </div>
          <datalist id="grp-lib">
            {db.library.slice(0, 400).map((l) => (
              <option key={l.id} value={l.name} />
            ))}
          </datalist>
        </div>
      );
  const pick = (exId: string, clientId: string) => {
    setSel(sel?.exId === exId && sel.clientId === clientId ? null : { exId, clientId });
    setExc(null);
  };
  const saveForm = () => {
    if (!form || !workout) return;
    const name = form.name.trim().slice(0, 80);
    if (!name) return;
    const ex: Omit<GroupExercise, 'id'> = { name, sets: form.sets.trim() || '3', reps: form.reps.trim() || '10', ...(form.rest.trim() ? { rest: form.rest.trim() } : {}), ...(form.timed ? { timed: true } : {}), ...(form.noLoad ? { noLoad: true } : {}) };
    if (form.id) change(updateExercise(plan, form.id, { ...ex, rest: ex.rest, timed: ex.timed, noLoad: ex.noLoad }));
    else {
      const id = uid();
      const p = addExercise(plan, workout.id, ex, id);
      change(form.start.trim() && !form.noLoad ? setLoadForAll(p, id, group.memberIds, form.start) : p);
    }
    setForm(null);
  };

  return (
    <>
      <GroupTop
        back={group.name}
        onBack={() => void back()}
        title={plan.name}
        sub={
          <>
            Plan{week ? ` · tydzień ${week.week} z ${week.of}` : ''} ·{' '}
            <button type="button" className="link" onClick={() => setMeta(true)}>
              ustawienia planu
            </button>
          </>
        }
        action={<Tag tone="neutral">{n} {plural(n, 'osoba', 'osoby', 'osób')}</Tag>}
      />
      <div className="chips grp-wtabs" role="tablist" aria-label="Jednostki planu">
        {plan.workouts.map((w) => (
          <button key={w.id} type="button" role="tab" aria-selected={w.id === workout?.id} className={`chip${w.id === workout?.id ? ' active' : ''}`} onClick={() => (setWid(w.id), setSel(null))}>
            {w.name}
          </button>
        ))}
      </div>
      {n === 0 ? <p className="small muted">Grupa nie ma jeszcze osób: dodaj je w karcie grupy, żeby wpisać ciężary.</p> : <p className="small muted">Dotknij ciężaru, żeby zmienić go tylko u tej osoby.</p>}

      <div className="card grp-plan">
        {workout?.exercises.length === 0 && <p className="small muted">Ta jednostka nie ma jeszcze ćwiczeń.</p>}
        {workout?.exercises.map((ex) => (
          <section key={ex.id} className="grp-ex">
            <button type="button" className="grp-ex-head" onClick={() => setForm({ id: ex.id, name: ex.name, sets: ex.sets, reps: ex.reps, rest: ex.rest ?? '', timed: !!ex.timed, noLoad: !!ex.noLoad, start: '' })} title="Zmień ćwiczenie">
              <b>{ex.name}</b>
              <span className="small muted">
                {exLine(ex)}
                {ex.noLoad ? ' · wszyscy tak samo' : ''}
              </span>
            </button>
            {ex.noLoad ? (
              <p className="small muted">Bez ciężaru, jedna wartość dla grupy.</p>
            ) : (
              <div className="grp-loads">
                {people.map((c) => {
                  const cell = memberCell(plan, ex, c.id);
                  const on = sel?.exId === ex.id && sel.clientId === c.id;
                  return (
                    <button key={c.id} type="button" className={`grp-load${cell.exception ? ' exc' : ''}${on ? ' on' : ''}`} aria-pressed={on} onClick={() => pick(ex.id, c.id)}>
                      <span className="small">{firstName(c.name)}</span>
                      <b>{cell.text}</b>
                    </button>
                  );
                })}
              </div>
            )}
            {sel?.exId === ex.id && editor}
          </section>
        ))}
      </div>

      <div className="card grp-exc">
        <div className="between">
          <h3>Wyjątki</h3>
          {!!plan.exceptions?.length && <Tag tone="warn">{plan.exceptions.length}</Tag>}
        </div>
        {!plan.exceptions?.length && <p className="small muted">Brak wyjątków. Wyjątek (uraz, zamiennik) ustawisz po dotknięciu ciężaru osoby.</p>}
        {plan.exceptions?.map((x) => (
          <p key={x.id} className="grp-exc-row">
            <span className="grow">
              <b>{firstName(people.find((c) => c.id === x.clientId)?.name ?? 'Osoba spoza składu')}:</b> {exceptionText(plan, x)}
            </span>
            <button type="button" className="icon-btn" aria-label="Usuń wyjątek" onClick={() => change(clearException(plan, x.id))}>
              <Icon name="x" size={16} />
            </button>
          </p>
        ))}
        {!!plan.exceptions?.length && <p className="small muted">Wyjątek zostaje do odwołania i przechodzi na kolejne tygodnie.</p>}
      </div>

      <div className="grp-actions">
        <button type="button" className="btn btn-secondary" onClick={() => setForm({ name: '', sets: '3', reps: '10', rest: '', timed: false, noLoad: false, start: '' })} disabled={!workout}>
          + Ćwiczenie
        </button>
        <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={!dirty}>
          {dirty ? `Zapisz dla ${n} ${plural(n, 'osoby', 'osób', 'osób')}` : 'Zapisane'}
        </button>
      </div>

      {form && (
        <Modal
          title={form.id ? 'Ćwiczenie w planie grupy' : 'Nowe ćwiczenie'}
          onClose={() => setForm(null)}
          onSubmit={saveForm}
          submitLabel={form.id ? 'Gotowe' : 'Dodaj'}
          extraActions={
            form.id && (
              <button
                type="button"
                className="btn btn-ghost btn-sm grp-danger"
                onClick={() => {
                  change(removeExercise(plan, form.id!));
                  setSel(null);
                  setForm(null);
                }}
              >
                Usuń ćwiczenie
              </button>
            )
          }
        >
          <Field label="Ćwiczenie" wide>
            <input className="input" value={form.name} maxLength={80} onChange={(e) => setForm({ ...form, name: e.target.value })} list="grp-lib2" autoFocus={!form.id} placeholder="np. Przysiad ze sztangą" />
          </Field>
          <datalist id="grp-lib2">
            {db.library.slice(0, 400).map((l) => (
              <option key={l.id} value={l.name} />
            ))}
          </datalist>
          <Field label="Serie">
            <input className="input" inputMode="numeric" value={form.sets} maxLength={4} onChange={(e) => setForm({ ...form, sets: e.target.value })} />
          </Field>
          <Field label={form.timed ? 'Czas serii (s)' : 'Powtórzenia'}>
            <input className="input" value={form.reps} maxLength={12} onChange={(e) => setForm({ ...form, reps: e.target.value })} />
          </Field>
          <Field label="Przerwa (np. 2:30)">
            <input className="input" value={form.rest} maxLength={8} onChange={(e) => setForm({ ...form, rest: e.target.value })} />
          </Field>
          {!form.id && !form.noLoad && (
            <Field label="Ciężar na start dla wszystkich (kg)" hint="Potem zmienisz go u każdej osoby osobno.">
              <input className="input" inputMode="decimal" value={form.start} maxLength={8} onChange={(e) => setForm({ ...form, start: e.target.value })} />
            </Field>
          )}
          <label className="tp-check">
            <input type="checkbox" checked={form.timed} onChange={(e) => setForm({ ...form, timed: e.target.checked })} />
            <span>Na czas (np. deska)</span>
          </label>
          <label className="tp-check">
            <input type="checkbox" checked={form.noLoad} onChange={(e) => setForm({ ...form, noLoad: e.target.checked })} />
            <span>Bez ciężaru, jedna wartość dla całej grupy</span>
          </label>
        </Modal>
      )}
      {meta && <PlanMetaModal plan={plan} onClose={() => setMeta(false)} onSave={(p) => (change(p), setMeta(false), !p.workouts.some((w) => w.id === wid) && setWid(p.workouts[0]?.id ?? ''))} />}
    </>
  );
}

/** „ostatnio 27,5×6”: ostatni zapisany wynik tej osoby w tym ćwiczeniu (z jej treningów). */
function LastHint({ clientId, name }: { clientId: string; name: string }) {
  const { db } = useStore();
  const last = useMemo(() => {
    const log = lastExerciseLog(db.sessions.filter((s) => s.clientId === clientId), name);
    const best = [...log].sort((a, b) => (b.load ?? 0) - (a.load ?? 0))[0];
    return fmtLast(best);
  }, [db.sessions, clientId, name]);
  return last ? <span className="small muted">ostatnio {last}</span> : null;
}

function PlanMetaModal({ plan, onClose, onSave }: { plan: GroupPlan; onClose: () => void; onSave: (p: GroupPlan) => void }) {
  const { toast } = useStore();
  const [name, setName] = useState(plan.name);
  const [weeks, setWeeks] = useState(String(plan.weeks ?? 8));
  const [start, setStart] = useState(plan.startDate ?? todayISO());
  const [ws, setWs] = useState(plan.workouts.map((w) => ({ id: w.id, name: w.name })));
  return (
    <Modal
      title="Ustawienia planu grupy"
      onClose={onClose}
      submitLabel="Gotowe"
      onSubmit={() => {
        const list = ws.filter((w) => w.name.trim());
        if (!list.length) return toast('Plan musi mieć co najmniej jedną jednostkę.');
        const gone = plan.workouts.filter((w) => !list.some((x) => x.id === w.id)).flatMap((w) => w.exercises.map((e) => e.id));
        onSave({
          ...plan,
          name: name.trim().slice(0, 60) || 'Plan grupy',
          weeks: Math.max(1, Math.min(52, Math.round(Number(weeks)) || 8)),
          startDate: start || undefined,
          workouts: list.map((x) => ({ id: x.id, name: x.name.trim().slice(0, 40), exercises: plan.workouts.find((w) => w.id === x.id)?.exercises ?? [] })),
          exceptions: (plan.exceptions ?? []).filter((x) => !gone.includes(x.exId)),
        });
      }}
    >
      <Field label="Nazwa planu" wide>
        <input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Ile tygodni">
        <input className="input" type="number" inputMode="numeric" min={1} max={52} value={weeks} onChange={(e) => setWeeks(e.target.value)} />
      </Field>
      <Field label="Start">
        <input className="input" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
      </Field>
      <div className="grp-slots">
        <span className="eyebrow">Jednostki (np. A – Siła dół)</span>
        {ws.map((w, i) => (
          <div key={w.id} className="grp-slot two">
            <input className="input" value={w.name} maxLength={40} onChange={(e) => setWs((x) => x.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))} aria-label={`Nazwa jednostki ${i + 1}`} />
            <button type="button" className="icon-btn" aria-label="Usuń jednostkę" onClick={() => setWs((x) => x.filter((_, j) => j !== i))} disabled={ws.length <= 1}>
              <Icon name="x" size={16} />
            </button>
          </div>
        ))}
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setWs((x) => [...x, { id: uid(), name: String.fromCharCode(65 + (x.length % 26)) }])}>
          + Dodaj jednostkę
        </button>
        <p className="small muted">Usunięcie jednostki usuwa jej ćwiczenia i wyjątki (dopiero po „Zapisz” w planie).</p>
      </div>
    </Modal>
  );
}
