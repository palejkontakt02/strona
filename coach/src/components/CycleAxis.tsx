/**
 * 118. Oś cyklu treningowego w aplikacji podopiecznego: który tydzień planu trwa, jak ciężki jest na tle całości
 * i po co taki jest. Opis tygodnia wpisuje trener w edytorze planu (pole pod nazwą tygodnia); bez opisu aplikacja
 * podpowiada go z obciążenia. Logika: lib/cycleAxis.ts.
 */
import type { Plan } from '../domain';
import { plural } from '../format';
import { todayISO } from '../lib/dates';
import { cycleAxis } from '../lib/cycleAxis';
import '../styles/r10-plany.css';

const dm = (iso: string, withMonth = true) => new Date(`${iso}T12:00:00`).toLocaleDateString('pl-PL', withMonth ? { day: 'numeric', month: 'long' } : { day: 'numeric' });

export function CycleAxis({ plan }: { plan: Plan | null | undefined }) {
  const a = cycleAxis(plan, todayISO());
  if (!a || !plan) return null;
  const sameMonth = a.from.slice(0, 7) === a.to.slice(0, 7);
  return (
    <section className="acard r10-axis" aria-label="Cykl treningowy">
      <span className="eyebrow">
        {plan.name} · {a.weeks.length} {plural(a.weeks.length, 'tydzień', 'tygodnie', 'tygodni')}
      </span>
      <h3>
        Tydzień {a.index + 1} z {a.weeks.length}: {a.headline}
      </h3>
      <ol className="r10-axis-bars" aria-label="Obciążenie w kolejnych tygodniach">
        {a.weeks.map((w, i) => (
          <li key={i} className={`${w.current ? 'is-cur' : ''} ${i < a.index ? 'is-past' : ''} r10-role-${w.role === 'lżej' ? 'light' : w.role === 'najciężej' ? 'peak' : 'norm'}`} aria-current={w.current ? 'step' : undefined}>
            <span className="r10-axis-bar" style={{ height: `${Math.round(18 + w.load * 46)}px` }} aria-hidden="true" />
            <span className="r10-axis-n">T{i + 1}</span>
            <span className="r10-axis-role">{w.current ? 'teraz' : w.role}</span>
          </li>
        ))}
      </ol>
      <div className="r10-axis-why">
        <span className="eyebrow">
          Ten tydzień · {sameMonth ? `${dm(a.from, false)}–${dm(a.to)}` : `${dm(a.from)} – ${dm(a.to)}`}
        </span>
        <p>{a.why}</p>
        {a.whyByTrainer && <span className="muted small">od trenera</span>}
      </div>
      {a.next && (
        <p className="muted small r10-axis-next">
          <b>Za tydzień:</b> {a.next.text}
        </p>
      )}
    </section>
  );
}

/** Pole w edytorze planu: jedno zdanie dla podopiecznego, po co jest ten tydzień. */
export function WeekGoalField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="r10-goal">
      <span className="muted small">Po co ten tydzień (widzi podopieczny)</span>
      <input className="input" value={value} maxLength={200} placeholder="np. Szczyt cyklu: najwyższe ciężary w przysiadzie i wyciskaniu." onChange={(e) => onChange(e.target.value)} aria-label="Po co jest ten tydzień" />
    </label>
  );
}
