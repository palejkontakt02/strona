/**
 * 222. Ikona z jednym szczegółem, który zapala się tylko wtedy, gdy coś w niej czeka: kropka w kalendarzu, podstawa
 * pucharu, strzała w tarczy. `on` = szczegół w kolorze (błękit: plan i termin, śliwka: rekord i cel, akcent: trening
 * i wiadomość). Bez `on` cały rysunek jest w kolorze tekstu. Stan zawsze opisuje też słowo obok ikony.
 */
import type { ReactNode } from 'react';
import '../styles/ikony-zywe.css';

export type LiveName = 'training' | 'messages' | 'calendar' | 'plan' | 'records' | 'goal' | 'progress' | 'measures';
type Tone = 'acc' | 'sky' | 'plum';

const DRAW: Record<LiveName, { base: ReactNode; tone?: Tone; /** Szczegół zapalony. */ lit?: ReactNode; /** To samo miejsce bez koloru (gdy bez szczegółu rysunek byłby niepełny). */ idle?: ReactNode }> = {
  training: { base: <path d="M5 16h22M10 9.5v13M22 9.5v13" />, tone: 'acc', lit: <path d="M5 12.5v7M27 12.5v7" />, idle: <path d="M5 12.5v7M27 12.5v7" /> },
  messages: {
    base: <path d="M19 6H9a5 5 0 0 0-5 5v7a5 5 0 0 0 5 5v5l6-5h8a5 5 0 0 0 5-5v-4" />,
    tone: 'acc',
    lit: <circle cx="25.5" cy="7" r="3.3" className="li-dot" />,
    idle: <path d="M19 6h4a5 5 0 0 1 5 5v3" />,
  },
  calendar: {
    base: (
      <>
        <rect x="4" y="6" width="24" height="22" rx="5.5" />
        <path d="M4 13h24M11 3.5v5M21 3.5v5" />
      </>
    ),
    tone: 'sky',
    lit: <circle cx="21.5" cy="21" r="2.9" className="li-dot" />,
  },
  plan: {
    base: (
      <>
        <rect x="6" y="4" width="20" height="24" rx="5" />
        <path d="M15 11.5h6M15 17h6M11 23h10" />
      </>
    ),
    tone: 'sky',
    lit: <path d="M10 11.5h.01M10 17h.01" strokeWidth="3.6" />,
    idle: <path d="M10.5 11.5h.01M10.5 17h.01" />,
  },
  records: {
    base: <path d="M10 5h12v8.5a6 6 0 0 1-12 0zM10 8H5.5v2a4.5 4.5 0 0 0 4.5 4.5M22 8h4.5v2a4.5 4.5 0 0 1-4.5 4.5M16 19.5V26" />,
    tone: 'plum',
    lit: <path d="M10.5 27h11" strokeWidth="3" />,
    idle: <path d="M10.5 27h11" />,
  },
  goal: {
    base: <path d="M27 13.8A11.5 11.5 0 1 1 18.2 4.7M21.6 14.5A6 6 0 1 1 17.5 10.2" />,
    tone: 'plum',
    lit: <path d="M16 16L25 7M25 7V3.5M25 7h3.5" />,
    idle: <path d="M16 16L25 7M25 7V3.5M25 7h3.5" />,
  },
  progress: { base: <path d="M4.5 24.5l7-7 5 4L27.5 9" />, tone: 'sky', lit: <path d="M20.5 9h7v7" />, idle: <path d="M20.5 9h7v7" /> },
  measures: {
    base: (
      <>
        <circle cx="14" cy="13" r="8.5" />
        <circle cx="14" cy="13" r="2.5" />
        <path d="M14 21.5h14v5H9M22 21.5v2M18 21.5v2M26 21.5v2" />
      </>
    ),
  },
};

export function LiveIcon({ name, on, size = 36 }: { name: LiveName; on?: boolean; size?: number }) {
  const d = DRAW[name];
  return (
    <svg className={`live-ic${on ? ' is-on' : ''}`} width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      {d.base}
      {on && d.lit ? <g className={`li-lit li-${d.tone}`}>{d.lit}</g> : d.idle}
    </svg>
  );
}
