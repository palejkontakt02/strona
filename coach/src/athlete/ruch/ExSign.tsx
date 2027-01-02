import { useCallback, useEffect, useRef, type CSSProperties } from 'react';
import { Icon } from '../../components/ui';
import { exSign, SIGN_LABEL, signBones, signGhost, SIGNS, tempoParts, type Bone, type SignId, type TempoPart } from '../../lib/exSign';
import type { Pt } from '../../lib/movePattern';
import '../../styles/budowa7-g.css';
import { calm } from './motion';

const line = (p: readonly Pt[]) => `M${p.map(([x, y]) => `${x} ${y}`).join('L')}`;

function BoneG({ b }: { b: Bone }) {
  return (
    <g className="g7-j" data-turn={b.turn} style={{ '--r': `${b.turn}deg`, transformOrigin: `${b.from[0]}px ${b.from[1]}px` } as CSSProperties}>
      <path d={line([b.from, b.to])} />
      {b.head && <circle className="g7-hd" cx={b.head[0]} cy={b.head[1]} r="9.5" />}
      {b.next.map((n, i) => (
        <BoneG key={i} b={n} />
      ))}
      {b.weight && (
        <>
          <circle className="g7-w" cx={b.to[0]} cy={b.to[1]} r={b.weight} />
          <circle className="g7-hub" cx={b.to[0]} cy={b.to[1]} r="2.6" />
        </>
      )}
    </g>
  );
}

function Figure({ id, base, className }: { id: SignId; base: 'a' | 'b'; className: string }) {
  const s = SIGNS[id];
  return (
    <svg className={`g7-fig ${className}`} viewBox={s.view} aria-hidden="true">
      <g className="g7-gh">
        {signGhost(id, base === 'a' ? 'b' : 'a').map((l, i) => (
          <path key={i} d={line(l)} />
        ))}
      </g>
      <path className="g7-fl" d="M16 173H184" />
      {s.props && <path className="g7-fl" d={s.props} />}
      {s.start === 'hold' && <path className="g7-ln" pathLength="1" d="M34 113L184 149" />}
      {s.still && <path d={s.still} />}
      {s.head && <circle className="g7-hd" cx={s.head[0]} cy={s.head[1]} r="9.5" />}
      {signBones(id, base).map((b, i) => (
        <BoneG key={i} b={b} />
      ))}
    </svg>
  );
}

/** 237: mały znak na liście ćwiczeń. Rusza się trzy razy i staje; ćwiczenie bez znaku ma zwykły hantel. */
export function ExSign({ name, run }: { name: string; run?: boolean }) {
  const id = run ? null : exSign(name);
  return id ? (
    <Figure id={id} base="b" className="is-small" />
  ) : (
    <span className="g7-plain-sign" aria-hidden="true">
      <Icon name={run ? 'run' : 'dumbbell'} size={40} />
    </span>
  );
}

const frames = (parts: TempoPart[]) => {
  const all = parts.reduce((a, p) => a + p.sec, 0);
  let t = 0;
  return { all, at: parts.map((p) => ({ to: p.to, offset: (t += p.sec) / all })) };
};

/** 237: duży znak w treningu, w tempie z planu. Po trzech powtórzeniach staje; dotknięcie pokazuje ruch jeszcze raz. */
export function BigSign({ name, tempo, again }: { name: string; tempo: [number, number, number, number] | null; /** Zmiana tej wartości (kolejna seria) odtwarza ruch od nowa. */ again: string }) {
  const id = exSign(name);
  const ref = useRef<HTMLButtonElement>(null);
  const key = tempo?.join('-') ?? '';
  const play = useCallback(() => {
    const el = ref.current;
    if (!el || !id || calm()) return;
    const parts = tempoParts(id, key ? (key.split('-').map(Number) as [number, number, number, number]) : [2, 0, 1, 0]);
    if (!parts.length) return;
    const { all, at } = frames(parts);
    const timing = { duration: all * 1000, iterations: 3, delay: 300 };
    el.querySelectorAll<SVGGElement>('.g7-j').forEach((g) => {
      g.getAnimations().forEach((x) => x.cancel());
      const turn = (n: 0 | 1) => `rotate(${n ? g.dataset.turn : 0}deg)`;
      g.animate([{ transform: turn(0), offset: 0, easing: 'ease-in-out' }, ...at.map((x) => ({ transform: turn(x.to), offset: x.offset, easing: 'ease-in-out' }))], timing);
    });
    const dot = el.querySelector<HTMLElement>('.g7-run');
    dot?.getAnimations().forEach((x) => x.cancel());
    dot?.animate([{ transform: 'none' }, { transform: 'translateX(100%)' }], timing);
  }, [id, key]);
  useEffect(play, [play, again]);
  if (!id) return null;
  const parts = tempo ? tempoParts(id, tempo) : [];
  const label = parts.length ? `, tempo: ${parts.map((p) => `${p.sec} s ${p.text}`).join(', ')}` : '';
  return (
    <button ref={ref} type="button" className="g7-sign" onClick={play} aria-label={`Schemat ruchu: ${SIGN_LABEL[id]}${label}${SIGNS[id].start === 'hold' ? '' : '. Pokaż jeszcze raz'}`}>
      <Figure id={id} base="a" className="is-big" />
      {parts.length > 0 && (
        <span className="g7-tempo" aria-hidden="true">
          <span className="g7-run" />
          {parts.map((p, i) => (
            <span key={i} style={{ flex: p.sec }}>
              <b>{p.sec} s</b>
              {p.text}
            </span>
          ))}
        </span>
      )}
    </button>
  );
}
