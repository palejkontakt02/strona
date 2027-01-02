import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Card, Icon, IconBtn, Tag } from '../../components/ui';
import { Sheet } from '../../components/Sheet';
import { ReturnCriteria, ReturnSteps } from '../../components/ReturnSteps';
import type { Client } from '../../domain';
import { put } from '../../data/db';
import { sessionsOf } from '../../data/ops';
import { useStore } from '../../data/store';
import { fmtDay, uid } from '../../format';
import { todayISO } from '../../lib/dates';
import { PAIN_AREAS, painArea, painLabel } from '../../lib/painMap';
import {
  advanceStage,
  backStage,
  newReturnPlan,
  stageLabel,
  stageView,
  syncAutoText,
  toggleCriterion,
  withStages,
  type ReturnPlan,
  type RtpAuto,
  type RtpStage,
} from '../../lib/returnToPlay';

/**
 * „Plan powrotu” na karcie podopiecznego (Profil, a gdy trwa — także Przegląd): kontuzja, etapy z kryteriami przejścia,
 * podgląd z danych (ból z treningów, ciężar), przejście na kolejny etap. Zapis: client.returnPlan (podopieczny widzi).
 */
export function ReturnPlanCard({ client, overview }: { client: Client; overview?: boolean }) {
  const { db, apply, ask } = useStore();
  const plan = client.returnPlan;
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(false);
  if (overview && (!plan || plan.doneAt)) return null;

  const save = (p: ReturnPlan | undefined, msg?: string) => apply([put('clients', { ...client, returnPlan: p })], msg);
  const today = todayISO();
  const ctx = { sessions: sessionsOf(db, client.id), tests: client.tests, today };

  if (!plan)
    return (
      <Card title="Plan powrotu po kontuzji" className="rtp-card">
        {creating ? (
          <NewPlanForm client={client} onCancel={() => setCreating(false)} onSave={async (p) => void ((await save(p, 'Plan powrotu gotowy. Podopieczny widzi go na ekranie Dziś.')) && setCreating(false))} />
        ) : (
          <>
            <p className="muted small">Etapy powrotu z kryteriami przejścia (ból, zakres ruchu, ciężar). Podopieczny widzi, na którym jest etapie i co musi spełnić. Ból z treningów sprawdzamy automatycznie.</p>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setCreating(true)}>
              + Plan powrotu
            </button>
          </>
        )}
      </Card>
    );

  const view = stageView(plan, plan.stage, ctx);
  const where = plan.area ? painLabel({ area: plan.area, side: plan.side }) : '';
  const last = plan.stage >= plan.stages.length - 1;

  return (
    <Card
      title={
        <>
          Plan powrotu <Tag tone={plan.doneAt ? 'ok' : 'warn'}>{stageLabel(plan)}</Tag>
        </>
      }
      className="rtp-card"
      action={
        <span className="actions">
          {!plan.doneAt && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(true)}>
              <Icon name="edit" size={14} /> Etapy
            </button>
          )}
          <IconBtn
            icon="trash"
            label="Usuń plan powrotu"
            danger
            onClick={async () => {
              if (await ask('Usunąć plan powrotu? Podopieczny przestanie go widzieć.')) await save(undefined, 'Usunięto plan powrotu.');
            }}
          />
        </span>
      }
    >
      <p className="rtp-injury">
        <b>{plan.injury}</b>
        {where && <span className="muted"> · {where}</span>}
        <span className="muted"> · od {fmtDay(plan.start)}</span>
      </p>
      <ReturnSteps plan={plan} />
      {plan.doneAt ? (
        <div className="rtp-done">
          <p>
            <Icon name="trophy" size={16} tone="plum" /> Powrót zakończony {fmtDay(plan.doneAt)}.
          </p>
          <button type="button" className="link small" onClick={() => void save(backStage(plan), 'Plan wznowiony na ostatnim etapie.')}>
            Wznów ostatni etap
          </button>
        </div>
      ) : (
        <>
          <div className="rtp-stage">
            <div className="between">
              <h5>
                {plan.stage + 1}. {view.stage.name}
              </h5>
              <span className="muted small">
                {view.days}. dzień etapu · {view.met} z {view.total}
              </span>
            </div>
            {view.stage.goal && <p className="muted small">{view.stage.goal}</p>}
            <ReturnCriteria view={view} onToggle={(id) => void save(toggleCriterion(plan, plan.stage, id))} />
          </div>
          <div className="actions rtp-actions">
            {plan.stage > 0 && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void save(backStage(plan), 'Cofnięto o etap.')}>
                Cofnij etap
              </button>
            )}
            <span className="grow" />
            <button
              type="button"
              className={`btn btn-sm ${view.ready ? 'btn-primary' : 'btn-secondary'}`}
              onClick={async () => {
                if (!view.ready && !(await ask(`Spełnione ${view.met} z ${view.total} kryteriów. Przejść mimo to?`, { confirm: last ? 'Zakończ' : 'Przejdź', danger: false }))) return;
                await save(advanceStage(plan, today), last ? 'Powrót zakończony. Gratulacje!' : `Etap ${plan.stage + 2}: ${plan.stages[plan.stage + 1].name}.`);
              }}
            >
              {last ? 'Zakończ powrót' : `Przejdź na etap ${plan.stage + 2}`}
            </button>
          </div>
        </>
      )}
      {editing && <StagesEditor plan={plan} onClose={() => setEditing(false)} onSave={async (st) => void ((await save(withStages(plan, st), 'Zapisano etapy.')) && setEditing(false))} />}
    </Card>
  );
}

function NewPlanForm({ client, onCancel, onSave }: { client: Client; onCancel: () => void; onSave: (p: ReturnPlan) => void }) {
  const open = client.injuryLog.filter((i) => i.status !== 'wyleczony');
  const [injuryId, setInjuryId] = useState(open[0]?.id ?? '');
  const [injury, setInjury] = useState(open[0]?.name ?? '');
  const [area, setArea] = useState('');
  const [side, setSide] = useState<'' | 'L' | 'P'>('');
  const [start, setStart] = useState(todayISO());
  const sided = painArea(area)?.sided;
  return (
    <div className="rtp-form">
      {open.length > 0 && (
        <label className="field">
          <span>Uraz z historii</span>
          <select
            className="input"
            value={injuryId}
            onChange={(e) => {
              setInjuryId(e.target.value);
              const i = open.find((x) => x.id === e.target.value);
              if (i) setInjury(i.name);
            }}
          >
            {open.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name} ({fmtDay(i.date)})
              </option>
            ))}
            <option value="">Inny, wpiszę poniżej</option>
          </select>
        </label>
      )}
      <label className="field">
        <span>Kontuzja (opis)</span>
        <input className="input" value={injury} placeholder="np. Skręcenie kostki, ból kolana po bieganiu" onChange={(e) => setInjury(e.target.value)} />
      </label>
      <div className="rtp-form-row">
        <label className="field grow">
          <span>Miejsce (mapa ciała)</span>
          <select className="input" value={area} onChange={(e) => setArea(e.target.value)}>
            <option value="">Bez miejsca (ból ogólny)</option>
            {PAIN_AREAS.map((a) => (
              <option key={a.area} value={a.area}>
                {painLabel({ area: a.area })}
              </option>
            ))}
          </select>
        </label>
        {sided && (
          <label className="field">
            <span>Strona</span>
            <select className="input" value={side} onChange={(e) => setSide(e.target.value as '' | 'L' | 'P')}>
              <option value="">obie</option>
              <option value="L">lewa</option>
              <option value="P">prawa</option>
            </select>
          </label>
        )}
        <label className="field">
          <span>Start</span>
          <input className="input" type="date" value={start} onChange={(e) => setStart(e.target.value || todayISO())} />
        </label>
      </div>
      <p className="muted small">Zaczniemy od 4 etapów: Ochrona, Ruch bez bólu, Obciążanie, Powrót do pełnego treningu. Kryteria zmienisz później.</p>
      <div className="actions">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
          Anuluj
        </button>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => onSave(newReturnPlan({ injury, area: area || undefined, side: sided && side ? side : undefined, injuryId: injuryId || undefined, start }, uid))}
        >
          Utwórz plan
        </button>
      </div>
    </div>
  );
}

/**
 * Pole progu (liczba całkowita w zakresie). Podczas pisania wolno je wyczyścić i wpisać nową liczbę
 * (wcześniej puste pole od razu wracało do wartości domyślnej i z „7” robiło się np. „71”); poza zakresem — przycięte.
 */
function NumIn({ value, lo, hi, label, onChange }: { value: number; lo: number; hi: number; label: string; onChange: (n: number) => void }) {
  const [txt, setTxt] = useState<string | null>(null);
  return (
    <input
      className="input input-sm"
      inputMode="numeric"
      value={txt ?? String(value)}
      aria-label={label}
      onChange={(e) => {
        const raw = e.target.value.replace(/\D/g, '').slice(0, 3);
        setTxt(raw);
        const n = parseInt(raw, 10);
        if (Number.isFinite(n) && n >= lo && n <= hi) onChange(n);
      }}
      onBlur={() => {
        const n = parseInt(txt ?? '', 10);
        if (Number.isFinite(n)) onChange(Math.min(hi, Math.max(lo, n)));
        setTxt(null);
      }}
    />
  );
}

/** Edycja etapów: nazwy, cele, kryteria (z danymi: liczby progów). */
function StagesEditor({ plan, onClose, onSave }: { plan: ReturnPlan; onClose: () => void; onSave: (s: RtpStage[]) => void }) {
  const [st, setSt] = useState<RtpStage[]>(() => structuredClone(plan.stages));
  const upd = (fn: (d: RtpStage[]) => void) =>
    setSt((cur) => {
      const d = structuredClone(cur);
      fn(d);
      return d;
    });
  // zmiana progu poprawia też tekst kryterium (podopieczny czyta tekst, a sprawdzamy liczbę)
  const setAuto = (si: number, ci: number, patch: Partial<RtpAuto>) =>
    upd((d) => {
      const c = d[si].criteria[ci];
      const next = { ...c.auto!, ...patch } as RtpAuto;
      c.text = syncAutoText(c.text, c.auto!, next);
      c.auto = next;
    });
  return createPortal(
    <Sheet label="Etapy powrotu" onClose={onClose}>
      <div>
        <span className="eyebrow">Plan powrotu</span>
        <h3>Etapy i kryteria</h3>
      </div>
      {st.map((s, si) => (
        <section key={s.id} className={`rtp-edit-stage ${si === plan.stage ? 'is-cur' : ''}`}>
          <div className="rtp-edit-head">
            <span className="rtp-dot" aria-hidden="true">
              {si + 1}
            </span>
            <input className="input grow" value={s.name} aria-label={`Nazwa etapu ${si + 1}`} onChange={(e) => upd((d) => void (d[si].name = e.target.value))} />
            {si > plan.stage && st.length > 1 && <IconBtn icon="trash" label="Usuń etap" danger onClick={() => upd((d) => void d.splice(si, 1))} />}
          </div>
          <input className="input" value={s.goal ?? ''} placeholder="Cel etapu (widzi podopieczny)" aria-label={`Cel etapu ${si + 1}`} onChange={(e) => upd((d) => void (d[si].goal = e.target.value))} />
          {s.criteria.map((c, ci) => (
            <div key={c.id} className="rtp-edit-crit">
              <div className="rtp-edit-row">
                <input className="input grow" value={c.text} aria-label="Kryterium" onChange={(e) => upd((d) => void (d[si].criteria[ci].text = e.target.value))} />
                <IconBtn icon="trash" label="Usuń kryterium" onClick={() => upd((d) => void d[si].criteria.splice(ci, 1))} />
              </div>
              {c.auto && (
                <div className="rtp-edit-auto muted small">
                  {c.auto.kind === 'pain' && (
                    <>
                      Z danych: ból ≤ <NumIn value={c.auto.max} lo={0} hi={10} label="Ból najwyżej" onChange={(n) => setAuto(si, ci, { max: n })} />/10 przez{' '}
                      <NumIn value={c.auto.days} lo={1} hi={60} label="Dni" onChange={(n) => setAuto(si, ci, { days: n })} /> dni
                    </>
                  )}
                  {c.auto.kind === 'painFree' && (
                    <>
                      Z danych:{' '}
                      <NumIn value={c.auto.count} lo={1} hi={20} label="Ile treningów" onChange={(n) => setAuto(si, ci, { count: n })} /> treningi z bólem ≤{' '}
                      <NumIn value={c.auto.max} lo={0} hi={10} label="Ból najwyżej" onChange={(n) => setAuto(si, ci, { max: n })} />/10
                    </>
                  )}
                  {c.auto.kind === 'load' && (
                    <>
                      Z danych:{' '}
                      <input className="input input-sm rtp-ex" list="lib-exercises" value={c.auto.exercise} aria-label="Ćwiczenie" onChange={(e) => setAuto(si, ci, { exercise: e.target.value })} />{' '}
                      <NumIn value={c.auto.pct} lo={5} hi={120} label="Procent maksa" onChange={(n) => setAuto(si, ci, { pct: n })} />% maksa, ból ≤{' '}
                      <NumIn value={c.auto.pain} lo={0} hi={10} label="Ból najwyżej" onChange={(n) => setAuto(si, ci, { pain: n })} />/10
                    </>
                  )}
                </div>
              )}
            </div>
          ))}
          <div className="actions">
            <button type="button" className="link small" onClick={() => upd((d) => void d[si].criteria.push({ id: uid(), text: '' }))}>
              + kryterium
            </button>
            <button type="button" className="link small" onClick={() => upd((d) => void d[si].criteria.push({ id: uid(), text: 'Ból ≤ 2/10 przez 7 dni', auto: { kind: 'pain', max: 2, days: 7 } }))}>
              + ból z treningów
            </button>
          </div>
        </section>
      ))}
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => upd((d) => void d.push({ id: uid(), name: `Etap ${d.length + 1}`, criteria: [] }))}>
        + Etap
      </button>
      <div className="actions">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Anuluj
        </button>
        <span className="grow" />
        <button type="button" className="btn btn-primary" onClick={() => onSave(st)}>
          Zapisz etapy
        </button>
      </div>
    </Sheet>,
    document.body,
  );
}
