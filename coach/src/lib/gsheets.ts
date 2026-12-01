import type { Client, Plan, TrainingSession } from '../domain';
import { supabase } from '../data/supabase';
import type { XCell, XSheet, XStyle } from './xlsxWrite';

/**
 * Arkusze Google ↔ plany (arkusz Fitowa podopiecznego na Dysku trenera, synchronizowany automatycznie).
 *
 * Logowanie: trener raz łączy konto Google (okno Google, uprawnienie `drive.file` — aplikacja widzi WYŁĄCZNIE
 * arkusze, które sama utworzyła). Klucz odświeżania trzyma zaszyfrowany funkcja Edge „google-sheets”;
 * aplikacja dostaje od niej tylko krótkie tokeny dostępu (ok. 1 godz.). Arkusz jest prywatny na Dysku trenera.
 */

export const sheetUrl = (id: string) => `https://docs.google.com/spreadsheets/d/${id}/edit`;
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const DRIVE = 'https://www.googleapis.com/drive/v3/files';

export class GoogleNotConnected extends Error {}

// ---------- połączenie ----------

export interface GoogleConfig {
  clientId: string;
  scope: string;
  connected: boolean;
  email: string | null;
}

async function fn<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('google-sheets', { body });
  if (error) {
    // treść odpowiedzi funkcji (409 not_connected, 503 not_configured)
    let msg = error.message;
    let code = '';
    try {
      const j = (await (error as { context?: Response }).context?.json()) as { error?: string; message?: string } | undefined;
      code = j?.error ?? '';
      msg = j?.message ?? msg;
    } catch {
      // bez treści
    }
    if (code === 'not_connected') throw new GoogleNotConnected(msg);
    if (code === 'not_configured' || /not found|404/i.test(msg)) throw new GoogleNotConnected('Arkusze Google nie są jeszcze skonfigurowane (supabase/ARKUSZE-GOOGLE.md).');
    throw new Error(msg);
  }
  return data as T;
}

export const googleConfig = () => fn<GoogleConfig>({ action: 'config' });

let token: { value: string; until: number } | null = null;
async function accessToken(): Promise<string> {
  if (token && Date.now() < token.until) return token.value;
  const r = await fn<{ access_token: string; expires_in?: number }>({ action: 'token' });
  token = { value: r.access_token, until: Date.now() + Math.max(60, (r.expires_in ?? 3600) - 120) * 1000 };
  return token.value;
}

type CodeClient = { requestCode: () => void };
type Gis = { accounts: { oauth2: { initCodeClient: (c: { client_id: string; scope: string; ux_mode: 'popup'; callback: (r: { code?: string; error?: string }) => void; error_callback?: (e: { type?: string }) => void }) => CodeClient } } };
let gisLoad: Promise<Gis> | null = null;
function loadGis(): Promise<Gis> {
  const w = window as unknown as { google?: Gis };
  if (w.google?.accounts?.oauth2) return Promise.resolve(w.google);
  gisLoad ??= new Promise<Gis>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => (w.google?.accounts?.oauth2 ? resolve(w.google) : reject(new Error('Nie udało się wczytać logowania Google.')));
    s.onerror = () => {
      gisLoad = null;
      reject(new Error('Brak połączenia z Google. Sprawdź internet.'));
    };
    document.head.appendChild(s);
  });
  return gisLoad;
}

/** Okno logowania Google (wywołać z kliknięcia) → stały dostęp zapisany w funkcji Edge. Zwraca e-mail konta. */
export async function connectGoogle(): Promise<string> {
  const cfg = await googleConfig();
  const gis = await loadGis();
  const code = await new Promise<string>((resolve, reject) => {
    gis.accounts.oauth2
      .initCodeClient({
        client_id: cfg.clientId,
        scope: cfg.scope,
        ux_mode: 'popup',
        callback: (r) => (r.code ? resolve(r.code) : reject(new Error(r.error === 'access_denied' ? 'Nie udzielono dostępu do Arkuszy Google.' : 'Logowanie Google nie powiodło się.'))),
        error_callback: (e) => reject(new Error(e?.type === 'popup_closed' ? 'Zamknięto okno logowania Google.' : e?.type === 'popup_failed_to_open' ? 'Przeglądarka zablokowała okno Google. Zezwól na wyskakujące okna.' : 'Logowanie Google nie powiodło się.')),
      })
      .requestCode();
  });
  const r = await fn<{ access_token: string; expires_in?: number; email: string }>({ action: 'exchange', code });
  token = { value: r.access_token, until: Date.now() + Math.max(60, (r.expires_in ?? 3600) - 120) * 1000 };
  return r.email;
}

export async function disconnectGoogle(): Promise<void> {
  token = null;
  await fn({ action: 'disconnect' });
}

async function api<T>(url: string, init: RequestInit = {}, retry = true): Promise<T> {
  const t = await accessToken();
  const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
  if (res.status === 401 && retry) {
    token = null;
    return api<T>(url, init, false);
  }
  if (!res.ok) {
    if (res.status === 404) throw new SheetGone('Arkusz nie istnieje albo trafił do kosza.');
    let detail = '';
    try {
      detail = ((await res.json()) as { error?: { message?: string } }).error?.message ?? '';
    } catch {
      // bez treści
    }
    if (res.status === 403 && /has not been used|disabled/i.test(detail)) throw new Error(`W Google Cloud nie jest włączone ${/drive/i.test(detail) ? 'Google Drive API' : 'Google Sheets API'} (w projekcie, w którym jest klient „Fitowa”).`);
    if (res.status === 403 && /insufficient|scope/i.test(detail)) throw new Error('Przy łączeniu z Google nie zaznaczono dostępu do plików na Dysku. Odłącz konto Google i połącz ponownie, zaznaczając wszystkie pola w oknie Google.');
    throw new Error(`Arkusze Google: błąd ${res.status}${detail ? ` (${detail.slice(0, 160)})` : ''}.`);
  }
  return (await res.json()) as T;
}
export class SheetGone extends Error {}

// ---------- wygląd: XSheet → Arkusze Google ----------

const rgb = (hex?: string) => (hex ? { red: parseInt(hex.slice(0, 2), 16) / 255, green: parseInt(hex.slice(2, 4), 16) / 255, blue: parseInt(hex.slice(4, 6), 16) / 255 } : undefined);
const BORDER = { thin: 'SOLID', medium: 'SOLID_MEDIUM', dotted: 'DOTTED', hair: 'DOTTED' } as const;

function format(st: XStyle | undefined, bold?: boolean): Record<string, unknown> {
  const s = st ?? {};
  const side = (b?: keyof typeof BORDER) => (b ? { style: BORDER[b], color: rgb(b === 'thin' || b === 'hair' || b === 'dotted' ? s.bc ?? '000000' : '000000') } : undefined);
  return {
    textFormat: { bold: !!(bold || s.bold), italic: !!s.italic, fontSize: s.size ?? 10, ...(s.color ? { foregroundColor: rgb(s.color) } : {}) },
    ...(s.fill ? { backgroundColor: rgb(s.fill) } : {}),
    ...(s.align ? { horizontalAlignment: s.align.toUpperCase() } : {}),
    verticalAlignment: s.valign === 'top' ? 'TOP' : s.valign === 'bottom' ? 'BOTTOM' : 'MIDDLE',
    wrapStrategy: s.wrap ? 'WRAP' : 'OVERFLOW_CELL',
    ...(s.indent ? { padding: { left: 3 + s.indent * 6 } } : {}),
    ...(s.fmt ? { numberFormat: { type: 'NUMBER', pattern: s.fmt } } : {}),
    ...(s.border ? { borders: { left: side(s.border.l), right: side(s.border.r), top: side(s.border.t), bottom: side(s.border.b) } } : {}),
  };
}

function cellData(c: XCell): Record<string, unknown> {
  const o = c && typeof c === 'object' ? c : { v: c };
  const v = o.v;
  const value = v == null || v === '' ? undefined : typeof v === 'number' ? { numberValue: v } : { stringValue: String(v) };
  return { ...(value ? { userEnteredValue: value } : {}), userEnteredFormat: format('st' in o ? o.st : undefined, 'bold' in o ? o.bold : undefined) };
}

/** „C4:E4” → zakres siatki (0-based, koniec wyłącznie). */
function gridRange(sheetId: number, a1: string) {
  const m = a1.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/);
  if (!m) return null;
  const col = (s: string) => [...s].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  return { sheetId, startRowIndex: Number(m[2]) - 1, endRowIndex: Number(m[4]), startColumnIndex: col(m[1]), endColumnIndex: col(m[3]) + 1 };
}

function sheetRequests(sheetId: number, sh: XSheet): unknown[] {
  const cols = Math.max(10, ...sh.rows.map((r) => r.length), sh.widths?.length ?? 0);
  const rowCount = sh.rows.length + 30;
  const freeze = sh.freezeCols ?? 0;
  return [
    { unmergeCells: { range: { sheetId } } },
    { updateCells: { range: { sheetId }, fields: 'userEnteredValue,userEnteredFormat' } },
    {
      updateSheetProperties: {
        properties: { sheetId, gridProperties: { rowCount, columnCount: cols + 2, frozenColumnCount: sh.freezeCols ?? 0, frozenRowCount: sh.header ? 1 : 0, hideGridlines: !!sh.noGrid } },
        fields: 'gridProperties(rowCount,columnCount,frozenColumnCount,frozenRowCount,hideGridlines)',
      },
    },
    { updateCells: { start: { sheetId, rowIndex: 0, columnIndex: 0 }, rows: sh.rows.map((r) => ({ values: r.map(cellData) })), fields: 'userEnteredValue,userEnteredFormat' } },
    // Arkusze Google nie scalają komórek przez granicę zablokowanych kolumn (pasek dnia, opis u góry) — te zostają
    // niescalone (tekst i tak się wylewa, tło ma każda komórka)
    ...(sh.merges ?? [])
      .map((m) => gridRange(sheetId, m))
      .filter((r): r is NonNullable<typeof r> => !!r && !(freeze > r.startColumnIndex && freeze < r.endColumnIndex))
      .map((range) => ({ mergeCells: { range, mergeType: 'MERGE_ALL' } })),
    ...(sh.widths ?? []).map((w, i) => ({ updateDimensionProperties: { range: { sheetId, dimension: 'COLUMNS', startIndex: i, endIndex: i + 1 }, properties: { pixelSize: Math.round(w * 7 + 12) }, fields: 'pixelSize' } })),
    ...Object.entries(sh.heights ?? {}).map(([r, h]) => ({ updateDimensionProperties: { range: { sheetId, dimension: 'ROWS', startIndex: Number(r) - 1, endIndex: Number(r) }, properties: { pixelSize: Math.round(h * 1.34) }, fields: 'pixelSize' } })),
  ];
}

// ---------- arkusz podopiecznego ----------

/** Połączony arkusz podopiecznego: id pliku i zakładki planów (plan → tytuł zakładki). */
export interface ClientSheet {
  id: string;
  /** plan → nazwa zakładki */
  tabs: Record<string, string>;
  /** plan → numer zakładki (zostaje, gdy trener zmieni nazwę zakładki w arkuszu) */
  ids?: Record<string, number>;
}

interface SheetProps {
  sheetId: number;
  title: string;
}

/** Aplikacja → arkusz: wszystkie zakładki od nowa (wygląd jak w pliku .xlsx). Tworzy plik, gdy go nie ma. */
export async function pushClientSheet(client: Pick<Client, 'name'>, link: ClientSheet | undefined, wb: XSheet[], onCreated?: (link: ClientSheet) => Promise<void>): Promise<ClientSheet> {
  let id = link?.id;
  let props: SheetProps[];
  if (!id) {
    const made = await api<{ spreadsheetId: string; sheets: { properties: SheetProps }[] }>(SHEETS, {
      method: 'POST',
      body: JSON.stringify({ properties: { title: `Fitowa – ${client.name}`, locale: 'pl_PL' }, sheets: wb.map((s) => ({ properties: { title: s.name } })) }),
    });
    id = made.spreadsheetId;
    props = made.sheets.map((x) => x.properties);
    // nowy plik od razu przypięty do podopiecznego — gdy dalsza wysyłka się nie uda, kolejna próba użyje tego pliku
    // zamiast tworzyć następny (wcześniej powstawały puste duplikaty)
    await onCreated?.(linkOf(id, wb, props));
  } else {
    props = (await api<{ sheets: { properties: SheetProps }[] }>(`${SHEETS}/${id}?fields=sheets.properties(sheetId,title)`)).sheets.map((x) => x.properties);
    // zakładki: nowe plany dodane, zmienione nazwy planów przemianowane, zakładki usuniętych planów skasowane (własne zakładki trenera zostają)
    const old = link?.tabs ?? {};
    const managedIds = new Set(Object.values(link?.ids ?? {}));
    const managed = new Set([...Object.values(old), 'Monitoring', 'Monitoring zaawansowany']);
    const struct: unknown[] = [];
    let nextId = Math.max(0, ...props.map((p) => p.sheetId)) + 1;
    const want = new Set(wb.map((s) => s.name));
    for (const s of wb) {
      if (props.some((p) => p.title === s.name)) continue;
      const prevTitle = s.planId ? old[s.planId] : undefined;
      const prevId = s.planId ? link?.ids?.[s.planId] : undefined;
      const prev = (prevId != null ? props.find((p) => p.sheetId === prevId && !want.has(p.title)) : undefined) ?? (prevTitle ? props.find((p) => p.title === prevTitle && !want.has(p.title)) : undefined);
      if (prev) {
        struct.push({ updateSheetProperties: { properties: { sheetId: prev.sheetId, title: s.name }, fields: 'title' } });
        prev.title = s.name;
      } else {
        const sheetId = nextId++;
        struct.push({ addSheet: { properties: { sheetId, title: s.name } } });
        props.push({ sheetId, title: s.name });
      }
    }
    const drop = props.filter((p) => (managed.has(p.title) || managedIds.has(p.sheetId)) && !want.has(p.title));
    // arkusz musi mieć choć jedną zakładkę
    if (drop.length && drop.length < props.length) {
      for (const p of drop) struct.push({ deleteSheet: { sheetId: p.sheetId } });
      props = props.filter((p) => !drop.includes(p));
    }
    if (struct.length) await api(`${SHEETS}/${id}:batchUpdate`, { method: 'POST', body: JSON.stringify({ requests: struct }) });
  }
  const requests = wb.flatMap((s) => {
    const p = props.find((x) => x.title === s.name);
    return p ? sheetRequests(p.sheetId, s) : [];
  });
  await api(`${SHEETS}/${id}:batchUpdate`, { method: 'POST', body: JSON.stringify({ requests }) });
  return linkOf(id, wb, props);
}

function linkOf(id: string, wb: XSheet[], props: SheetProps[]): ClientSheet {
  const planTabs = wb.filter((s) => s.planId);
  return {
    id,
    tabs: Object.fromEntries(planTabs.map((s) => [s.planId!, s.name])),
    ids: Object.fromEntries(planTabs.flatMap((s) => {
      const p = props.find((x) => x.title === s.name);
      return p ? [[s.planId!, p.sheetId]] : [];
    })),
  };
}

/** Arkusz podopiecznego zapisany w chmurze (inne urządzenie mogło go już utworzyć, a ta kopia danych jeszcze go nie ma). */
export async function serverSheetLink(clientId: string): Promise<ClientSheet | undefined> {
  const { data, error } = await supabase.from('clients').select('data').eq('id', clientId).maybeSingle();
  if (error) throw error;
  const sheet = (data as { data?: { sheet?: ClientSheet } } | null)?.data?.sheet;
  return sheet?.id ? sheet : undefined;
}

/** Czas ostatniej zmiany pliku (kto by go nie zmienił) — do wykrycia edycji w arkuszu. */
export async function sheetModified(id: string): Promise<string> {
  const r = await api<{ modifiedTime: string; trashed?: boolean }>(`${DRIVE}/${id}?fields=modifiedTime,trashed`);
  if (r.trashed) throw new SheetGone('Arkusz trafił do kosza.');
  return r.modifiedTime;
}

/** Arkusz → aplikacja: wiersze zakładek planów jako tekst (jak w pliku). */
export async function readPlanTabs(link: ClientSheet): Promise<Record<string, string[][]>> {
  if (!Object.keys(link.tabs).length) return {};
  // zakładki szukane po numerze, potem po nazwie; zakładka przemianowana albo usunięta w arkuszu jest pomijana (bez błędu)
  const props = (await api<{ sheets: { properties: SheetProps }[] }>(`${SHEETS}/${link.id}?fields=sheets.properties(sheetId,title)`)).sheets.map((x) => x.properties);
  const entries = Object.entries(link.tabs).flatMap(([planId, title]): [string, string][] => {
    const byId = link.ids?.[planId] != null ? props.find((p) => p.sheetId === link.ids![planId]) : undefined;
    const t = byId?.title ?? props.find((p) => p.title === title)?.title;
    return t ? [[planId, t]] : [];
  });
  if (!entries.length) return {};
  const q = entries.map(([, t]) => `ranges=${encodeURIComponent(`'${t.replace(/'/g, "''")}'`)}`).join('&');
  const r = await api<{ valueRanges?: { values?: unknown[][] }[] }>(`${SHEETS}/${link.id}/values:batchGet?${q}&valueRenderOption=FORMATTED_VALUE`);
  return Object.fromEntries(entries.map(([planId], i) => [planId, (r.valueRanges?.[i]?.values ?? []).map((row) => row.map((c) => (c == null ? '' : String(c))))]));
}

/** Plany podopiecznego w arkuszu: główne i równoległe (bez szablonów i „Dodatkowych treningów”), aktywne najpierw. */
export function sheetPlans(plans: Plan[], clientId: string): Plan[] {
  return plans
    .filter((p) => p.clientId === clientId && !p.template && !p.extra && p.weeks.length)
    .sort((a, b) => Number(!!b.active) - Number(!!a.active) || (b.startDate ?? '').localeCompare(a.startDate ?? ''));
}

/** Zmiana planu albo treningów tego podopiecznego (do wykrycia, że arkusz trzeba odświeżyć). */
export function sheetHash(plans: Plan[], sessions: TrainingSession[], client: Client): string {
  const s = JSON.stringify([plans, sessions.filter((x) => x.clientId === client.id), client.name, client.checkins, client.measurements, client.selfMeasurements, client.tests]);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return `${s.length}:${h >>> 0}`;
}
