import { describe, expect, it } from 'vitest';
import type { Appointment, Client, Plan, TrainingSession } from '../domain';
import { attentionList, attnActions, snooze, type AttnSignal } from './attention';
import { athleteWeek, fmtGymTime, fmtLifted, isSunday, noteHints, withWeekNote } from './athleteWeek';
import { parseLook, modeOf, lookAttrs } from './appearance';
import { daySpan, startsIn, visitBrief } from './dayPlan';
import { cleanSimpleFood, fmtSleep, foodScore, foodStreak, goalRate, SIMPLE_PRESETS, tapGoal, weekAverages } from './dayExtra';
import { revenueForecast } from './forecast';
import { easter, holidayOn, holidaysOf, holidayVisits, proposeMoves } from './holidays';
import { karnetDaysText, karnetLeftText, karnetOf, validToFor } from './karnet';
import { athleteNotifs, isUnread, markSeen, parseSeen, splitByDay, unreadCount } from './notifications';
import { hoursText, weekLoad } from './occupancy';
import { confirmMessage, confirmNumber, confirmRows, confirmSent, paidFor } from './payConfirm';
import { activePin, makePin, pinParts } from './pin';
import { myReferrals, refCode, referralStats, referrerOf, refFromSearch, refLink, refNote } from './referral';
import { futureOfSlot, isStanding, retimeSlot, standingDue, standingExceptions, standingSeries } from './standing';
import { blockAppts, blocksOn, blockWhen, cleanBlocks, removeBlock, type TimeBlock } from './timeBlocks';
import { isReviewDay, rangeLabel, signed, weekReview } from './weekReview';
import type { Lead } from './leads';

const client = (over: Partial<Client> = {}): Client => ({ id: 'c1', name: 'Kacper Nowak', status: 'aktywny', payments: [], measurements: [], tests: [], injuryLog: [], checkins: [], ...over });
const appt = (over: Partial<Appointment>): Appointment => ({ id: 'a' + Math.random(), clientId: 'c1', date: '2027-01-12', time: '10:00', status: 'planned', ...over });
const sess = (over: Partial<TrainingSession>): TrainingSession => ({ id: 's' + Math.random(), clientId: 'c1', date: '2027-01-11', charge: 'pakiet', exercises: [], ...over });
const WH = { from: '08:00', to: '20:00', days: [1, 2, 3, 4, 5] };

describe('święta (38)', () => {
  it('liczy Wielkanoc i święta ruchome', () => {
    expect(easter(2026)).toBe('2026-04-05');
    expect(easter(2027)).toBe('2027-03-28');
    expect(holidayOn('2027-03-29')?.name).toBe('Poniedziałek Wielkanocny');
    expect(holidayOn('2026-06-04')?.name).toBe('Boże Ciało');
  });
  it('Wigilia jest wolna od 2025 roku', () => {
    expect(holidaysOf(2024).some((h) => h.date === '2024-12-24')).toBe(false);
    expect(holidayOn('2026-12-24')?.short).toBe('Wigilia');
    expect(holidayOn('2026-12-23')).toBeNull();
  });
  it('znajduje wizyty w dni wolne, bez odwołanych i bez dni oznaczonych jako robocze', () => {
    const list = [appt({ id: '1', date: '2026-12-24' }), appt({ id: '2', date: '2026-12-25', status: 'cancel' }), appt({ id: '3', date: '2026-12-26' }), appt({ id: '4', date: '2026-12-23' })];
    expect(holidayVisits(list, '2026-12-21', '2026-12-31').map((a) => a.id)).toEqual(['1', '3']);
    expect(holidayVisits(list, '2026-12-21', '2026-12-31', ['2026-12-26']).map((a) => a.id)).toEqual(['1']);
  });
  it('proponuje najbliższy wolny termin: dzień wcześniej o tej samej godzinie, a gdy zajęty, pierwsze wolne okno', () => {
    const v1 = appt({ id: '1', date: '2026-12-24', time: '09:00' });
    const v2 = appt({ id: '2', date: '2026-12-24', time: '09:00', clientId: 'c2' });
    const all = [v1, v2];
    const p = proposeMoves([v1, v2], all, '2026-12-21', WH);
    expect(p[0]).toMatchObject({ date: '2026-12-23', time: '09:00' });
    // druga propozycja nie wchodzi w pierwszą
    expect(p[1].date).toBe('2026-12-23');
    expect(p[1].time).not.toBe('09:00');
  });
  it('nie proponuje terminu w przeszłości ani w święto', () => {
    const v = appt({ id: '1', date: '2026-12-25', time: '10:00' });
    const p = proposeMoves([v], [v], '2026-12-25', WH);
    expect(p[0].date).toBe('2026-12-28');
  });
});

describe('przerwy i czas prywatny (34)', () => {
  const blocks: TimeBlock[] = [
    { id: 'b1', kind: 'Przerwa', from: '13:00', to: '14:00', days: [1, 2, 3, 4, 5], since: '2027-01-11' },
    { id: 'b2', kind: 'Prywatne', from: '17:00', to: '20:00', date: '2027-01-16' },
  ];
  it('blok powtarzany obowiązuje w wybrane dni od daty startu, jednorazowy tylko w swoim dniu', () => {
    expect(blocksOn(blocks, '2027-01-13').map((b) => b.id)).toEqual(['b1']);
    expect(blocksOn(blocks, '2027-01-08')).toEqual([]);
    expect(blocksOn(blocks, '2027-01-16').map((b) => b.id)).toEqual(['b2']);
  });
  it('zamienia bloki na zajęty czas w kalendarzu', () => {
    const a = blockAppts(blocks, '2027-01-11', '2027-01-17');
    expect(a).toHaveLength(6);
    expect(a[0]).toMatchObject({ clientId: '__block__', time: '13:00', duration: 60, kind: 'Przerwa', status: 'planned' });
  });
  it('usuwa jeden dzień powtarzanego bloku albo cały blok', () => {
    const one = removeBlock(blocks, 'b1', '2027-01-13');
    expect(blocksOn(one, '2027-01-13')).toEqual([]);
    expect(blocksOn(one, '2027-01-14')).toHaveLength(1);
    expect(removeBlock(blocks, 'b1')).toHaveLength(1);
  });
  it('odrzuca złe wpisy i opisuje dni', () => {
    expect(cleanBlocks([{ id: 'x', from: '10:00', to: '09:00', days: [1] }, { id: 'y', kind: 'Dojazd', from: '09:00', to: '09:30', days: [9, 2, 2] }])).toEqual([{ id: 'y', kind: 'Dojazd', from: '09:00', to: '09:30', days: [2] }]);
    expect(cleanBlocks('zle')).toBeUndefined();
    expect(blockWhen(blocks[0])).toBe('pon–pt');
    expect(blockWhen({ ...blocks[0], days: [2, 4] })).toBe('wt, czw');
    expect(blockWhen(blocks[1])).toBe('tylko 16.01');
  });
});

describe('obłożenie tygodnia (35)', () => {
  it('liczy zajęte godziny, procent i największe wolne okna', () => {
    const visits = [appt({ date: '2027-01-11', time: '08:00', duration: 180 }), appt({ date: '2027-01-11', time: '17:00', duration: 180 }), appt({ date: '2027-01-12', time: '08:00', duration: 720 })];
    const w = weekLoad(visits, [], '2027-01-11', WH);
    expect(w.days).toHaveLength(5);
    expect(w.days[0]).toMatchObject({ work: 720, busy: 360 });
    expect(w.days[0].windows).toEqual([{ from: 660, to: 1020 }]);
    expect(w.busy).toBe(1080);
    expect(w.pct).toBe(30);
    expect(w.top[0].min).toBe(720);
  });
  it('przerwa zmniejsza czas pracy i dzieli wolne okno, urlop wyłącza dzień', () => {
    const blocks = blockAppts([{ id: 'b', kind: 'Przerwa', from: '12:00', to: '14:00', date: '2027-01-11' }], '2027-01-11', '2027-01-17');
    const w = weekLoad([], blocks, '2027-01-11', WH, { off: { from: '2027-01-14', to: '2027-01-15' } });
    expect(w.days.map((d) => d.date)).toEqual(['2027-01-11', '2027-01-12', '2027-01-13']);
    expect(w.days[0].work).toBe(600);
    expect(w.days[0].windows).toEqual([{ from: 480, to: 720 }, { from: 840, to: 1200 }]);
    expect(hoursText(330)).toBe('5,5 h');
  });
});

describe('stały termin (32)', () => {
  let n = 0;
  const id = () => `n${++n}`;
  const c = client({ standing: [{ id: 'x', day: 2, time: '18:00', duration: 60 }], standingWeeks: 4 });
  it('dopisuje wizyty na wybraną liczbę tygodni i pomija święta oraz nieobecności', () => {
    const due = standingDue({ ...c, absences: [{ id: 'ab', from: '2026-12-28', to: '2027-01-03', reason: 'urlop', at: '' }] }, '2026-12-21', id)!;
    // wtorki: 22.12, 29.12 (urlop), 5.01, 12.01, 19.01 (ostatni dzień zakresu to 18.01)
    expect(due.appts.map((a) => a.date)).toEqual(['2026-12-22', '2027-01-05', '2027-01-12']);
    expect(due.appts[0]).toMatchObject({ time: '18:00', seriesId: 'st-x', stDate: '2026-12-22', status: 'planned' });
    expect(due.client.standing![0].doneTo).toBe('2027-01-18');
    expect(due.client.standing![0].skips).toEqual([{ date: '2026-12-29', why: 'nieobecność' }]);
  });
  it('w kolejnym tygodniu dopisuje tylko brakujący tydzień, a usunięte wizyty nie wracają', () => {
    const first = standingDue(c, '2026-12-21', id)!;
    expect(standingDue(first.client, '2026-12-21', id)).toBeNull();
    const next = standingDue(first.client, '2026-12-28', id)!;
    expect(next.appts.map((a) => a.date)).toEqual(['2027-01-19']);
  });
  it('święto wypadające w stały dzień jest pomijane jako wyjątek', () => {
    const th = client({ standing: [{ id: 'y', day: 4, time: '09:00' }], standingWeeks: 4 });
    const due = standingDue(th, '2026-12-21', id)!;
    expect(due.appts.map((a) => a.date)).toEqual(['2026-12-31', '2027-01-07', '2027-01-14']);
    expect(standingExceptions(due.client.standing![0], due.appts, '2026-12-21', (d) => d)[0]).toEqual({ date: '2026-12-24', text: 'pominięty, święto' });
  });
  it('wstrzymany termin i nieaktywna osoba nic nie dopisują', () => {
    expect(standingDue(client({ standing: [{ id: 'x', day: 2, time: '18:00', paused: true }] }), '2026-12-21', id)).toBeNull();
    expect(standingDue({ ...c, status: 'pauza' }, '2026-12-21', id)).toBeNull();
  });
  it('przełożona wizyta jest wyjątkiem, a „ta i następne” zmienia stały termin', () => {
    const moved = appt({ seriesId: standingSeries('x'), stDate: '2027-01-05', date: '2027-01-04', time: '18:00' });
    expect(isStanding(moved)).toBe(true);
    expect(standingExceptions(c.standing![0], [moved], '2026-12-21', (d) => `dzień ${d.slice(8)}`)).toEqual([{ date: '2027-01-05', text: 'na dzień 04 18:00' }]);
    const re = retimeSlot(c, moved, { date: '2027-01-14', time: '09:30', duration: 45 })!;
    expect(re.standing![0]).toMatchObject({ day: 4, time: '09:30', duration: 45 });
    expect(futureOfSlot('x', [moved, appt({ seriesId: 'st-x', date: '2026-12-01' })], '2026-12-21')).toHaveLength(1);
  });
});

describe('plan dnia (18)', () => {
  const plan: Plan = { id: 'p', clientId: 'c1', name: 'Siła', active: true, startDate: '2027-01-04', weeks: [{ id: 'w', name: 'Tydzień 1', workouts: [{ id: 'k', name: 'B – Siła góra', exercises: [{ id: 'e', name: 'Wyciskanie', groups: [] }, { id: 'e2', name: 'Wiosłowanie', groups: [] }] }] }] };
  it('podaje miejsce, plan i ból z ostatniego treningu', () => {
    const b = visitBrief(appt({ locationId: 'l1' }), client(), [sess({ date: '2027-01-08', pain: 3, painMap: [{ area: 'bark', side: 'P', level: 3 }] })], [plan], [{ id: 'l1', name: 'Atlas', kind: 'własne', hue: 1, payouts: [] }], '2027-01-12');
    expect(b.where).toBe('Atlas');
    expect(b.plan).toBe('B – Siła góra, 2 ćwiczenia');
    expect(b.note).toEqual({ label: 'Uwaga', text: 'bark (prawa) 3/10 w pt', tone: 'warn' });
  });
  it('ból sprzed nowszego treningu bez bólu już nie wraca; kończący się pakiet idzie jako płatność', () => {
    const c = client({ billing: 'pakiet', payments: [{ id: 'p1', type: 'pakiet', amount: 100, date: '2026-12-01', status: 'paid', sessions: 2 }] });
    const b = visitBrief(appt({}), c, [sess({ date: '2027-01-05', pain: 4 }), sess({ date: '2027-01-08' })], [], [], '2027-01-12');
    expect(b.note).toEqual({ label: 'Płatność', text: 'pakiet wykorzystany', tone: 'warn' });
  });
  it('liczy początek i koniec dnia oraz „za ile”', () => {
    expect(daySpan([appt({ time: '07:00' }), appt({ time: '18:00', duration: 60 }), appt({ time: '21:00', status: 'cancel' })])).toEqual({ first: '7:00', end: '19:00', count: 2 });
    expect(daySpan([])).toBeNull();
    expect(startsIn({ time: '07:00' }, 6 * 60 + 35)).toBe('za 25 min');
    expect(startsIn({ time: '07:00' }, 7 * 60 + 10)).toBe('trwa');
    expect(startsIn({ time: '07:00' }, 9 * 60)).toBe('');
  });
});

describe('kto wymaga uwagi (110)', () => {
  const s = (over: Partial<AttnSignal>): AttnSignal => ({ clientId: 'c1', name: 'Paweł', kind: 'alert', reason: 'x', ...over });
  it('jedna pozycja na osobę, najpilniejsza sprawa na górze', () => {
    const list = attentionList([s({ clientId: 'a', name: 'Ola', kind: 'idle', reason: '8 dni przerwy' }), s({ clientId: 'b', name: 'Paweł', kind: 'renew', reason: 'koniec za 6 dni' }), s({ clientId: 'b', name: 'Paweł', kind: 'pain', reason: 'ból pleców', urgent: true }), s({ clientId: 'c', name: 'Marta', kind: 'message', reason: 'czeka 3 dni' })]);
    expect(list.map((p) => p.name)).toEqual(['Paweł', 'Marta', 'Ola']);
    expect(list[0]).toMatchObject({ reason: 'ból pleców', more: 1, others: ['koniec za 6 dni'] });
  });
  it('„Później” chowa osobę na 3 dni, ale nie pilną', () => {
    const later = snooze({ stary: '2026-01-01' }, 'a', '2027-01-10');
    expect(later).toEqual({ a: '2027-01-12' });
    const sig = [s({ clientId: 'a', kind: 'idle' }), s({ clientId: 'b', kind: 'pain', urgent: true })];
    expect(attentionList(sig, { a: '2027-01-12', b: '2027-01-12' }, '2027-01-12').map((p) => p.clientId)).toEqual(['b']);
    expect(attentionList(sig, later, '2027-01-13')).toHaveLength(2);
  });
  it('podpowiada akcję do powodu', () => {
    expect(attnActions({ kind: 'renew' })[0]).toBe('Przedłuż plan');
    expect(attnActions({ kind: 'wantsPackage' })[0]).toBe('Przygotuj pakiet');
  });
});

describe('przegląd tygodnia trenera (112)', () => {
  it('pokazuje się w niedzielę', () => {
    expect(isReviewDay('2027-01-10')).toBe(true);
    expect(isReviewDay('2027-01-08')).toBe(false);
  });
  it('liczy wizyty, wpłaty z różnicą do poprzedniego tygodnia i przyszły tydzień', () => {
    const c = client({ payments: [{ id: 'p1', type: 'pojedyncza', amount: 150, date: '2027-01-05', status: 'paid', paidDate: '2027-01-05' }, { id: 'p0', type: 'pojedyncza', amount: 100, date: '2026-12-29', status: 'paid' }], inbox: [{ id: 'n', at: '2027-01-05T10:00:00', text: 'Pytanie' }], absences: [{ id: 'ab', from: '2027-01-08', to: '2027-01-11', reason: 'urlop', at: '' }] });
    const r = weekReview({ clients: [c], sessions: [], plans: [], appointments: [appt({ date: '2027-01-05' }), appt({ date: '2027-01-07' }), appt({ date: '2026-12-29' }), appt({ date: '2027-01-12' }), appt({ date: '2027-01-06', status: 'cancel' })] }, '2027-01-10', { wh: WH });
    expect(r).toMatchObject({ from: '2027-01-04', to: '2027-01-10', visits: 2, visitsDelta: 1, paid: 150, paidDelta: 50 });
    expect(r.reach[0]).toMatchObject({ why: 'czeka na odpowiedź od wt', action: 'Napisz' });
    expect(r.next).toMatchObject({ from: '2027-01-11', visits: 1, back: ['Kacper, wt'] });
    expect(r.next.freeSlots).toBeGreaterThan(4);
  });
  it('opisuje zakres dat i różnice', () => {
    expect(rangeLabel('2027-01-04', '2027-01-10')).toBe('4–10 stycznia 2027');
    expect(rangeLabel('2026-12-28', '2027-01-03')).toBe('28 grudnia – 3 stycznia 2027');
    expect(signed(2)).toBe('+2');
    expect(signed(-350, ' zł')).toBe('−350 zł');
    expect(signed(0)).toBe('');
  });
});

describe('prognoza przychodu (43)', () => {
  it('abonamenty są pewne, pakiety i sesje pojedyncze do potwierdzenia', () => {
    const sub = client({ id: 'a', billing: 'abonament', subRate: 800 });
    const single = client({ id: 'b', billing: 'pojedyncza', singleRate: 200, standing: [{ id: 's', day: 2, time: '18:00' }] });
    const pkg = client({ id: 'c', billing: 'pakiet', pkgPrice: 1400, payments: [{ id: 'p', type: 'pakiet', amount: 1400, date: '2026-12-01', status: 'paid', sessions: 10 }, { id: 'q', type: 'pakiet', amount: 500, date: '2026-11-10', status: 'paid', paidDate: '2026-11-10', sessions: 0 }] });
    const sessions = Array.from({ length: 7 }, (_, i) => sess({ clientId: 'c', date: `2026-12-${String(i + 1).padStart(2, '0')}` }));
    const appointments = [appt({ clientId: 'c', date: '2026-12-29' }), ...['05', '07', '12', '14'].map((d) => appt({ clientId: 'c', date: `2027-01-${d}` }))];
    const f = revenueForecast({ clients: [sub, single, pkg], sessions, appointments }, '2026-12-28');
    expect(f.month).toBe('2027-01');
    expect(f.subs).toEqual({ people: 1, sum: 800 });
    // styczeń 2027 ma 4 wtorki
    expect(f.singles).toEqual({ people: 1, visits: 4, sum: 800 });
    // zostały 3, jedna wizyta jeszcze w grudniu, w styczniu 4 wizyty: pakiet skończy się w styczniu
    expect(f.packages).toEqual({ people: 1, sum: 1400 });
    expect(f).toMatchObject({ sure: 800, maybe: 2200, total: 3000 });
    expect(f.history).toEqual([{ month: '2026-11', sum: 500 }, { month: '2026-12', sum: 1400, partial: true }]);
  });
  it('pakiet, który wystarczy na dłużej, nie wchodzi do prognozy', () => {
    const pkg = client({ billing: 'pakiet', pkgPrice: 1400, daysPerWeek: 1, payments: [{ id: 'p', type: 'pakiet', amount: 1400, date: '2026-12-01', status: 'paid', sessions: 20 }] });
    expect(revenueForecast({ clients: [pkg], sessions: [], appointments: [] }, '2026-12-28').packages.people).toBe(0);
  });
});

describe('karnet (40) i potwierdzenie wpłaty (42)', () => {
  const pay = { id: 'p1', type: 'pakiet' as const, amount: 1400, date: '2026-12-28', status: 'paid' as const, paidDate: '2026-12-28', sessions: 10, method: 'blik' as const, validTo: '2027-01-31' };
  const c = client({ billing: 'pakiet', payments: [{ id: 'p0', type: 'inna', amount: 100, date: '2026-10-12', status: 'paid', desc: 'Konsultacja' }, pay] });
  it('liczy wejścia i dni do końca ważności; data jest tylko informacją', () => {
    const k = karnetOf(c, Array.from({ length: 7 }, () => sess({})), '2026-12-28')!;
    expect(k).toMatchObject({ size: 10, left: 3, validTo: '2027-01-31', daysLeft: 34, expired: false, soon: false });
    expect(karnetDaysText(k)).toBe('Zostały 34 dni.');
    expect(karnetLeftText(k)).toBe('z 10 zostały');
    const late = karnetOf(c, [], '2027-02-03')!;
    expect(late).toMatchObject({ left: 10, expired: true });
    expect(karnetDaysText(late)).toContain('Termin minął 3 dni temu');
    expect(karnetOf(c, [], '2027-01-26')!.soon).toBe(true);
    expect(karnetOf({ ...c, pkgRemind: false }, [], '2027-01-26')!.soon).toBe(false);
    expect(karnetOf(client({ billing: 'abonament' }), [], '2027-01-01')).toBeNull();
    expect(validToFor('2026-12-28', 4)).toBe('2027-01-24');
  });
  it('układa potwierdzenie wpłaty z numerem i rozpoznaje wysłane', () => {
    expect(confirmNumber(c.payments, pay)).toBe('2/2026');
    expect(paidFor(pay)).toBe('Pakiet 10 treningów');
    expect(confirmRows(c, pay, 'Sebastian')).toEqual([['Przyjmujący', 'Sebastian'], ['Wpłacający', 'Kacper Nowak'], ['Za', 'Pakiet 10 treningów'], ['Forma', 'BLIK'], ['Data wpłaty', '28.12.2026'], ['Kwota', '1 400,00 zł']]);
    const msg = confirmMessage(c, pay);
    expect(msg).toBe('Potwierdzenie wpłaty nr 2/2026: Pakiet 10 treningów, 1 400,00 zł, BLIK, 28.12.2026. Dziękuję.');
    expect(confirmSent(c, pay)).toBe(false);
    expect(confirmSent({ ...c, replies: [{ id: 'r', at: '', text: msg }] }, pay)).toBe(true);
  });
});

describe('podsumowanie tygodnia podopiecznego (53)', () => {
  const plan: Plan = { id: 'p', clientId: 'c1', name: 'Siła', active: true, startDate: '2027-01-04', weeks: [1, 2].map((w) => ({ id: `w${w}`, name: `Tydzień ${w}`, workouts: [{ id: `k${w}a`, name: 'A – Siła dół', day: 1, exercises: [{ id: 'e', name: 'Przysiad', groups: [] }] }, { id: `k${w}b`, name: 'B – Siła góra', day: 3, exercises: [{ id: 'e', name: 'Wyciskanie', groups: [] }] }] })) };
  const ex = (load: number) => [{ name: 'Przysiad', setsLog: [{ load, reps: 5, done: true }] }];
  const sessions = [sess({ date: '2026-12-28', exercises: ex(90) }), sess({ date: '2027-01-04', planId: 'p', workoutId: 'k1a', duration: 80, srpe: 7, exercises: ex(100) }), sess({ date: '2027-01-06', planId: 'p', workoutId: 'k1b', duration: 91, srpe: 8 })];
  it('zbiera tydzień: treningi, czas, ciężar, rekord, zdanie trenera i kolejny tydzień', () => {
    const c = client({ weekNotes: [{ week: '2027-01-04', text: 'Dobry tydzień.', at: '' }] });
    const w = athleteWeek(c, sessions, [plan], [appt({ date: '2027-01-13', time: '18:00' })], '2027-01-10');
    expect(w).toMatchObject({ from: '2027-01-04', to: '2027-01-10', done: 2, goal: 2, minutes: 171, kg: 500, note: 'Dobry tydzień.', effort: 7.5, planWeek: { n: 1, total: 2 } });
    expect(w.record).toEqual({ name: 'Przysiad', load: '100', reps: '5' });
    expect(w.ahead).toEqual([{ date: '2027-01-11', name: 'A – Siła dół' }, { date: '2027-01-13', name: 'B – Siła góra', time: '18:00' }]);
    expect(noteHints(w)[1].text).toContain('rekord');
    expect(isSunday('2027-01-10')).toBe(true);
  });
  it('formatuje czas i ciężar, zapisuje jedno zdanie na tydzień', () => {
    expect(fmtGymTime(171)).toBe('2 h 51');
    expect(fmtLifted(21400)).toBe('21,4 t');
    expect(fmtLifted(800)).toBe('800 kg');
    const a = withWeekNote({}, '2027-01-04', ' Tak trzymaj ');
    expect(a).toHaveLength(1);
    expect(withWeekNote({ weekNotes: a }, '2027-01-04', 'Nowe')[0].text).toBe('Nowe');
    expect(withWeekNote({ weekNotes: a }, '2027-01-04', '  ')).toEqual([]);
  });
});

describe('powiadomienia (60)', () => {
  const c = client({ replies: [{ id: 'r1', at: '2027-01-10T08:40:00', text: 'Weź dziś gumę' }, { id: 'r0', at: '2026-11-01T08:00:00', text: 'stare' }], payments: [{ id: 'p', type: 'abonament', amount: 640, date: '2027-01-04', dueDate: '2027-01-15', status: 'due' }] });
  const list = athleteNotifs(c, { plans: [{ id: 'pl', clientId: 'c1', name: 'Siła, styczeń', active: true, updatedAt: '2027-01-05T12:00:00', weeks: [] }], sessions: [sess({ id: 's1', reviewedAt: '2027-01-09T20:00:00', coachNote: 'Ładny przysiad' })], appointments: [appt({ id: 'v', date: '2027-01-10', time: '18:00' }), appt({ id: 'far', date: '2027-02-10' })], trainerName: 'Sebastian Palej' }, '2027-01-10');
  it('zbiera wiadomości, plan, wizyty, płatności i ocenę treningu, od najnowszych, bez starych', () => {
    expect(list.map((n) => n.id.split(':')[0])).toEqual(['msg', 'visit', 'rev', 'plan', 'pay']);
    expect(list[0]).toMatchObject({ title: 'Wiadomość od Sebastian', group: 'trener', go: 'trainer' });
    expect(list[4].title).toBe('Do zapłaty: 640 zł');
    expect(splitByDay(list, '2027-01-10').today).toHaveLength(2);
  });
  it('pamięta przeczytane pojedynczo i wszystkie naraz', () => {
    let seen = parseSeen('zepsute');
    expect(unreadCount(list, seen)).toBe(5);
    seen = markSeen(seen, list[0].id);
    expect(isUnread(list[0], seen)).toBe(false);
    expect(unreadCount(list, { all: '2027-01-10T23:59:59' })).toBe(0);
    expect(unreadCount(list, { all: '2027-01-09T23:00:00' })).toBe(2);
  });
});

describe('wygląd (57), przypięta informacja (62), polecenia (63)', () => {
  it('czyta zapis wyglądu i mapuje motyw', () => {
    expect(parseLook(null)).toEqual({ size: 0, contrast: false });
    expect(parseLook('{"size":2,"contrast":true}')).toEqual({ size: 2, contrast: true });
    expect(parseLook('{"size":7}').size).toBe(0);
    expect(modeOf('mono', true)).toBe('dark');
    expect(modeOf('biel', false)).toBe('auto');
    expect(modeOf('kobalt', true)).toBeNull();
    expect(lookAttrs({ size: 1, contrast: false })).toEqual({ textsize: '1' });
  });
  it('przypięta informacja znika po dacie', () => {
    const pin = makePin('Zalecenia na urlop: 2 treningi z gumami, 8 tys. kroków.', 'date', '2026-12-23', 'x', { until: '2027-01-03', ack: true, now: new Date('2026-12-23T19:02:00Z') })!;
    expect(pin).toMatchObject({ until: '2027-01-03', ack: true });
    expect(activePin({ pin }, '2027-01-03')).not.toBeNull();
    expect(activePin({ pin }, '2027-01-04')).toBeNull();
    expect(makePin('  ', 'open', '2026-12-23', 'x')).toBeNull();
    expect(makePin('x', 'date', '2026-12-23', 'x', { until: '2026-12-01' })).toBeNull();
    expect(makePin('x', 'week', '2026-12-23', 'x')!.until).toBe('2026-12-30');
    expect(pinParts(pin.text)).toEqual({ title: 'Zalecenia na urlop', body: '2 treningi z gumami, 8 tys. kroków.' });
  });
  it('kod polecenia jest stały, a zgłoszenie z kodem wskazuje polecającego', () => {
    const me = client({ id: 'abc-123', name: 'Łukasz Żak' });
    const code = refCode(me);
    expect(code).toMatch(/^lukasz-[a-z0-9]{4}$/);
    expect(refFromSearch(`?od=${code}`)).toBe(code);
    expect(refFromSearch('?od=<script>')).toBeNull();
    expect(refLink('https://x.pl/app/?a=1', code)).toBe(`https://x.pl/app/?od=${code}`);
    const lead = (over: Partial<Lead>): Lead => ({ id: 'l' + Math.random(), createdAt: '2026-12-14T10:00:00', name: 'Paweł Zieliński', source: 'polecenie', status: 'nowe', ...over });
    const leads = [lead({ message: refNote(code), status: 'podopieczny' }), lead({ name: 'Ola Wójcik', note: 'Poleca: Łukasz Żak' }), lead({ source: 'instagram' })];
    expect(referrerOf(leads[0], [me])?.id).toBe('abc-123');
    expect(referralStats(leads, [me])).toEqual({ total: 2, started: 1, top: [{ clientId: 'abc-123', name: 'Łukasz Żak', n: 2 }] });
    expect(myReferrals(leads, me)).toEqual([{ name: 'Paweł', at: '2026-12-14', state: 'trenuje' }, { name: 'Ola', at: '2026-12-14', state: 'zgłoszenie' }]);
  });
});

describe('sen i proste cele żywieniowe (73, 77)', () => {
  const goals = SIMPLE_PRESETS.slice(0, 3);
  it('licznik rośnie do celu i wraca do zera, odhaczenie się przełącza', () => {
    let e = tapGoal(undefined, '2027-01-10', goals[1]);
    expect(e.food).toEqual({ woda: 1 });
    e = tapGoal(e, '2027-01-10', goals[1], 8);
    expect(foodScore(goals, e)).toEqual({ done: 1, total: 3 });
    expect(tapGoal(e, '2027-01-10', goals[1]).food!.woda).toBe(0);
    expect(tapGoal({ date: '2027-01-10', sleepMin: 400 }, '2027-01-10', goals[0]).sleepMin).toBe(400);
  });
  it('liczy serię pełnych dni i skuteczność celu', () => {
    const full = (date: string) => ({ date, food: { bialko: 3, woda: 8, warzywa: 2 } });
    const list = [full('2027-01-07'), full('2027-01-08'), full('2027-01-09'), { date: '2027-01-10', food: { woda: 6 } }];
    expect(foodStreak(goals, list, '2027-01-10')).toBe(3);
    expect(foodStreak(goals, [...list.slice(0, 3), full('2027-01-10')], '2027-01-10')).toBe(4);
    expect(goalRate(goals[1], list, '2027-01-10', 4)).toBe(75);
  });
  it('porządkuje ustawienie trenera i formatuje sen', () => {
    expect(cleanSimpleFood({ on: true, goals: [{ id: 'woda', title: ' Woda ', target: 99 }, { id: 'woda', title: 'x', target: 1 }, { id: 'ZŁE ID', title: 'x', target: 1 }] })).toEqual({ on: true, goals: [{ id: 'woda', title: 'Woda', target: 12 }] });
    expect(cleanSimpleFood({ on: true, goals: [] })).toEqual({ on: false, goals: [] });
    expect(fmtSleep(405)).toBe('6 h 45 min');
    expect(fmtSleep(420)).toBe('7 h');
    expect(weekAverages([{ date: '2027-01-04', steps: 9000 }, { date: '2027-01-05', steps: 9250 }], [{ date: '2027-01-05', sleepMin: 423 }], '2027-01-10')).toEqual({ steps: 9100, sleepMin: 425 });
  });
});

/* ---- dopisane: odpowiedź na przypomnienie o pakiecie, raport miesięczny, kopia ---- */
import { PKG_YES as B5_PKG_YES, pkgButtonsFor as b5PkgButtons, wantsPackageAt as b5Wants } from './pkgReply';
import { backupAge as b5BackupAge, backupDue as b5BackupDue, monthMessage as b5MonthMessage, prevMonth as b5PrevMonth } from './monthClient';

describe('pkgReply', () => {
  const auto = { id: 'r1', at: '2026-12-30T10:00:00.000Z', text: 'Kończy się pakiet', auto: 'package' as const };
  it('przyciski pod świeżą automatyczną wiadomością, do czasu odpowiedzi', () => {
    expect(b5PkgButtons({ replies: [auto], inbox: [] }, '2026-12-31')).toBe('r1');
    expect(b5PkgButtons({ replies: [auto], inbox: [{ id: 'n', at: '2026-12-30T11:00:00.000Z', text: B5_PKG_YES }] as never }, '2026-12-31')).toBeNull();
    expect(b5PkgButtons({ replies: [auto], inbox: [] }, '2027-02-01')).toBeNull();
  });
  it('„chce pakiet” znika po sprzedaży nowego pakietu', () => {
    const inbox = [{ id: 'n', at: '2026-12-30T11:00:00.000Z', text: B5_PKG_YES }] as never;
    expect(b5Wants({ inbox, payments: [] }, '2026-12-31')).toBe('2026-12-30T11:00:00.000Z');
    expect(b5Wants({ inbox, payments: [{ id: 'p', type: 'pakiet', amount: 1, date: '2026-12-31', status: 'paid' }] as never }, '2026-12-31')).toBeNull();
  });
});

describe('monthClient', () => {
  it('poprzedni miesiąc i wiek kopii', () => {
    expect(b5PrevMonth('2027-01-03')).toBe('2026-12');
    expect(b5BackupAge('2026-12-05T10:00:00.000Z', '2026-12-31')).toBe(26);
    expect(b5BackupAge(null, '2026-12-31')).toBeNull();
    expect(b5BackupDue(null, '2026-12-31', true)).toBe(true);
    expect(b5BackupDue('2026-12-05T10:00:00.000Z', '2026-12-31', true)).toBe(false);
    expect(b5BackupDue('2026-12-05T10:00:00.000Z', '2027-01-01', true)).toBe(true);
    expect(b5BackupDue(null, '2026-12-31', false)).toBe(false);
  });
  it('treść raportu do rozmowy', () => {
    const t = b5MonthMessage({ clientId: 'c', name: 'K', month: '2026-12', done: 11, goal: 12, kg: 46300, records: [{ name: 'Przysiad', load: '102,5', reps: '5' }], measures: [], paid: 0, ready: true }, 'Równy miesiąc.');
    expect(t).toContain('Treningi: 11 z 12');
    expect(t).toContain('Przysiad 102,5 kg × 5');
    expect(t.endsWith('Równy miesiąc.')).toBe(true);
  });
});
