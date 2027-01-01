import { createContext, useContext } from 'react';

/** Nazwy ćwiczeń zmienionych w planie (dopóki karta „Co się zmieniło” jest otwarta) — niebieska kropka przy nazwie. */
export const ChangedNames = createContext<ReadonlySet<string> | null>(null);

export function ChangedDot({ name }: { name: string }) {
  const c = useContext(ChangedNames);
  return c?.has(name.trim().toLowerCase()) ? <i className="p7-sky" role="img" aria-label="zmienione" title="Zmienione w planie" /> : null;
}
