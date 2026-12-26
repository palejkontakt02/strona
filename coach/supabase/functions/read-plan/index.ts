// Supabase Edge Function „read-plan” — odczyt planu treningowego ze zdjęcia kartki / notatki / zrzutu
// przez Claude (Anthropic). Zwraca JSON {dni:[{nazwa, ćwiczenia:[{nazwa, serie, powtórzenia, ciężar, uwagi, niepewne?}]}]}.
// Instrukcja wdrożenia: supabase/AI.md (sekcja „Plan ze zdjęcia”).
//
// Wywołuje ją panel trenera (supabase.functions.invoke('read-plan')) z tokenem zalogowanego trenera.
// Zdjęcie jest tylko przetwarzane w pamięci i wysyłane do Anthropic — funkcja NIGDZIE go nie zapisuje.
//
// Sekret (Edge Functions → Secrets): ANTHROPIC_API_KEY — ten sam co dla „read-screenshot”
// (nigdy w repozytorium ani w aplikacji). Automatycznie dostępne w Supabase: SUPABASE_URL, SUPABASE_ANON_KEY.
// Limit dzienny: funkcja public.ai_quota_take (sekcja 30 w supabase/hardening.sql), licznik „plan”.
import { createClient } from 'jsr:@supabase/supabase-js@2';

/** Pismo odręczne czyta się wyraźnie lepiej większym modelem; tańsza opcja: 'claude-haiku-5-5' (patrz AI.md). */
const MODEL = 'claude-opus-5-6';
const DAILY_LIMIT = 10;
/** Limit obrazu po zdekodowaniu base64 (aplikacja wysyła ok. 1600 px JPEG). */
const MAX_BYTES = 2.5 * 1024 * 1024;

const env = (k: string) => Deno.env.get(k) ?? '';

// ---------- CORS ----------
const ALLOWED = [/^https:\/\/(www\.)?sebastianpalej\.pl$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];

function cors(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') ?? '';
  const ok = ALLOWED.some((r) => r.test(origin));
  return {
    ...(ok ? { 'Access-Control-Allow-Origin': origin } : {}),
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Max-Age': '86400',
  };
}

function json(req: Request, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json; charset=utf-8' } });
}
const fail = (req: Request, status: number, error: string) => json(req, status, { error });

// ---------- walidacja obrazu ----------
function decodedSize(b64: string): number {
  const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.floor((b64.length * 3) / 4) - pad;
}

/** Typ obrazu po pierwszych bajtach (JPEG / PNG / WebP); null gdy to nie obraz. */
function sniff(b64: string): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  let head: string;
  try {
    head = atob(b64.slice(0, 24));
  } catch {
    return null;
  }
  const b = [...head].map((c) => c.charCodeAt(0));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (head.slice(0, 4) === 'RIFF' && head.slice(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

// ---------- odpowiedź modelu (lekka walidacja; pełna i dopasowanie do biblioteki w src/lib/planFromPhoto.ts) ----------
function extractJson(text: string): unknown {
  const s = text.indexOf('{');
  const e = text.lastIndexOf('}');
  if (s < 0 || e <= s) return null;
  try {
    return JSON.parse(text.slice(s, e + 1));
  } catch {
    return null;
  }
}

const str = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) ? String(v) : typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const FIELDS = ['nazwa', 'serie', 'powtórzenia', 'ciężar', 'uwagi'];

/** Tylko znane pola i rozsądne długości; null gdy nie ma ani jednego ćwiczenia. */
function clean(raw: unknown): { dni: unknown[]; uwagi?: string } | null {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const dni = Array.isArray(o.dni) ? o.dni.slice(0, 14) : [];
  const out = dni
    .map((d) => {
      const r = d && typeof d === 'object' ? (d as Record<string, unknown>) : {};
      const ex = (Array.isArray(r['ćwiczenia']) ? (r['ćwiczenia'] as unknown[]) : []).slice(0, 30).flatMap((e) => {
        const x = e && typeof e === 'object' ? (e as Record<string, unknown>) : {};
        const nazwa = str(x.nazwa, 80);
        if (!nazwa) return [];
        const niepewne = Array.isArray(x.niepewne) ? x.niepewne.filter((f) => typeof f === 'string' && FIELDS.includes(f)) : [];
        return [{ nazwa, serie: str(x.serie, 10), 'powtórzenia': str(x['powtórzenia'], 20), 'ciężar': str(x['ciężar'], 30), uwagi: str(x.uwagi, 200), ...(niepewne.length ? { niepewne } : {}) }];
      });
      return ex.length ? { nazwa: str(r.nazwa, 60), 'ćwiczenia': ex } : null;
    })
    .filter(Boolean) as unknown[];
  if (!out.length) return null;
  const uwagi = str(o.uwagi, 300);
  return uwagi ? { dni: out, uwagi } : { dni: out };
}

const PROMPT = `Na zdjęciu jest (prawdopodobnie) plan treningowy siłowy: odręczna kartka, wydruk, tablica albo zrzut z notatek.
Przepisz go wiernie do JSON. Dzień / trening (np. „Poniedziałek”, „Trening A”, „Dzień 1: nogi”) to element listy "dni".
Dla każdego ćwiczenia podaj:
- nazwa — nazwa ćwiczenia po polsku, tak jak na kartce (popraw tylko oczywiste literówki, nie zamieniaj na inne ćwiczenie),
- serie — liczba serii (np. "4"); gdy zapis to „4x8” albo „4×8”, serie = "4", powtórzenia = "8",
- powtórzenia — np. "8", "8-10", "10/10" (na stronę), "30 s", "max",
- ciężar — np. "80 kg", "70%", "RPE 8", "guma"; brak → "",
- uwagi — tempo, przerwa, wskazówki zapisane przy ćwiczeniu; brak → "".
Niczego nie wymyślaj: czego nie ma na zdjęciu, zostaw jako "". Gdy pole jest trudne do odczytania, wpisz najlepszy odczyt
i dodaj nazwę pola do listy "niepewne" (dozwolone: "nazwa", "serie", "powtórzenia", "ciężar", "uwagi").
Jeśli na zdjęciu nie ma planu treningowego — zwróć {"dni": [], "uwagi": "<krótko po polsku, co widać>"}.
Odpowiedz WYŁĄCZNIE jednym obiektem JSON, bez komentarza i bez bloków kodu:
{"dni": [{"nazwa": string, "ćwiczenia": [{"nazwa": string, "serie": string, "powtórzenia": string, "ciężar": string, "uwagi": string, "niepewne"?: string[]}]}], "uwagi"?: string}`;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
  if (req.method !== 'POST') return fail(req, 405, 'Dozwolone jest tylko POST.');

  const apiKey = env('ANTHROPIC_API_KEY');
  if (!apiKey) return fail(req, 503, 'Odczyt AI nie jest skonfigurowany.');

  // 1. kto pyta — tylko zalogowany trener
  const auth = req.headers.get('Authorization') ?? '';
  if (!/^Bearer\s+\S+/.test(auth)) return fail(req, 401, 'Zaloguj się, aby odczytać plan.');
  const sb = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: u, error: uerr } = await sb.auth.getUser(auth.replace(/^Bearer\s+/, ''));
  if (uerr || !u?.user) return fail(req, 401, 'Sesja wygasła. Zaloguj się ponownie.');
  const { data: isTrainer } = await sb.rpc('is_trainer');
  if (isTrainer !== true) return fail(req, 403, 'Plan ze zdjęcia jest dostępny tylko dla trenera.');

  // 2. obraz (zapytanie większe niż zdjęcie 2,5 MB w base64 + zapas odrzucamy, zanim trafi do pamięci)
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BYTES * 1.4 + 4096) return fail(req, 413, 'Zdjęcie jest za duże (limit 2,5 MB).');
  let body: { image?: unknown };
  try {
    body = await req.json();
  } catch {
    return fail(req, 400, 'Nieprawidłowe zapytanie.');
  }
  const image = typeof body.image === 'string' ? body.image.replace(/^data:[^,]*,/, '').replace(/\s/g, '') : '';
  if (!image) return fail(req, 400, 'Brak zdjęcia.');
  if (decodedSize(image) > MAX_BYTES) return fail(req, 413, 'Zdjęcie jest za duże (limit 2,5 MB).');
  if (!/^[A-Za-z0-9+/]+=*$/.test(image)) return fail(req, 400, 'Nieprawidłowe dane zdjęcia.');
  const mediaType = sniff(image);
  if (!mediaType) return fail(req, 415, 'To nie jest zdjęcie JPG ani PNG.');

  // 3. limit dzienny (osobny licznik „plan”)
  const { data: used, error: qerr } = await sb.rpc('ai_quota_take', { p_kind: 'plan', p_limit: DAILY_LIMIT });
  if (qerr) {
    console.error('ai_quota_take', qerr.message);
    if (/Brak dostępu/.test(qerr.message)) return fail(req, 403, 'Brak dostępu do odczytu AI.');
    return fail(req, 503, 'Limit odczytów nie jest skonfigurowany (sekcja 30 w hardening.sql).');
  }
  if (typeof used !== 'number' || used < 0) return fail(req, 429, `Wykorzystano dzienny limit ${DAILY_LIMIT} odczytów planu. Spróbuj jutro.`);

  // 4. Claude (Messages API). Przy odmowie klasyfikatora API samo ponawia na innym modelu (fallbacks: "default").
  let res: Response;
  try {
    res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-beta': 'server-side-fallback-2026-07-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 8000,
        output_config: { effort: 'medium' },
        fallbacks: 'default',
        messages: [
          {
            role: 'user',
            content: [
              { type: 'image', source: { type: 'base64', media_type: mediaType, data: image } },
              { type: 'text', text: PROMPT },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(90_000),
    });
  } catch (e) {
    console.error('anthropic fetch', String(e));
    return fail(req, 504, 'Odczyt AI nie odpowiedział. Spróbuj ponownie.');
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    console.error('anthropic', res.status, detail.slice(0, 500));
    if (res.status === 429 || res.status === 529) return fail(req, 503, 'Odczyt AI jest chwilowo przeciążony. Spróbuj za chwilę.');
    if (res.status === 401 || res.status === 403) return fail(req, 503, 'Odczyt AI jest źle skonfigurowany (klucz API).');
    return fail(req, 502, 'Odczyt AI się nie udał. Spróbuj innego zdjęcia.');
  }
  const msg = (await res.json().catch(() => null)) as { stop_reason?: string; content?: { type: string; text?: string }[] } | null;
  if (!msg || msg.stop_reason === 'refusal') return fail(req, 502, 'Odczyt AI się nie udał. Spróbuj innego zdjęcia.');
  if (msg.stop_reason === 'max_tokens') return fail(req, 502, 'Plan jest za długi na jeden odczyt. Zrób zdjęcie mniejszej części.');
  const text = (msg.content ?? [])
    .filter((b) => b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('\n');

  const raw = extractJson(text);
  const out = clean(raw);
  if (!out) {
    const note = raw && typeof raw === 'object' ? str((raw as Record<string, unknown>).uwagi, 200) : '';
    return fail(req, 422, note ? `Nie znaleziono planu na zdjęciu: ${note}` : 'Nie znaleziono planu na zdjęciu.');
  }
  return json(req, 200, { ...out, remaining: Math.max(0, DAILY_LIMIT - used) });
});
