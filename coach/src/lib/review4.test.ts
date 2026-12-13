import { describe, it, expect } from 'vitest';
import type { Plan } from '../domain';
import { keepClientChanges } from './planMerge';
import { isUnchangedEdit } from './editRun';
import { sessionToRun } from './run';
import { quickRunSession } from './quickRun';

const plan = (): Plan =>
  ({
    id: 'p',
    clientId: 'c',
    name: 'Plan',
    weeks: [{ name: 'T1', workouts: [{ id: 'a', name: 'A', exercises: [] }, { id: 'b', name: 'B', exercises: [] }] }],
  }) as unknown as Plan;

describe('edytor planu nie kasuje zmian podopiecznego', () => {
  it('odpuszczenie i przeniesienie zrobione w trakcie edycji zostają', () => {
    const opened = plan();
    const current = plan();
    const w = current.weeks[0].workouts[0];
    w.skipped = { at: '2026-12-12T10:00:00Z', by: 'client' };
    w.date = '2026-12-15';
    w.moved = { at: '2026-12-12T10:00:00Z', by: 'client' };
    const edited = plan();
    edited.weeks[0].name = 'Tydzień 1';
    const { plan: out, kept } = keepClientChanges(opened, current, edited);
    expect(kept).toBe(1);
    expect(out.weeks[0].workouts[0].skipped?.by).toBe('client');
    expect(out.weeks[0].workouts[0].date).toBe('2026-12-15');
    expect(out.weeks[0].name).toBe('Tydzień 1');
  });
  it('zmiana terminu przez trenera wygrywa', () => {
    const opened = plan();
    const current = plan();
    current.weeks[0].workouts[1].date = '2026-12-15';
    const edited = plan();
    edited.weeks[0].workouts[1].date = '2026-12-20';
    const { plan: out, kept } = keepClientChanges(opened, current, edited);
    expect(kept).toBe(0);
    expect(out.weeks[0].workouts[1].date).toBe('2026-12-20');
  });
});

describe('poprawki bez zmian', () => {
  it('szybki wpis biegu: „Popraw” i wyjście nie zostawia karty poprawek', () => {
    const s = quickRunSession({ km: '5', time: '25:00', effort: '6', hr: '' }, { id: 'x', clientId: 'c', date: '2026-12-12', name: 'Bieg 5 km' });
    expect(isUnchangedEdit(sessionToRun(s), s)).toBe(true);
  });
});

import { exNoteFor } from './exNotes';
describe('notatki podopiecznego po zmianie nazwy ćwiczenia', () => {
  it('notatka pod dawną nazwą dalej się pokazuje', () => {
    const notes = [{ id: 'przysiad bulgarski', name: 'Przysiad bułgarski', text: 'ławka na 3', at: '2026-12-01' }];
    expect(exNoteFor(notes, 'Bulgarian split squat')).toBeNull();
    expect(exNoteFor(notes, 'Bulgarian split squat', ['Przysiad bułgarski'])?.text).toBe('ławka na 3');
  });
});
