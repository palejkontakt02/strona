/**
 * Wykres jednej linii w czasie dla ekranów postępu: linia trendu, szare kropki pojedynczych pomiarów, linia celu,
 * przerywana prognoza, podpisy na wykresie, zaznaczony okres i kreski treningów pod osią. Punkty można dotknąć.
 */
import type { ReactNode } from 'react';
import type { ISODate } from '../../domain';
import type { Pt } from '../../lib/progressBase';

export interface ChartMark {
  x: ISODate;
  y: number;
  text: string;
  /** `pill`: ciemna etykieta (np. „dziś 100 kg”). */
  pill?: boolean;
  below?: boolean;
}

/** Symbol pod osią w dniu punktu (np. „nocna zmiana”), z kropkowaną linią do wykresu. */
export interface ChartFlag {
  x: ISODate;
  /** Ścieżki symbolu w układzie 24×24. */
  icon: ReactNode;
  label: string;
}

const dm = (iso: ISODate, year = false) => new Date(`${iso}T12:00:00`).toLocaleDateString('pl-PL', year ? { month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' }).replace('.', '');
const nf = (v: number) => v.toLocaleString('pl-PL', { maximumFractionDigits: 1 });

export function TrendChart({
  pts,
  raw = [],
  target,
  forecast,
  marks = [],
  band,
  ticks = [],
  flags = [],
  onFlag,
  selected,
  onSelect,
  height = 170,
  label,
  from,
  to,
  minY,
  maxY,
  dots = true,
  tone = 'ink',
  answer,
}: {
  pts: Pt[];
  raw?: Pt[];
  target?: number | null;
  forecast?: Pt | null;
  marks?: ChartMark[];
  band?: { from: ISODate; to: ISODate; label?: string } | null;
  ticks?: ISODate[];
  flags?: ChartFlag[];
  onFlag?: (x: ISODate) => void;
  selected?: ISODate | null;
  onSelect?: (x: ISODate) => void;
  height?: number;
  label: string;
  /** Wspólna oś czasu kilku wykresów. */
  from?: ISODate;
  to?: ISODate;
  minY?: number;
  maxY?: number;
  dots?: boolean;
  tone?: 'ink' | 'warn';
  /** 233: wykres kończy się odpowiedzią. Linia się rysuje, na końcu ląduje kropka i dymek z różnicą; bez siatki. */
  answer?: { text: string; record: boolean } | null;
}) {
  const W = 340;
  const L = answer ? 8 : 34;
  const R = forecast ? 16 : answer ? 34 : 10;
  const T = answer ? 50 : 16;
  const B = flags.length ? 58 : ticks.length ? 30 : answer ? 14 : 22;
  const all = [...pts, ...raw, ...(forecast ? [forecast] : [])];
  if (!all.length) return <p className="mp-muted mp-small mp-chart-empty">Za mało danych do wykresu.</p>;
  const time = (x: ISODate) => new Date(`${x}T12:00:00`).getTime();
  const xs = [...all.map((p) => p.x), ...(from ? [from] : []), ...(to ? [to] : [])].sort();
  const t0 = time(xs[0]);
  const t1 = time(xs[xs.length - 1]);
  const ys = [...all.map((p) => p.y), ...(target != null ? [target] : [])];
  let y0 = minY ?? Math.min(...ys);
  let y1 = maxY ?? Math.max(...ys);
  if (y1 - y0 < 1e-9) {
    y0 -= 1;
    y1 += 1;
  }
  const pad = (y1 - y0) * 0.14;
  if (minY == null) y0 -= pad;
  if (maxY == null) y1 += pad;
  const X = (x: ISODate) => (t1 === t0 ? (L + W - R) / 2 : L + ((time(x) - t0) / (t1 - t0)) * (W - L - R));
  const Y = (y: number) => T + (1 - (y - y0) / (y1 - y0)) * (height - T - B);
  // linie pomocnicze na okrągłych wartościach (2–4 linie)
  const step = [0.1, 0.2, 0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2500, 5000].find((s) => (y1 - y0) / s <= 4) ?? 10000;
  const grid: number[] = [];
  for (let g = Math.ceil(y0 / step - 1e-9) * step; g <= y1 + 1e-9; g += step) grid.push(Math.round(g * 100) / 100 || 0);
  const line = [...pts].sort((a, b) => a.x.localeCompare(b.x));
  const last = line[line.length - 1];
  return (
    <svg className={`mp-chart mp-chart-${tone} ${answer ? 'has-answer' : ''} ${answer?.record ? 'is-record' : ''}`} viewBox={`0 0 ${W} ${height}`} role="img" aria-label={label}>
      {band && (
        <g>
          <rect className="mp-chart-band" x={X(band.from) - 5} y={T - 8} width={Math.max(10, X(band.to) - X(band.from) + 10)} height={height - T - B + 12} rx={5} />
          {band.label && (
            <text className="mp-chart-bandtext" x={(X(band.from) + X(band.to)) / 2} y={T + 3} textAnchor="middle">
              {band.label}
            </text>
          )}
        </g>
      )}
      {!answer && grid.map((g) => (
        <g key={g}>
          <line className="mp-chart-grid" x1={L} x2={W - R} y1={Y(g)} y2={Y(g)} />
          <text className="mp-chart-axis" x={L - 5} y={Y(g) + 3.5} textAnchor="end">
            {nf(Math.round(g * 10) / 10)}
          </text>
        </g>
      ))}
      {target != null && (
        <g>
          <line className="mp-chart-target" x1={L} x2={W - R} y1={Y(target)} y2={Y(target)} />
          <text className="mp-chart-axis" x={W - R} y={Y(target) - 4} textAnchor="end">
            cel {nf(target)}
          </text>
        </g>
      )}
      {answer && line[0] && <line className="mp-chart-base" x1={0} x2={W} y1={Y(line[0].y)} y2={Y(line[0].y)} />}
      {!answer && <text className="mp-chart-axis" x={L} y={height - (ticks.length ? 4 : 6)} textAnchor="start">
        {dm(xs[0], t1 - t0 > 200 * 864e5)}
      </text>}
      {!answer && t1 > t0 && (
        <text className="mp-chart-axis" x={W - R} y={height - (ticks.length ? 4 : 6)} textAnchor="end">
          {dm(xs[xs.length - 1], t1 - t0 > 200 * 864e5)}
        </text>
      )}
      {ticks.map((x) => (
        <line key={x} className="mp-chart-tick" x1={X(x)} x2={X(x)} y1={height - B + 5} y2={height - B + 12} />
      ))}
      {flags.map((f, i) => {
        const p = line.find((q) => q.x === f.x);
        if (!p) return null;
        const next = flags[i + 1];
        return (
          <g key={`f${f.x}`} className={`zd-flag ${selected === f.x ? 'is-sel' : ''}`} onClick={() => onFlag?.(f.x)}>
            <title>{f.label}</title>
            <line x1={X(f.x)} x2={X(f.x)} y1={Y(p.y) + 7} y2={height - B + 4} />
            <svg x={X(f.x) - 9} y={height - B + 6} width={18} height={18} viewBox="0 0 24 24">
              {f.icon}
            </svg>
            {/* daty zbyt blisko siebie nachodziłyby na siebie: zostaje ta po prawej */}
            {(!next || X(next.x) - X(f.x) > 38) && (
              <text className="mp-chart-axis" x={Math.min(W - 18, Math.max(18, X(f.x)))} y={height - B + 37}>
                {dm(f.x)}
              </text>
            )}
          </g>
        );
      })}
      {raw.map((p) => (
        <circle key={`r${p.x}`} className="mp-chart-raw" cx={X(p.x)} cy={Y(p.y)} r={2.6} />
      ))}
      {line.length > 1 && <polyline className="mp-chart-line" pathLength={answer ? 1 : undefined} points={line.map((p) => `${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join(' ')} />}
      {forecast && last && (
        <g>
          <line className="mp-chart-forecast" x1={X(last.x)} y1={Y(last.y)} x2={X(forecast.x)} y2={Y(forecast.y)} />
          <circle className="mp-chart-fdot" cx={X(forecast.x)} cy={Y(forecast.y)} r={4} />
        </g>
      )}
      {(dots || onSelect) &&
        line.filter((p) => !answer || selected === p.x).map((p) => (
          <circle key={p.x} className={`mp-chart-dot ${selected === p.x ? 'is-sel' : ''}`} cx={X(p.x)} cy={Y(p.y)} r={selected === p.x ? 4.5 : line.length > 30 ? 1.8 : 3} />
        ))}
      {!dots && !onSelect && last && <circle className="mp-chart-dot is-sel" cx={X(last.x)} cy={Y(last.y)} r={3.5} />}
      {answer && last && (() => {
        const w = answer.text.length * 8.6 + 22;
        const cx = X(last.x);
        const bx = Math.min(W - w, Math.max(0, cx - w / 2));
        const top = Y(last.y) - 46;
        return (
          <>
            <circle className="mp-chart-start" cx={X(line[0].x)} cy={Y(line[0].y)} r={3} />
            <circle className="mp-chart-end" cx={cx} cy={Y(last.y)} r={6.5} />
            <g className="mp-chart-tip">
              <rect x={bx} y={top} width={w} height={30} rx={12} />
              <path d={`M${cx - 6} ${top + 29}h12l-6 7z`} />
              <text x={bx + w / 2} y={top + 20.5} textAnchor="middle">
                {answer.text}
              </text>
            </g>
          </>
        );
      })()}
      {marks.map((m) => {
        const x = Math.max(L + 4, Math.min(W - R - 4, X(m.x)));
        const anchor = x > W - 70 ? 'end' : x < L + 40 ? 'start' : 'middle';
        const y = m.below ? Y(m.y) + 14 : Y(m.y) - 9;
        if (!m.pill)
          return (
            <text key={m.text} className="mp-chart-mark" x={x} y={y} textAnchor={anchor}>
              {m.text}
            </text>
          );
        const w = m.text.length * 5.6 + 12;
        const bx = anchor === 'end' ? x - w + 4 : anchor === 'start' ? x - 4 : x - w / 2;
        return (
          <g key={m.text}>
            <rect className="mp-chart-pill" x={bx} y={y - 11} width={w} height={15} rx={7.5} />
            <text className="mp-chart-pilltext" x={bx + w / 2} y={y} textAnchor="middle">
              {m.text}
            </text>
          </g>
        );
      })}
      {onSelect &&
        line.map((p) => (
          <circle key={`h${p.x}`} className="mp-chart-hit" cx={X(p.x)} cy={Y(p.y)} r={Math.max(7, Math.min(16, (W - L - R) / Math.max(1, line.length) / 2))} tabIndex={0} role="button" aria-label={`${dm(p.x)}: ${nf(p.y)}`} onClick={() => onSelect(p.x)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onSelect(p.x)} />
        ))}
    </svg>
  );
}
