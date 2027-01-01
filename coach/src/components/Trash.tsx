/**
 * 119. Kosz: usunięte plany, wizyty, wpłaty i podopieczni czekają 30 dni. Zaraz po usunięciu pasek z „Cofnij”,
 * potem przywrócenie z Ustawień. Logika: lib/trash.ts.
 */
import { useEffect, useRef } from 'react';
import type { Payment } from '../domain';
import type { Change } from '../data/db';
import { useStore } from '../data/store';
import { todayISO } from '../lib/dates';
import { TRASH_DAYS, allTrashEntries, daysLeftText, emptyChanges, expiredEntries, moveToTrash, purgeChanges, restoreChanges, restoreProblem, trashEntries, trashSub, trashVideoRefs, type TrashKind } from '../lib/trash';
import { deleteSetVideo } from '../data/videos';
import { SetGroup } from './SetGroup';
import { Icon } from './ui';
import '../styles/r10-plany.css';

const ICON: Record<TrashKind, string> = { plan: 'clipboard', appointment: 'calendar', payment: 'money', client: 'user', session: 'dumbbell' };

/**
 * Usuwanie przez Kosz. Zwraca funkcję: (co to jest, zmiany usuwające, komunikat, wycięte wpłaty) → czy usunięto.
 * Komunikat ma przycisk „Cofnij”, który przywraca rekordy tam, gdzie były.
 */
export function useTrash() {
  // zawsze aktualne dane: po usunięciu karta podopiecznego znika, a „Cofnij” w powiadomieniu działa dalej
  const { latestDb, apply, toast } = useStore();
  return async (meta: { kind: TrashKind; title: string; sub?: string; apptId?: string | null }, changes: Change[], message: string, payments?: { clientId: string; payment: Payment }[]): Promise<boolean> => {
    const t = moveToTrash(latestDb(), meta, changes, payments);
    if (!(await apply(t.changes))) return false;
    toast(message, {
      label: 'Cofnij',
      run: () => {
        const bad = restoreProblem(latestDb(), t.entry);
        if (bad) return toast(bad);
        void apply(restoreChanges(latestDb(), t.entry), 'Przywrócono.');
      },
    });
    return true;
  };
}

/** Raz po starcie: wpisy starsze niż 30 dni znikają z Kosza na stałe. Nic nie rysuje. */
export function TrashPurge() {
  const { db, apply } = useStore();
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    const ch = purgeChanges(db, todayISO());
    if (!ch.length) return;
    // nagrania serii z treningów, które właśnie znikają na stałe (plik potrzebny tylko, dopóki trening da się przywrócić)
    const vids = trashVideoRefs(expiredEntries(db, todayISO())).filter((v) => !db.sessions.some((s) => s.exercises.some((e) => e.setsLog?.some((x) => x.video === v))));
    void apply(ch).then((ok) => ok && vids.forEach((v) => void deleteSetVideo(v)));
  }, [db, apply]);
  return null;
}

/** Grupa „Kosz” w Ustawieniach. */
export function TrashSettings() {
  const { db, apply, ask, toast } = useStore();
  const list = trashEntries(db, todayISO());
  const restore = async (id: string) => {
    const e = list.find((x) => x.id === id);
    if (!e) return;
    const bad = restoreProblem(db, e);
    if (bad) return toast(bad);
    await apply(restoreChanges(db, e), `Przywrócono: ${e.title}.`);
  };
  const empty = async () => {
    if (!(await ask(`Opróżnić Kosz? ${list.length === 1 ? 'Ta rzecz zniknie na stałe i nie da się jej przywrócić.' : `Te rzeczy (${list.length}) znikną na stałe i nie da się ich przywrócić.`}`, { confirm: 'Opróżnij Kosz', danger: true }))) return;
    const vids = trashVideoRefs(allTrashEntries(db)).filter((v) => !db.sessions.some((s) => s.exercises.some((e) => e.setsLog?.some((x) => x.video === v))));
    if (await apply(emptyChanges(db), 'Kosz opróżniony.')) vids.forEach((v) => void deleteSetVideo(v));
  };
  return (
    <SetGroup icon="trash" title={`Kosz · ${list.length}`} hint={`Usunięte rzeczy czekają tu ${TRASH_DAYS} dni`}>
      {list.length === 0 ? (
        <p className="muted small">Kosz jest pusty. Usunięty plan, wizyta, wpłata albo podopieczny trafia tutaj i przez {TRASH_DAYS} dni można go przywrócić.</p>
      ) : (
        <>
          <ul className="r10-trash">
            {list.map((e) => (
              <li key={e.id} className="r10-trash-row">
                <span className="r10-trash-ico" aria-hidden="true">
                  <Icon name={ICON[e.kind]} size={16} />
                </span>
                <span className="r10-trash-txt">
                  <b>{e.title}</b>
                  <span className="muted small">
                    {trashSub(e)} · {e.daysLeft <= 5 ? <span className="r10-soon">zniknie za {daysLeftText(e.daysLeft)}</span> : `zostało ${daysLeftText(e.daysLeft)}`}
                  </span>
                </span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void restore(e.id)}>
                  Przywróć
                </button>
              </li>
            ))}
          </ul>
          <p className="muted small">Przywrócona rzecz wraca dokładnie tam, gdzie była. Po {TRASH_DAYS} dniach znika na stałe.</p>
          <button type="button" className="btn btn-ghost btn-sm r10-danger" onClick={() => void empty()}>
            Opróżnij Kosz teraz
          </button>
        </>
      )}
    </SetGroup>
  );
}
