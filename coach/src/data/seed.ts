import { dowOf, occurrences } from '../lib/groups';
import type {
  Group,
  GroupClass,
  Appointment,
  Billing,
  Checkin,
  Client,
  ExerciseCategory,
  LibraryExercise,
  Location,
  Payment,
  Plan,
  PlanExercise,
  PlanWorkout,
  SessionExercise,
  SetGroup,
  TrainingSession,
} from '../domain';
import { uid } from '../format';
import { addDays, todayISO, weekStart } from '../lib/dates';
import { computeLsi } from '../lib/tests';
import { loadFor } from '../lib/strength';
import type { Db } from './db';
import type { Lead } from '../lib/leads';
import { missingFromAtlas } from './atlas';

/* Deterministyczny generator — dane przykładowe zawsze takie same względem dzisiejszej daty. */
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}


const LIBRARY: [string, ExerciseCategory][] = [
  ['Przysiad ze sztangą', 'Dół ciała'],
  ['Przysiad przedni', 'Dół ciała'],
  ['Przysiad na skrzynię', 'Dół ciała'],
  ['Martwy ciąg', 'Dół ciała'],
  ['Martwy ciąg rumuński', 'Dół ciała'],
  ['Hip thrust', 'Dół ciała'],
  ['Przysiad bułgarski', 'Dół ciała'],
  ['Single leg RDL', 'Dół ciała'],
  ['Step down', 'Dół ciała'],
  ['Nordic hamstring', 'Dół ciała'],
  ['Wyciskanie sztangi leżąc', 'Góra – pchanie'],
  ['Wyciskanie hantli na skosie', 'Góra – pchanie'],
  ['Wyciskanie żołnierskie', 'Góra – pchanie'],
  ['Pompki', 'Góra – pchanie'],
  ['Landmine press', 'Góra – pchanie'],
  ['Podciąganie', 'Góra – przyciąganie'],
  ['Wiosłowanie sztangą', 'Góra – przyciąganie'],
  ['Wiosłowanie hantlem', 'Góra – przyciąganie'],
  ['Face pull', 'Góra – przyciąganie'],
  ['Rotacja zewnętrzna z gumą', 'Góra – przyciąganie'],
  ['Pallof press', 'Core'],
  ['Copenhagen plank', 'Core'],
  ['Dead bug', 'Core'],
  ['Plank boczny', 'Core'],
  ['Zarzut siłowy', 'Dwubój'],
  ['Rwanie z zawieszenia', 'Dwubój'],
  ['CMJ', 'Plyometria'],
  ['Skok na skrzynię', 'Plyometria'],
  ['Hop jednonóż', 'Plyometria'],
  ['Drop jump', 'Plyometria'],
  ['Sprint 10 m', 'Kondycja'],
  ['Rower interwały', 'Kondycja'],
  ['Wioślarz 500 m', 'Kondycja'],
  ['Mobilizacja biodra 90/90', 'Mobilność i rehab'],
  ['Knee-to-wall', 'Mobilność i rehab'],
  ['Izometria czworogłowego', 'Mobilność i rehab'],
  ['Spanish squat', 'Mobilność i rehab'],
];

/* ---------- budowanie serii ---------- */
const row = (type: SetGroup['type'], reps: string, load = '', rpe = ''): SetGroup => ({ type, sets: '1', reps, load, rpe });
const rows = (n: number, type: SetGroup['type'], reps: string, load = '', rpe = '') =>
  Array.from({ length: n }, () => row(type, reps, load, rpe));
const topBack = (reps: string, backoffs: number) => [
  row('Rozgrzewka', '5', '50%'),
  row('Rozgrzewka', '3', '70%'),
  row('Top set', reps, '', '8'),
  ...rows(backoffs, 'Back-off', reps, '-10%', '7'),
];
const ex = (name: string, groups: SetGroup[], rest = '2:00', notes = '', linked = false): PlanExercise => ({ id: uid(), name, rest, notes, groups, linked: linked || undefined });

type WorkoutTpl = { name: string; exercises: () => PlanExercise[] };

const TEMPLATES: Record<string, { name: string; workouts: WorkoutTpl[] }> = {
  sc: {
    name: 'S&C – siła i moc',
    workouts: [
      {
        name: 'A – dół ciała',
        exercises: () => [
          ex('CMJ', rows(3, 'Robocze', '3'), '1:30'),
          ex('Przysiad ze sztangą', topBack('5', 3), '3:00', 'Tempo 3-1-X-0'),
          ex('Martwy ciąg rumuński', rows(3, 'Robocze', '8', '', '7')),
          ex('Nordic hamstring', rows(3, 'Robocze', '5'), '1:30'),
          ex('Copenhagen plank', rows(3, 'Robocze', '20 s'), '60'),
        ],
      },
      {
        name: 'B – góra ciała',
        exercises: () => [
          ex('Zarzut siłowy', rows(4, 'Robocze', '3', '', '7'), '2:00'),
          ex('Wyciskanie sztangi leżąc', topBack('5', 2), '2:30'),
          ex('Podciąganie', rows(4, 'Robocze', '6', '', '8')),
          ex('Wiosłowanie hantlem', rows(3, 'Robocze', '10', '', '8'), ''),
          ex('Pallof press', rows(3, 'Robocze', '10'), '90', '', true),
        ],
      },
      {
        name: 'C – siła jednonóż',
        exercises: () => [
          ex('Skok na skrzynię', rows(4, 'Robocze', '3'), '1:30'),
          ex('Przysiad bułgarski', rows(3, 'Robocze', '8', '', '8'), '2:00', 'Tempo 3-0-1-0'),
          ex('Hip thrust', [row('Rozgrzewka', '8', '60%'), ...rows(3, 'Robocze', '8', '', '8')], ''),
          ex('Wyciskanie żołnierskie', rows(3, 'Robocze', '6', '', '8'), '', '', true),
          ex('Dead bug', rows(3, 'Robocze', '10'), '2:00', '', true),
        ],
      },
    ],
  },
  rts: {
    name: 'Return to Sport – ACL faza 3',
    workouts: [
      {
        name: 'A – siła',
        exercises: () => [
          ex('Izometria czworogłowego', rows(5, 'Robocze', '45 s'), '1:30'),
          ex('Przysiad na skrzynię', rows(4, 'Robocze', '6', '', '7'), '2:30', 'Tempo 3-1-1-0'),
          ex('Single leg RDL', rows(3, 'Robocze', '8', '', '7')),
          ex('Step down', rows(3, 'Robocze', '10'), '90', 'Kontrola koślawienia'),
          ex('Copenhagen plank', rows(3, 'Robocze', '15 s'), '60'),
        ],
      },
      {
        name: 'B – plyometria i stabilność',
        exercises: () => [
          ex('Hop jednonóż', rows(4, 'Robocze', '5'), '1:30', 'Lądowanie miękko, 2 s stabilizacji'),
          ex('Skok na skrzynię', rows(4, 'Robocze', '4'), '1:30'),
          ex('Spanish squat', rows(3, 'Robocze', '30 s'), '60'),
          ex('Hip thrust', rows(3, 'Robocze', '10', '', '7')),
          ex('Pallof press', rows(3, 'Robocze', '10'), '60'),
        ],
      },
    ],
  },
  gen: {
    name: 'Ogólnorozwojowy 2×/tydz.',
    workouts: [
      {
        name: 'Trening 1',
        exercises: () => [
          ex('Przysiad ze sztangą', rows(3, 'Robocze', '8', '', '7')),
          ex('Wyciskanie hantli na skosie', rows(3, 'Robocze', '10', '', '8'), '90'),
          ex('Wiosłowanie sztangą', rows(3, 'Robocze', '10', '', '8'), '90'),
          ex('Plank boczny', rows(3, 'Robocze', '30 s'), '45'),
        ],
      },
      {
        name: 'Trening 2',
        exercises: () => [
          ex('Martwy ciąg', rows(3, 'Robocze', '6', '', '7'), '2:30'),
          ex('Pompki', rows(3, 'Robocze', '12'), '60'),
          ex('Podciąganie', rows(3, 'Robocze', '5', '', '8')),
          ex('Rower interwały', rows(6, 'Robocze', '30 s'), '60'),
        ],
      },
    ],
  },
  shoulder: {
    name: 'Rehab barku + siła ogólna',
    workouts: [
      {
        name: 'Bark + dół',
        exercises: () => [
          ex('Rotacja zewnętrzna z gumą', rows(3, 'Robocze', '15'), '45'),
          ex('Face pull', rows(3, 'Robocze', '15', '', '7'), '60'),
          ex('Landmine press', rows(3, 'Robocze', '10', '', '7'), '90'),
          ex('Przysiad przedni', rows(3, 'Robocze', '8', '', '7')),
          ex('Martwy ciąg rumuński', rows(3, 'Robocze', '10', '', '7')),
        ],
      },
      {
        name: 'Bark + core',
        exercises: () => [
          ex('Rotacja zewnętrzna z gumą', rows(3, 'Robocze', '15'), '45'),
          ex('Wiosłowanie hantlem', rows(3, 'Robocze', '12', '', '7'), '60'),
          ex('Pompki', rows(3, 'Robocze', '8'), '60', 'Na podwyższeniu'),
          ex('Hip thrust', rows(3, 'Robocze', '10', '', '7')),
          ex('Dead bug', rows(3, 'Robocze', '10'), '45'),
        ],
      },
    ],
  },
};

/** Startowe e1RM (kg) dla ćwiczeń z obciążeniem; mnożone przez współczynnik klienta. */
const BASE_E1: Record<string, number> = {
  'Przysiad ze sztangą': 120,
  'Przysiad przedni': 90,
  'Przysiad na skrzynię': 80,
  'Martwy ciąg': 150,
  'Martwy ciąg rumuński': 110,
  'Hip thrust': 140,
  'Przysiad bułgarski': 50,
  'Single leg RDL': 40,
  'Wyciskanie sztangi leżąc': 90,
  'Wyciskanie hantli na skosie': 30,
  'Wyciskanie żołnierskie': 55,
  'Landmine press': 35,
  'Podciąganie': 20,
  'Wiosłowanie sztangą': 80,
  'Wiosłowanie hantlem': 40,
  'Face pull': 25,
  'Zarzut siłowy': 80,
};

interface ClientTpl {
  name: string;
  sex: 'k' | 'm';
  sport: string;
  position?: string;
  goal: string;
  level: string;
  status: Client['status'];
  billing: Billing;
  template: keyof typeof TEMPLATES;
  strength: number;
  /** Dni tygodnia treningów (0 = pon). */
  days: number[];
  time: string;
  /** Miejsce treningów (klucz z LOCATIONS). */
  place?: 'studio' | 'energy' | 'hala';
  /** Ile tygodni historii. */
  weeks: number;
  /** Dni bez treningu na końcu (np. 14 = ostatni trening 2 tygodnie temu). */
  gap?: number;
  special?: 'acwr' | 'pain' | 'acl' | 'shoulder' | 'pkgLow' | 'overdue';
}

const CLIENTS: ClientTpl[] = [
  { name: 'Kacper Nowak', sex: 'm', sport: 'Piłka nożna', position: 'Pomocnik', goal: 'Siła i szybkość przed rundą', level: 'Zaawansowany', status: 'aktywny', billing: 'pakiet', template: 'sc', strength: 1.1, days: [0, 3], time: '17:00', weeks: 9, special: 'pkgLow' },
  { name: 'Julia Wiśniewska', sex: 'k', sport: 'Piłka ręczna', position: 'Rozgrywająca', goal: 'Powrót do gry po rekonstrukcji ACL', level: 'Średniozaawansowany', status: 'aktywny', billing: 'pakiet', template: 'rts', strength: 0.6, days: [1, 4], time: '15:30', weeks: 10, special: 'acl' },
  { name: 'Michał Zieliński', sex: 'm', sport: 'CrossFit', goal: 'Przygotowanie do zawodów', level: 'Zaawansowany', status: 'aktywny', billing: 'abonament', template: 'sc', strength: 1.25, days: [0, 2, 4], time: '07:00', weeks: 8, special: 'acwr' },
  { name: 'Aleksandra Kamińska', sex: 'k', sport: 'Bieganie', goal: 'Półmaraton poniżej 1:45', level: 'Średniozaawansowany', status: 'aktywny', billing: 'abonament', place: 'energy', template: 'gen', strength: 0.55, days: [1, 3], time: '18:30', weeks: 8, special: 'overdue' },
  { name: 'Tomasz Lewandowski', sex: 'm', sport: 'Rekreacja', goal: 'Zdrowe plecy i forma', level: 'Początkujący', status: 'aktywny', billing: 'klub', place: 'energy', template: 'gen', strength: 0.75, days: [2], time: '12:00', weeks: 7, gap: 14 },
  { name: 'Zofia Dąbrowska', sex: 'k', sport: 'Siatkówka', position: 'Atakująca', goal: 'Wyskok i stabilność kolan', level: 'Średniozaawansowany', status: 'aktywny', billing: 'pakiet', place: 'hala', template: 'sc', strength: 0.65, days: [1, 4], time: '16:30', weeks: 8, special: 'pain' },
  { name: 'Paweł Wójcik', sex: 'm', sport: 'Trójbój siłowy', goal: 'Przysiad 200 kg', level: 'Zaawansowany', status: 'aktywny', billing: 'abonament', template: 'sc', strength: 1.45, days: [0, 2, 4], time: '19:00', weeks: 9 },
  { name: 'Marta Krawczyk', sex: 'k', sport: 'Tenis', goal: 'Powrót do gry bez bólu barku', level: 'Średniozaawansowany', status: 'aktywny', billing: 'pojedyncza', template: 'shoulder', strength: 0.5, days: [0, 3], time: '10:00', weeks: 6, special: 'shoulder' },
  { name: 'Natalia Kowalczyk', sex: 'k', sport: 'Rekreacja', goal: 'Redukcja i siła', level: 'Początkujący', status: 'aktywny', billing: 'klub', place: 'energy', template: 'gen', strength: 0.5, days: [2, 5], time: '09:00', weeks: 2 },
  { name: 'Bartosz Mazur', sex: 'm', sport: 'Koszykówka', position: 'Rozgrywający', goal: 'Utrzymanie formy w sezonie', level: 'Średniozaawansowany', status: 'pauza', billing: 'pakiet', template: 'sc', strength: 0.95, days: [1], time: '20:00', weeks: 6, gap: 30 },
];

function slug(s: string) {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/\s+/g, '.');
}

function buildPlan(clientId: string, key: keyof typeof TEMPLATES, start: string): Plan {
  const t = TEMPLATES[key];
  const weeks = [1, 2, 3, 4].map((n) => ({
    id: uid(),
    name: `Tydzień ${n}${n === 4 ? ' (deload)' : ''}`,
    // dni tygodnia jak u prawdziwego trenera (plan bez dni nie da się zapisać w edytorze)
    workouts: t.workouts.map<PlanWorkout>((w, i) => ({ id: uid(), name: w.name, day: ([[2], [1, 4], [1, 3, 5], [1, 2, 4, 5]][t.workouts.length - 1] ?? [1, 2, 3, 4, 5, 6])[i] ?? 1, exercises: w.exercises() })),
  }));
  return { id: uid(), clientId, name: t.name, startDate: start, active: true, weeks, updatedAt: start + 'T08:00:00Z' };
}

const LOCATIONS: Record<'studio' | 'energy' | 'hala', Omit<Location, 'id' | 'payouts'>> = {
  studio: { name: 'Studio (własne)', kind: 'własne', hue: 165, address: 'ul. Przykładowa 1, Kraków' },
  energy: { name: 'Klub Fitness Energy', kind: 'klub', hue: 28, clubRate: 90, address: 'Galeria, poziom -1' },
  hala: { name: 'Hala sportowa', kind: 'własne', hue: 265 },
};

export function createSeed(today = todayISO()): Db {
  const rand = rng(2026);
  const r = (a: number, b: number) => a + rand() * (b - a);
  const ri = (a: number, b: number) => Math.round(r(a, b));

  const library: LibraryExercise[] = LIBRARY.map(([name, cat]) => ({ id: uid(), name, cat }));
  const locIds = { studio: uid(), energy: uid(), hala: uid() };
  const locations: Location[] = (Object.keys(LOCATIONS) as (keyof typeof LOCATIONS)[]).map((k) => ({ id: locIds[k], ...LOCATIONS[k], payouts: [] }));
  const clients: Client[] = [];
  const plans: Plan[] = [];
  const sessions: TrainingSession[] = [];
  const appointments: Appointment[] = [];

  CLIENTS.forEach((t, ci) => {
    const id = uid();
    const place = t.place ?? 'studio';
    const locationId = locIds[place];
    const locName = LOCATIONS[place].name;
    const startDate = addDays(weekStart(today), -7 * t.weeks);
    const plan = buildPlan(id, t.template, startDate);
    // Starszy, zakończony plan dla części klientów.
    if (t.weeks >= 8) {
      const old = buildPlan(id, t.template === 'rts' ? 'gen' : t.template, addDays(startDate, -42));
      old.name = t.template === 'rts' ? 'ACL – faza 2 (wzmacnianie)' : `${old.name} – blok wprowadzający`;
      old.active = false;
      old.updatedAt = startDate + 'T08:00:00Z';
      plans.push(old);
    }
    plans.push(plan);
    const seq = plan.weeks.flatMap((w) => w.workouts);

    /* --- treningi i wizyty z przeszłości --- */
    const clientSessions: TrainingSession[] = [];
    const lastDay = addDays(today, -(t.gap ?? 1));
    let k = 0;
    for (let w = t.weeks; w >= 0; w--) {
      for (const d of t.days) {
        const date = addDays(addDays(weekStart(today), -7 * w), d);
        if (date < startDate || date > lastDay) continue;
        const apptId = uid();
        // Co jakiś czas odwołana wizyta lub nieobecność.
        const roll = rand();
        if (roll < 0.05 || (roll < 0.08 && ci % 3 === 0)) {
          appointments.push({ id: apptId, clientId: id, date, time: t.time, duration: 60, locationId, location: locName, status: roll < 0.05 ? 'cancel' : 'noshow' });
          continue;
        }
        const workout = seq[k % seq.length];
        k++;
        const progress = 1 + 0.012 * k;
        const spike = t.special === 'acwr' && date >= addDays(today, -7);
        const sessionExercises: SessionExercise[] = workout.exercises.map((e) => {
          const base = BASE_E1[e.name];
          const work = e.groups.filter((g) => g.type !== 'Rozgrzewka');
          const top = work[0];
          const reps = top.reps;
          const rpe = top.rpe || '';
          if (!base) return { name: e.name, sets: String(work.length), reps, load: '', rpe, rest: e.rest };
          const e1 = base * t.strength * progress * r(0.97, 1.03);
          const load = loadFor(e1, reps, rpe || 8);
          return { name: e.name, sets: String(work.length), reps, load: String(load), rpe: rpe || '8', rest: e.rest };
        });
        const wellness = {
          sleep: ri(3, 5),
          energy: ri(2, 5),
          muscle: ri(2, 5),
          stress: ri(2, 4),
          mood: ri(3, 5),
        };
        const isLast = date === lastDay || addDays(date, 7) > lastDay;
        const session: TrainingSession = {
          id: uid(),
          clientId: id,
          date,
          workoutName: workout.name,
          charge: t.billing,
          duration: spike ? ri(85, 100) : ri(55, 75),
          srpe: spike ? ri(8, 9) : ri(5, 7),
          pain: t.special === 'pain' && isLast ? 6 : t.special === 'acl' ? ri(1, 3) : ri(0, 1),
          wellness: t.special === 'pain' && isLast ? { sleep: 2, energy: 2, muscle: 2, stress: 2, mood: 3 } : wellness,
          planId: plan.id,
          workoutId: workout.id,
          locationId,
          exercises: sessionExercises,
          notes: t.special === 'pain' && isLast ? 'Ból przedniej części kolana przy skokach, odpuszczona plyometria.' : '',
        };
        clientSessions.push(session);
        appointments.push({ id: apptId, clientId: id, date, time: t.time, duration: 60, locationId, location: locName, status: 'done', sessionId: session.id });
      }
    }
    // Dodatkowe ciężkie jednostki w ostatnim tygodniu dla skoku ACWR.
    if (t.special === 'acwr') {
      for (const d of [-6, -4, -2]) {
        const date = addDays(today, d);
        if (clientSessions.some((s) => s.date === date)) continue;
        clientSessions.push({ id: uid(), clientId: id, date, workoutName: 'Metcon (samodzielnie)', charge: 'brak', duration: 75, srpe: 9, pain: 1, exercises: [{ name: 'Wioślarz 500 m', sets: '6', reps: '1' }] });
      }
    }
    sessions.push(...clientSessions);

    /* --- wizyty planowane (seria co tydzień) --- */
    if (t.status === 'aktywny' && !t.gap) {
      const seriesId = uid();
      for (let w = 0; w <= 2; w++) {
        for (const d of t.days) {
          const date = addDays(addDays(weekStart(today), 7 * w), d);
          if (date < today) continue;
          appointments.push({ id: uid(), clientId: id, date, time: t.time, duration: 60, locationId, location: locName, status: 'planned', seriesId });
        }
      }
    }

    /* --- płatności --- */
    const payments: Payment[] = [];
    const used = clientSessions.filter((s) => s.charge === 'pakiet').length;
    if (t.billing === 'pakiet') {
      // Pakiety po 10 sesji; dla „pkgLow” zostają 2.
      const total = t.special === 'pkgLow' ? used + 2 : Math.ceil((used + 3) / 10) * 10;
      let bought = 0;
      let date = startDate;
      while (bought < total) {
        const size = Math.min(10, total - bought) >= 10 ? 10 : total - bought;
        payments.push({ id: uid(), type: 'pakiet', amount: size * 160, sessions: size, date, dueDate: date, status: 'paid', paidDate: date });
        bought += size;
        date = addDays(date, 35);
        if (date > today) date = addDays(today, -3);
      }
    }
    if (t.billing === 'abonament') {
      for (let m = 2; m >= 0; m--) {
        const d = new Date(today + 'T12:00:00');
        d.setDate(1);
        d.setMonth(d.getMonth() - m);
        const first = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
        const overdue = t.special === 'overdue' && m === 0;
        payments.push({ id: uid(), type: 'abonament', amount: 600, month: first.slice(0, 7), date: first, dueDate: addDays(first, 7), status: overdue ? 'due' : 'paid', paidDate: overdue ? undefined : addDays(first, 2) });
      }
    }
    if (t.billing === 'pojedyncza') {
      clientSessions.forEach((s, i) => {
        const due = t.special === 'shoulder' && i === clientSessions.length - 1;
        payments.push({ id: uid(), type: 'pojedyncza', amount: 180, date: s.date, dueDate: addDays(s.date, 7), status: due ? 'due' : 'paid', paidDate: due ? undefined : s.date, desc: `Sesja ${new Date(s.date + 'T12:00:00').toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' })}` });
      });
    }

    /* --- pomiary --- */
    const w0 = t.sex === 'k' ? r(56, 68) : r(74, 92);
    const measurements = Array.from({ length: 5 }, (_, i) => {
      const weight = Math.round((w0 + (i - 2) * r(-0.5, 0.4)) * 10) / 10;
      return {
        id: uid(),
        date: addDays(startDate, i * 14),
        weight,
        waist: Math.round(weight * (t.sex === 'k' ? 1.08 : 1.0)),
        hips: Math.round(weight * (t.sex === 'k' ? 1.5 : 1.2)),
        chest: Math.round(weight * (t.sex === 'k' ? 1.45 : 1.22)),
        arm: Math.round(weight * 0.38),
        thigh: Math.round(weight * (t.sex === 'k' ? 0.88 : 0.72)),
        bf: Math.round(r(t.sex === 'k' ? 20 : 11, t.sex === 'k' ? 27 : 19) * 10) / 10,
        note: i === 0 ? 'Pomiar startowy' : undefined,
      };
    }).filter((m) => m.date <= today);

    /* --- testy --- */
    const tests: Client['tests'] = [];
    const tdate = addDays(today, -10);
    const cmj = Math.round(r(t.sex === 'k' ? 28 : 38, t.sex === 'k' ? 36 : 50) * 10) / 10;
    tests.push({ id: uid(), date: addDays(startDate, 3), name: 'CMJ (cm)', value: Math.round(cmj * 0.94 * 10) / 10, unit: 'cm' });
    tests.push({ id: uid(), date: tdate, name: 'CMJ (cm)', value: cmj, unit: 'cm' });
    if (BASE_E1['Przysiad ze sztangą'] && t.template === 'sc') {
      tests.push({ id: uid(), date: tdate, name: '1RM przysiad', value: Math.round((120 * t.strength * 1.1) / 2.5) * 2.5, unit: 'kg' });
    }
    if (t.special === 'acl') {
      for (const [name, L, P, date] of [
        ['Single hop (cm)', 118, 152, addDays(today, -40)],
        ['Single hop (cm)', 131, 158, tdate],
        ['Triple hop (cm)', 402, 455, tdate],
        ['Izometria czworogłowego (Nm)', 168, 221, tdate],
      ] as const) {
        tests.push({ id: uid(), date, name, left: L, right: P, involved: 'L', lsi: computeLsi(L, P, { involved: 'L' }) ?? undefined, unit: name.includes('Nm') ? 'Nm' : 'cm' });
      }
    }
    if (t.special === 'pain') {
      tests.push({ id: uid(), date: tdate, name: 'Y-balance (%)', left: 94, right: 89, lsi: computeLsi(94, 89) ?? undefined, unit: '%' });
    }

    /* --- urazy --- */
    const injuryLog: Client['injuryLog'] = [];
    if (t.special === 'acl') injuryLog.push({ id: uid(), name: 'Rekonstrukcja ACL', date: addDays(today, -230), side: 'lewa', status: 'w rehabilitacji', returnDate: addDays(today, 60), note: 'Przeszczep z mięśni kulszowo-goleniowych.' });
    if (t.special === 'shoulder') injuryLog.push({ id: uid(), name: 'Konflikt podbarkowy', date: addDays(today, -70), side: 'prawa', status: 'aktywny', note: 'Ból przy serwisie.' });
    if (t.special === 'pain') injuryLog.push({ id: uid(), name: 'Skręcenie stawu skokowego', date: addDays(today, -400), side: 'prawa', status: 'wyleczony' });

    /* --- check-iny (tryb zawodnika) --- */
    const checkins: Checkin[] = [];
    if (ci < 4) {
      for (let d = 20; d >= 1; d -= ri(1, 3)) {
        checkins.push({ date: addDays(today, -d), sleep: ri(3, 5), energy: ri(3, 5), muscle: ri(2, 4), stress: ri(2, 4), mood: ri(3, 5) });
      }
    }

    const age = t.sex === 'k' ? 19 + (ci % 9) : 22 + (ci % 12);
    clients.push({
      id,
      name: t.name,
      email: `${slug(t.name)}@example.com`,
      phone: `+48 ${500 + ci * 37} ${String(100 + ci * 71).slice(-3)} ${String(200 + ci * 53).slice(-3)}`,
      goal: t.goal,
      level: t.level,
      status: t.status,
      dob: `${new Date().getFullYear() - age}-0${1 + (ci % 9)}-1${ci % 9}`,
      height: t.sex === 'k' ? 160 + ci * 2 : 175 + ci,
      sport: t.sport,
      position: t.position,
      dominant: ci % 4 === 1 ? 'lewa' : 'prawa',
      experience: `${2 + (ci % 6)} lata`,
      daysPerWeek: t.days.length,
      targetDate: t.special === 'acl' ? addDays(today, 60) : t.special === 'acwr' ? addDays(today, 24) : undefined,
      billing: t.billing,
      singleRate: t.billing === 'pojedyncza' ? 180 : undefined,
      subRate: t.billing === 'abonament' ? 600 : undefined,
      pkgSize: t.billing === 'pakiet' ? 10 : undefined,
      pkgPrice: t.billing === 'pakiet' ? 1600 : undefined,
      startDate,
      locationId,
      injuries: t.special === 'acl' ? 'ACL lewe (rekonstrukcja)' : '',
      notes: '',
      createdAt: startDate + 'T08:00:00Z',
      payments,
      measurements,
      tests,
      injuryLog,
      checkins,
    });
  });

  demoComms(clients, sessions, today);

  // Klub wypłacił już za miesiąc sprzed dwóch miesięcy.
  const energy = locations.find((l) => l.id === locIds.energy)!;
  const d = new Date(today + 'T12:00:00');
  d.setDate(1);
  d.setMonth(d.getMonth() - 2);
  const old = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  const n = sessions.filter((x) => x.charge === 'klub' && x.locationId === energy.id && x.date.startsWith(old)).length;
  if (n) energy.payouts.push({ id: uid(), month: old, amount: n * (energy.clubRate ?? 0), sessions: n, paidDate: addDays(old + '-01', 38) });

  return { clients, plans, sessions, appointments, library, ...seedGroups(clients, locations, today), trainer_notes: [] };
}

/** Pusta baza (start bez danych przykładowych) — zostawia bibliotekę ćwiczeń. */
export function createEmpty(): Db {
  return {
    clients: [],
    plans: [],
    sessions: [],
    appointments: [],
    library: [...LIBRARY, ...missingFromAtlas(LIBRARY.map(([n]) => n))].map(([name, cat]) => ({ id: uid(), name, cat })),
    locations: [{ id: uid(), name: 'Studio (własne)', kind: 'własne', hue: 165, payouts: [] }],
    trainer_notes: [],
    groups: [],
    group_classes: [],
  };
}

/** Demo: kilka wiadomości, raport tygodniowy i cele żywienia — żeby skrzynka i kolejka „Do przejrzenia” nie były puste. */
function demoComms(clients: Client[], sessions: TrainingSession[], today: string) {
  const at = (daysAgo: number, hm: string) => new Date(`${addDays(today, -daysAgo)}T${hm}:00`).toISOString();
  const byName = (n: string) => clients.find((c) => c.name.startsWith(n));
  const lastOf = (c: Client) => sessions.filter((s) => s.clientId === c.id && s.date <= today).sort((a, b) => b.date.localeCompare(a.date))[0];
  const julia = byName('Julia');
  if (julia) {
    const s = lastOf(julia);
    julia.inbox = [
      { id: uid(), at: at(5, '08:10'), text: 'Dzień dobry, kolano trochę lepiej po weekendzie.', read: true },
      ...(s ? [{ id: uid(), at: at(1, '19:02'), text: 'Przy wykrokach czułam lekkie kłucie w kolanie, zrobiłam mniej powtórzeń.', sessionId: s.id, ref: { sessionId: s.id, workout: s.workoutName, date: s.date } }] : []),
      { id: uid(), at: at(0, '07:40'), text: 'Czy mogę dziś pobiegać 20 minut?' },
    ];
    julia.replies = [{ id: uid(), at: at(5, '09:00'), text: 'Super, tak trzymaj!' }];
  }
  const kacper = byName('Kacper');
  if (kacper) {
    kacper.inbox = [{ id: uid(), at: at(0, '08:01'), text: 'Czy mogę jutro przyjść o 18 zamiast 17?' }];
  }
  const natalia = byName('Natalia');
  if (natalia) {
    const week = addDays(weekStart(today), -7);
    natalia.weeklyReport = true;
    natalia.weeklyReports = [{ id: uid(), week, at: new Date(`${addDays(week, 6)}T20:00:00`).toISOString(), weight: 68.4, sleep: 2, stress: 3, energy: 3, adherence: 4, steps: 7800, comment: 'Słabo spałam, dużo pracy. Jedzenie raczej trzymane.' }];
    natalia.targets = { kcal: 1900, protein: 120, steps: 9000, water: 2 };
    natalia.dayLog = [1, 2, 3, 4, 5].map((d) => ({ date: addDays(today, -d), kcal: d === 2 ? 2700 : 1850 + d * 20, protein: d === 3 ? 70 : 110 + d, steps: 8000 + d * 300 }));
  }
}

/** Demo: zainteresowani (lista „Zainteresowani” w Podopiecznych) — zgłoszenie ze strony, polecenie i Instagram. */
export function createSeedLeads(today = todayISO()): Lead[] {
  const at = (daysAgo: number, hm: string) => new Date(`${addDays(today, -daysAgo)}T${hm}:00`).toISOString();
  return [
    { id: '0d5c1a3e-7b1f-4c55-9a51-1f0a5e0c0a01', createdAt: at(0, '09:12'), name: 'Marta Zielińska', email: 'marta.zielinska@example.com', phone: '+48 601 234 567', goal: 'Wracam po kontuzji', message: 'Poziom: Początkujący/a. Forma: Stacjonarnie w Krakowie', source: 'strona', status: 'nowe' },
    { id: '0d5c1a3e-7b1f-4c55-9a51-1f0a5e0c0a02', createdAt: at(2, '18:40'), name: 'Tomasz Wrona', phone: '+48 512 345 678', goal: 'Chcę trenować mocniej', message: 'Polecił mnie Kacper. Trenuję na siłowni od 2 lat, chcę poprawić przysiad.', source: 'polecenie', status: 'kontakt', note: 'Oddzwonić w piątek po 17.' },
    { id: '0d5c1a3e-7b1f-4c55-9a51-1f0a5e0c0a03', createdAt: at(6, '21:05'), name: 'Kinga', email: 'kinga.fit@example.com', goal: 'Coaching online', message: 'Napisała na Instagramie, pyta o cenę planu online.', source: 'instagram', status: 'konsultacja' },
  ];
}

/**
 * Demo: stałe grupy (budowa/GRUPY-model.md) z planem, układem zajęć, ogłoszeniem i 8 tygodniami list obecności,
 * żeby karta grupy, frekwencja i grafik podopiecznego nie były puste. Tylko dla przykładowych podopiecznych
 * (gdy ich nie ma, nic nie dodaje). Zwraca też miejsca: pierwsze własne dostaje przykładowy stan sprzętu.
 */
export function seedGroups(clients: Client[], locations: Db['locations'], today = todayISO()): Pick<Db, 'groups' | 'group_classes' | 'locations'> {
  const id = (n: string) => clients.find((c) => c.name.startsWith(n))?.id;
  const ids = (...names: string[]) => names.map(id).filter((x): x is string => !!x);
  const [kacper, marta, pawel, zofia, tomasz, michal] = ['Kacper', 'Marta', 'Paweł', 'Zofia', 'Tomasz', 'Michał'].map(id);
  if (!kacper || !marta || !pawel || !zofia || !tomasz || !michal) return { groups: [], group_classes: [], locations };
  const studio = locations.find((l) => l.kind === 'własne') ?? locations[0];
  const stock = [['Kettlebell 16 kg', 4], ['Kettlebell 12 kg', 4], ['Hantle 8–14 kg, pary', 8], ['Taśmy TRX', 3], ['Skrzynie', 2], ['Maty', 10], ['Sztangi 20 kg', 3], ['Stojaki', 2]] as const;
  const locs = locations.map((l) => (l === studio && !l.equipment ? { ...l, equipment: stock.map(([name, count], i) => ({ id: `eq${i + 1}`, name, count })) } : l));
  const since = addDays(weekStart(today), -7 * 9);
  const members = [kacper, marta, pawel, zofia, tomasz, michal];
  const loads = (...v: number[]) => Object.fromEntries(members.map((m, i) => [m, String(v[i])]));
  const annAt = new Date(`${addDays(today, -1)}T18:02:00`).toISOString();
  const seenAt = new Date(`${addDays(today, -1)}T19:10:00`).toISOString();
  const poranna: Group = {
    id: 'g-poranna',
    name: 'Poranna siła',
    memberIds: members,
    slots: [{ day: 1, time: '07:00' }, { day: 3, time: '07:00' }],
    locationId: studio?.id,
    level: 'średnio zaawansowana',
    capacity: 8,
    since,
    createdAt: `${since}T08:00:00Z`,
    plan: {
      name: 'Siła ogólna',
      weeks: 8,
      startDate: addDays(weekStart(today), -35),
      workouts: [
        {
          id: 'gw-a',
          name: 'A – Siła dół',
          exercises: [
            { id: 'ge-przysiad', name: 'Przysiad ze sztangą', sets: '4', reps: '5', rest: '2:30', loads: loads(100, 60, 80, 45, 90, 110) },
            { id: 'ge-martwy', name: 'Martwy ciąg', sets: '3', reps: '5', rest: '3:00', loads: loads(130, 80, 0, 60, 120, 140) },
            { id: 'ge-deska', name: 'Deska', sets: '3', reps: '40', timed: true, noLoad: true },
          ],
        },
        {
          id: 'gw-b',
          name: 'B – Siła góra',
          exercises: [
            { id: 'ge-lawka', name: 'Wyciskanie leżąc', sets: '4', reps: '6', rest: '2:00', loads: loads(80, 40, 65, 30, 72.5, 90) },
            { id: 'ge-wioslo', name: 'Wiosłowanie hantlą', sets: '3', reps: '10', rest: '1:30', loads: loads(30, 16, 24, 14, 28, 32) },
          ],
        },
      ],
      exceptions: [{ id: 'gx-pawel', clientId: pawel, exId: 'ge-martwy', swapName: 'Hip thrust', swapLoad: '90', note: 'odcinek lędźwiowy', at: `${addDays(today, -20)}T09:00:00Z` }],
    },
    announcements: [
      {
        id: 'ann-demo',
        at: annAt,
        text: 'W przyszły poniedziałek zaczynamy 15 minut później, o 7:15. Do zobaczenia!',
        to: members,
        seen: { [marta]: { at: seenAt, reply: 'Ok, będę', replyAt: seenAt }, [zofia]: { at: seenAt }, [michal]: { at: seenAt, reply: 'A w środę normalnie?', replyAt: seenAt } },
      },
    ],
  };
  // ogłoszenie jest też w rozmowach osób z grupy (tak jak po wysłaniu z aplikacji)
  for (const c of clients) if (members.includes(c.id)) c.replies = [...(c.replies ?? []), { id: `ann-demo-${c.id}`, at: annAt, text: poranna.announcements![0].text, group: { id: poranna.id, name: poranna.name, ann: 'ann-demo' } }];
  const obwod: Group = {
    id: 'g-obwod',
    name: 'Obwód od zera',
    memberIds: ids('Julia', 'Aleksandra', 'Natalia', 'Tomasz'),
    slots: [{ day: 2, time: '18:00' }, { day: 4, time: '18:00' }],
    locationId: studio?.id,
    level: 'początkująca',
    capacity: 4,
    open: true,
    since,
  };
  const sobota: Group = {
    id: 'g-sobota',
    name: 'Sobotni obwód',
    memberIds: ids('Kacper', 'Julia', 'Zofia', 'Michał', 'Aleksandra', 'Natalia'),
    slots: [{ day: 6, time: '10:00' }],
    locationId: studio?.id,
    level: 'każdy poziom',
    capacity: 8,
    open: true,
    since,
    blocks: [
      { id: 'b1', kind: 'warmup', title: 'Rozgrzewka', desc: 'mobilność bioder, 3 ćwiczenia', minutes: 8, needs: [{ name: 'Maty', qty: 1, per: 'person' }] },
      { id: 'b2', kind: 'strength', title: 'Siła', desc: 'przysiad goblet 4 × 8, wiosłowanie 4 × 10', minutes: 20, needs: [{ name: 'Hantle 8–14 kg, pary', qty: 1, per: 'person' }] },
      { id: 'b3', kind: 'circuit', title: 'Obwód', desc: '4 stacje · 3 rundy · 40 s pracy, 20 s zmiany', minutes: 14, needs: [{ name: 'Taśmy TRX', qty: 2, per: 'all' }, { name: 'Skrzynie', qty: 2, per: 'all' }] },
      { id: 'b4', kind: 'emom', title: 'EMOM', desc: '10 rund: 8 swingów, 6 burpees', minutes: 10, needs: [{ name: 'Kettlebell 16 kg', qty: 1, per: 'person' }] },
      { id: 'b5', kind: 'cooldown', title: 'Wyciszenie', desc: 'rozciąganie, oddech', minutes: 5, needs: [{ name: 'Maty', qty: 1, per: 'person' }] },
    ],
  };
  const mobilnosc: Group = {
    id: 'g-mobilnosc',
    name: 'Mobilność',
    memberIds: ids('Aleksandra', 'Marta'),
    slots: [{ day: 3, time: '19:00', duration: 45 }],
    locationId: studio?.id,
    level: 'każdy poziom',
    capacity: 6,
    open: true,
    since,
  };
  const groups = [poranna, obwod, sobota, mobilnosc];
  // listy obecności z ostatnich 8 tygodni: Paweł opuścił cztery ostatnie zajęcia, Tomasz od 5 tygodni przychodzi tylko w poniedziałki
  const group_classes: GroupClass[] = [];
  const past = occurrences(groups, [], addDays(today, -55), addDays(today, -1));
  const perGroup = new Map<string, number>();
  for (const o of past) perGroup.set(o.group!.id, (perGroup.get(o.group!.id) ?? 0) + 1);
  const seen = new Map<string, number>();
  for (const o of past) {
    const g = o.group!;
    const k = (seen.get(g.id) ?? 0) + 1;
    seen.set(g.id, k);
    const fromEnd = perGroup.get(g.id)! - k;
    const attendance = Object.fromEntries(
      g.memberIds.map((m, i) => {
        let was = (k * 7 + i * 3) % 11 !== 0;
        if (g === poranna && m === pawel) was = fromEnd >= 4 && k % 6 !== 0;
        if (g === poranna && m === tomasz) was = fromEnd >= 10 ? k % 7 !== 0 : dowOf(o.cls.date) === 1;
        if (g === poranna && m === kacper) was = k !== 3;
        return [m, was];
      }),
    );
    group_classes.push({ ...o.cls, attendance, attendanceAt: `${o.cls.date}T20:00:00Z` });
  }
  // zajęcia jednorazowe bez stałej grupy, z otwartymi zapisami
  group_classes.push({
    id: 'gc-demo-otwarte',
    name: 'Trening otwarty',
    date: addDays(today, 2),
    time: '11:00',
    duration: 60,
    ...(studio ? { locationId: studio.id } : {}),
    level: 'każdy poziom',
    capacity: 10,
    open: true,
    note: 'Weź matę i wodę.',
    signups: [marta, michal].map((clientId) => ({ clientId, status: 'in' as const, at: annAt, by: 'trainer' as const })),
  });
  return { groups, group_classes, locations: locs };
}
