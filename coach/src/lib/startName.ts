import { useEffect } from 'react';

/** Imię do powitania na ekranie startowym (243, index.html). Tylko na tym telefonie, znika przy wylogowaniu (auth/AuthGate.tsx). */
export function useStartName(name: string | undefined, on = true): void {
  const first = name?.trim().split(/\s+/)[0] ?? '';
  useEffect(() => {
    if (!on || !first) return;
    try {
      localStorage.setItem('fitowa-imie', first);
    } catch {
      /* bez pamięci: powitanie bez imienia */
    }
  }, [first, on]);
}
