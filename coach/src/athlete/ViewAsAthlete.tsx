import { ReadOnlyStore } from '../data/store';
import { AthleteApp } from './AthleteApp';

/**
 * „Zobacz jako {imię}” (karta podopiecznego): aplikacja podopiecznego tak, jak on ją widzi (tryb podopiecznego,
 * nie podgląd trenera), tylko do odczytu. Każdy zapis zatrzymuje ReadOnlyStore, trening się nie zaczyna.
 */
export function ViewAsAthlete({ clientId, onExit }: { clientId: string; onExit: () => void }) {
  return (
    <ReadOnlyStore>
      <AthleteApp clientId={clientId} mode="client" readOnly onExit={onExit} />
    </ReadOnlyStore>
  );
}
