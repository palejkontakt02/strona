import { useEffect, useState } from 'react';
import { normalizeProfile } from '../lib/trainerProfile';
import { PRIVATE_KEYS, isMissingTable, mergeProfile, normalizePrivate, privateChanged, publicChanged, splitProfile, type TrainerPrivate } from '../lib/trainerPrivate';
import type { MonthGoals } from '../lib/monthGoals';
import type { TravelTable } from '../lib/hourlyRate';
import { withDayNote, type DayNote } from '../lib/dayNotes';
import { cloudMode } from './config';
import { supabase } from './supabase';

/**
 * Profil trenera — widoczny także dla podopiecznych (imię, zdjęcie, telefon, dane do przelewu,
 * godziny odpowiedzi, urlop). Jeden rekord. W chmurze: tabela `trainer_profile` (sekcja 29
 * w hardening.sql; zapis tylko trener, odczyt każdy zalogowany). Lokalnie: localStorage.
 * Wyjątek: cele miesiąca i czasy dojazdu (`monthGoals`, `travel`) to dane tylko trenera. W chmurze
 * leżą w tabeli `trainer_private` (sekcja 53), a tutaj są doklejane do profilu przy odczycie.
 * Logika (urlop, cennik, porządkowanie): lib/trainerProfile.ts.
 */
export interface TrainerProfile {
  name?: string;
  /** Odnośnik do pliku (sb:trainer/<plik> / idb:<id>) — data/files.ts, otwierany przez fileUrl(). */
  photo?: string;
  phone?: string;
  email?: string;
  bankAccount?: string;
  bankName?: string;
  blikPhone?: string;
  prices?: { single?: number; package?: { sessions: number; price: number }; subscription?: number };
  /** Rodzaje wizyt poza treningiem (konsultacja, masaż, własne). Brak = lista startowa. */
  visitTypes?: { name: string; duration?: number }[];
  /** Domyślna długość wizyty w minutach. */
  defaultDuration?: number;
  /** Godziny pracy; days: 1 = poniedziałek … 7 = niedziela. */
  workHours?: import('../lib/freeSlots').WorkHours;
  /** Np. „odpisuję do 20:00”. */
  replyHours?: string;
  /** „Zdanie na tydzień” — używa go zapowiedź tygodnia. */
  weeklyNote?: string;
  /** Urlop trenera: daty YYYY-MM-DD (włącznie); message — automatyczna odpowiedź w rozmowie. */
  vacation?: { from: string; to: string; message?: string };
  /** Kiedy przypominać podopiecznemu o wizycie (push): brak = rano tego dnia. Logika: lib/visitReminder.ts, baza: sekcja 42. */
  visitReminder?: 'morning' | 'before2h' | 'evening';
  /** Link do wystawienia opinii w Google (https, g.page/… albo search.google.com/local/writereview…) — lib/reviewAsk.ts. */
  googleReviewLink?: string;
  /** „Moje rozgrzewki” trenera (biblioteka rozgrzewek do planów) — lib/warmupLibrary.ts. */
  warmups?: import('../lib/warmupLibrary').WarmupPreset[];
  /** Konto na Instagramie (bez @) — podpis na grafikach z rekordem (lib/recordShare.ts). */
  instagram?: string;
  /** Cele na bieżący miesiąc (pulpit i Płatności → Liczby) — lib/monthGoals.ts. */
  monthGoals?: MonthGoals;
  /** Czasy dojazdu między miejscami w minutach (klucz „idA|idB”) — realna stawka za godzinę, lib/hourlyRate.ts. */
  travel?: TravelTable;
  /** Wideo powitalne dla nowych podopiecznych (link YouTube / Vimeo / plik https) — lib/welcomeVideo.ts. */
  welcomeVideo?: import('../lib/welcomeVideo').WelcomeVideo;
  /** Przerwy i czas prywatny w grafiku (tylko trener, część prywatna profilu) — lib/timeBlocks.ts. */
  blocks?: import('../lib/timeBlocks').TimeBlock[];
  /** Dni wolne od pracy, w które trener pracuje (tylko trener) — lib/holidays.ts. */
  holidayWork?: string[];
  /** Ostatnia kopia zapasowa i przypomnienie (tylko trener) — lib/trainerPrivate.ts. */
  backup?: import('../lib/trainerPrivate').BackupMark;
  /** Notatki przypięte do dni kalendarza (tylko trener) — lib/dayNotes.ts. */
  dayNotes?: import('../lib/dayNotes').DayNotes;
}

/** Klucz w localStorage (tryb lokalny / demo). */
export const PROFILE_KEY = 'fitowa-trainer-profile';
/** Folder zdjęcia trenera w koszyku „client-files” (odczyt dla podopiecznych: sekcja 29). */
export const PROFILE_PHOTO_FOLDER = 'trainer';

/** Dane przykładowe (tryb lokalny, pierwsze uruchomienie) — żeby podgląd podopiecznego miał co pokazać. */
const DEMO: TrainerProfile = {
  name: 'Sebastian Palej',
  phone: '+48 600 100 200',
  email: 'trener@example.com',
  bankAccount: '11 1111 1111 1111 1111 1111 1111',
  bankName: 'Bank (dane przykładowe)',
  blikPhone: '+48 600 100 200',
  prices: { single: 150, package: { sessions: 10, price: 1300 }, subscription: 520 },
  defaultDuration: 60,
  workHours: { from: '07:00', to: '20:00', days: [1, 2, 3, 4, 5] },
  replyHours: 'Odpisuję w dni robocze do 20:00',
};

/* ---------- zapis lokalny ---------- */

export function loadProfileLocal(): TrainerProfile {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (raw == null) {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(DEMO));
      return { ...DEMO };
    }
    return normalizeProfile(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function saveProfileLocal(p: TrainerProfile): void {
  localStorage.setItem(PROFILE_KEY, JSON.stringify(normalizeProfile(p)));
}

/* ---------- zapis w chmurze (tabele trainer_profile, sekcja 29, i trainer_private, sekcja 53) ---------- */

/**
 * Część prywatna (cele miesiąca, czasy dojazdu) jest w osobnej tabeli `trainer_private` (tylko trener),
 * bo `trainer_profile` czyta każdy zalogowany podopieczny. Stan tabeli prywatnej po ostatnim odczycie:
 * 'ok' (jest i odpowiada), 'missing' (sekcja 53 jeszcze nie uruchomiona), 'error' (np. brak sieci).
 */
type PrivState = 'unknown' | 'ok' | 'missing' | 'error';
let privState: PrivState = 'unknown';
/** Ostatnio odczytana / zapisana część prywatna (żeby nie zapisywać jej bez zmiany). */
let privKnown: TrainerPrivate | null = null;

/** Wiersz z trainer_private; null = brak wiersza, brak tabeli albo błąd (aplikacja działa dalej). */
async function loadPrivateCloud(): Promise<TrainerPrivate | null> {
  try {
    const { data, error } = await supabase.from('trainer_private').select('data').eq('id', 'me').maybeSingle();
    if (error) {
      privState = isMissingTable(error) ? 'missing' : 'error';
      return null;
    }
    privState = 'ok';
    const row = data as { data?: unknown } | null;
    return row ? normalizePrivate(row.data) : null;
  } catch {
    privState = 'error';
    return null;
  }
}

export async function loadProfileCloud(): Promise<TrainerProfile> {
  const [pubRes, read] = await Promise.all([supabase.from('trainer_profile').select('data').eq('id', 'me').maybeSingle(), loadPrivateCloud()]);
  const { data, error } = pubRes;
  if (error && isMissingTable(error)) return {};
  if (error) throw error;
  // chwilowy błąd odczytu części prywatnej: zostaje ostatnia znana (cele i grafik nie znikają z ekranu)
  const priv = (privState as PrivState) === 'error' ? privKnown : read;
  privKnown = priv; // null = wiersza jeszcze nie ma: pierwszy zapis przeniesie tam stare wartości z profilu
  return mergeProfile(normalizeProfile((data as { data?: unknown } | null)?.data), priv);
}

/**
 * Zapis profilu w chmurze. Część prywatna idzie do trainer_private (tylko gdy się zmieniła), reszta do
 * trainer_profile (bez celów i dojazdów). Gdy tabeli prywatnej jeszcze nie ma, cele i dojazdy zostają
 * po staremu w profilu, żeby funkcje działały do czasu uruchomienia sekcji 53 (migracja je przeniesie).
 * `prev` = profil sprzed zmiany (pomija zapis części, która się nie zmieniła).
 */
export async function saveProfileCloud(p: TrainerProfile, prev?: TrainerProfile | null): Promise<void> {
  const { pub, priv: wanted } = splitProfile(normalizeProfile(p));
  let priv = wanted;
  const now = new Date().toISOString();
  let legacy = false; // cele i dojazdy w starym miejscu (brak tabeli prywatnej)
  const privDirty = !privKnown || privateChanged(priv, privKnown);
  if (privDirty) {
    if (privState !== 'ok') {
      // po błędzie odczytu sprawdź jeszcze raz, zanim coś nadpiszesz: pola, których ten zapis nie zmieniał, zostają z bazy
      const blind = privState === 'error' && !privKnown;
      const stored = await loadPrivateCloud();
      if ((privState as PrivState) === 'error') throw new Error('Failed to fetch');
      if (blind && stored) {
        const was = splitProfile(normalizeProfile(prev ?? {})).priv;
        const merged: TrainerPrivate = { ...stored };
        for (const k of PRIVATE_KEYS) if (privateChanged({ [k]: wanted[k] }, { [k]: was[k] })) Object.assign(merged, { [k]: wanted[k] });
        priv = normalizePrivate(merged);
      }
    }
    if (privState === 'missing') legacy = true;
    else {
      const { error } = await supabase.from('trainer_private').upsert({ id: 'me', data: priv, updated_at: now });
      if (error && isMissingTable(error)) {
        privState = 'missing';
        legacy = true;
      } else if (error) throw error;
      else privState = 'ok';
    }
  } else if (privState === 'missing') legacy = true;
  if (legacy || !prev || publicChanged(p, prev) || privState !== 'ok') {
    const { error } = await supabase.from('trainer_profile').upsert({ id: 'me', data: legacy ? { ...pub, ...priv, dayNotes: undefined } : pub, updated_at: now });
    if (error && isMissingTable(error)) throw new Error('DB_OUTDATED_29');
    if (error) throw error;
  }
  privKnown = priv;
}

/** Tylko do testów: zeruje pamięć stanu tabeli prywatnej. */
export function resetPrivateStateForTests(): void {
  privState = 'unknown';
  privKnown = null;
}

/* ---------- wspólny stan (wszystkie komponenty widzą ten sam profil) ---------- */

let cache: TrainerProfile | null = null;
let loading: Promise<void> | null = null;
const subs = new Set<(p: TrainerProfile) => void>();
/** false = na ekranie jest pusty profil, bo odczyt z chmury się nie udał (nie wolno nim nadpisać bazy). */
let known = false;
/** Numer zapisu: odczyt rozpoczęty przed zapisem nie cofa go na ekranie. */
let saves = 0;
const emit = (p: TrainerProfile) => {
  cache = p;
  subs.forEach((f) => f(p));
};

function ensureLoaded(): void {
  if (cache || loading) return;
  if (!cloudMode()) {
    known = true;
    emit(loadProfileLocal());
    return;
  }
  fetchCloud();
}

function fetchCloud(): void {
  if (loading) return;
  const at = saves;
  loading = loadProfileCloud()
    .then((p) => {
      if (at !== saves) return;
      known = true;
      emit(p);
    })
    .catch(() => {
      // brak sieci: zostaje to, co już wczytane; bez niczego na ekranie pusty profil, ale oznaczony jako niepewny
      if (!cache) emit({});
    })
    .finally(() => {
      loading = null;
    });
}

/** Odświeżenie z chmury (np. po powrocie do aplikacji). */
export function reloadTrainerProfile(): void {
  if (cloudMode()) fetchCloud();
  else {
    cache = null;
    ensureLoaded();
  }
}

if (typeof window !== 'undefined') {
  // tryb lokalny: zmiana w innej karcie (np. podgląd podopiecznego)
  window.addEventListener('storage', (e) => {
    if (e.key === PROFILE_KEY && !cloudMode()) emit(loadProfileLocal());
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && cloudMode() && subs.size) reloadTrainerProfile();
  });
}

/** Zapis profilu (trener). Zwraca false przy błędzie; `error` — komunikat do pokazania. */
export async function saveTrainerProfile(p: TrainerProfile): Promise<{ ok: boolean; error?: string }> {
  let next = normalizeProfile(p);
  let prev = cache;
  if (cloudMode() && !known) {
    // profil się nie wczytał, więc `p` powstało z pustego: najpierw prawdziwy profil, a na niego tylko wpisane pola
    try {
      prev = await loadProfileCloud();
    } catch {
      return { ok: false, error: 'Profil się jeszcze nie wczytał. Sprawdź połączenie i zapisz ponownie.' };
    }
    next = normalizeProfile({ ...prev, ...Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined)) } as TrainerProfile);
    known = true;
  }
  saves++;
  emit(next);
  try {
    if (cloudMode()) await saveProfileCloud(next, prev);
    else saveProfileLocal(next);
    return { ok: true };
  } catch (e) {
    if (prev) emit(prev);
    return { ok: false, error: (e as Error).message === 'DB_OUTDATED_29' ? 'Profil nie zapisał się. Uruchom w Supabase sekcję 29 z hardening.sql.' : 'Nie udało się zapisać profilu. Sprawdź połączenie.' };
  }
}

/**
 * Znacznik kopii zapasowej na koncie trenera. Zapisuje się sam, więc najpierw czyta świeży profil: nie może
 * nadpisać celów ani grafiku pustą kopią po nieudanym wczytaniu. false = nie zapisano (brak sieci albo tabeli z sekcji 53).
 */
export async function saveBackupMark(mark: import('../lib/trainerPrivate').BackupMark): Promise<boolean> {
  try {
    const fresh = cloudMode() ? await loadProfileCloud() : loadProfileLocal();
    if (cloudMode() && privState !== 'ok') return false;
    const next = normalizeProfile({ ...fresh, backup: { ...fresh.backup, ...mark } });
    if (cloudMode()) await saveProfileCloud(next, fresh);
    else saveProfileLocal(next);
    known = true;
    saves++;
    emit(next);
    return true;
  } catch {
    return false;
  }
}

/** Zmiany notatek idą po kolei: dwie szybkie poprawki nie nadpisują się nawzajem. */
let noteChain: Promise<unknown> = Promise.resolve();

/**
 * Notatka jednego dnia (lib/dayNotes.ts). Najpierw świeży profil, potem zmiana tylko tego dnia, żeby nie zgubić
 * notatek wpisanych na innym urządzeniu. Bez tabeli prywatnej (sekcja 53) nie zapisuje nic: profil czytają podopieczni.
 */
export function saveDayNote(date: string, change: Partial<DayNote>): Promise<boolean> {
  const run = async () => {
    try {
      const fresh = cloudMode() ? await loadProfileCloud() : loadProfileLocal();
      if (cloudMode() && privState !== 'ok') return false;
      const next = normalizeProfile({ ...fresh, dayNotes: withDayNote(fresh.dayNotes, date, change) });
      if (cloudMode()) await saveProfileCloud(next, fresh);
      else saveProfileLocal(next);
      known = true;
      saves++;
      emit(next);
      return true;
    } catch {
      return false;
    }
  };
  const p = noteChain.then(run, run);
  noteChain = p;
  return p;
}

/** Profil trenera (odczyt dla trenera i podopiecznych) + zapis. Na starcie pusty `{}`, potem wczytany. */
export function useTrainerProfile(): { profile: TrainerProfile; save(p: TrainerProfile): Promise<boolean>; loaded: boolean } {
  const [profile, setProfile] = useState<TrainerProfile>(() => cache ?? {});
  const [loaded, setLoaded] = useState(!!cache);
  useEffect(() => {
    const f = (p: TrainerProfile) => {
      setProfile(p);
      setLoaded(true);
    };
    subs.add(f);
    if (cache) f(cache);
    else ensureLoaded();
    return () => void subs.delete(f);
  }, []);
  return { profile, loaded, save: async (p) => (await saveTrainerProfile(p)).ok };
}

/** Ostatnio wczytany profil (bez Reacta) — np. do automatycznej odpowiedzi w czasie urlopu. */
export function getTrainerProfileCache(): TrainerProfile | null {
  if (!cache) ensureLoaded();
  return cache;
}
