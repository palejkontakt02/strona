/**
 * Tryb pokazowy (219): przykładowa baza z createSeed z neutralnymi osobami („Adam Przykładowy”), okrągłymi kwotami i bez
 * urazów, bólu, chorób i prywatnych notatek. Buduje się od zera, nie czyta żadnych prawdziwych danych. Testy: showcaseDb.test.ts.
 */
import type { Client, Plan, TrainingSession } from '../domain';
import type { TrainerProfile } from '../data/trainerProfile';
import { todayISO } from '../lib/dates';
import { isFemale } from '../lib/gender';
import type { Lead } from '../lib/leads';
import { isShowcase } from '../lib/showcaseBoot';
import type { Db } from './db';
import { createSeed, createSeedLeads } from './seed';

const MEN = ['Adam', 'Jan', 'Piotr', 'Marek', 'Filip', 'Karol', 'Igor'];
const WOMEN = ['Ola', 'Iga', 'Ewa', 'Ala', 'Hania', 'Lena', 'Ula'];
const GOALS = ['Lepsza forma', 'Pierwsze podciągnięcie', 'Siła i energia', 'Start w biegu na 5 km', 'Regularne treningi'];
const WORKOUT: Record<string, string> = {
  'A – siła': 'A – całe ciało',
  'B – plyometria i stabilność': 'B – skoki i stabilność',
  'Bark + dół': 'A – całe ciało',
  'Bark + core': 'B – góra i brzuch',
};
const PLAN: Record<string, string> = {
  'Return to Sport – ACL faza 3': 'Sprawność i skoki',
  'ACL – faza 2 (wzmacnianie)': 'Sprawność, blok wprowadzający',
  'Rehab barku + siła ogólna': 'Siła ogólna',
};
const AMOUNT: Record<string, number> = { pakiet: 1000, abonament: 500, pojedyncza: 100 };

export function showcaseDb(today = todayISO()): Db {
  const seed = createSeed(today);
  let m = 0;
  let w = 0;
  const thanks = new Date(`${today}T07:40:00`).toISOString();
  const clients = seed.clients.map((c, i): Client => {
    const fem = isFemale(c);
    const first = fem ? WOMEN[w++ % WOMEN.length] : MEN[m++ % MEN.length];
    const goal = GOALS[i % GOALS.length];
    const pay = c.payments.map((p) => ({ ...p, amount: p.type === 'pakiet' ? AMOUNT.pakiet * Math.max(1, Math.round((p.sessions ?? 10) / 10)) : AMOUNT[p.type] ?? 100 }));
    return {
      id: c.id,
      name: `${first} ${fem ? 'Przykładowa' : 'Przykładowy'}`,
      email: `osoba${i + 1}@example.com`,
      phone: '+48 600 000 000',
      goal,
      level: c.level,
      status: c.status,
      sport: 'Rekreacja',
      dob: c.dob,
      height: c.height,
      dominant: c.dominant,
      daysPerWeek: c.daysPerWeek,
      billing: c.billing,
      singleRate: c.singleRate ? 100 : undefined,
      subRate: c.subRate ? 500 : undefined,
      pkgSize: c.pkgSize,
      pkgPrice: c.pkgPrice ? 1000 : undefined,
      startDate: c.startDate,
      createdAt: c.createdAt,
      locationId: c.locationId,
      injuries: '',
      notes: '',
      payments: pay,
      measurements: c.measurements,
      // testy porównujące nogi pochodzą z rehabilitacji: w pokazie ich nie ma
      tests: c.tests.filter((t) => t.left == null && t.right == null),
      injuryLog: [],
      checkins: c.checkins,
      ...(i < 2 ? { inbox: [{ id: `pokaz-${i}`, at: thanks, text: i ? 'Do zobaczenia na treningu!' : 'Dziękuję za trening!' }] } : {}),
    } as Client;
  });
  const workout = (n: string) => WORKOUT[n] ?? n;
  const plans = seed.plans.map((p): Plan => ({ ...p, name: PLAN[p.name] ?? p.name, weeks: p.weeks.map((x) => ({ ...x, workouts: x.workouts.map((k) => ({ ...k, name: workout(k.name), exercises: k.exercises.map((e) => ({ ...e, notes: '' })) })) })) }));
  const sessions = seed.sessions.map((s): TrainingSession => ({ ...s, workoutName: s.workoutName ? workout(s.workoutName) : s.workoutName, notes: '', pain: 0 }));
  const words = ['rano', 'online', 'rano', 'zawody', 'online', 'rano'];
  return {
    ...seed,
    clients,
    plans,
    sessions,
    locations: seed.locations.map((l, i) => ({ ...l, name: i ? `Klub ${i}` : 'Studio', ...(l.clubRate ? { clubRate: 100 } : {}), payouts: (l.payouts ?? []).map((p) => ({ ...p, amount: 1000 })) })),
    groups: (seed.groups ?? []).map((g) => ({ ...g, announcements: [], ...(g.plan ? { plan: { ...g.plan, exceptions: [] } } : {}) })),
    trainer_notes: words.map((l, i) => ({ id: clients[i].id, clientId: clients[i].id, labels: [l] })),
  };
}

export function showcaseLeads(today = todayISO()): Lead[] {
  const rows = [
    ['Nina Przykładowa', 'Lepsza forma', 'Chcę zacząć ćwiczyć dwa razy w tygodniu.'],
    ['Olek Przykładowy', 'Siła i energia', 'Trenuję od roku, szukam planu.'],
    ['Zosia Przykładowa', 'Treningi online', 'Pytam o plan online.'],
  ];
  return createSeedLeads(today).map((l, i): Lead => ({ id: l.id, createdAt: l.createdAt, status: l.status, source: l.source, name: rows[i % 3][0], phone: '+48 600 000 000', email: `zgloszenie${i + 1}@example.com`, goal: rows[i % 3][1], message: rows[i % 3][2] }) as Lead);
}

export const SHOWCASE_PROFILE: TrainerProfile = {
  name: 'Trener Przykładowy',
  phone: '+48 600 000 000',
  email: 'trener@example.com',
  bankAccount: '11 1111 1111 1111 1111 1111 1111',
  bankName: 'Bank (dane przykładowe)',
  prices: { single: 100, package: { sessions: 10, price: 1000 }, subscription: 500 },
  defaultDuration: 60,
  workHours: { from: '07:00', to: '20:00', days: [1, 2, 3, 4, 5] },
  replyHours: 'Odpisuję w dni robocze do 20:00',
};

/** Przykładowa baza dla tego uruchomienia: w pokazie neutralna, poza nim zwykłe dane demo. */
export const sampleDb = (today?: string): Db => (isShowcase() ? showcaseDb(today) : createSeed(today));

/** Zapisuje przykłady w pamięci pokazu, zanim cokolwiek je przeczyta (prawdziwa pamięć jest już odcięta). */
export function seedShowcaseStorage(keys: { leads: string; profile: string }) {
  if (!isShowcase()) return;
  localStorage.setItem(keys.leads, JSON.stringify(showcaseLeads()));
  localStorage.setItem(keys.profile, JSON.stringify(SHOWCASE_PROFILE));
}
