import { createClient } from '@supabase/supabase-js';
import { guardedFetch } from './authGuard';
import { SUPABASE_KEY, SUPABASE_URL } from './config';

/** Czy na tym urządzeniu jest zapisana sesja (także z wygasłym tokenem, która czeka na odświeżenie). */
function hasStoredSession(): boolean {
  try {
    const raw = localStorage.getItem(`sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`);
    return !!raw && !!(JSON.parse(raw) as { refresh_token?: string }).refresh_token;
  } catch {
    return false;
  }
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  // kody zapasowe do logowania dwuetapowego (Ustawienia → Bezpieczeństwo); serwer może je mieć wyłączone — wtedy tylko instrukcja
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, experimental: { recoveryCodes: true } },
  global: { fetch: guardedFetch(SUPABASE_KEY, hasStoredSession) },
});
