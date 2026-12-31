/** Drobne klocki ekranów „Mój postęp” (podopieczny) i widoków postępu u trenera. Style: styles/postepy.css. */
import { type ReactNode } from 'react';
import '../../styles/postepy.css';
import { Icon } from '../../components/ui';
import type { Arrow, AnswerTone } from '../../lib/progressTrend';
import { rangeLabel, type RangeKey } from '../../lib/progressBase';
import type { Badge } from '../../lib/badges';

/** Tekst z `*pogrubieniem*`. */
export function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split('*').map((t, i) => (i % 2 ? <b key={i}>{t}</b> : <span key={i}>{t}</span>))}
    </>
  );
}

/** Mała linia trendu z kropką na końcu. */
export function Spark({ pts, tone = 'ink', w = 72, h = 26, label }: { pts: number[]; tone?: 'ink' | 'muted' | 'ok' | 'bad'; w?: number; h?: number; label?: string }) {
  if (pts.length < 2) return <span className="mp-spark mp-spark-none" style={{ width: w, height: h }} aria-hidden="true" />;
  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const P = 3;
  const X = (i: number) => P + (i * (w - 2 * P)) / (pts.length - 1);
  const Y = (v: number) => (max === min ? h / 2 : P + (1 - (v - min) / (max - min)) * (h - 2 * P));
  return (
    <svg className={`mp-spark mp-spark-${tone}`} width={w} height={h} viewBox={`0 0 ${w} ${h}`} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <polyline points={pts.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ')} />
      <circle cx={X(pts.length - 1)} cy={Y(pts[pts.length - 1])} r={2.6} />
    </svg>
  );
}

export function ArrowBadge({ arrow, tone }: { arrow: Arrow; tone: AnswerTone }) {
  const d = arrow === 'up' ? 'M7 17L17 7M9 7h8v8' : arrow === 'down' ? 'M7 7l10 10M17 9v8H9' : 'M5 12h14M13 6l6 6-6 6';
  return (
    <span className={`mp-arrow mp-tone-${tone}`} aria-hidden="true">
      <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
        <path d={d} />
      </svg>
    </span>
  );
}

/** Nagłówek podekranu: „‹ Postępy” po lewej, nazwa albo akcja po prawej. */
export function ScreenTop({ back = 'Postępy', onBack, right }: { back?: string; onBack: () => void; right?: ReactNode }) {
  return (
    <div className="mp-top">
      <button type="button" className="mp-back" onClick={onBack}>
        <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M15 5l-7 7 7 7" />
        </svg>
        {back}
      </button>
      <span className="mp-top-right">{right}</span>
    </div>
  );
}

/** Przełącznik zakresu albo widoku (jedno dotknięcie). */
export function Pick<T extends string>({ options, value, onChange, label }: { options: readonly (readonly [T, string])[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg mp-seg" role="tablist" aria-label={label}>
      {options.map(([k, l]) => (
        <button key={k} type="button" role="tab" aria-selected={value === k} className={value === k ? 'active' : ''} onClick={() => onChange(k)}>
          {l}
        </button>
      ))}
    </div>
  );
}

export function RangePick({ keys, value, onChange }: { keys: readonly RangeKey[]; value: RangeKey; onChange: (v: RangeKey) => void }) {
  return <Pick options={keys.map((k) => [k, rangeLabel(k)] as const)} value={value} onChange={onChange} label="Zakres" />;
}

/** Medal odznaki: zdobyty pełny, następny z obrysem. */
export function Medal({ badge, size = 'md' }: { badge: Badge; size?: 'md' | 'lg' }) {
  return (
    <span className={`mp-medal mp-medal-${size} ${badge.earned ? 'is-earned' : ''}`} aria-hidden="true">
      <b>{badge.big}</b>
      <small>{badge.unit}</small>
    </span>
  );
}

/** Pierścień z liczbą 0–100. */
export function Ring({ value, size = 104 }: { value: number; size?: number }) {
  const r = 44;
  const c = 2 * Math.PI * r;
  // łuk 270°, zaczyna się u dołu po lewej
  const arc = c * 0.75;
  return (
    <span className="mp-ring" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx={50} cy={50} r={r} className="mp-ring-bg" strokeDasharray={`${arc} ${c}`} transform="rotate(135 50 50)" />
        <circle cx={50} cy={50} r={r} className="mp-ring-val" strokeDasharray={`${(arc * Math.max(0, Math.min(100, value))) / 100} ${c}`} transform="rotate(135 50 50)" />
      </svg>
      <span className="mp-ring-num">
        <b>{value}</b>
        <small>na 100</small>
      </span>
    </span>
  );
}

/** Pasek postępu. */
export function Bar({ frac, label }: { frac: number; label?: string }) {
  const v = Math.max(0, Math.min(1, frac));
  return (
    <span className="mp-bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v * 100)}>
      <i style={{ width: `${v * 100}%` }} />
    </span>
  );
}

/** Wiersz „etykieta … wartość”. */
export function KV({ k, v, tone }: { k: ReactNode; v: ReactNode; tone?: 'ok' | 'bad' | 'muted' }) {
  return (
    <div className="mp-kv">
      <span>{k}</span>
      <b className={tone ? `mp-c-${tone}` : ''}>{v}</b>
    </div>
  );
}

export const dLong = (iso: string, year = false) => new Date(`${iso}T12:00:00`).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', ...(year ? { year: 'numeric' } : {}) });
export const dShort = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' }).replace('.', '');
export const dWeekday = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('pl-PL', { weekday: 'short', day: 'numeric', month: 'long' });

/** Nagłówek arkusza: tytuł i zamknięcie (jak w pozostałych arkuszach aplikacji). */
export function SheetHead({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="between sheet-top">
      <h2>{title}</h2>
      <button type="button" className="icon-btn" aria-label="Zamknij" onClick={onClose}>
        <Icon name="x" />
      </button>
    </div>
  );
}
