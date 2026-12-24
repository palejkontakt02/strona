import { createClient } from '@supabase/supabase-js';
import { SUPABASE_KEY, SUPABASE_URL } from './config';

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  // kody zapasowe do logowania dwuetapowego (Ustawienia → Bezpieczeństwo); serwer może je mieć wyłączone — wtedy tylko instrukcja
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, experimental: { recoveryCodes: true } },
});
