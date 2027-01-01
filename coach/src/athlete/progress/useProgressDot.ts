/** 56: kropka „nowy wynik” przy zakładce Postępy (nowy rekord albo nowy raport od trenera); znika po wejściu w Postępy. */
import { useEffect, useMemo, useState } from 'react';
import type { Client } from '../../domain';
import { sessionsOf } from '../../data/ops';
import { useStore } from '../../data/store';
import { todayISO } from '../../lib/dates';
import { markText, parseMark, progressMark, progressNews } from '../../lib/progressDot';

export function useProgressDot(client: Client, onProgressTab: boolean): 'rekord' | 'raport' | null {
  const { db } = useStore();
  const key = `fitowa-progress-seen:${client.id}`;
  const sessions = sessionsOf(db, client.id);
  const today = todayISO();
  const now = useMemo(() => markText(progressMark(sessions, client.monthReports, today)), [sessions, client.monthReports, today]);
  const [seen, setSeen] = useState<string | null>(() => {
    try {
      return localStorage.getItem(key);
    } catch {
      return now;
    }
  });
  useEffect(() => {
    // pierwsze uruchomienie na tym telefonie: to, co jest, uznajemy za znane; potem kropka znika po wejściu w „Postępy”
    if (seen == null || (onProgressTab && seen !== now)) {
      try {
        localStorage.setItem(key, now);
      } catch {
        /* tylko w pamięci */
      }
      setSeen(now);
    }
  }, [now, onProgressTab, seen, key]);
  if (onProgressTab) return null;
  return progressNews(parseMark(seen), parseMark(now)!);
}
