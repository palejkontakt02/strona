import { describe, expect, it } from 'vitest';
import hardening from '../../supabase/hardening.sql?raw';
import { del, put, type Db } from '../data/db';
import type { Client } from '../domain';
import {
  accessOutdated,
  changedKeys,
  hasStaffPerm,
  inviteProblem,
  levelOf,
  logLine,
  normalizePerms,
  permsSummary,
  requestAreas,
  STAFF_FIELDS,
  STAFF_NOTE_FIELDS,
  staffCanWrite,
  staffClientIds,
  staffClientTabs,
  staffClientView,
  staffDbView,
  staffSections,
  type ClientAccess,
  type StaffMember,
} from './staffPerms';

const asia: StaffMember = {
  id: 'st-a',
  email: 'asia@x.pl',
  name: 'Asia',
  role: 'asystent',
  perms: { calendar: 'edit', payments: 'view', messages: 'edit', plans: 'view', health: 'none' },
  status: 'aktywny',
  createdAt: '2026-12-01',
};
const sylwia: StaffMember = {
  id: 'st-s',
  email: 'sylwia@x.pl',
  name: 'Sylwia',
  role: 'specjalista',
  specialty: 'Fizjoterapeutka',
  perms: { body: 'view', nutrition: 'none', plans: 'view', health: 'view', payments: 'edit', calendar: 'edit' },
  status: 'aktywny',
  createdAt: '2026-12-01',
};
const consent = (status: ClientAccess['status'], areas: ClientAccess['areas'] = ['body', 'plans', 'health'], clientId = 'c1', staffId = 'st-s'): ClientAccess => ({
  staffId,
  clientId,
  areas,
  status,
  requestedAt: '2026-12-10',
});

const client = (id: string, extra: Partial<Client> = {}): Client =>
  ({
    id,
    name: id === 'c1' ? 'Kacper Nowak' : 'Ola',
    status: 'aktywny',
    phone: '500',
    email: `${id}@x.pl`,
    payments: [{ id: 'p1', type: 'pakiet', amount: 800, date: '2026-12-01', status: 'paid' }],
    measurements: [{ id: 'm1', date: '2026-12-01', weight: 80 }],
    tests: [],
    injuryLog: [{ id: 'i1', date: '2026-12-01', area: 'kolano', status: 'aktywny' }],
    checkins: [{ date: '2026-12-01', sleep: 4 }],
    inbox: [{ id: 'n1', at: '2026-12-01', text: 'hej' }],
    intake: { answers: { a: 'b' } },
    dayLog: [{ date: '2026-12-01', kcal: 2000 }],
    sheet: { id: 'x', tabs: {} },
    reviewed: ['x'],
    consents: [],
    ...extra,
  }) as unknown as Client;

const db = (): Db =>
  ({
    clients: [client('c1'), client('c2')],
    plans: [
      { id: 'pl1', clientId: 'c1', name: 'Siła', weeks: [] },
      { id: 'pl2', clientId: 'c2', name: 'Ola', weeks: [] },
      { id: 'pl3', clientId: '__template__', name: 'Szablon', weeks: [] },
    ],
    sessions: [{ id: 's1', clientId: 'c1', date: '2026-12-01', exercises: [], charge: 'klub', clubRate: 50, paymentId: 'p1' }],
    appointments: [
      { id: 'a1', clientId: 'c1', date: '2026-12-28', time: '10:00', status: 'planned' },
      { id: 'a2', clientId: 'c2', date: '2026-12-29', time: '11:00', status: 'planned' },
    ],
    library: [{ id: 'l1', name: 'Przysiad', cat: 'Dół ciała' }],
    locations: [{ id: 'lo1', name: 'Klub', kind: 'klub', hue: 10, clubRate: 60, payouts: [{ id: 'x', month: '2026-11', amount: 600 }] }],
    trainer_notes: [{ id: 'c1', clientId: 'c1', health: { meds: 'brak' }, notes: 'prywatne', endReason: 'x' }],
  }) as unknown as Db;

describe('normalizePerms', () => {
  it('przycina do roli: asystent wiadomości i zdrowie tylko podgląd, specjalista tylko podgląd i bez płatności / kalendarza', () => {
    expect(normalizePerms('asystent', asia.perms)).toEqual({ calendar: 'edit', payments: 'view', messages: 'view', plans: 'view', health: 'none', body: 'view', nutrition: 'view' });
    expect(normalizePerms('specjalista', sylwia.perms)).toEqual({ calendar: 'none', payments: 'none', messages: 'none', plans: 'view', health: 'view', body: 'view', nutrition: 'none' });
  });
  it('śmieci i nieznane wartości = brak', () => {
    expect(normalizePerms('asystent', { calendar: 'admin', payments: 1, x: 'edit' })).toMatchObject({ calendar: 'none', payments: 'none' });
    expect(normalizePerms('asystent', null).plans).toBe('none');
    expect(normalizePerms('asystent', ['edit']).calendar).toBe('none');
  });
  it('asystent bez planów nie widzi pomiarów ani żywienia', () => {
    expect(normalizePerms('asystent', { plans: 'none', body: 'view', nutrition: 'view' })).toMatchObject({ body: 'none', nutrition: 'none' });
  });
  it('wstrzymany dostęp = brak wszędzie', () => {
    expect(levelOf({ ...asia, status: 'wstrzymany' }, 'calendar')).toBe('none');
  });
});

describe('hasStaffPerm', () => {
  it('asystent: wszyscy podopieczni, poziom wg uprawnień', () => {
    expect(hasStaffPerm(asia, 'calendar', 'edit', 'c2', [])).toBe(true);
    expect(hasStaffPerm(asia, 'payments', 'edit', 'c1', [])).toBe(false);
    expect(hasStaffPerm(asia, 'payments', 'view', 'c1', [])).toBe(true);
    expect(hasStaffPerm(asia, 'messages', 'edit', 'c1', [])).toBe(false);
    expect(hasStaffPerm(asia, 'health', 'view', 'c1', [])).toBe(false);
  });
  it('specjalista: nic bez zgody, po zgodzie tylko zgodzone obszary i tylko podgląd', () => {
    expect(hasStaffPerm(sylwia, 'body', 'view', 'c1', [])).toBe(false);
    expect(hasStaffPerm(sylwia, 'body', 'view', 'c1', [consent('oczekuje')])).toBe(false);
    expect(hasStaffPerm(sylwia, 'body', 'view', 'c1', [consent('odrzucona')])).toBe(false);
    expect(hasStaffPerm(sylwia, 'body', 'view', 'c1', [consent('cofnieta')])).toBe(false);
    const ok = [consent('zgoda')];
    expect(hasStaffPerm(sylwia, 'body', 'view', 'c1', ok)).toBe(true);
    expect(hasStaffPerm(sylwia, 'body', 'view', 'c2', ok)).toBe(false);
    expect(hasStaffPerm(sylwia, 'plans', 'edit', 'c1', ok)).toBe(false);
    expect(hasStaffPerm(sylwia, 'payments', 'view', 'c1', [consent('zgoda', ['body', 'plans', 'health', 'payments' as never])])).toBe(false);
  });
  it('zgoda innego specjalisty się nie liczy', () => {
    expect(hasStaffPerm(sylwia, 'body', 'view', 'c1', [consent('zgoda', ['body'], 'c1', 'inny')])).toBe(false);
  });
  it('poszerzenie uprawnień nie działa bez nowej zgody', () => {
    const wider = { ...sylwia, perms: { ...sylwia.perms, nutrition: 'view' as const } };
    expect(hasStaffPerm(wider, 'nutrition', 'view', 'c1', [consent('zgoda')])).toBe(false);
    expect(accessOutdated(wider, consent('zgoda'))).toBe(true);
    expect(accessOutdated(sylwia, consent('zgoda'))).toBe(false);
    expect(requestAreas(wider)).toEqual(['body', 'nutrition', 'plans', 'health']);
  });
  it('zawężenie uprawnień działa od razu (część wspólna)', () => {
    const narrow = { ...sylwia, perms: { ...sylwia.perms, health: 'none' as const } };
    expect(hasStaffPerm(narrow, 'health', 'view', 'c1', [consent('zgoda')])).toBe(false);
  });
  it('wstrzymany: nic', () => {
    expect(hasStaffPerm({ ...asia, status: 'wstrzymany' }, 'calendar', 'view', 'c1', [])).toBe(false);
    expect(staffClientIds({ ...asia, status: 'wstrzymany' }, [])).toEqual([]);
  });
});

describe('zakładki panelu', () => {
  it('asystent: kalendarz, płatności, ćwiczenia, wiadomości wg uprawnień', () => {
    expect(staffSections(asia, [])).toEqual(['Pulpit', 'Kalendarz', 'Klienci', 'Płatności', 'Ćwiczenia', 'Wiadomości']);
    expect(staffSections({ ...asia, perms: { calendar: 'view' } }, [])).toEqual(['Pulpit', 'Kalendarz', 'Klienci']);
  });
  it('specjalista: bez kalendarza, płatności i wiadomości', () => {
    expect(staffSections(sylwia, [consent('zgoda')])).toEqual(['Pulpit', 'Klienci']);
  });
  it('karta podopiecznego: Profil (konto, usuwanie) nigdy dla współpracownika', () => {
    expect(staffClientTabs(asia, 'c1', [])).toEqual(['Przegląd', 'Plan', 'Treningi', 'Monitoring', 'Nawyki i żywienie', 'Pomiary i testy', 'Płatności']);
    expect(staffClientTabs(sylwia, 'c1', [consent('zgoda')])).toEqual(['Przegląd', 'Plan', 'Treningi', 'Monitoring', 'Pomiary i testy']);
    expect(staffClientTabs(sylwia, 'c2', [consent('zgoda')])).toEqual(['Przegląd']);
  });
});

describe('staffDbView', () => {
  it('asystent: profil bez zdrowia, arkuszy i pól trenera; treningi bez rozliczenia, gdy nie ma płatności', () => {
    const v = staffDbView(db(), { ...asia, perms: { ...asia.perms, payments: 'none' } }, []);
    expect(v.clients).toHaveLength(2);
    const c = v.clients[0] as unknown as Record<string, unknown>;
    expect(c.phone).toBe('500');
    expect(c.inbox).toBeDefined();
    expect(c.intake).toBeUndefined();
    expect(c.injuryLog).toEqual([]);
    expect(c.checkins).toEqual([]);
    expect(c.sheet).toBeUndefined();
    expect(c.reviewed).toBeUndefined();
    expect(c.consents).toBeUndefined();
    expect(c.payments).toEqual([]);
    expect(v.sessions[0]).not.toHaveProperty('clubRate');
    expect(v.sessions[0]).not.toHaveProperty('paymentId');
    expect(v.locations[0].payouts).toEqual([]);
    expect(v.locations[0].clubRate).toBeUndefined();
    expect(v.trainer_notes).toEqual([]);
    expect(v.plans).toHaveLength(3);
    expect(v.appointments).toHaveLength(2);
  });
  it('specjalista: tylko podopieczny ze zgodą, tylko jego obszary, notatki trenera tylko wywiad zdrowotny', () => {
    const v = staffDbView(db(), sylwia, [consent('zgoda')]);
    expect(v.clients.map((c) => c.id)).toEqual(['c1']);
    const c = v.clients[0] as unknown as Record<string, unknown>;
    expect(c.measurements).toHaveLength(1);
    expect(c.intake).toBeDefined();
    expect(c.dayLog).toBeUndefined();
    expect(c.phone).toBeUndefined();
    expect(c.inbox).toBeUndefined();
    expect(c.payments).toEqual([]);
    expect(v.plans.map((p) => p.id)).toEqual(['pl1']);
    expect(v.appointments).toEqual([]);
    expect(v.sessions).toHaveLength(1);
    expect(v.trainer_notes).toEqual([{ id: 'c1', clientId: 'c1', health: { meds: 'brak' } }]);
    expect(v.library).toHaveLength(1);
  });
  it('„Źle się czuję” (stopped): bez podglądu zdrowia znacznika nie ma, ze zdrowiem jest', () => {
    const base = db();
    const d = { ...base, sessions: base.sessions.map((s) => ({ ...s, stopped: { at: '18:20', done: 1, of: 5 } })) };
    expect(staffDbView(d, asia, []).sessions.every((s) => !s.stopped)).toBe(true);
    expect(staffDbView(d, sylwia, [consent('zgoda')]).sessions[0].stopped).toEqual({ at: '18:20', done: 1, of: 5 });
  });
  it('specjalista bez zgody: pusto', () => {
    const v = staffDbView(db(), sylwia, [consent('oczekuje')]);
    expect(v.clients).toEqual([]);
    expect(v.plans).toEqual([]);
    expect(v.sessions).toEqual([]);
    expect(v.library).toEqual([]);
  });
  it('widok profilu zawsze ma wymagane listy', () => {
    const c = staffClientView(client('c1'), sylwia, []);
    expect(c.payments).toEqual([]);
    expect(c.measurements).toEqual([]);
    expect(c.name).toBe('Kacper Nowak');
  });
});

describe('staffCanWrite', () => {
  const editor: StaffMember = { ...asia, perms: { calendar: 'edit', payments: 'edit', plans: 'edit' } };
  const appt = { id: 'a3', clientId: 'c1', date: '2026-12-30', time: '09:00', status: 'planned' as const };
  it('wizyty: tylko z edycją kalendarza', () => {
    const view = staffDbView(db(), editor, []);
    expect(staffCanWrite(editor, put('appointments', appt), view, [])).toMatchObject({ ok: true, kind: 'wizyta', action: 'dodanie', label: '2026-12-30 09:00' });
    expect(staffCanWrite(editor, del('appointments', 'a1'), view, [])).toMatchObject({ ok: true, action: 'usunięcie' });
    const viewer = { ...editor, perms: { calendar: 'view' as const } };
    expect(staffCanWrite(viewer, put('appointments', appt), staffDbView(db(), viewer, []), []).ok).toBe(false);
    expect(staffCanWrite(sylwia, put('appointments', appt), staffDbView(db(), sylwia, [consent('zgoda')]), [consent('zgoda')]).ok).toBe(false);
  });
  it('profil: tylko lista płatności i tylko z edycją płatności', () => {
    const view = staffDbView(db(), editor, []);
    const c = view.clients[0];
    expect(staffCanWrite(editor, put('clients', { ...c, payments: [] }), view, [])).toMatchObject({ ok: true, kind: 'płatności' });
    expect(staffCanWrite(editor, put('clients', { ...c, name: 'Inny' }), view, []).ok).toBe(false);
    expect(staffCanWrite(editor, put('clients', { ...c, payments: [], phone: '1' }), view, []).ok).toBe(false);
    expect(staffCanWrite(editor, put('clients', c), view, [])).toMatchObject({ ok: true, silent: true });
    expect(staffCanWrite(asia, put('clients', { ...staffDbView(db(), asia, []).clients[0], payments: [] }), staffDbView(db(), asia, []), []).ok).toBe(false);
    expect(staffCanWrite(editor, put('clients', { ...c, id: 'nowy' }), view, []).ok).toBe(false);
    expect(staffCanWrite(editor, del('clients', 'c1'), view, []).ok).toBe(false);
  });
  it('treningi, miejsca, notatki trenera: nigdy; ćwiczeń nie usuwa', () => {
    const view = staffDbView(db(), editor, []);
    expect(staffCanWrite(editor, put('sessions', view.sessions[0]), view, []).ok).toBe(false);
    expect(staffCanWrite(editor, put('locations', view.locations[0]), view, []).ok).toBe(false);
    expect(staffCanWrite(editor, put('trainer_notes', { id: 'c1', clientId: 'c1' }), view, []).ok).toBe(false);
    // wiersz historii zmian planu: nic się nie zapisuje, ale nie blokuje zapisu planu z edytora
    expect(staffCanWrite(editor, put('trainer_notes', { id: '__planhist__:p1', clientId: '__planhist__' }), view, [])).toMatchObject({ ok: true, silent: true });
    expect(staffCanWrite(editor, put('trainer_notes', { id: '__trash__:k1', clientId: '__trash__' }), view, [])).toMatchObject({ ok: true, silent: true });
    expect(staffCanWrite(editor, del('trainer_notes', '__trash__:k1'), view, [])).toMatchObject({ ok: true, silent: true });
    expect(staffCanWrite(editor, del('trainer_notes', 'c1'), view, []).ok).toBe(false);
    expect(staffCanWrite(editor, put('library', { id: 'l2', name: 'Wykrok', cat: 'Dół ciała' }), view, []).ok).toBe(true);
    expect(staffCanWrite(editor, del('library', 'l1'), view, []).ok).toBe(false);
  });
  it('plany: edycja planów', () => {
    const view = staffDbView(db(), editor, []);
    expect(staffCanWrite(editor, put('plans', { ...view.plans[0], name: 'Nowa' }), view, [])).toMatchObject({ ok: true, kind: 'plan', action: 'zmiana', label: 'Nowa' });
    expect(staffCanWrite(asia, put('plans', view.plans[0]), view, []).ok).toBe(false);
  });
  it('wstrzymany: nic', () => {
    expect(staffCanWrite({ ...editor, status: 'wstrzymany' }, put('appointments', appt), db(), []).ok).toBe(false);
  });
});

describe('zaproszenie i opisy', () => {
  const ctx = { trainerEmail: 'Trener@x.pl', staffEmails: ['asia@x.pl'], clientEmails: ['c1@x.pl'] };
  it('sprawdza adres', () => {
    expect(inviteProblem('', ctx)).toMatch(/Wpisz/);
    expect(inviteProblem('zly', ctx)).toMatch(/Sprawdź/);
    expect(inviteProblem(' trener@X.pl ', ctx)).toMatch(/Twój adres/);
    expect(inviteProblem('ASIA@x.pl', ctx)).toMatch(/już na liście/);
    expect(inviteProblem('c1@x.pl', ctx)).toMatch(/podopieczny/);
    expect(inviteProblem('nowa@x.pl', ctx)).toBeNull();
  });
  it('opis uprawnień i dziennika', () => {
    expect(permsSummary(asia)).toBe('Kalendarz i zapisy: edycja · Płatności: podgląd · Wiadomości: podgląd · Plany treningowe: podgląd');
    expect(permsSummary({ role: 'asystent', perms: {} })).toBe('Bez dostępu do danych');
    expect(logLine({ id: '1', staffId: 'a', at: '', action: 'zmiana', kind: 'wizyta', label: '2026-12-28 10:00' }, 'Kacper Nowak')).toBe('Zmieniono wizytę 2026-12-28 10:00 · Kacper Nowak');
    expect(changedKeys({ a: 1, b: [1] }, { a: 1, b: [2], c: 3 })).toEqual(['b', 'c']);
  });
});

describe('zgodność z bazą (hardening.sql, sekcja 49)', () => {
  const sec = hardening.slice(hardening.indexOf('-- 49. Współpracownicy'));
  const sqlList = (key: string) => {
    const m = sec.match(new RegExp(`when '${key}' then array\\[([^\\]]*)\\]`));
    expect(m, `brak listy ${key} w sekcji 49`).toBeTruthy();
    return [...m![1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
  };
  it('listy pól profilu są takie same', () => {
    for (const k of Object.keys(STAFF_FIELDS) as (keyof typeof STAFF_FIELDS)[]) expect(sqlList(k)).toEqual(STAFF_FIELDS[k]);
  });
  it('pola notatek trenera są takie same', () => {
    expect(sqlList('notes_asystent')).toEqual(STAFF_NOTE_FIELDS.asystent);
    expect(sqlList('notes_specjalista')).toEqual(STAFF_NOTE_FIELDS.specjalista);
  });
  it('maksymalne poziomy ról są takie same', () => {
    expect(sec).toContain("when p_role = 'asystent' then case when a in ('calendar', 'payments', 'plans') then 'edit' else 'view' end");
    expect(sec).toContain("when p_role = 'specjalista' then case when a in ('plans', 'health', 'body', 'nutrition') then 'view' else 'none' end");
  });
  it('is_trainer wymaga MFA (aal2), gdy trener ma potwierdzony czynnik', () => {
    expect(sec).toMatch(/create or replace function public\.is_trainer\(\)[\s\S]*?public\.mfa_ok\(\)/);
  });
});
