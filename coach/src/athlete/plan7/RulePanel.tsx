import { ruleStatus } from '../../lib/loadRule';
import { num } from '../../lib/parse';
import { loadPerOf, type RunExercise } from '../../lib/run';
import { stepLoad } from '../../lib/strength';
import { fmtDay } from '../../format';
import '../../styles/plan-b7.css';

const nf = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',');

/** Zasada trenera przy ćwiczeniu: schodki ciężaru i ile brakuje, żeby następnym razem wziąć więcej. */
export function RulePanel({ e }: { e: RunExercise }) {
  const r = e.rule;
  if (!r || r.rule.kind === 'manual') return null;
  const work = e.sets.filter((s) => !s.warmup && s.label !== 'Drop set' && s.label !== 'Back-off');
  const now = Math.max(0, ...work.map((s) => num(s.load) ?? 0));
  if (!(now > 0)) return null;
  const next = r.rule.step ? Math.round((now + r.rule.step) * 100) / 100 : stepLoad(now, e.name, loadPerOf(e), 1);
  const st = ruleStatus(
    r.rule,
    work.map((s) => {
      const g = (s.gi != null && r.goals[s.gi]) || null;
      const reps = num(s.reps);
      return { reps, rpe: num(s.rpe), lo: g?.[0] ?? 0, hi: g?.[1] ?? 0, done: s.done };
    }),
    next,
    r.streak,
  );
  if (!st) return null;
  // schodki: wcześniejsze ciężary, dziś i kropkowany następny
  const past = r.steps.filter((s, i) => !(i === r.steps.length - 1 && s.load === now)).slice(-2);
  const pts = [...past.map((s) => ({ v: s.load, d: fmtDay(s.date), b: false })), { v: now, d: 'dziś', b: true }];
  const all = [...pts.map((p) => p.v), next];
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const w = 276 / (pts.length + 1);
  const y = (v: number) => 150 - ((v - lo) / (hi - lo || 1)) * 108;
  const x = (i: number) => 2 + w * i;
  const line = pts.map((p, i) => `${i ? `V${y(p.v)}` : `M2 ${y(p.v)}`}H${x(i + 1)}`).join('');
  const cx = x(pts.length);
  return (
    <section className="p7 p7-rulep" aria-label="Kiedy więcej kilogramów">
      <svg key={`${now}-${pts.length}`} className="p7-big" viewBox="0 0 278 176" role="img" aria-label={`Ciężar: ${pts.map((p) => nf(p.v)).join(', ')}, następny ${nf(next)} kg`}>
        <path className="nx" d={`M${cx} ${y(now)}V${y(next)}H276`} />
        <path className="ln" pathLength="100" d={line} />
        {pts.map((p, i) => (
          <g key={i}>
            <text x={x(i) + 4} y={y(p.v) - 11} className={p.b ? 'b' : ''}>
              {nf(p.v)} kg{p.b ? (w > 80 ? ', teraz' : '') : ''}
            </text>
            <text x={x(i) + 4} y="172">
              {p.d}
            </text>
          </g>
        ))}
        <text x={cx + 9} y={y(next) - 10}>
          {nf(next)} kg
        </text>
        <circle cx={cx} cy={y(now)} r="6" />
      </svg>
      {r.rule.need !== 'none' && st.bars.some((b) => b.goal > 0) && (
        <div className="p7-full" style={{ gridTemplateColumns: `repeat(${Math.min(6, st.bars.length)}, minmax(0, 1fr))` }}>
          {st.bars.map((b, i) => (
            <div key={i} className={b.done ? '' : 'is-wait'}>
              <b>{b.done ? (b.reps ?? 0) : b.goal}</b>
              <i style={{ ['--w' as string]: b.done && b.goal ? Math.min(1, (b.reps ?? 0) / b.goal) : 0 }} />
            </div>
          ))}
        </div>
      )}
      <p className="p7-miss" aria-live="polite">
        <b>{st.head}</b>
        {st.text}
      </p>
    </section>
  );
}
