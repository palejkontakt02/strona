// Supabase Edge Function „google-sheets”: połączenie konta Google trenera z Fitową (Arkusze Google ↔ plany).
// Opis wdrożenia: supabase/ARKUSZE-GOOGLE.md.
//
// Trener raz loguje się Google w aplikacji (okno Google, uprawnienie `drive.file`: aplikacja widzi WYŁĄCZNIE
// arkusze, które sama utworzyła). Funkcja wymienia jednorazowy kod na klucz odświeżania, szyfruje go
// (AES-GCM, klucz z GOOGLE_CLIENT_SECRET) i zapisuje w bazie (sekcja 37 w hardening.sql). Potem na prośbę
// aplikacji trenera wydaje krótkie (ok. 1 godz.) tokeny dostępu do Arkuszy. Tylko konto trenera (is_trainer).
//
// Sekrety (Edge Functions → Secrets): GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET.
// Wdrażana z verify_jwt = true (wymaga zalogowania w Fitowej).
import { createClient } from 'jsr:@supabase/supabase-js@2';

const env = (k: string) => Deno.env.get(k) ?? '';
const SCOPE = 'https://www.googleapis.com/auth/drive.file openid email';

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' } });

// ---------- szyfrowanie klucza odświeżania ----------
async function aesKey(): Promise<CryptoKey> {
  const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${env('GOOGLE_CLIENT_SECRET')}:fitowa-google-link`));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function seal(text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(), new TextEncoder().encode(text)));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  return b64(out);
}
async function open(sealed: string): Promise<string> {
  const all = unb64(sealed);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, await aesKey(), all.slice(12));
  return new TextDecoder().decode(pt);
}

// ---------- Google OAuth ----------
async function googleToken(params: Record<string, string>): Promise<Record<string, unknown>> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env('GOOGLE_CLIENT_ID'), client_secret: env('GOOGLE_CLIENT_SECRET'), ...params }),
  });
  return (await res.json()) as Record<string, unknown>;
}
/** E-mail konta Google z id_token (tylko do pokazania „połączone z …”). */
function emailOf(idToken: unknown): string {
  try {
    const p = String(idToken).split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return String(JSON.parse(atob(p + '='.repeat((4 - (p.length % 4)) % 4))).email ?? '');
  } catch {
    return '';
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'POST' });
  if (!env('GOOGLE_CLIENT_ID') || !env('GOOGLE_CLIENT_SECRET')) return json(503, { error: 'not_configured', message: 'Brak GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET w sekretach funkcji.' });

  // tokeny połączonych aplikacji (OAuth, np. Claude) mają client_id — one nie dostają dostępu do Google trenera
  try {
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const p = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(atob(p + '='.repeat((4 - (p.length % 4)) % 4)));
    if (claims && typeof claims === 'object' && 'client_id' in claims) return json(403, { error: 'forbidden', message: 'Połączone aplikacje nie mają dostępu do Arkuszy Google.' });
  } catch {
    return json(401, { error: 'unauthorized' });
  }

  // zapytania do bazy jako zalogowany użytkownik (te same reguły co w aplikacji)
  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const t = await db.rpc('is_trainer');
  if (t.error || t.data !== true) return json(403, { error: 'forbidden', message: 'Tylko konto trenera.' });

  let body: { action?: string; code?: string };
  try {
    body = await req.json();
  } catch {
    return json(400, { error: 'bad_json' });
  }

  if (body.action === 'config') {
    const { data } = await db.rpc('google_link_get');
    const row = Array.isArray(data) ? data[0] : null;
    return json(200, { clientId: env('GOOGLE_CLIENT_ID'), scope: SCOPE, connected: !!row, email: row?.email ?? null });
  }

  if (body.action === 'exchange') {
    if (!body.code || body.code.length > 2000) return json(400, { error: 'bad_code' });
    const r = await googleToken({ code: body.code, grant_type: 'authorization_code', redirect_uri: 'postmessage' });
    if (!r.access_token) return json(400, { error: 'google', message: String(r.error_description ?? r.error ?? 'Google odrzucił logowanie.') });
    const email = emailOf(r.id_token);
    // okno Google pozwala odznaczyć uprawnienie — bez dostępu do plików arkusze nie zadziałają
    if (!String(r.scope ?? '').includes('drive.file')) return json(400, { error: 'scope', message: 'W oknie Google nie zaznaczono dostępu do plików na Dysku. Połącz ponownie i zaznacz wszystkie pola.' });
    if (r.refresh_token) {
      const s = await db.rpc('google_link_save', { p_enc: await seal(String(r.refresh_token)), p_email: email });
      if (s.error) return json(500, { error: 'db', message: s.error.message });
    } else {
      const { data } = await db.rpc('google_link_get');
      if (!Array.isArray(data) || !data.length) return json(400, { error: 'no_refresh', message: 'Google nie wydał stałego dostępu. Odłącz Fitową w ustawieniach konta Google (Bezpieczeństwo → Aplikacje innych firm) i połącz ponownie.' });
    }
    return json(200, { access_token: r.access_token, expires_in: r.expires_in, email });
  }

  if (body.action === 'token') {
    const { data, error } = await db.rpc('google_link_get');
    const row = Array.isArray(data) ? data[0] : null;
    if (error || !row) return json(409, { error: 'not_connected', message: 'Połącz konto Google w ustawieniach.' });
    let refresh: string;
    try {
      refresh = await open(row.enc_refresh);
    } catch {
      return json(409, { error: 'not_connected', message: 'Połącz konto Google ponownie.' });
    }
    const r = await googleToken({ refresh_token: refresh, grant_type: 'refresh_token' });
    if (!r.access_token) {
      // dostęp cofnięty w Google — trzeba połączyć od nowa
      if (r.error === 'invalid_grant') await db.rpc('google_link_clear');
      return json(409, { error: 'not_connected', message: 'Dostęp do Google wygasł albo został cofnięty. Połącz konto Google ponownie.' });
    }
    return json(200, { access_token: r.access_token, expires_in: r.expires_in, email: row.email });
  }

  if (body.action === 'disconnect') {
    const { data } = await db.rpc('google_link_get');
    const row = Array.isArray(data) ? data[0] : null;
    if (row) {
      try {
        await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(await open(row.enc_refresh))}`, { method: 'POST' });
      } catch {
        // i tak usuwamy z bazy
      }
    }
    await db.rpc('google_link_clear');
    return json(200, { ok: true });
  }

  return json(400, { error: 'bad_action' });
});
