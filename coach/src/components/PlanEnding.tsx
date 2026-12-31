/**
 * 111. Kończący się plan: 7 dni przed końcem karta „Co dalej?” z trzema drogami. Wybraną drogę aplikacja ustawia
 * sama i od razu pokazuje do sprawdzenia w edytorze. Logika: lib/planEnding.ts.
 */
import { useState } from 'react';
import type { Client, Plan, TrainingSession } from '../domain';
import { del } from '../data/db';
import { savePlan } from '../data/ops';
import { useStore } from '../data/store';
import { fmtDate, plural } from '../format';
import { todayISO } from '../lib/dates';
import { extendWeek, extendedEnd, nextCycleStart, planEnding, repeatCycle } from '../lib/planEnding';
import { recordVersion } from '../lib/planHistory';
import { useNav } from '../nav';
import { Icon } from './ui';
import '../styles/r10-plany.css';

type Way = 'extend' | 'repeat' | 'new';
const dm = (iso?: string) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' }) : '');

export function PlanEndingCard({ client, plan, sessions, hasNext, onNewPlan }: { client: Client; plan: Plan; sessions: TrainingSession[]; /** Kolejny blok jest już przygotowany. */ hasNext: boolean; onNewPlan: () => void }) {
  const { db, apply, toast } = useStore();
  const { openModal } = useNav();
  const today = todayISO();
  const info = planEnding(plan, sessions, today);
  const [way, setWay] = useState<Way>('repeat');
  const [load, setLoad] = useState(true);
  const [rep, setRep] = useState(false);
  if (!info || hasNext) return null;
  const first = client.name.split(' ')[0];
  const lastWeek = plan.weeks[plan.weeks.length - 1];
  const cycleStart = nextCycleStart(plan);
  const go = async () => {
    if (way === 'new') return onNewPlan();
    if (way === 'extend') {
      const next = extendWeek(plan);
      if (!(await apply([...savePlan(db, next), ...recordVersion(db, plan, next, `Plan przedłużony o tydzień (${next.weeks[next.weeks.length - 1].name})`)]))) return;
      toast(`Plan przedłużony do ${dm(extendedEnd(plan))}. Sprawdź nowy tydzień.`, { label: 'Cofnij', run: () => void apply(savePlan(db, plan), 'Cofnięto przedłużenie planu.') });
      return openModal({ kind: 'plan', plan: next, focusWorkoutId: next.weeks[next.weeks.length - 1].workouts[0]?.id });
    }
    const block = repeatCycle(plan, { load, rep }, today);
    if (!(await apply(savePlan(db, block)))) return;
    toast(`Utworzono „${block.name}”${block.startDate ? `, włączy się sam ${fmtDate(block.startDate)}` : ''}. Sprawdź go przed startem.`, { label: 'Cofnij', run: () => void apply([del('plans', block.id)], 'Cofnięto kolejny cykl.') });
    openModal({ kind: 'plan', plan: block });
  };
  const opt = (k: Way, title: string, hint: string, extra?: React.ReactNode) => (
    <div className={`r10-way ${way === k ? 'on' : ''}`}>
      <label className="r10-way-main">
        <input type="radio" name={`ending-${plan.id}`} checked={way === k} onChange={() => setWay(k)} />
        <span>
          <b>{title}</b>
          <span className="muted small">{hint}</span>
        </span>
      </label>
      {way === k && extra}
    </div>
  );
  return (
    <section className="r10-ending" aria-label="Plan kończy się wkrótce">
      <div className="r10-ending-head">
        <Icon name="alert" size={16} />
        <span>
          <b>{info.daysLeft === 0 ? 'Plan kończy się dziś' : `Plan kończy się za ${info.daysLeft} ${plural(info.daysLeft, 'dzień', 'dni', 'dni')}`}</b>
          <span className="muted small"> · tydzień {info.week} z {info.weeks} · koniec {dm(info.endDate)}</span>
        </span>
      </div>
      <p className="r10-ending-q">
        <strong>Co po {dm(info.endDate)}?</strong>{' '}
        <span className="muted small">
          {first}: {info.done} z {info.total} {plural(info.total, 'treningu', 'treningów', 'treningów')} tego planu.
        </span>
      </p>
      <div className="r10-ways" role="radiogroup" aria-label="Co dalej z planem">
        {opt('extend', 'Przedłuż o tydzień', `ten sam ${(lastWeek?.name || 'ostatni tydzień').toLowerCase()}, do ${dm(extendedEnd(plan))}`)}
        {opt(
          'repeat',
          'Powtórz cykl z progresją',
          `kolejne ${plan.weeks.length} ${plural(plan.weeks.length, 'tydzień', 'tygodnie', 'tygodni')}${cycleStart ? ` od ${dm(cycleStart)}` : ''}`,
          <div className="r10-chips r10-way-extra" role="group" aria-label="Progresja w kolejnym cyklu">
            <button type="button" className={`chip ${load ? 'active' : ''}`} aria-pressed={load} onClick={() => setLoad(!load)} title="Jeden realny krok ciężaru: sztanga 2,5 kg, hantle 1 do 2 kg">
              +2,5 kg
            </button>
            <button type="button" className={`chip ${rep ? 'active' : ''}`} aria-pressed={rep} onClick={() => setRep(!rep)}>
              +1 powtórzenie
            </button>
          </div>,
        )}
        {opt('new', 'Nowy plan', 'z szablonu, od innej osoby albo od zera')}
      </div>
      <div className="pt-actions">
        <button type="button" className="btn btn-primary btn-sm" onClick={() => void go()}>
          {way === 'new' ? 'Wybierz nowy plan' : 'Ustaw i pokaż do sprawdzenia'}
        </button>
      </div>
    </section>
  );
}
