import { useEffect, useRef } from 'react';
import type { Client } from '../domain';
import { useStore } from '../data/store';
import type { ChatMsg } from '../lib/comms';
import '../styles/grupy.css';

/*
 * Ogłoszenia grupy w prywatnej rozmowie podopiecznego (lib/groups.ts): oznaczenie „Ogłoszenie · nazwa grupy”,
 * znacznik „przeczytane” dla trenera i szybkie odpowiedzi. Odpowiedź idzie zwykłą wiadomością tylko do trenera.
 */

const QUICK = ['Ok, będę', 'Nie będzie mnie'] as const;

/**
 * `enabled` tylko w aplikacji podopiecznego (nie u trenera i nie w podglądzie). Oznacza otwarte ogłoszenia jako
 * przeczytane i oddaje ostatnie ogłoszenie, na które podopieczny jeszcze nie odpisał (`open`).
 */
export function useAnnouncements(client: Client, thread: ChatMsg[], enabled: boolean) {
  const { db, markAnn } = useStore();
  const sent = useRef(new Set<string>());
  const seenOf = (m: ChatMsg) => (db.groups ?? []).find((g) => g.id === m.group!.id)?.announcements?.find((a) => a.id === m.group!.ann)?.seen?.[client.id];
  const anns = thread.filter((m) => m.from === 'coach' && m.group);
  const unseen = enabled ? anns.filter((m) => !seenOf(m) && !sent.current.has(m.group!.ann)) : [];
  const key = unseen.map((m) => m.group!.ann).join('|');
  useEffect(() => {
    for (const m of unseen) {
      if (sent.current.has(m.group!.ann)) continue;
      sent.current.add(m.group!.ann);
      void markAnn(client.id, m.group!.id, m.group!.ann);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, client.id]);
  // „otwarte”: najnowsze ogłoszenie z ostatnich 3 dni, na które podopieczny jeszcze nie odpisał
  const last = thread[thread.length - 1];
  const newest = anns[anns.length - 1];
  const fresh = !!newest && Date.now() - new Date(newest.at).getTime() < 3 * 86400000;
  const open = enabled && newest && fresh && !seenOf(newest)?.reply ? newest : undefined;
  // pisana odpowiedź liczy się jako odpowiedź na ogłoszenie tylko wtedy, gdy ogłoszenie jest ostatnią wiadomością w rozmowie
  const direct = open && last === open ? open : undefined;
  return {
    open,
    /** Po wysłaniu wiadomości: gdy była odpowiedzią na otwarte ogłoszenie, trener zobaczy jej skrót przy ogłoszeniu. */
    onSent: (text: string, quick = false) => {
      const target = quick ? open : direct;
      if (target?.group && text.trim()) void markAnn(client.id, target.group.id, target.group.ann, text.trim());
    },
  };
}

export function AnnTag({ group }: { group: NonNullable<ChatMsg['group']> }) {
  return <span className="chat-ref grp-ann-tag">Ogłoszenie · {group.name}</span>;
}

/** Pod ogłoszeniem: informacja, że odpowiedź widzi tylko trener, i odpowiedzi jednym dotknięciem. */
export function AnnQuick({ busy, onSend, onAsk }: { busy: boolean; onSend: (text: string) => void; onAsk: () => void }) {
  return (
    <div className="grp-ann-quick">
      <p className="small muted">Odpowiedź zobaczy tylko trener, nie cała grupa.</p>
      <div className="chips">
        {QUICK.map((q) => (
          <button key={q} type="button" className="chip" disabled={busy} onClick={() => onSend(q)}>
            {q}
          </button>
        ))}
        <button type="button" className="chip" disabled={busy} onClick={onAsk}>
          Mam pytanie
        </button>
      </div>
    </div>
  );
}
