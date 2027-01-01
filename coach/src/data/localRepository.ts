import { writeLocalTags } from '../lib/dayTags';
import { moveWorkoutInPlan, skipWorkoutInPlan, unskipWorkoutInPlan } from '../lib/plan';
import { apptWithReply } from '../lib/appts';
import { applyChanges, normalizeDb, withEntry, type Db, type Repository } from './db';
import { createSeedLeads, seedGroups } from './seed';
import { sampleDb, seedShowcaseStorage } from './showcaseDb';
import { resolveClass, setSignup, canChange, withAnnSeen } from '../lib/groups';
import { referredBy } from '../lib/referral';
import { levelsOf, OTHER_LEVEL_ERROR, otherLevel } from '../lib/oneOffClass';
import { normalizeLeads, type Lead } from '../lib/leads';
import { withDay } from '../lib/habits';
import { applyChatOp } from '../lib/chatOps';
import { vacationAutoReply } from '../lib/trainerProfile';
import { loadProfileLocal, PROFILE_KEY, saveProfileLocal } from './trainerProfile';

const KEY = 'panel-trenera:v1';
/** Zainteresowani w trybie lokalnym / demo (w chmurze: tabela leads). */
const LEADS_KEY = 'fitowa-leads:v1';

function readLeads(): Lead[] {
  try {
    const raw = localStorage.getItem(LEADS_KEY);
    if (raw) return normalizeLeads(JSON.parse(raw));
  } catch {
    // uszkodzony zapis albo brak localStorage — zaczynamy od przykładów
  }
  const seed = createSeedLeads();
  writeLeads(seed);
  return seed;
}

function writeLeads(list: Lead[]) {
  try {
    localStorage.setItem(LEADS_KEY, JSON.stringify(list));
  } catch {
    // brak localStorage — zmiany tylko w tej karcie
  }
}

function read(): Db | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Db>;
    const db = normalizeDb(parsed);
    // dane demo zapisane przed dodaniem grup: przykładowe grupy dokładane raz (tylko do przykładowych podopiecznych)
    return parsed.groups === undefined ? { ...db, ...seedGroups(db.clients, db.locations) } : db;
  } catch {
    return null;
  }
}

function write(db: Db) {
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
  } catch {
    // brak dostępu do localStorage — dane zostają w pamięci tej karty
  }
}

export function createLocalRepository(): Repository {
  seedShowcaseStorage({ leads: LEADS_KEY, profile: PROFILE_KEY });
  const stored = read();
  let db: Db = stored ?? sampleDb();
  if (!stored) write(db);
  // Zapis do localStorage zbijany (duża baza = drogi JSON.stringify), dane w pamięci są źródłem prawdy;
  // przy zamknięciu / schowaniu karty zapisujemy od razu.
  let timer: ReturnType<typeof setTimeout> | undefined;
  let dirty = false;
  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = undefined;
    if (dirty) write(db);
    dirty = false;
  };
  const persist = () => {
    dirty = true;
    if (timer) clearTimeout(timer);
    timer = setTimeout(flush, 120);
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush());
  }
  return {
    // Odczyt z localStorage: druga karta mogła coś zapisać (store przeładowuje po zdarzeniu „storage”).
    async load() {
      flush();
      db = read() ?? db;
      return db;
    },
    async apply(changes) {
      db = applyChanges(db, changes);
      persist();
    },
    async replaceAll(next) {
      db = next;
      dirty = true;
      flush();
    },
    async saveCheckin(clientId, checkin) {
      db = {
        ...db,
        clients: db.clients.map((c) =>
          c.id === clientId ? { ...c, checkins: [...c.checkins.filter((x) => x.date !== checkin.date), checkin].slice(-200) } : c,
        ),
      };
      persist();
    },
    async saveHabitDay(clientId, date, done) {
      db = { ...db, clients: db.clients.map((c) => (c.id === clientId ? { ...c, habitLog: withDay(c.habitLog, date, done) } : c)) };
      persist();
    },
    async saveIntake(clientId, intake) {
      db = { ...db, clients: db.clients.map((c) => (c.id === clientId ? { ...c, intake } : c)) };
      persist();
    },
    async addMeasurement(clientId, m) {
      db = { ...db, clients: db.clients.map((c) => (c.id === clientId ? { ...c, selfMeasurements: [...(c.selfMeasurements ?? []), m].slice(-500) } : c)) };
      persist();
    },
    async saveClientEntry(clientId, kind, entry) {
      db = { ...db, clients: db.clients.map((c) => (c.id === clientId ? { ...c, [kind]: withEntry((c[kind] ?? []) as { id?: string; date?: string }[], entry as { id?: string; date?: string }) } : c)) };
      persist();
    },
    async saveDayTags(clientId, entry) {
      writeLocalTags(clientId, entry);
    },
    async addClientNote(clientId, note) {
      // trener na urlopie: automatyczna odpowiedź raz dziennie (jak w bazie — sekcja 29)
      const vac = (c: Db['clients'][number]) => vacationAutoReply(c, loadProfileLocal());
      db = { ...db, clients: db.clients.map((c) => (c.id === clientId ? { ...c, inbox: [...(c.inbox ?? []), note].slice(-200), ...(vac(c) ? { replies: [...(c.replies ?? []), vac(c)!].slice(-200) } : {}) } : c)) };
      persist();
    },
    async chatOp(clientId, op) {
      db = { ...db, clients: db.clients.map((c) => (c.id === clientId ? applyChatOp(c, op) : c)) };
      persist();
    },
    async loadLeads() {
      return readLeads();
    },
    async saveLead(lead) {
      const list = readLeads();
      writeLeads(list.some((l) => l.id === lead.id) ? list.map((l) => (l.id === lead.id ? lead : l)) : [...list, lead]);
    },
    async deleteLead(id) {
      writeLeads(readLeads().filter((l) => l.id !== id));
    },
    async loadTrainerProfile() {
      return loadProfileLocal();
    },
    async saveTrainerProfile(p) {
      saveProfileLocal(p);
    },
    async movePlanWorkout(planId, workoutId, date, from) {
      db = { ...db, plans: db.plans.map((p) => (p.id === planId ? moveWorkoutInPlan(p, workoutId, date, from, 'client') : p)) };
      persist();
    },
    async skipPlanWorkout(planId, workoutId, reason, undo) {
      db = { ...db, plans: db.plans.map((p) => (p.id === planId ? (undo ? unskipWorkoutInPlan(p, workoutId) : skipWorkoutInPlan(p, workoutId, reason, 'client')) : p)) };
      persist();
    },
    async setAthleteLive(clientId, mark) {
      db = {
        ...db,
        clients: db.clients.map((c) => (c.id === clientId ? { ...c, athleteLive: mark ? { ...mark, at: new Date().toISOString() } : undefined } : c)),
      };
      persist();
    },

    // zajęcia grupowe: zapis / wypisanie podopiecznego (te same reguły, co funkcja client_class_signup w bazie)
    async classSignup(clientId, ref, on) {
      const occ = resolveClass(db.groups ?? [], db.group_classes ?? [], ref);
      if (!occ) throw new Error('Nie ma takich zajęć');
      if (!canChange(occ.cls)) throw new Error('Te zajęcia już się zaczęły albo są odwołane');
      const all = db.groups ?? [];
      if (on && otherLevel(occ.cls, occ.group, levelsOf(all, clientId), clientId)) throw new Error(OTHER_LEVEL_ERROR);
      if (!occ.cls.groupId && !occ.cls.open && !occ.cls.signups.some((s) => s.clientId === clientId)) throw new Error('Brak dostępu');
      const next = setSignup(occ.cls, occ.group, clientId, on);
      db = applyChanges(db, [{ op: 'put', col: 'group_classes', item: next }]);
      persist();
      return next;
    },
    async markAnn(clientId, groupId, annId, reply) {
      db = { ...db, groups: (db.groups ?? []).map((g) => (g.id === groupId ? withAnnSeen(g, annId, clientId, new Date(), reply) : g)) };
      persist();
    },

    async myReferrals(clientId) {
      const me = db.clients.find((c) => c.id === clientId);
      return me ? referredBy(readLeads(), me) : [];
    },

    async respondAppointment(id, kind, reason) {
      const a = db.appointments.find((x) => x.id === id);
      if (!a || a.status !== 'planned') throw new Error('Wizyta nie jest już zaplanowana');
      const next = apptWithReply(a, kind, reason);
      db = { ...db, appointments: db.appointments.map((x) => (x.id === id ? next : x)) };
      persist();
      return next;
    },
  };
}
