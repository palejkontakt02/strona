import { isShowcase } from '../lib/showcaseBoot';

/**
 * Połączenie z Supabase. Adres i klucz publiczny (publishable) są jawne z założenia —
 * dostęp do danych ograniczają reguły RLS w bazie (supabase/schema.sql).
 */
export const SUPABASE_URL = 'https://pmsspumbjsapjqkvjscz.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_WTAEHHICN_ZdqJnJTKNUpQ_sGD71FXb';

/**
 * Tryb chmury (logowanie + wspólne dane) działa na docelowej stronie.
 * Lokalnie i w podglądzie aplikacja działa na danych przykładowych w przeglądarce.
 * Wymuszenie trybu chmury do testów: localStorage['fitowa-cloud'] = '1'.
 */
export function cloudMode(): boolean {
  // pokaz działa tylko na przykładowych danych w pamięci (lib/showcaseBoot.ts)
  if (isShowcase()) return false;
  try {
    if (localStorage.getItem('fitowa-cloud') === '1') return true;
  } catch {
    // brak localStorage
  }
  return /(^|\.)sebastianpalej\.pl$/.test(location.hostname);
}

/**
 * Powiadomienia push (Web Push): klucz PUBLICZNY pary VAPID — jawny z założenia.
 * Klucz prywatny jest tylko w sekretach funkcji Edge „send-push” (supabase/PUSH.md), nigdy w kodzie.
 * Pusty klucz = powiadomienia wyłączone (przełącznik w ustawieniach się nie pokazuje).
 */
export const VAPID_PUBLIC_KEY = 'BK9HmOcEHVlUor9l9Bdh_fJAZULa-tgxz3Ux-RCbXvZ6jbC3dyQ8b9GFy-kFLrqni_wiFWambuc4d92O7TPlm6I';

/**
 * Odczyt zrzutu z Fitatu przez AI (funkcja Edge „read-screenshot”, supabase/AI.md). Na razie wyłączony —
 * podopieczny wpisuje liczby ręcznie, zrzut dalej się dołącza. Włączenie: `true` po wdrożeniu funkcji i klucza.
 */
export const AI_OCR_ENABLED = false;

/**
 * Plan ze zdjęcia kartki (funkcja Edge „read-plan”, supabase/AI.md). Wyłączony, dopóki funkcja nie jest wdrożona:
 * trener widzi wtedy przykładowy odczyt z opisem. Włączenie: `true` po wdrożeniu (do testów: localStorage['fitowa-ai-plan'] = '1').
 */
export const AI_PLAN_ENABLED = false;

/**
 * Arkusze Google ↔ plan (lib/gsheets.ts): identyfikator klienta OAuth (typ „Aplikacja internetowa”) z Google Cloud —
 * jawny z założenia, to nie jest sekret. Pusty = funkcja ukryta. Instrukcja: supabase/GOOGLE.md.
 */
export const GOOGLE_CLIENT_ID: string = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) || '';
