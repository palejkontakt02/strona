import { useEffect, useState } from 'react';
import { Modal } from '../../components/ui';
import { WorkWeekEditor } from '../../components/WorkWeekEditor';
import { useStore } from '../../data/store';
import { useTrainerProfile } from '../../data/trainerProfile';
import { weekOf, weekProblem, withWeek, type WorkWeek } from '../../lib/workWeek';

/** „Godziny pracy” z kalendarza: ten sam zapis co w „Mój profil”, tylko bez przechodzenia przez cały formularz. */
export function HoursModal({ onClose }: { onClose: () => void }) {
  const { toast } = useStore();
  const { profile, loaded, save } = useTrainerProfile();
  const [week, setWeek] = useState<WorkWeek | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (loaded && !week) setWeek(weekOf(profile.workHours));
  }, [loaded, week, profile.workHours]);
  const problem = week ? weekProblem(week) : null;
  return (
    <Modal
      title="Godziny pracy"
      submitLabel={busy ? 'Zapisuję…' : 'Zapisz'}
      onClose={onClose}
      onSubmit={async () => {
        if (busy || !week) return;
        if (problem) return toast(problem.charAt(0).toUpperCase() + problem.slice(1));
        setBusy(true);
        const ok = await save({ ...profile, workHours: withWeek(week) });
        setBusy(false);
        if (!ok) return toast('Nie udało się zapisać. Sprawdź połączenie.');
        toast('Zapisano godziny pracy.');
        onClose();
      }}
    >
      {week ? <WorkWeekEditor week={week} onChange={setWeek} /> : <p className="muted">Wczytuję…</p>}
      <p className="muted small">Z tych godzin liczą się wolne terminy, obłożenie tygodnia i podpowiedź godziny nowej wizyty.</p>
    </Modal>
  );
}
