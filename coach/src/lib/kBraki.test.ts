import { describe, expect, it } from 'vitest';
import type { Appointment, Client, Group, GroupClass, Plan } from '../domain';
import { attentionList, attnActions } from './attention';
import { clientEvents, normalizeRules } from './autoMessages';
import type { Lead } from './leads';
import { mediaLabel, extFor } from './chat';
import { monthReportHtml, nextMonth, nextPlanHint, pickParts, reportNote, DEFAULT_PARTS } from './monthPrint';
import type { MonthClient } from './monthClient';
import { acceptedMoves, acceptMove, offerAnswer, offerNote, offerRefused, openOffers } from './moveAnswer';
import { levelsOf, oneOffClass, oneOffProblem, otherLevel, splitOneOff, type OneOffForm } from './oneOffClass';
import { pdfFromPages, wrapText } from './planPdf';
import { DEFAULT_PRINT, sheetData } from './printSheet';
import { refCode, referredBy } from './referral';
import { mergeProfile, normalizePrivate, splitProfile } from './trainerPrivate';

const C = (x: Partial<Client> = {}): Client => ({ id: 'c1', name: 'Kacper Nowak', email: 'k@example.com', status: 'aktywny', payments: [], measurements: [], tests: [], injuryLog: [], checkins: [], ...x }) as Client;
const F = (x: Partial<OneOffForm> = {}): OneOffForm => ({ name: 'Trening otwarty', date: '2027-01-10', time: '11:00', duration: 60, capacity: 2, open: true, ids: ['a', 'b'], ...x });
const NOW = new Date('2027-01-05T10:00:00Z');

describe('zajęcia jednorazowe (36)', () => {
  it('formularz: brak nazwy i za mały limit zatrzymują zapis', () => {
    expect(oneOffProblem(F())).toBeNull();
    expect(oneOffProblem(F({ name: ' ' }))).toMatch(/nazwę/);
    expect(oneOffProblem(F({ ids: ['a', 'b', 'c'] }))).toMatch(/limit/);
  });
  it('tworzy zajęcia bez grupy, a edycja nie rusza zapisów pozostałych osób', () => {
    const c = oneOffClass(F(), 'x', undefined, NOW);
    expect(c.groupId).toBeUndefined();
    expect(c.signups.map((s) => [s.clientId, s.status])).toEqual([['a', 'in'], ['b', 'in']]);
    const withWait: GroupClass = { ...c, signups: [...c.signups, { clientId: 'w', status: 'wait', at: '2027-01-05T11:00:00Z' }] as GroupClass['signups'] };
    const e = oneOffClass(F({ capacity: 3, name: 'Nowa nazwa' }), 'x', withWait, NOW);
    expect(e.name).toBe('Nowa nazwa');
    expect(e.signups.find((s) => s.clientId === 'a')).toEqual(c.signups[0]);
    expect(e.signups.find((s) => s.clientId === 'w')?.status).toBe('in');
  });
  it('dzieli na nadchodzące i zakończone, pomija zajęcia grup', () => {
    const k = (id: string, date: string, groupId?: string) => ({ ...oneOffClass(F({ date }), id, undefined, NOW), groupId });
    const r = splitOneOff([k('1', '2027-01-10'), k('2', '2027-01-02'), k('3', '2027-01-06'), k('4', '2027-01-07', 'g')], NOW);
    expect([r.upcoming.map((x) => x.id), r.past.map((x) => x.id)]).toEqual([['3', '1'], ['2']]);
  });
});

describe('inny poziom (104)', () => {
  const g = (level: string | undefined, ids: string[], x: object = {}) => ({ id: `g${level}`, name: 'G', level, memberIds: ids, slots: [], capacity: 8, ...x }) as unknown as Group;
  const cls = (level?: string) => oneOffClass(F({ level, ids: [] }), 'x', undefined, NOW);
  it('blokuje tylko inny poziom niż grupa', () => {
    const mine = levelsOf([g('Początkujący', ['c1']), g('zaawansowany', ['inny']), g('każdy poziom', ['c1'])], 'c1');
    expect(mine).toEqual(['początkujący']);
    expect(otherLevel(cls('zaawansowany'), undefined, mine, 'c1')).toBe('zaawansowany');
    expect(otherLevel(cls('początkujący'), undefined, mine, 'c1')).toBeNull();
    expect(otherLevel(cls('każdy poziom'), undefined, mine, 'c1')).toBeNull();
    expect(otherLevel(cls(), undefined, mine, 'c1')).toBeNull();
    expect(otherLevel(cls('zaawansowany'), undefined, [], 'c1')).toBeNull();
  });
  it('osoba dopisana przez trenera nie jest blokowana', () => {
    expect(otherLevel(oneOffClass(F({ level: 'zaawansowany', ids: ['c1'] }), 'x', undefined, NOW), undefined, ['początkujący'], 'c1')).toBeNull();
  });
});

describe('odpowiedź na propozycję terminu (38)', () => {
  const appt = { id: 'a1', clientId: 'c1', date: '2027-01-06', time: '09:00', duration: 60, status: 'planned' } as Appointment;
  const move = { apptId: 'a1', fromDate: '2027-01-06', fromTime: '09:00', date: '2027-01-08', time: '10:00' };
  const reply = { id: 'r1', at: '2027-01-02T10:00:00Z', text: 'x', move };
  const say = (yes: boolean) => [{ id: 'n1', at: '2027-01-02T12:00:00Z', text: offerAnswer(move, yes) }] as Client['inbox'];
  it('przyciski są do odpowiedzi; „Pasuje” trafia do trenera', () => {
    const c = C({ replies: [reply] });
    expect(openOffers(c, [appt], '2027-01-02')).toHaveLength(1);
    expect(acceptedMoves(c, [appt], '2027-01-02')).toHaveLength(0);
    const yes = C({ replies: [reply], inbox: say(true) });
    expect(openOffers(yes, [appt], '2027-01-02')).toHaveLength(0);
    expect(acceptedMoves(yes, [appt], '2027-01-02')).toMatchObject([{ noteId: 'n1', move }]);
  });
  it('„Nie pasuje” niczego nie przenosi i oddaje wizytę do nowej propozycji', () => {
    const no = C({ replies: [reply], inbox: say(false) });
    expect(acceptedMoves(no, [appt], '2027-01-02')).toHaveLength(0);
    expect(offerRefused(no, 'a1')).toBe(true);
  });
  it('propozycja wygasa po zmianie wizyty albo minięciu terminu', () => {
    const yes = C({ replies: [reply], inbox: say(true) });
    expect(acceptedMoves(yes, [{ ...appt, time: '12:00' }], '2027-01-02')).toHaveLength(0);
    expect(acceptedMoves(yes, [appt], '2027-01-09')).toHaveLength(0);
    expect(acceptedMoves(yes, [{ ...appt, clientId: 'inny' }], '2027-01-02')).toHaveLength(0);
  });
  it('na liście u trenera ma osobną pozycję, także gdy osoba ma pilniejszą sprawę albo jest odłożona', () => {
    const base = { clientId: 'c1', name: 'Ola' };
    const list = attentionList([{ ...base, kind: 'alert', reason: 'x', urgent: true }, { ...base, kind: 'moveVisit', reason: 'pasuje', ref: 'a1' }, { ...base, kind: 'moveVisit', reason: 'pasuje', ref: 'a2' }], { c1: '2027-02-01' }, '2027-01-02');
    expect(list.map((x) => x.ref ?? x.kind)).toEqual(['a1', 'a2', 'alert']);
    expect(attnActions(list[0])[0]).toBe('Przenieś wizytę');
  });
  it('przeniesienie zmienia termin i zdejmuje dopisek', () => {
    const a = { ...appt, note: offerNote('Kolano', move) };
    const x = acceptedMoves(C({ replies: [reply], inbox: say(true) }), [a], '2027-01-02')[0];
    const ch = acceptMove({ appointments: [a] } as never, x);
    expect(ch).toHaveLength(1);
    expect((ch[0] as { item: Appointment }).item).toMatchObject({ date: '2027-01-08', time: '10:00', note: 'Kolano' });
  });
});

describe('ważność pakietu (41)', () => {
  const rules = (on = true) => {
    const r = normalizeRules({});
    r.pkgExpiry = { ...r.pkgExpiry, on };
    return r;
  };
  const pk = (validTo: string, x: Partial<Client> = {}, sessions = 8) => C({ payments: [{ id: 'p1', date: '2026-12-01', type: 'pakiet', amount: 800, sessions, validTo }] as Client['payments'], ...x });
  const kinds = (c: Client, on = true) => clientEvents(c, [], rules(on), '2027-01-05').map((e) => e.kind);
  it('idzie na 7 dni przed końcem, raz na pakiet (klucz = pakiet)', () => {
    const e = clientEvents(pk('2027-01-12'), [], rules(), '2027-01-05');
    expect(e).toMatchObject([{ kind: 'pkgExpiry', key: 'p1' }]);
    expect(e[0].text).toContain('12.01');
    expect(e[0].text).toContain('8 treningów');
  });
  it('nie idzie: za wcześnie, po terminie, wyłączona reguła, wyłączone przypomnienie, nic nie zostało', () => {
    expect(kinds(pk('2027-01-13'))).toEqual([]);
    expect(kinds(pk('2027-01-04'))).toEqual([]);
    expect(kinds(pk('2027-01-12'), false)).toEqual([]);
    expect(kinds(pk('2027-01-12', { pkgRemind: false }))).toEqual([]);
    expect(kinds(pk('2027-01-12', {}, 0))).toEqual([]);
  });
  it('domyślnie wyłączona jak pozostałe reguły', () => expect(normalizeRules({}).pkgExpiry.on).toBe(false));
});

describe('moje polecenia (63)', () => {
  const me = { id: 'c1', name: 'Kacper Nowak' };
  const L = (x: Partial<Lead>): Lead => ({ id: 'l', createdAt: '2027-01-01T10:00:00Z', name: 'Ola Tajna', source: 'polecenie', status: 'nowe', ...x }) as Lead;
  it('zwraca tylko imię i stan, tylko dla własnego kodu', () => {
    const code = refCode(me);
    const r = referredBy(
      [
        L({ note: `Poleca: ${code}`, phone: '600', email: 'o@x.pl', goal: 'schudnąć' }),
        L({ name: 'Jan Kowalski', status: 'podopieczny', message: `Cześć\nPoleca: ${code}`, createdAt: '2027-01-02T10:00:00Z' }),
        L({ name: 'Cudzy', note: 'Poleca: ktos-1234' }),
        L({ name: 'Podobny', note: `Poleca: ${code}x` }),
        L({ name: 'Strona', source: 'strona', note: `Poleca: ${code}` }),
      ],
      me,
    );
    expect(r).toEqual([{ name: 'Jan', state: 'trenuje' }, { name: 'Ola', state: 'zgłoszenie' }]);
  });
});

describe('kopia zapasowa na koncie (80)', () => {
  const backup = { at: '2027-01-02T10:00:00.000Z', remind: false, skip: '2027-01' };
  it('jest w części prywatnej profilu i wraca po odczycie', () => {
    const { pub, priv } = splitProfile({ name: 'Sebastian', backup } as never);
    expect(pub).not.toHaveProperty('backup');
    expect(priv.backup).toEqual(backup);
    expect(mergeProfile(pub, normalizePrivate(JSON.parse(JSON.stringify(priv)))).backup).toEqual(backup);
  });
  it('odrzuca śmieci', () => {
    expect(normalizePrivate({ backup: { at: 'wczoraj', remind: 'tak', skip: 1 } }).backup).toBeUndefined();
    expect(normalizePrivate({ backup: [] }).backup).toBeUndefined();
  });
});

describe('raport miesięczny do wydruku (80)', () => {
  const r: MonthClient = { clientId: 'c1', name: 'Kacper <b>', month: '2026-12', done: 11, goal: 12, kg: 46300, records: [{ name: 'Przysiad', load: '102,5', reps: '5' }], measures: [{ label: 'Masa ciała', from: 84.2, to: 83.1, unit: 'kg' }], painMax: 4, paid: 800, ready: true };
  it('pokazuje wybrany miesiąc, a ból i płatności dopiero po włączeniu', () => {
    const h = monthReportHtml(r, { comment: 'Dobry miesiąc', next: '3 treningi', trainer: 'Sebastian' });
    for (const t of ['grudzień 2026', '11 z 12', '46,3 t', '102,5 kg × 5', '84,2 → <b>83,1 kg', 'Dobry miesiąc', 'Plan na styczeń', 'Sebastian', 'Kacper &lt;b&gt;']) expect(h).toContain(t);
    expect(h).not.toContain('Ból');
    expect(h).not.toContain('Płatności');
    const all = monthReportHtml(r, { parts: { ...DEFAULT_PARTS, pain: true, paid: true } });
    expect(all).toContain('4 z 10');
    expect(all).toContain('Płatności');
  });
  it('wiadomość pomija odznaczone części', () => {
    const parts = { ...DEFAULT_PARTS, records: false };
    expect(pickParts(r, parts).records).toEqual([]);
    expect(reportNote(r, { parts })).toBe('');
    expect(reportNote(r, { parts: { ...parts, pain: true }, next: 'x' })).toBe('Ból: najwyżej 4 z 10.\nPlan na styczeń: x');
  });
  it('kolejny miesiąc i podpowiedź', () => {
    expect(nextMonth('2026-12')).toBe('2027-01');
    expect(nextPlanHint({ id: 'c1', daysPerWeek: 3 } as Client, [], [], '2026-12')).toBe('3 treningi w tygodniu.');
    expect(nextPlanHint({ id: 'c1' } as Client, [], [], '2026-12')).toBe('');
  });
});

describe('PDF z planem (115)', () => {
  it('plik ma poprawne przesunięcia obiektów i jedną stronę na obraz', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
    const b = pdfFromPages([{ jpeg, w: 10, h: 20 }, { jpeg, w: 10, h: 20 }], 'Łydki');
    const t = Array.from(b, (x) => String.fromCharCode(x)).join('');
    expect(t.startsWith('%PDF-1.4')).toBe(true);
    expect(t).toContain('/Count 2');
    expect(t).toContain('<FEFF0141');
    const xref = Number(/startxref\n(\d+)/.exec(t)![1]);
    expect(t.slice(xref, xref + 4)).toBe('xref');
    const rows = [...t.slice(xref).matchAll(/(\d{10}) 00000 n /g)].map((m) => Number(m[1]));
    expect(rows).toHaveLength(9);
    rows.forEach((o, i) => expect(t.slice(o, o + 8).startsWith(`${i + 1} 0 obj`)).toBe(true));
  });
  it('łamanie tekstu nie gubi słów', () => {
    const w = (s: string) => s.length;
    expect(wrapText('Zażółć gęślą jaźń', 8, w)).toEqual(['Zażółć', 'gęślą', 'jaźń']);
    expect(wrapText('Konstantynopol', 5, w).join('')).toBe('Konstantynopol');
  });
  it('treść jak na kartce', () => {
    const plan = { id: 'p', clientId: 'c1', name: 'Siła', active: true, weeks: [{ workouts: [{ id: 'w', name: 'A', day: 1, exercises: [{ name: 'Przysiad', groups: [{ type: 'work', sets: '3', reps: '5', load: '100', rpe: '' }], notes: 'wolno', perSide: true }] }] }] } as unknown as Plan;
    const d = sheetData(plan, { name: 'Ola' }, [], DEFAULT_PRINT);
    expect(d.title).toBe('Ola · Siła');
    expect(d.parts[0].workouts[0]).toMatchObject({ title: 'A · poniedziałek', cues: ['Przysiad: wolno'], rows: [{ name: 'Przysiad (na stronę)' }] });
  });
  it('załącznik w rozmowie ma nazwę i rozszerzenie', () => {
    expect(mediaLabel('file')).toBe('Plik PDF');
    expect(extFor('application/pdf')).toBe('pdf');
  });
});
