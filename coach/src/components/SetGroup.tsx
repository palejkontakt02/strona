import type { ReactNode } from 'react';
import { Icon } from './ui';

/** Grupa ustawień: jeden wiersz z nazwą i opisem, treść rozwija się po dotknięciu. */
export function SetGroup({ icon, title, hint, open, children }: { icon: string; title: string; hint?: string; open?: boolean; children: ReactNode }) {
  return (
    <details className="set-group" open={open}>
      <summary>
        <span className="set-group-ico" aria-hidden="true">
          <Icon name={icon} size={18} />
        </span>
        <span className="set-group-txt">
          <b>{title}</b>
          {hint && <span className="muted small">{hint}</span>}
        </span>
        <span className="set-group-chev" aria-hidden="true">
          <Icon name="chevR" size={16} />
        </span>
      </summary>
      <div className="set-group-body">{children}</div>
    </details>
  );
}
