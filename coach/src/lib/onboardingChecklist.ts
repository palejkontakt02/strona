/**
 * Lista startowa nowego podopiecznego („Start: 3 z 9”): kroki liczone automatycznie z danych, nic nie odhacza się
 * ręcznie. Karta widoczna przez pierwsze 30 dni współpracy (albo do odhaczenia wszystkiego / ukrycia).
 * Na Pulpicie: „Nowe osoby z niedokończonym startem”.
 */
import type { Client } from '../domain';
import { daysBetween, localDay } from './dates';
import { plural } from '../format';
import { billingDone, inviteState, intakeDone, isEmail, normalizePhone, type AccountKnown } from './onboarding';
import { needsConsentPrompt } from './rodo';

export type StartStepId = 'contact' | 'account' | 'rodo' | 'intake' | 'photos' | 'measure' | 'plan' | 'billing' | 'visit';
export interface StartStep {
  id: StartStepId;
  label: string;
  done: boolean;
  /** Co już jest albo czego brakuje. */
  note: string;
  /** Przycisk do miejsca, gdzie się to robi. */
  action: string;
}

export interface StartInput {
  client: Client;
  account: AccountKnown;
  /** Wywiad zdrowotny trenera (PAR-Q) wypełniony. */
  healthDone: boolean;
  /** Plany podopiecznego (bez treningów dodatkowych i równoległych). */
  plans: number;
  /** Wizyty (bez odwołanych) i zapisane treningi. */
  appointments: number;
  sessions: number;
}

/** Ile dni od startu karta jest widoczna. */
export const START_DAYS = 30;

export function startSteps(i: StartInput): StartStep[] {
  const c = i.client;
  const inv = inviteState(c, i.account);
  const photos = (c.progressPhotos ?? []).filter((p) => !p.hidden).length;
  const meas = c.measurements.length + (c.selfMeasurements ?? []).filter((m) => !m.hidden).length;
  const rodo = !needsConsentPrompt(c);
  const intake = intakeDone(c, i.healthDone);
  const mail = isEmail(c.email);
  const phone = normalizePhone(c.phone);
  const paid = billingDone(c);
  return [
    {
      id: 'contact',
      label: 'Dane kontaktowe',
      done: mail,
      note: mail ? [c.email!.trim(), phone].filter(Boolean).join(' · ') : c.email?.trim() ? 'popraw adres e-mail' : 'brak e-maila, bez niego nie połączy konta',
      action: 'Uzupełnij',
    },
    {
      id: 'account',
      label: 'Konto założone',
      done: inv === 'connected',
      note: inv === 'connected' ? 'widzi plan w aplikacji' : inv === 'unconfirmed' ? 'czeka na potwierdzenie e-maila' : c.invitedAt ? 'zaproszenie wysłane, konta jeszcze nie ma' : 'jeszcze bez zaproszenia',
      action: c.invitedAt ? 'Przypomnij' : 'Zaproś',
    },
    { id: 'rodo', label: 'Zgody RODO', done: rodo, note: rodo ? 'zgody zapisane w aplikacji' : 'podopieczny zaznacza je przy pierwszym logowaniu', action: 'Sprawdź' },
    { id: 'intake', label: 'Ankieta wypełniona', done: intake, note: intake ? 'ankieta i PAR-Q gotowe' : 'w aplikacji podopiecznego albo wywiad w profilu', action: 'Otwórz' },
    { id: 'photos', label: 'Zdjęcia początkowe', done: photos > 0, note: photos ? `${photos} ${plural(photos, 'zdjęcie', 'zdjęcia', 'zdjęć')}` : 'przód, bok, tył na start (dodaje podopieczny)', action: 'Poproś' },
    { id: 'measure', label: 'Pomiary początkowe', done: meas > 0, note: meas ? 'jest punkt odniesienia' : 'waga, obwody', action: 'Dodaj' },
    { id: 'plan', label: 'Pierwszy plan przypisany', done: i.plans > 0, note: i.plans ? 'plan gotowy' : 'brak planu', action: 'Utwórz' },
    { id: 'billing', label: 'Pakiet lub płatność', done: paid, note: paid ? (c.payments.length ? 'płatność zapisana' : 'rozliczenie ustawione') : 'dodaj pakiet albo pierwszą płatność', action: 'Dodaj' },
    { id: 'visit', label: 'Pierwsza wizyta umówiona', done: i.appointments > 0 || i.sessions > 0, note: i.appointments > 0 || i.sessions > 0 ? 'w kalendarzu' : 'brak wizyty', action: 'Umów' },
  ];
}

/** Data startu współpracy: data rozpoczęcia z profilu albo dodania do aplikacji. */
export function startDate(c: Pick<Client, 'startDate' | 'createdAt'>): string | undefined {
  return c.startDate || (c.createdAt ? localDay(c.createdAt) : undefined);
}

/** Karta „Start” widoczna: aktywny, nie ukryta, coś jeszcze do zrobienia i pierwsze 30 dni (bez daty: do 3 treningów). */
export function startVisible(c: Client, steps: StartStep[], today: string, sessions: number): boolean {
  if (c.status !== 'aktywny' || c.onboardingHidden) return false;
  if (steps.every((s) => s.done)) return false;
  const from = startDate(c);
  if (!from) return sessions < 3;
  const d = daysBetween(from, today);
  return d <= START_DAYS;
}

export const startProgress = (steps: StartStep[]) => ({ done: steps.filter((s) => s.done).length, total: steps.length });
