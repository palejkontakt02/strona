import { describe, expect, it } from 'vitest';
import { commentsForExercise, countSetComments, setShort, withPrivateSetNote, withSetComment, workNo } from './setComments';
import { fxSession } from './r10fixtures';
import { runToExercises, sessionToRun } from './run';

const s1 = () => fxSession('s1', '2026-12-28', 'a1', [{ name: 'Przysiad ze sztangą', setsLog: [{ load: 60, reps: 8, warmup: true }, { load: 100, reps: 5 }, { load: 100, reps: 5 }, { load: 100, reps: 4 }] }]);

describe('komentarz trenera do serii', () => {
  it('zapis i usunięcie komentarza przy serii', () => {
    const a = withSetComment(s1(), 0, 3, '  Kolana uciekają do środka.  ', '2026-12-29T08:00:00Z');
    expect(a.exercises[0].setsLog![3].coachNote).toEqual({ text: 'Kolana uciekają do środka.', at: '2026-12-29T08:00:00Z' });
    expect(countSetComments(a)).toBe(1);
    expect(countSetComments(withSetComment(a, 0, 3, ''))).toBe(0);
    expect(s1().exercises[0].setsLog![3].coachNote).toBeUndefined();
  });
  it('numer serii roboczej i opis serii', () => {
    const log = s1().exercises[0].setsLog!;
    expect(workNo(log, 0)).toBeNull();
    expect(workNo(log, 3)).toBe(3);
    expect(setShort(log[3])).toBe('100 kg × 4');
    expect(setShort({ reps: 6 })).toBe('× 6');
  });
  it('podopieczny widzi komentarz z ostatniego treningu z tym ćwiczeniem', () => {
    const a = withSetComment(s1(), 0, 3, 'Zostań na 97,5 kg.', '2026-12-29T08:00:00Z');
    const v = commentsForExercise([a], 'przysiad ze  sztangą');
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ text: 'Zostań na 97,5 kg.', setNo: 3, setText: '100 kg × 4', sessionDate: '2026-12-28' });
  });
  it('nowszy trening z tym ćwiczeniem bez komentarza: stara uwaga znika', () => {
    const a = withSetComment(s1(), 0, 3, 'Stara uwaga.');
    const b = fxSession('s2', '2027-01-04', 'a2', [{ name: 'Przysiad ze sztangą', setsLog: [{ load: 97.5, reps: 5 }] }]);
    expect(commentsForExercise([a, b], 'Przysiad ze sztangą')).toEqual([]);
    expect(commentsForExercise([a, b], 'Przysiad ze sztangą', { excludeId: 's2' })).toHaveLength(1);
    expect(commentsForExercise([a], 'Martwy ciąg')).toEqual([]);
  });
  it('prywatna notatka trafia tylko do notatek trenera', () => {
    const tn = withPrivateSetNote({ id: 'c1', clientId: 'c1' }, 's1:0:3', 'Tylko dla mnie');
    expect(tn.setNotes).toHaveLength(1);
    expect(withPrivateSetNote(tn, 's1:0:3', '').setNotes).toEqual([]);
  });
  it('poprawki zapisanego treningu nie gubią komentarza trenera przy serii', () => {
    const a = withSetComment(s1(), 0, 3, 'Kolana do środka.', '2026-12-29T08:00:00Z');
    const run = sessionToRun(a);
    // podopieczny poprawia ciężar w komentowanej serii i usuwa wcześniejszą serię
    run.ex[0].sets[3].load = '97,5';
    run.ex[0].sets.splice(1, 1);
    const log = runToExercises(run)[0].setsLog;
    expect(log).toHaveLength(3);
    expect(log[2]).toMatchObject({ load: 97.5, reps: 4, coachNote: { text: 'Kolana do środka.', at: '2026-12-29T08:00:00Z' } });
    expect(log.filter((x) => x.coachNote)).toHaveLength(1);
    // odznaczona seria nie trafia do zapisu, więc jej komentarz też nie
    run.ex[0].sets[2].done = false;
    expect(runToExercises(run)[0].setsLog.some((x) => x.coachNote)).toBe(false);
  });
});
