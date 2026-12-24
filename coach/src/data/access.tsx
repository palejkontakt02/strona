import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { SECTIONS, CLIENT_TABS, type ClientTab, type Section } from '../nav';
import { hasStaffPerm, staffClientTabs, staffSections, type ClientAccess, type StaffArea, type StaffLevel, type StaffMember } from '../lib/staffPerms';

/**
 * Kto używa panelu trenera: sam trener albo współpracownik (asystent / specjalista) z okrojonym dostępem.
 * Tylko wygląd (ukryte zakładki i przyciski) — prawdziwe ograniczenia są w bazie (sekcja 49) i w repozytorium współpracownika.
 */
export type Access = { kind: 'trainer' } | { kind: 'staff'; me: StaffMember; access: ClientAccess[]; /** Podgląd w trybie demo (pasek „Wróć do panelu trenera”). */ demo?: boolean; onExit?: () => void };

const Ctx = createContext<Access>({ kind: 'trainer' });

export function AccessProvider({ value, children }: { value: Access; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export interface Can {
  staff: boolean;
  me?: StaffMember;
  sections: Section[];
  clientTabs: (clientId: string) => ClientTab[];
  /** Trener: zawsze true. */
  can: (area: StaffArea, level: Exclude<StaffLevel, 'none'>, clientId?: string | null) => boolean;
}

export function useAccess(): Access {
  return useContext(Ctx);
}

export function useCan(): Can {
  const a = useContext(Ctx);
  return useMemo<Can>(() => {
    if (a.kind === 'trainer') return { staff: false, sections: [...SECTIONS], clientTabs: () => [...CLIENT_TABS], can: () => true };
    return {
      staff: true,
      me: a.me,
      sections: staffSections(a.me, a.access),
      clientTabs: (id) => staffClientTabs(a.me, id, a.access),
      can: (area, level, clientId = null) => hasStaffPerm(a.me, area, level, clientId, a.access),
    };
  }, [a]);
}
