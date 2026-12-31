import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { SECTIONS, CLIENT_TABS, type ClientTab, type ModalState, type Section } from '../nav';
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
  /** Skróty do ukrywania akcji: podgląd / edycja obszaru (trener: zawsze true). */
  view: (area: StaffArea, clientId?: string | null) => boolean;
  edit: (area: StaffArea, clientId?: string | null) => boolean;
}

/**
 * Okna, które współpracownik może otworzyć (reszta to edytory danych, które zapisuje tylko trener).
 * Wizyta: kalendarz (podgląd wystarcza, akcje w oknie pilnują edycji). Płatność: edycja płatności.
 * Ćwiczenie i plan: edycja planów. Ustawienia („data”): własne ustawienia współpracownika.
 */
export function staffModalAllowed(can: Can, m: ModalState): boolean {
  if (!can.staff) return true;
  switch (m.kind) {
    case 'data':
      return true;
    case 'appt':
      return m.appt ? can.view('calendar', m.appt.clientId) : can.edit('calendar', m.clientId ?? null);
    case 'payment':
      return can.edit('payments', m.clientId ?? null);
    case 'exercise':
      return can.edit('plans');
    case 'plan':
      return can.edit('plans', m.plan.clientId || null) && !m.alsoSave?.length;
    default:
      return false;
  }
}

export function useAccess(): Access {
  return useContext(Ctx);
}

export function useCan(): Can {
  const a = useContext(Ctx);
  return useMemo<Can>(() => {
    if (a.kind === 'trainer') return { staff: false, sections: [...SECTIONS], clientTabs: () => [...CLIENT_TABS], can: () => true, view: () => true, edit: () => true };
    return {
      staff: true,
      me: a.me,
      sections: staffSections(a.me, a.access),
      clientTabs: (id) => staffClientTabs(a.me, id, a.access),
      can: (area, level, clientId = null) => hasStaffPerm(a.me, area, level, clientId, a.access),
      view: (area, clientId = null) => hasStaffPerm(a.me, area, 'view', clientId, a.access),
      edit: (area, clientId = null) => hasStaffPerm(a.me, area, 'edit', clientId, a.access),
    };
  }, [a]);
}
