/**
 * 242. Pusty ekran narysowany jedną kreską: linia podłogi zamienia się w przedmiot, na który ekran czeka, i biegnie dalej.
 * Rysuje się raz na danym telefonie, potem stoi gotowa. Jedna kropka w kolorze z zestawu symboli (plan i termin: błękit,
 * sztanga: śliwka). Rysunek jest ozdobą, treść niesie tekst pod spodem.
 */
import { useEffect, useState } from 'react';

export type EmptyKind = 'plan' | 'visits' | 'chat';

const ART: Record<EmptyKind, { line: string; late?: string; dot: [number, number]; tone: 'sky' | 'plum' }> = {
  plan: {
    line: 'M0 150H100H54V96a7 7 0 0 1 7-7H76V150V58a8 8 0 0 1 8-8h8a8 8 0 0 1 8 8V150V104H202V150H248H202V58a8 8 0 0 1 8-8h8a8 8 0 0 1 8 8V150V89h15a7 7 0 0 1 7 7V150H302',
    dot: [151, 104],
    tone: 'plum',
  },
  visits: {
    line: 'M0 150H86V58a10 10 0 0 1 10-10H206a10 10 0 0 1 10 10V150H86V78H216V150H302',
    late: 'M117 38v18M185 38v18M108 100h10M146 100h10M184 100h10M108 124h10M184 124h10',
    dot: [151, 124],
    tone: 'sky',
  },
  chat: {
    line: 'M0 150H104V122H88a14 14 0 0 1-14-14V50a14 14 0 0 1 14-14H214a14 14 0 0 1 14 14V108a14 14 0 0 1-14 14H132L104 150H302',
    late: 'M100 66h72M100 88h40',
    dot: [196, 88],
    tone: 'sky',
  },
};

const KEY = (k: EmptyKind) => `fitowa-pusty:${k}`;

export function EmptyArt({ kind }: { kind: EmptyKind }) {
  const a = ART[kind];
  const [draw] = useState(() => {
    try {
      return !localStorage.getItem(KEY(kind));
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(KEY(kind), '1');
    } catch {
      /* bez pamięci: następnym razem narysuje się jeszcze raz */
    }
  }, [kind]);
  return (
    <svg className={`empty-art${draw ? ' is-drawing' : ''}`} viewBox="0 30 302 124" aria-hidden>
      <path className="ea-line" d={a.line} pathLength={1} />
      {a.late && <path className="ea-late" d={a.late} />}
      <circle className="ea-dot" cx={a.dot[0]} cy={a.dot[1]} r="5.5" style={{ fill: `var(--${a.tone})` }} />
    </svg>
  );
}
