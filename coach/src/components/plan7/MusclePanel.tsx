import { useState } from 'react';
import { useStore } from '../../data/store';
import { put } from '../../data/db';
import { useCan } from '../../data/access';
import type { Client, PlanExercise, PlanWeek, SetGroup } from '../../domain';
import { hasTargets, parseTarget, targetScale, targetState, type MuscleTargets } from '../../lib/muscleTargets';
import { checkLabel, exerciseWorkSets, weekVolume } from '../../lib/planCheck';
import { MUSCLES, musclesOf, type Muscle } from '../../lib/progressMuscles';
import { withWorkCount, workCount } from '../../lib/workSets';
import { Sheet } from '../Sheet';
import { Icon } from '../ui';
import '../../styles/plan-b7.css';

const nf = (v: number) => String(Math.round(v * 10) / 10).replace('.', ',');
const label = (m: Muscle) => checkLabel(m).replace(/ \(.*\)/, '');
const OPEN = 'fitowa-pe-muscles';

/** Cel serii na partię: serie tygodnia po lewej, paski z nawiasem celu po prawej; pasek rośnie razem z dodaną serią. */
export function MusclePanel({ client, week, index, onGroups }: { client: Client; week: PlanWeek; index: number; onGroups: (ki: number, exId: string, groups: SetGroup[]) => void }) {
  const [open, setOpenState] = useState(() => {
    try {
      return localStorage.getItem(OPEN) === '1';
    } catch {
      return false;
    }
  });
  const setOpen = (v: boolean) => {
    setOpenState(v);
    try {
      localStorage.setItem(OPEN, v ? '1' : '0');
    } catch {
      // tylko w pamięci
    }
  };
  const [edit, setEdit] = useState(false);
  const canEdit = !useCan().staff;
  const t = client.muscleTargets;
  const on = hasTargets(t);
  const vol = weekVolume(week, index);
  if (!vol.total) return null;
  const rows = on ? MUSCLES.filter((m) => t[m]) : [];
  const off = rows.map((m) => ({ m, s: targetState(vol.sets[m], t![m]!) })).filter((x) => x.s.kind !== 'ok');
  const scale = on ? targetScale(vol.sets, t) : 16;
  const low = new Set(rows.filter((m) => targetState(vol.sets[m], t![m]!).kind === 'lo'));
  const helps = (e: PlanExercise) => {
    const x = musclesOf(e.name);
    return [...x.primary, ...x.secondary].some((m) => low.has(m));
  };
  return (
    <section className="p7 p7-vol-box">
      <button type="button" className="p7-vol-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name={open ? 'chevD' : 'chevR'} size={18} />
        <b>Serie na partię</b>
        <span className="muted small">
          {!on ? `${vol.total} serii roboczych, cel nieustawiony` : off.length ? off.slice(0, 2).map((x) => `${label(x.m)}: ${x.s.text}`).join(', ') + (off.length > 2 ? ` i ${off.length - 2} więcej` : '') : 'wszystko w celu'}
        </span>
      </button>
      {open && (
        <div className="p7-vol-body">
          <div className="between">
            <h3 className="p7-disp">{week.name}</h3>
            <span className="muted small">serie robocze</span>
          </div>
          <div className="p7-vol">
            <div className="p7-vol-list">
              {week.workouts.map((k, ki) => {
                const ex = k.exercises.filter((e) => exerciseWorkSets(e) > 0);
                if (!ex.length) return null;
                return (
                  <div key={k.id}>
                    <div className="p7-mini">{k.name}</div>
                    {ex.map((e) => {
                      const n = workCount(e);
                      return (
                        <div key={e.id} className={`p7-vol-ex ${helps(e) ? 'is-on' : ''}`}>
                          <span>{e.name}</span>
                          <span className="p7-stp">
                            <button type="button" aria-label={`Mniej serii: ${e.name}`} disabled={n <= 1} onClick={() => onGroups(ki, e.id, withWorkCount(e.groups, n - 1))}>
                              −
                            </button>
                            <b className="p7-roll" aria-label={`${n} serii`}>
                              <span key={n}>{n}</span>
                            </b>
                            <button type="button" aria-label={`Więcej serii: ${e.name}`} disabled={n >= 20} onClick={() => onGroups(ki, e.id, withWorkCount(e.groups, n + 1))}>
                              +
                            </button>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
            <div className="p7-vol-bars">
              {!on && <p className="muted small">Ustaw zakres serii dla tej osoby, a zobaczysz, czego brakuje i czego jest za dużo.</p>}
              {rows.map((m) => {
                const v = vol.sets[m];
                const x = t![m]!;
                const s = targetState(v, x);
                const p = (n: number) => `${(n / scale) * 100}%`;
                return (
                  <div key={m} className={`p7-rg is-${s.kind}`}>
                    <div className="between">
                      <b>{label(m)}</b>
                      <span>{s.text}</span>
                    </div>
                    <div className="p7-rg-t" role="img" aria-label={`${label(m)}: ${nf(v)} serii, cel od ${x.min} do ${x.max}`}>
                      <i style={{ width: p(v) }} />
                      <u style={{ left: p(x.min), width: `max(8px, ${p(x.max - x.min)})` }} />
                    </div>
                    <div className="p7-rg-l" aria-hidden="true">
                      <em>{nf(v)}</em>
                      {x.min > 0 && x.min / scale > 0.1 && <small style={{ left: p(x.min) }}>{x.min}</small>}
                      {x.max > x.min && <small style={{ left: p(x.max) }}>{x.max}</small>}
                    </div>
                  </div>
                );
              })}
              <p className="p7-mini">Gdy partia tylko pomaga, seria liczy się w połowie.</p>
              {canEdit && (
                <button type="button" className={`btn btn-sm ${on ? 'btn-ghost' : 'btn-secondary'}`} onClick={() => setEdit(true)}>
                  {on ? 'Zmień cele' : 'Ustaw cele'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      {edit && <TargetsSheet client={client} onClose={() => setEdit(false)} />}
    </section>
  );
}

function TargetsSheet({ client, onClose }: { client: Client; onClose: () => void }) {
  const { apply, latestDb } = useStore();
  const [v, setV] = useState<Record<string, [string, string]>>(() => Object.fromEntries(MUSCLES.map((m) => [m, client.muscleTargets?.[m] ? [String(client.muscleTargets[m]!.min), String(client.muscleTargets[m]!.max)] : ['', '']])));
  const save = async () => {
    const now = latestDb().clients.find((c) => c.id === client.id);
    if (!now) return;
    const t: MuscleTargets = {};
    for (const m of MUSCLES) {
      const x = parseTarget(v[m][0], v[m][1]);
      if (x) t[m] = x;
    }
    if (await apply([put('clients', { ...now, muscleTargets: hasTargets(t) ? t : undefined })], 'Cele serii zapisane.')) onClose();
  };
  return (
    <Sheet label="Cele serii na partię" onClose={onClose}>
      <div className="p7 p7-targets" onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
          e.preventDefault();
          void save();
        }
      }}>
        <div className="between">
          <span className="eyebrow">{client.name}</span>
          <button type="button" className="icon-btn" aria-label="Zamknij" onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        <h2 className="p7-disp">Serie na tydzień</h2>
        <p className="muted small">Od ilu do ilu serii w tygodniu chcesz dać tej osobie. To Twoja decyzja, a nie norma medyczna. Puste pola: bez celu.</p>
        <div className="p7-targets-grid">
          <span />
          <span className="muted small">od</span>
          <span className="muted small">do</span>
          {MUSCLES.map((m) => (
            <div key={m} className="p7-targets-row">
              <b>{label(m)}</b>
              {([0, 1] as const).map((i) => (
                <input key={i} className="input" inputMode="numeric" maxLength={2} value={v[m][i]} aria-label={`${label(m)}, ${i ? 'do' : 'od'}`} onChange={(e) => setV({ ...v, [m]: i ? [v[m][0], e.target.value] : [e.target.value, v[m][1]] })} />
              ))}
            </div>
          ))}
        </div>
        <button type="button" className="btn btn-primary btn-block" onClick={() => void save()}>
          Zapisz cele
        </button>
      </div>
    </Sheet>
  );
}
