import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { CountUp } from '../components/CountUp';
import { Icon } from '../components/ui';
import { RefComment } from '../components/RefComment';
import { useStore } from '../data/store';
import { plural } from '../format';
import { signed, type WorkoutStats } from '../lib/lastResult';

const nf = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 1 });

export interface DoneInfo {
  sessionId: string;
  clientId: string;
  name: string;
  date: string;
  /** Minuty. */
  duration?: number;
  /** Dystans biegu (km) — zamiast tonażu, gdy trening bez ciężarów. */
  km?: number;
  stats: WorkoutStats;
  records: { name: string; text: string }[];
  /** Różnica do poprzedniego wykonania tego treningu. */
  diff: { tonnage: number; sets: number; date: string } | null;
  /** Kto podpisany na grafice (trener albo „Fitowa”). */
  brand: string;
  /** Przerwany przez „Przerwij, bo boli” — zapis częściowy (bez czerwieni: to nie porażka). */
  stoppedForPain?: boolean;
  /** Który to trening podopiecznego (licząc ten). */
  number?: number;
}

const dayText = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' });
const durText = (m?: number) => (m == null ? '—' : m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);

/** Pełny ekran po zapisie treningu: liczby, rekordy, porównanie, udostępnienie grafiki, komentarz. */
/** Konfetti po skończonym treningu (wygląd „Sportowy”; bez animacji przy „ogranicz ruch”). */
const CONFETTI = Array.from({ length: 28 }, (_, i) => ({
  x: ((i * 37) % 100) - 50,
  d: 0.9 + ((i * 13) % 7) / 10,
  r: (i * 47) % 360,
  c: ['var(--sport, #3ddc84)', '#ffffff', '#ffd60a', '#0a84ff'][i % 4],
  delay: ((i * 7) % 10) / 40,
}));
function Confetti() {
  return (
    <span className="confetti" aria-hidden="true">
      {CONFETTI.map((c, i) => (
        <i key={i} style={{ '--x': `${c.x}vw`, '--d': `${c.d}s`, '--r': `${c.r}deg`, '--c': c.c, '--delay': `${c.delay}s` } as CSSProperties} />
      ))}
    </span>
  );
}

export function WorkoutDone({ info, onDone }: { info: DoneInfo; onDone: () => void }) {
  const { toast } = useStore();
  const [busy, setBusy] = useState(false);
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    head.current?.focus({ preventScroll: true });
  }, []);
  const { stats, diff } = info;

  const share = async (transparent = false) => {
    if (busy) return;
    setBusy(true);
    try {
      const blob = await shareImage(info, { transparent });
      if (!blob) return toast('Nie udało się przygotować grafiki.');
      const file = new File([blob], `trening-${info.date}${transparent ? '-bez-tla' : ''}.png`, { type: 'image/png' });
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
      if (nav.share && nav.canShare?.({ files: [file] })) {
        try {
          await nav.share({ files: [file], title: info.name });
          return;
        } catch (e) {
          if ((e as Error)?.name === 'AbortError') return; // zamknięte okno udostępniania
        }
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      toast('Grafika zapisana w pobranych plikach.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="wdone fade" role="region" aria-label="Trening zakończony">
      <div className="wdone-top">
        {!info.stoppedForPain && <Confetti />}
        <span className="wdone-check" aria-hidden="true">
          <Icon name="check" size={28} />
        </span>
        <h1 ref={head} tabIndex={-1}>
          Trening zakończony
        </h1>
        <p className="muted">
          {info.name} · {dayText(info.date)}
        </p>
        {info.number != null && info.number > 1 && <p className="wdone-nr">To Twój {info.number}. trening</p>}
        {info.stoppedForPain && (
          <p className="wdone-pain" role="note">
            Przerwany z powodu bólu. Trener wie.
          </p>
        )}
      </div>
      <dl className="wdone-stats">
        {/* kafle bez danych („—”) się nie pokazują */}
        {info.duration != null && (
          <div>
            <dt>Czas</dt>
            <dd>{durText(info.duration)}</dd>
          </div>
        )}
        {!stats.tonnage && info.km ? (
          <div>
            <dt>Dystans</dt>
            <dd>
              {nf.format(info.km)}
              <small> km</small>
            </dd>
          </div>
        ) : stats.tonnage ? (
          <div>
            <dt>Podniesione łącznie</dt>
            <dd>
              <CountUp value={stats.tonnage} format={(n) => nf.format(Math.round(n))} />
              <small> kg</small>
            </dd>
          </div>
        ) : null}
        <div>
          <dt>Serie</dt>
          <dd>
            <CountUp value={stats.sets} format={(n) => String(Math.round(n))} />
          </dd>
        </div>
        {info.records.length > 0 && (
          <div>
            <dt>Rekordy</dt>
            <dd className="is-pr">{info.records.length}</dd>
          </div>
        )}
      </dl>
      {info.stoppedForPain ? null : diff && diff.sets < 0 ? (
        // krótszy trening niż poprzednio: bez minusów (to nie porażka)
        <p className="muted small wdone-cmp">Krótszy trening niż poprzednio. Liczy się to, co zrobione.</p>
      ) : diff ? (
        <div className="wdone-cmp">
          <span className="eyebrow">W porównaniu z poprzednim razem ({new Date(`${diff.date}T12:00:00`).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' })})</span>
          <p>
            Podniesione łącznie <b>{diff.tonnage ? signed(diff.tonnage, 'kg') : 'bez zmian'}</b> · serie <b>{diff.sets ? signed(diff.sets) : 'bez zmian'}</b>
          </p>
        </div>
      ) : (
        <p className="muted small wdone-cmp">Pierwszy raz. Następnym razem zobaczysz porównanie.</p>
      )}
      {info.records.length > 0 && (
        <div className="pr-summary">
          <span className="eyebrow">
            <Icon name="trophy" size={14} /> {info.records.length === 1 ? 'Nowy rekord' : `Nowe rekordy (${info.records.length})`}
          </span>
          <ul>
            {info.records.map((p) => (
              <li key={p.name}>
                <span className="pr-name">{p.name}</span>
                <span className="pr-val">{p.text}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="wdone-comment">
        <RefComment clientId={info.clientId} sessionId={info.sessionId} label="Komentarz do treningu" />
      </div>
      <div className="wdone-actions">
        <button type="button" className="btn btn-secondary btn-lg btn-block" onClick={() => void share()} disabled={busy} aria-busy={busy}>
          <Icon name="image" size={18} /> {busy ? 'Przygotowuję…' : 'Udostępnij'}
        </button>
        <button type="button" className="link wdone-share-alt" onClick={() => void share(true)} disabled={busy}>
          Grafika bez tła (do nałożenia na swoje zdjęcie)
        </button>
        <button type="button" className="btn btn-primary btn-lg btn-block" onClick={onDone}>
          Gotowe
        </button>
      </div>
    </div>
  );
}

/** Grafika 1080×1920 (czarno-biała, duże liczby) do relacji / wiadomości. */
export async function shareImage(info: DoneInfo, opts: { transparent?: boolean } = {}): Promise<Blob | null> {
  const clear = !!opts.transparent;
  // bez tła: jaśniejsze szarości i cień pod napisami, żeby dało się je czytać na zdjęciu
  const GREY = clear ? 'rgba(255,255,255,.86)' : '#9a9a9a';
  const RULE = clear ? 'rgba(255,255,255,.45)' : '#333';
  const W = 1080;
  const H = 1920;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) return null;
  const DISP = '"Sofia Sans Extra Condensed", "Arial Narrow", sans-serif';
  const BODY = 'Inter, system-ui, sans-serif';
  try {
    await Promise.all([document.fonts?.load(`700 300px ${DISP}`), document.fonts?.load(`600 60px ${DISP}`), document.fonts?.load(`500 40px ${BODY}`)]);
  } catch {
    // zapasowa czcionka systemowa
  }
  if (clear) {
    g.shadowColor = 'rgba(0,0,0,.55)';
    g.shadowBlur = 18;
    g.shadowOffsetY = 3;
  } else {
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
  }
  g.fillStyle = '#fff';
  g.textBaseline = 'alphabetic';
  const M = 96;
  // nagłówek
  g.font = `600 44px ${BODY}`;
  g.fillStyle = GREY;
  g.fillText(dayText(info.date), M, 180);
  let nameY = 310;
  if (info.number != null && info.number > 1) {
    const t = `Trening nr ${info.number}`;
    const tw = g.measureText(t).width;
    // długa data („poniedziałek, 26 października”) — numer w osobnej linii, nazwa niżej
    if (g.measureText(dayText(info.date)).width + tw + 32 <= W - 2 * M) g.fillText(t, W - M - tw, 180);
    else {
      g.fillText(t, M, 236);
      nameY = 366;
    }
  }
  g.fillStyle = '#fff';
  g.font = `700 112px ${DISP}`;
  wrap(g, info.name, M, nameY, W - 2 * M, 112, 2);
  // liczby
  const rows: [string, string, string][] = [
    !info.stats.tonnage && info.km ? ['Dystans', nf.format(info.km), 'km'] : ['Podniesione łącznie', info.stats.tonnage ? nf.format(info.stats.tonnage) : '—', info.stats.tonnage ? 'kg' : ''],
    ['Serie', String(info.stats.sets), ''],
    ...(info.duration != null ? [['Czas', String(info.duration), 'min'] as [string, string, string]] : []),
    ...(info.records.length ? [['Rekordy', String(info.records.length), plural(info.records.length, 'nowy', 'nowe', 'nowych')] as [string, string, string]] : []),
  ];
  let y = 760;
  for (const [label, val, unit] of rows) {
    g.fillStyle = RULE;
    g.fillRect(M, y - 235, W - 2 * M, 2);
    g.fillStyle = GREY;
    g.font = `500 40px ${BODY}`;
    g.fillText(label, M, y - 180);
    g.fillStyle = '#fff';
    g.font = `700 220px ${DISP}`;
    g.fillText(val, M, y);
    const w = g.measureText(val).width;
    if (unit) {
      g.font = `600 64px ${DISP}`;
      g.fillText(unit, M + w + 20, y);
    }
    y += 280;
  }
  // na grafikę do udostępnienia tylko postęp — spadek widać w aplikacji, nie na Instagramie
  if (info.diff && info.diff.tonnage > 0) {
    g.fillStyle = GREY;
    g.font = `500 40px ${BODY}`;
    g.fillText(`Względem poprzedniego razu: ${signed(info.diff.tonnage, 'kg')}`, M, 1680);
  }
  // podpis
  g.fillStyle = '#fff';
  g.fillRect(M, H - 200, 80, 6);
  g.font = `700 64px ${DISP}`;
  g.fillText(info.brand, M, H - 110);
  return new Promise((res) => c.toBlob((b) => res(b), 'image/png'));
}

function wrap(g: CanvasRenderingContext2D, text: string, x: number, y: number, max: number, lh: number, lines: number) {
  // jedno słowo szersze niż grafika — skrócone z wielokropkiem
  const fit = (w: string) => {
    if (g.measureText(w).width <= max) return w;
    let t = w;
    while (t.length > 1 && g.measureText(`${t}…`).width > max) t = t.slice(0, -1);
    return `${t}…`;
  };
  const words = text.split(/\s+/).map(fit);
  let line = '';
  let n = 0;
  for (let i = 0; i < words.length; i++) {
    const t = line ? `${line} ${words[i]}` : words[i];
    if (g.measureText(t).width > max && line) {
      if (n === lines - 1) {
        g.fillText(`${line}…`, x, y + n * lh);
        return;
      }
      g.fillText(line, x, y + n * lh);
      n++;
      line = words[i];
    } else line = t;
  }
  g.fillText(line, x, y + n * lh);
}
