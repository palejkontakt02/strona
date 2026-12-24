import type { RunStart } from './athlete/start';
import { createContext, useContext } from 'react';
import type { Appointment, Client, LibraryExercise, Location, Measurement, Payment, PaymentType, Plan, TrainingSession } from './domain';

export const SECTIONS = ['Pulpit', 'Kalendarz', 'Klienci', 'Płatności', 'Ćwiczenia', 'Wiadomości'] as const;
export type Section = (typeof SECTIONS)[number];
/** Nazwa sekcji na ekranie (identyfikator „Klienci” zostaje w kodzie i w zapisanym stanie). */
export const sectionLabel = (s: Section): string => (s === 'Klienci' ? 'Podopieczni' : s);

export const CLIENT_TABS = ['Przegląd', 'Plan', 'Treningi', 'Monitoring', 'Nawyki i żywienie', 'Pomiary i testy', 'Płatności', 'Profil'] as const;
export type ClientTab = (typeof CLIENT_TABS)[number];

export type ModalState =
  | { kind: 'appt'; appt?: Appointment; date?: string; time?: string; clientId?: string; /** Istniejąca wizyta: najpierw krótka karta (podgląd i akcje), formularz pod „Edytuj”. */ quick?: boolean }
  | { kind: 'session'; session?: TrainingSession; clientId?: string; appt?: Appointment; date?: string; /** Otwórz od razu z polem „Wklej z notatki”. */ paste?: boolean }
  | { kind: 'client'; client?: Client; /** Nowy podopieczny z wypełnionymi polami (np. ze zgłoszenia). */ prefill?: Partial<Client>; /** Zgłoszenie (Zainteresowani), które po zapisie dostaje status „podopieczny”. */ leadId?: string }
  | { kind: 'measurement'; clientId: string; /** Edycja pomiaru trenera (pomiaru podopiecznego trener nie zmienia — może go tylko ukryć). */ measurement?: Measurement }
  | { kind: 'test'; clientId: string; name?: string }
  | { kind: 'payment'; clientId?: string; type: PaymentType; payment?: Payment }
  | { kind: 'injury'; clientId: string; injury?: Client['injuryLog'][number] }
  | { kind: 'exercise'; exercise?: LibraryExercise; name?: string }
  | { kind: 'plan'; plan: Plan; isNew?: boolean; /** Rozwiń tydzień z tą jednostką. */ focusWorkoutId?: string; /** Zapisz razem z planem (np. wizyta z „Zadaj trening”). */ alsoSave?: import('./data/db').Change[] }
  | { kind: 'review'; sessionId: string; /** Ćwiczenie, którego dotyczy komentarz (wyróżnione). */ exIndex?: number }
  /** Trening poza planem na wybrany dzień (albo bez terminu). */
  | { kind: 'assign'; clientId?: string; date?: string; /** Powtórka / kopia wykonanego treningu (także innego podopiecznego). */ sessionId?: string }
  | { kind: 'data' }
  | { kind: 'locations' }
  /** Ustawienia → automatyczne wiadomości do podopiecznych (views/AutoMessages.tsx). */
  | { kind: 'autoMessages' }
  /** Ustawienia → „Mój profil” trenera (views/TrainerProfile.tsx). */
  | { kind: 'trainerProfile' }
  | { kind: 'location'; location?: Location };

export interface NavValue {
  section: Section;
  go: (s: Section) => void;
  clientId: string | null;
  clientTab: ClientTab;
  openClient: (id: string, tab?: ClientTab) => void;
  setClientTab: (t: ClientTab) => void;
  closeClient: () => void;
  openModal: (m: ModalState) => void;
  closeModal: () => void;
  /** „Zobacz jako {imię}”: aplikacja podopiecznego tylko do odczytu (athlete/ViewAsAthlete.tsx). */
  previewAthlete?: (clientId: string) => void;
  /** Uruchamia tryb zawodnika dla klienta (opcjonalnie od razu z wybranym treningiem). */
  startAthlete: (clientId: string, start?: RunStart) => void;
  /** Trener prowadzi trening 1:1 na żywo (opcjonalnie z wizyty albo od razu z wybranym treningiem). */
  startLive: (clientId: string, appointmentId?: string, editSessionId?: string, start?: RunStart) => void;
}

export const NavCtx = createContext<NavValue | null>(null);

export function useNav(): NavValue {
  const v = useContext(NavCtx);
  if (!v) throw new Error('useNav poza App');
  return v;
}
