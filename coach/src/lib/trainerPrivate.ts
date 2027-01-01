import type { TrainerProfile } from '../data/trainerProfile';
import { cleanTravel, type TravelTable } from './hourlyRate';
import { normalizeGoals, type MonthGoals } from './monthGoals';
import { cleanDayNotes, type DayNotes } from './dayNotes';
import { cleanBlocks, type TimeBlock } from './timeBlocks';

/*
 * Prywatna część profilu trenera: cele miesiąca (w tym cel przychodu) i czasy dojazdu.
 * Profil (tabela trainer_profile) czyta każdy zalogowany podopieczny, więc te dwa pola w chmurze
 * trzymamy osobno, w tabeli trainer_private (sekcja 53 w hardening.sql, dostęp tylko trener).
 * Reszta aplikacji dalej widzi jeden obiekt profilu: tu jest tylko dzielenie i składanie.
 */

export interface TrainerPrivate {
  monthGoals?: MonthGoals;
  travel?: TravelTable;
  /** Przerwy i czas prywatny w grafiku (lib/timeBlocks.ts). */
  blocks?: TimeBlock[];
  /** Dni wolne od pracy, w które trener i tak pracuje (kalendarz nie proponuje przełożenia) — lib/holidays.ts. */
  holidayWork?: string[];
  /** Ostatnia kopia zapasowa i przypomnienie o niej (Ustawienia → Dane i raporty). */
  backup?: BackupMark;
  /** Notatki przypięte do dni kalendarza (lib/dayNotes.ts). */
  dayNotes?: DayNotes;
}

export interface BackupMark {
  /** Kiedy ostatnio pobrano kopię (ISO). */
  at?: string;
  /** Przypominaj 1. dnia miesiąca (brak = tak). */
  remind?: boolean;
  /** Miesiąc („2027-01”), w którym trener wybrał „Nie teraz”. */
  skip?: string;
}

const cleanBackup = (x: unknown): BackupMark | undefined => {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return undefined;
  const r = x as Record<string, unknown>;
  const out: BackupMark = {
    ...(typeof r.at === 'string' && /^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:?\d{2})$/.test(r.at) ? { at: r.at } : {}),
    ...(typeof r.remind === 'boolean' ? { remind: r.remind } : {}),
    ...(typeof r.skip === 'string' && /^\d{4}-\d{2}$/.test(r.skip) ? { skip: r.skip } : {}),
  };
  return Object.keys(out).length ? out : undefined;
};

const cleanDates = (x: unknown): string[] | undefined => {
  const d = Array.isArray(x) ? [...new Set(x.filter((v): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)))].sort().slice(-60) : [];
  return d.length ? d : undefined;
};

/** Pola profilu, których podopieczny nie może zobaczyć. */
export const PRIVATE_KEYS = ['monthGoals', 'travel', 'blocks', 'holidayWork', 'backup', 'dayNotes'] as const;

/** Porządkuje zapis prywatny (dane z bazy): złe wartości znikają. */
export function normalizePrivate(raw: unknown): TrainerPrivate {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const r = raw as Record<string, unknown>;
  const out: TrainerPrivate = {};
  const goals = normalizeGoals(r.monthGoals);
  if (goals) out.monthGoals = goals;
  const travel = cleanTravel(r.travel);
  if (travel) out.travel = travel;
  const blocks = cleanBlocks(r.blocks);
  if (blocks) out.blocks = blocks;
  const hw = cleanDates(r.holidayWork);
  if (hw) out.holidayWork = hw;
  const backup = cleanBackup(r.backup);
  if (backup) out.backup = backup;
  const notes = cleanDayNotes(r.dayNotes);
  if (notes) out.dayNotes = notes;
  return out;
}

/** Dzieli profil na część widoczną dla podopiecznych i część tylko dla trenera. */
export function splitProfile(p: TrainerProfile): { pub: TrainerProfile; priv: TrainerPrivate } {
  const { monthGoals, travel, blocks, holidayWork, backup, dayNotes, ...pub } = p;
  return { pub, priv: normalizePrivate({ monthGoals, travel, blocks, holidayWork, backup, dayNotes }) };
}

/**
 * Składa profil z obu miejsc. `priv` = wiersz z trainer_private; null, gdy go nie ma (tabela jeszcze
 * nie istnieje, błąd albo pierwszy zapis dopiero przed nami). Wtedy zostają stare wartości z profilu,
 * żeby cele i dojazdy nie zniknęły przed migracją. Gdy wiersz jest, liczy się tylko on.
 */
export function mergeProfile(pub: TrainerProfile, priv: TrainerPrivate | null): TrainerProfile {
  if (!priv) return pub;
  const { monthGoals: _g, travel: _t, blocks: _b, holidayWork: _h, backup: _k, dayNotes: _n, ...rest } = pub;
  return { ...rest, ...(priv.monthGoals ? { monthGoals: priv.monthGoals } : {}), ...(priv.travel ? { travel: priv.travel } : {}), ...(priv.blocks ? { blocks: priv.blocks } : {}), ...(priv.holidayWork ? { holidayWork: priv.holidayWork } : {}), ...(priv.backup ? { backup: priv.backup } : {}), ...(priv.dayNotes ? { dayNotes: priv.dayNotes } : {}) };
}

/** Czy część prywatna się zmieniła (żeby nie zapisywać jej przy każdej zmianie profilu). */
export function privateChanged(a: TrainerPrivate, b: TrainerPrivate): boolean {
  return stable(a) !== stable(b);
}

/** Czy część widoczna się zmieniła. */
export function publicChanged(a: TrainerProfile, b: TrainerProfile): boolean {
  return stable(splitProfile(a).pub) !== stable(splitProfile(b).pub);
}

/** JSON z kluczami w stałej kolejności (porównanie niezależne od kolejności pól). */
function stable(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(stable).join(',')}]`;
  if (x && typeof x === 'object') {
    const o = x as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(x) ?? 'null';
}

/** Błąd bazy „nie ma takiej tabeli” (sekcja jeszcze nie uruchomiona albo pamięć schematu nieodświeżona). */
export function isMissingTable(error: { message?: string; code?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === '42P01' || error.code === 'PGRST205' || /does not exist|schema cache/i.test(error.message ?? '');
}
