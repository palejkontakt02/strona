import ts from 'typescript';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import hardening from '../../supabase/hardening.sql?raw';
import schema from '../../supabase/schema.sql?raw';
import type { Change, Collection, Db } from './db';

/* Atrapa klienta Supabase: tabele w pamięci, limit 1000 wierszy na zapytanie (jak PostgREST), dziennik wywołań rpc. */
const h = vi.hoisted(() => {
  type R = Record<string, unknown>;
  const st = { tables: {} as Record<string, Map<string, R>>, rpcs: [] as { name: string; args: R }[], rpc: {} as Record<string, unknown>, fail: {} as Record<string, { code: string; message: string }>, maxRows: 1000 };
  const table = (t: string) => (st.tables[t] ??= new Map());
  const query = (t: string) => {
    let op: 'select' | 'upsert' | 'delete' = 'select';
    let rows: R[] = [];
    let range: [number, number] = [0, Infinity];
    let order: string | null = null;
    const filters: ((r: R) => boolean)[] = [];
    let single = false;
    const run = () => {
      if (st.fail[t]) return { data: null, error: st.fail[t] };
      if (op === 'upsert') {
        // jak sieć i jsonb: pola `undefined` znikają; brakujące kolumny nie kasują istniejących
        for (const r of rows) table(t).set(String(r.id), { ...table(t).get(String(r.id)), ...(JSON.parse(JSON.stringify(r)) as R) });
        return { data: null, error: null };
      }
      let out = [...table(t).values()].filter((r) => filters.every((f) => f(r)));
      if (op === 'delete') {
        for (const r of out) table(t).delete(String(r.id));
        return { data: out, error: null };
      }
      if (order) out = out.sort((a, b) => (String(a[order!]) < String(b[order!]) ? -1 : 1));
      else out = out.reverse();
      out = out.slice(range[0], Math.min(range[1] + 1, range[0] + st.maxRows));
      return { data: single ? (out[0] ?? null) : structuredClone(out), error: null };
    };
    const q = {
      select: () => q,
      order: (k: string) => ((order = k), q),
      range: (a: number, b: number) => ((range = [a, b]), q),
      limit: (n: number) => ((range = [0, n - 1]), q),
      eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
      in: (k: string, v: unknown[]) => (filters.push((r) => v.includes(r[k])), q),
      abortSignal: () => q,
      maybeSingle: () => ((single = true), q),
      upsert: (r: R | R[]) => ((op = 'upsert'), (rows = Array.isArray(r) ? r : [r]), q),
      delete: () => ((op = 'delete'), q),
      then: (ok: (x: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve().then(run).then(ok, no),
    };
    return q;
  };
  return { st, supabase: { from: query, rpc: async (name: string, args: R = {}) => (st.rpcs.push({ name, args }), { data: st.rpc[name] ?? null, error: null }), auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) } } };
});
vi.mock('./supabase', () => ({ supabase: h.supabase }));
vi.mock('./snapshot', () => ({ readSnapshot: async () => null, saveSnapshot: async () => undefined }));

const { createSupabaseRepository } = await import('./supabaseRepository');

const SQL = `${schema}\n${hardening}`;
const SOURCES = import.meta.glob('../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const DOMAIN = new URL('../domain.ts', import.meta.url).pathname;

/* Obiekt z WSZYSTKIMI polami interfejsu (także opcjonalnymi), zbudowany z typów w domain.ts: nowe pole samo trafia do testu. */
const program = ts.createProgram([DOMAIN], { strict: true, target: ts.ScriptTarget.ES2022, moduleResolution: ts.ModuleResolutionKind.Bundler, module: ts.ModuleKind.ESNext, noEmit: true, skipLibCheck: true, types: [] });
const checker = program.getTypeChecker();
const mod = checker.getSymbolAtLocation(program.getSourceFile(DOMAIN)!)!;
const exported = checker.getExportsOfModule(mod);
let n = 0;
function sample(type: ts.Type, name: string, depth: number): unknown {
  if (type.isUnion()) {
    const rest = type.types.filter((t) => !(t.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null)));
    return sample(rest.find((t) => t.flags & ts.TypeFlags.Object) ?? rest[rest.length - 1], name, depth);
  }
  if (type.isStringLiteral() || type.isNumberLiteral()) return type.value;
  if (type.flags & ts.TypeFlags.BooleanLiteral) return true;
  if (type.flags & ts.TypeFlags.BooleanLike) return true;
  if (type.flags & ts.TypeFlags.NumberLike) return 1 + (++n % 5);
  // pliki: tylko adresy „sb:” / „idb:” są poprawne
  if (name === 'ref' || name === 'shot') return 'sb:c1/plik.jpg';
  if (type.flags & ts.TypeFlags.StringLike) return /date|from|to$|week$|until|since/i.test(name) ? '2026-12-07' : `${name}${++n}`;
  if (checker.isArrayType(type)) return depth > 7 ? [] : [sample(checker.getTypeArguments(type as ts.TypeReference)[0], name, depth + 1)];
  const idx = checker.getIndexTypeOfType(type, ts.IndexKind.String);
  const out: Record<string, unknown> = idx ? { k1: sample(idx, name, depth + 1) } : {};
  if (depth > 9) return out;
  for (const p of checker.getPropertiesOfType(type)) out[p.name] = sample(checker.getTypeOfSymbol(p), p.name, depth + 1);
  return out;
}
const full = (name: string) => sample(checker.getDeclaredTypeOfSymbol(exported.find((e) => e.name === name)!), name, 0) as Record<string, unknown> & { id: string };

const ITEMS: Record<Collection, string> = { clients: 'Client', plans: 'Plan', sessions: 'TrainingSession', appointments: 'Appointment', library: 'LibraryExercise', locations: 'Location', trainer_notes: 'TrainerNotes', groups: 'Group', group_classes: 'GroupClass' };

beforeEach(() => {
  h.st.tables = {};
  h.st.rpcs = [];
  h.st.rpc = {};
  h.st.fail = {};
});

describe('zapis i odczyt w chmurze', () => {
  for (const [col, type] of Object.entries(ITEMS) as [Collection, string][])
    it(`${type}: każde pole z domain.ts przeżywa zapis i odczyt`, async () => {
      const item = full(type);
      expect(Object.keys(item).length).toBeGreaterThan(4);
      const repo = createSupabaseRepository('trainer');
      await repo.apply([{ op: 'put', col, item } as unknown as Change]);
      const back = ((await repo.load()) as unknown as Record<string, unknown[]>)[col];
      expect(back).toHaveLength(1);
      const got = back[0] as Record<string, unknown>;
      for (const k of Object.keys(item)) expect(got[k], `${type}.${k}`).toEqual(item[k]);
    });

  it('więcej niż 1000 wierszy: nic nie ginie i nic się nie dubluje', async () => {
    const repo = createSupabaseRepository('trainer');
    const list = Array.from({ length: 2345 }, (_, i) => ({ id: `s${String(i).padStart(5, '0')}`, clientId: 'c1', date: '2026-12-07', charge: 'brak', exercises: [] }));
    for (const s of list) (h.st.tables.sessions ??= new Map()).set(s.id, { id: s.id, client_id: 'c1', data: s });
    const db = await repo.load();
    expect(db.sessions).toHaveLength(2345);
    expect(new Set(db.sessions.map((s) => s.id)).size).toBe(2345);
  });

  it('kopia zapasowa: chwilowy błąd przy grupach przerywa wczytywanie zamiast po cichu je pominąć', async () => {
    const repo = createSupabaseRepository('trainer');
    const next = { clients: [], plans: [], sessions: [], appointments: [], library: [], locations: [], trainer_notes: [], groups: [full('Group')], group_classes: [] } as unknown as Db;
    h.st.fail.groups = { code: '', message: 'TypeError: Failed to fetch' };
    await expect(repo.replaceAll(next)).rejects.toBeTruthy();
    h.st.fail.groups = { code: '42P01', message: 'relation "public.groups" does not exist' };
    await expect(repo.replaceAll(next)).resolves.toBeUndefined();
  });

  it('podopieczny zapisuje tylko swoje treningi (zmiana profilu nie idzie do bazy)', async () => {
    const repo = createSupabaseRepository('client');
    await repo.apply([{ op: 'put', col: 'clients', item: full('Client') }, { op: 'put', col: 'sessions', item: full('TrainingSession') }] as unknown as Change[]);
    expect(h.st.tables.clients?.size ?? 0).toBe(0);
    expect(h.st.tables.sessions.size).toBe(1);
  });
});

describe('kod zgodny z bazą (supabase/*.sql, ostatnia definicja wygrywa)', () => {
  const code = Object.entries(SOURCES).filter(([f]) => !/\.test\./.test(f)).map(([, t]) => t).join('\n');

  it('każde wywołanie .rpc(...) ma funkcję o takich argumentach', () => {
    const fns = new Map<string, { names: string[]; required: string[] }>();
    for (const m of SQL.matchAll(/create\s+or\s+replace\s+function\s+(?:public\.)?(\w+)\s*\(([^)]*(?:\([^)]*\)[^)]*)*)\)\s*returns/gi)) {
      const args = m[2].split(',').map((a) => a.trim()).filter(Boolean);
      fns.set(m[1], { names: args.map((a) => a.split(/\s+/)[0]), required: args.filter((a) => !/\bdefault\b/i.test(a)).map((a) => a.split(/\s+/)[0]) });
    }
    const calls = [...code.matchAll(/\.rpc\(\s*'(\w+)'\s*(?:,\s*\{([\s\S]*?)\}\s*\))?/g)];
    expect(calls.length).toBeGreaterThan(30);
    for (const [, name, body] of calls) {
      const f = fns.get(name);
      expect(f, `funkcja ${name} w SQL`).toBeTruthy();
      const used = [...(body ?? '').matchAll(/\b(p_\w+)\s*:/g)].map((x) => x[1]);
      for (const a of used) expect(f!.names, `${name}: argument ${a}`).toContain(a);
      if (body != null) for (const a of f!.required) expect(used, `${name}: wymagany ${a}`).toContain(a);
    }
  });

  it('każda tabela z kodu istnieje i ma włączone RLS', () => {
    const used = new Set([...code.matchAll(/supabase\s*\.from\('(\w+)'\)/g)].map((m) => m[1]));
    for (const c of Object.keys(ITEMS)) used.add(c);
    for (const t of used) {
      expect(SQL, `tabela ${t}`).toMatch(new RegExp(`create table if not exists (public\\.)?${t}\\b`, 'i'));
      expect(SQL, `RLS ${t}`).toMatch(new RegExp(`alter table (public\\.)?${t}\\s+enable row level security|array\\[[^\\]]*'${t}'`, 'i'));
    }
  });

  it('strażnicy i funkcje zapisu w pliku zachowują pola dodane w bazie (sekcja 69)', () => {
    const last = (name: string) => SQL.slice(SQL.toLowerCase().lastIndexOf(`create or replace function public.${name}(`)).split(/end \$\$;/)[0];
    expect(last('save_client_entry')).toContain("'answers'");
    expect(last('guard_client_owned')).toContain("'react'");
    expect(last('guard_client_session')).toContain("'coachReact'");
    expect(last('guard_client_session')).toContain("'painNext'");
  });
});
