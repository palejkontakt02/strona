import { describe, expect, it } from 'vitest';
import type { Plan, PlanExercise, TrainingSession } from '../domain';
import { safeMerge } from './sheetSync';

const ex = (id: string, name: string, reps = '5') => ({ id, name, groups: [{ type: 'Robocze', sets: '3', reps, load: '', rpe: '' }] }) as PlanExercise;
const plan: Plan = {
  id: 'p',
  clientId: 'c',
  name: 'Siła',
  active: true,
  startDate: '2026-11-02',
  weeks: [
    { id: 'w1', name: 'Tydzień 1', workouts: [{ id: 'k1', name: 'A', day: 1, exercises: [ex('e1', 'Przysiad'), ex('e2', 'RDL')] }] },
    { id: 'w2', name: 'Tydzień 2', workouts: [{ id: 'k2', name: 'A', day: 1, exercises: [ex('e3', 'Przysiad'), ex('e4', 'RDL')] }] },
    { id: 'w3', name: 'Tydzień 3', workouts: [{ id: 'k3', name: 'A', day: 1, exercises: [ex('e5', 'Przysiad'), ex('e6', 'RDL')] }] },
  ],
} as Plan;
const today = '2026-11-12'; // tydzień 1 i 2 (pon 2.11, 9.11) już były, tydzień 3 (16.11) przed nami
const sessions = [{ id: 's', clientId: 'c', date: '2026-11-02', planId: 'p', workoutId: 'k1', exercises: [] }] as unknown as TrainingSession[];

describe('arkusz → plan: co wchodzi samo, co czeka', () => {
  it('przyszły trening: dopisane ćwiczenie i zmiana serii wchodzą same', () => {
    const imp = structuredClone(plan);
    imp.weeks[2].workouts[0].exercises.push(ex('x', 'Plank', '30 s'));
    imp.weeks[2].workouts[0].exercises[0].groups[0].reps = '6';
    const r = safeMerge(plan, imp, sessions, today);
    expect(r.pending).toEqual([]);
    expect(r.plan.weeks[2].workouts[0].exercises.map((e) => e.name)).toEqual(['Przysiad', 'RDL', 'Plank']);
    expect(r.plan.weeks[2].workouts[0].exercises[0].groups[0].reps).toBe('6');
    expect(r.auto.join(' ')).toContain('Plank');
  });
  it('usunięcie ćwiczenia czeka na zatwierdzenie (ćwiczenie zostaje)', () => {
    const imp = structuredClone(plan);
    imp.weeks[2].workouts[0].exercises.pop();
    const r = safeMerge(plan, imp, sessions, today);
    expect(r.pending[0]).toContain('usunięte RDL');
    expect(r.plan.weeks[2].workouts[0].exercises.map((e) => e.name)).toContain('RDL');
  });
  it('zmiana w treningu, który już był, czeka na zatwierdzenie', () => {
    const imp = structuredClone(plan);
    imp.weeks[0].workouts[0].exercises[0].groups[0].reps = '8';
    imp.weeks[1].workouts[0].exercises[0].groups[0].reps = '8';
    const r = safeMerge(plan, imp, sessions, today);
    expect(r.pending).toHaveLength(2);
    expect(r.plan.weeks[0].workouts[0].exercises[0].groups[0].reps).toBe('5');
    expect(r.auto).toEqual([]);
  });
  it('zmiana nazwy ćwiczenia nie dubluje go w planie — czeka na zatwierdzenie', () => {
    const imp = structuredClone(plan);
    imp.weeks[2].workouts[0].exercises[1] = ex('y', 'RDL z hantlami');
    const r = safeMerge(plan, imp, sessions, today);
    expect(r.pending[0]).toContain('RDL → RDL z hantlami');
    expect(r.plan.weeks[2].workouts[0].exercises.map((e) => e.name)).toEqual(['Przysiad', 'RDL']);
  });
  it('usunięty tydzień zostaje i czeka', () => {
    const imp = structuredClone(plan);
    imp.weeks.pop();
    const r = safeMerge(plan, imp, sessions, today);
    expect(r.pending).toEqual(['Tydzień 3: tydzień usunięty']);
    expect(r.plan.weeks).toHaveLength(3);
  });
});

describe('arkusz Google → plan bez zmian, gdy nikt nic nie zmienił', () => {
  it('plan z arkusza Fitowa (liczby po polsku, z przecinkiem) = ten sam plan', async () => {
    const { createSeed } = await import('../data/seed');
    const { fitowaWorkbook } = await import('./planTemplate');
    const { planFromRows } = await import('./sheetSync');
    const db = createSeed();
    for (const p of db.plans.filter((x) => !x.extra && !x.template && x.weeks.some((w) => w.workouts.some((k) => k.exercises.some((e) => e.name.trim() && !e.cardio))))) {
      const client = db.clients.find((c) => c.id === p.clientId)!;
      const sessions = db.sessions.filter((s) => s.clientId === client.id);
      const sh = fitowaWorkbook([p], client, sessions).find((x) => x.planId === p.id)!;
      // tak oddaje wartości Arkusz Google z polskimi ustawieniami (FORMATTED_VALUE)
      const rows = sh.rows.map((r) => r.map((c) => {
        const v = c && typeof c === 'object' ? c.v : c;
        return v == null ? '' : typeof v === 'number' ? String(v).replace('.', ',') : String(v);
      }));
      const imp = planFromRows(rows, p, '2026-11-29');
      expect(imp, p.name).toBeTruthy();
      const r = safeMerge(p, imp!, sessions, '2026-11-29');
      expect([p.name, r.auto, r.pending]).toEqual([p.name, [], []]);
    }
  });
});
