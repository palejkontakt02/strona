import { Card } from '../../components/ui';
import { fmtDay } from '../../format';
import { todayISO } from '../../lib/dates';
import { shortTrend } from '../../lib/shortWorkout';
import type { TrainingSession } from '../../domain';
import '../../styles/budowa7-a.css';

/** „3 z ostatnich 10 w krótkiej wersji” (167): jak często podopieczny wybiera wersję minimum. Bez krótkich nic nie pokazuje. */
export function ShortTrendCard({ sessions }: { sessions: TrainingSession[] }) {
  const t = shortTrend(sessions, todayISO());
  if (!t.short) return null;
  return (
    <Card className="section-gap">
      <div className="a7-trend">
        <div className="a7-trend-bars" role="img" aria-label={`Ostatnie treningi z planu: ${t.bars.map((b) => `${fmtDay(b.date)} ${b.short ? 'krótka wersja' : 'całość'}`).join(', ')}`}>
          {t.bars.map((b) => (
            <i key={b.id} className={b.short ? 'h' : ''} style={{ height: b.short ? `${Math.round(Math.min(0.7, Math.max(0.35, b.part)) * 100)}%` : undefined }} title={`${fmtDay(b.date)}: ${b.short ? 'krótka wersja' : 'całość'}`} />
          ))}
        </div>
        <p>
          <b>
            {t.short} z ostatnich {t.bars.length} w krótkiej wersji
          </b>
          {t.row ? `Dwie pod rząd w ${t.row === 'this' ? 'tym' : 'zeszłym'} tygodniu. Może plan jest za długi?` : 'Pozostałe zrobione w całości.'}
        </p>
      </div>
    </Card>
  );
}
