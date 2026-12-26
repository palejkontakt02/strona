import { describe, expect, it } from 'vitest';
import type { Appointment, Plan } from '../domain';
import { hasStaffPerm, normalizePerms, type ClientAccess, type StaffMember, type StaffPerms } from '../lib/staffPerms';
import type { ModalState } from '../nav';
import { staffModalAllowed, type Can } from './access';

const member = (perms: Partial<StaffPerms>, role: StaffMember['role'] = 'asystent'): StaffMember => ({
  id: 's1',
  email: 'a@example.com',
  name: 'Asystent',
  role,
  perms: normalizePerms(role, perms),
  status: 'aktywny',
  createdAt: '2026-01-01T00:00:00Z',
});
const canOf = (me: StaffMember, access: ClientAccess[] = []): Can => ({
  staff: true,
  me,
  sections: [],
  clientTabs: () => [],
  can: (area, level, id = null) => hasStaffPerm(me, area, level, id, access),
  view: (area, id = null) => hasStaffPerm(me, area, 'view', id, access),
  edit: (area, id = null) => hasStaffPerm(me, area, 'edit', id, access),
});
const trainer: Can = { staff: false, sections: [], clientTabs: () => [], can: () => true, view: () => true, edit: () => true };
const appt = { id: 'a1', clientId: 'c1', date: '2026-12-26', time: '10:00', duration: 60, status: 'planned' } as Appointment;
const plan = { id: 'p1', clientId: 'c1', name: 'Plan', weeks: [] } as unknown as Plan;
const TRAINER_ONLY: ModalState[] = [
  { kind: 'client' },
  { kind: 'measurement', clientId: 'c1' },
  { kind: 'test', clientId: 'c1' },
  { kind: 'injury', clientId: 'c1' },
  { kind: 'session', clientId: 'c1' },
  { kind: 'review', sessionId: 'x' },
  { kind: 'assign', clientId: 'c1' },
  { kind: 'locations' },
  { kind: 'autoMessages' },
  { kind: 'trainerProfile' },
] as ModalState[];

describe('staffModalAllowed: okna dostępne dla współpracownika', () => {
  it('trener otwiera wszystko', () => {
    for (const m of [...TRAINER_ONLY, { kind: 'appt' }, { kind: 'plan', plan }, { kind: 'exercise' }] as ModalState[]) expect(staffModalAllowed(trainer, m)).toBe(true);
  });

  it('edytory danych podopiecznego i ustawienia trenera są zamknięte nawet przy pełnych uprawnieniach', () => {
    const can = canOf(member({ calendar: 'edit', payments: 'edit', plans: 'edit', messages: 'view', health: 'view', body: 'view', nutrition: 'view' }));
    for (const m of TRAINER_ONLY) expect(staffModalAllowed(can, m), m.kind).toBe(false);
    expect(staffModalAllowed(can, { kind: 'data' })).toBe(true); // własne ustawienia i wylogowanie
  });

  it('wizyta: podgląd otwiera istniejącą, nową dodaje tylko edycja kalendarza', () => {
    const view = canOf(member({ calendar: 'view' }));
    expect(staffModalAllowed(view, { kind: 'appt', appt, quick: true })).toBe(true);
    expect(staffModalAllowed(view, { kind: 'appt' })).toBe(false);
    expect(staffModalAllowed(view, { kind: 'appt', clientId: 'c1' })).toBe(false);
    const none = canOf(member({}));
    expect(staffModalAllowed(none, { kind: 'appt', appt })).toBe(false);
    const edit = canOf(member({ calendar: 'edit' }));
    expect(staffModalAllowed(edit, { kind: 'appt' })).toBe(true);
  });

  it('płatność, plan i ćwiczenie wymagają edycji swojego obszaru', () => {
    const view = canOf(member({ payments: 'view', plans: 'view' }));
    expect(staffModalAllowed(view, { kind: 'payment', clientId: 'c1', type: 'pakiet' })).toBe(false);
    expect(staffModalAllowed(view, { kind: 'plan', plan })).toBe(false);
    expect(staffModalAllowed(view, { kind: 'exercise' })).toBe(false);
    const edit = canOf(member({ payments: 'edit', plans: 'edit' }));
    expect(staffModalAllowed(edit, { kind: 'payment', clientId: 'c1', type: 'pakiet' })).toBe(true);
    expect(staffModalAllowed(edit, { kind: 'plan', plan })).toBe(true);
    expect(staffModalAllowed(edit, { kind: 'exercise' })).toBe(true);
    // plan z dodatkowymi zapisami (np. wizyta z „Zadaj trening”) zapisuje tylko trener
    expect(staffModalAllowed(edit, { kind: 'plan', plan, alsoSave: [{ op: 'put', col: 'appointments', item: appt }] } as ModalState)).toBe(false);
  });

  it('specjalista bez zgody podopiecznego nie otworzy jego wizyty', () => {
    const spec = member({ calendar: 'view' }, 'specjalista');
    expect(staffModalAllowed(canOf(spec), { kind: 'appt', appt })).toBe(false);
  });
});
