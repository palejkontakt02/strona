import { MOVE_HINT, MOVE_LABEL, MOVE_SHAPES, type MovePattern, type Pt } from '../lib/movePattern';

/**
 * Schemat wykonania: sylwetka z kresek przechodzi płynnie między pozycją początkową i końcową (SVG, bez plików i bibliotek).
 * Poglądowy rysunek dla kilku podstawowych wzorców ruchu; pokazujemy go tylko wtedy, gdy ćwiczenie nie ma filmu.
 * Przy „ogranicz ruch” w systemie obie pozycje stoją obok siebie w jednym kadrze (jaśniejsza = początek), bez animacji.
 */
const pts = (p: readonly Pt[]) => p.map(([x, y]) => `${x},${y}`).join(' ');
const EASE = { calcMode: 'spline', keyTimes: '0;0.45;0.55;1', keySplines: '0.4 0 0.2 1;0 0 1 1;0.4 0 0.2 1' } as const;

export function MoveFigure({ pattern }: { pattern: MovePattern }) {
  const sh = MOVE_SHAPES[pattern];
  const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const dur = `${sh.dur}s`;
  const anim = (attr: string, a: string | number, b: string | number) => <animate attributeName={attr} values={`${a};${b};${b};${a}`} dur={dur} repeatCount="indefinite" {...EASE} />;
  const body = (pos: 'a' | 'b', cls = '') => (
    <g className={`mvf-body ${cls}`}>
      {sh.lines.map((l, i) => (
        <polyline key={i} points={pts(l[pos])} />
      ))}
      <circle className="mvf-head" cx={sh.head[pos][0]} cy={sh.head[pos][1]} r={9} />
      {sh.weight && <circle className="mvf-weight" cx={sh.weight[pos][0]} cy={sh.weight[pos][1]} r={8} />}
    </g>
  );
  return (
    <figure className="mvf">
      <svg viewBox="0 0 200 180" role="img" aria-label={`Schemat ruchu: ${MOVE_LABEL[pattern]}`}>
        <g className="mvf-props">
          {sh.props.map(([p, q], i) => (
            <line key={i} x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} />
          ))}
        </g>
        {still ? (
          <>
            {body('a', 'is-ghost')}
            {body('b')}
          </>
        ) : (
          <g className="mvf-body">
            {sh.lines.map((l, i) => (
              <polyline key={i} points={pts(l.a)}>
                {anim('points', pts(l.a), pts(l.b))}
              </polyline>
            ))}
            <circle className="mvf-head" cx={sh.head.a[0]} cy={sh.head.a[1]} r={9}>
              {anim('cx', sh.head.a[0], sh.head.b[0])}
              {anim('cy', sh.head.a[1], sh.head.b[1])}
            </circle>
            {sh.weight && (
              <circle className="mvf-weight" cx={sh.weight.a[0]} cy={sh.weight.a[1]} r={8}>
                {anim('cx', sh.weight.a[0], sh.weight.b[0])}
                {anim('cy', sh.weight.a[1], sh.weight.b[1])}
              </circle>
            )}
          </g>
        )}
      </svg>
      <figcaption>
        <b>Schemat ruchu: {MOVE_LABEL[pattern]}</b>
        <span>{MOVE_HINT[pattern]}</span>
        <span className="mvf-note">Rysunek poglądowy. Ustawienie i zakres ruchu ustal z trenerem.</span>
      </figcaption>
    </figure>
  );
}
