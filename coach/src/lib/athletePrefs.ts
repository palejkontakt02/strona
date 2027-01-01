/**
 * Krótkie wybory podopiecznego zapisane w jego profilu (`client.prefs`, po jednym wpisie na rodzaj). Zapisuje je
 * funkcja save_athlete_pref (sekcja 74 w hardening.sql), jak każdy inny wpis podopiecznego: przez kolejkę offline.
 */
import type { Client, ISODate } from '../domain';

/** 193: od kiedy liczą się gratulacje i rekordy. Bez `from` nowy start jest wyłączony. Powodu nie zapisujemy. */
export interface NewStartPref {
  id: 'newStart';
  from?: ISODate;
  /** Gratulacje liczone od nowego startu. */
  praise?: boolean;
  /** Pokazuj też rekord życia. */
  showLife?: boolean;
}
/** 197: „Nie pokazuj mi wagi”. */
export interface HideWeightPref {
  id: 'hideWeight';
  on: boolean;
}
/** 200: krok powrotu po chorobie. Bez odpowiedzi na pytania o objawy: zostają tylko na ekranie. */
export interface IllnessPref {
  id: 'illness';
  /** Nieobecność „choroba”, której dotyczy. */
  absence: string;
  step: 1 | 2 | 3;
  /** Dzień, w którym ustalono krok. */
  at: ISODate;
  done?: boolean;
}
export type AthletePref = NewStartPref | HideWeightPref | IllnessPref;

type Has = Pick<Client, 'prefs'> | undefined;
export const prefOf = <K extends AthletePref['id']>(c: Has, id: K) => (c?.prefs ?? []).find((p) => p.id === id) as Extract<AthletePref, { id: K }> | undefined;
export const weightHidden = (c: Has): boolean => prefOf(c, 'hideWeight')?.on === true;
export const newStartOf = (c: Has): (NewStartPref & { from: ISODate }) | null => {
  const p = prefOf(c, 'newStart');
  return p?.from && /^\d{4}-\d{2}-\d{2}$/.test(p.from) ? { ...p, from: p.from } : null;
};
