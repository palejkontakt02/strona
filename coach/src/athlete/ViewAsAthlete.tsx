import { useEffect } from 'react';
import { ReadOnlyStore } from '../data/store';
import { setPreviewClient } from '../lib/previewStorage';
import { AthleteApp } from './AthleteApp';

/**
 * „Zobacz jako {imię}” (karta podopiecznego): aplikacja podopiecznego tak, jak on ją widzi (tryb podopiecznego,
 * nie podgląd trenera), tylko do odczytu. Każdy zapis zatrzymuje ReadOnlyStore, trening się nie zaczyna,
 * a znaczniki zapisywane zwykle na urządzeniu podopiecznego (przeczytana rozmowa, szkic ankiety, zakładka)
 * są pomijane (lib/previewStorage.ts).
 */
export function ViewAsAthlete({ clientId, onExit }: { clientId: string; onExit: () => void }) {
  // blokada musi działać, zanim ekrany podopiecznego uruchomią swoje efekty (te zapisują znaczniki)
  setPreviewClient(clientId);
  useEffect(() => {
    setPreviewClient(clientId);
    return () => setPreviewClient(null);
  }, [clientId]);
  return (
    <ReadOnlyStore>
      <AthleteApp clientId={clientId} mode="client" readOnly onExit={onExit} />
    </ReadOnlyStore>
  );
}
