import type { ReactNode } from 'react';
import { Icon } from '../components/ui';
import type { GroupClass } from '../domain';
import { fmtDay, fmtWeekday } from '../format';
import { hm } from '../lib/groups';

/** „sob 16 sty · 10:00”. */
export const classWhen = (c: Pick<GroupClass, 'date' | 'time'>) => `${fmtWeekday(c.date)} ${fmtDay(c.date)} · ${hm(c.time)}`;

/** Nagłówek ekranu grupy: powrót, tytuł, akcja po prawej. */
export function GroupTop({ back, onBack, title, sub, action }: { back: string; onBack: () => void; title: string; sub?: ReactNode; action?: ReactNode }) {
  return (
    <header className="grp-top">
      <div className="between">
        <button type="button" className="btn btn-ghost btn-sm grp-back" onClick={onBack}>
          <Icon name="chevL" size={14} /> {back}
        </button>
        {action}
      </div>
      <h2>{title}</h2>
      {sub && <p className="muted small">{sub}</p>}
    </header>
  );
}
