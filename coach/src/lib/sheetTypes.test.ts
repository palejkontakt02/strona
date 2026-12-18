import { expect, it } from 'vitest';
import type { Plan, PlanExercise } from '../domain';
import { fitowaWorkbook, templateWorkbook } from './planTemplate';
import { xlsx } from './xlsxWrite';
import { readXlsxSheets } from './xlsxRead';
import { planFromRows, safeMerge } from './sheetSync';
const g = (type: any, sets: string, reps: string, load = '', rpe = '') => ({ type, sets, reps, load, rpe });
const ex = (id: string, name: string, groups: any[], extra: Partial<PlanExercise> = {}): PlanExercise => ({ id, name, rest: '2:00', notes: '', groups, ...extra });
// plan w przyszłości; tydzień 2 ma jedną rozgrzewkę mniej niż tydzień 1
const p: Plan = { id: 'p', clientId: 'c', name: 'Siła', startDate: '2027-01-04', active: true, weeks: [
  { id: 'w1', name: 'Tydzień 1', workouts: [{ id: 'k1', name: 'Trening A', day: 1, exercises: [ex('e1', 'Przysiad ze sztangą', [g('Rozgrzewka', '1', '5', '40'), g('Rozgrzewka', '1', '3', '60'), g('Top set', '1', '5', '100', '8'), g('Back-off', '1', '5', '90', '7'), g('Back-off', '1', '5', '90', '7')])] }] },
  { id: 'w2', name: 'Tydzień 2', workouts: [{ id: 'k2', name: 'Trening A', day: 1, exercises: [ex('e5', 'Przysiad ze sztangą', [g('Rozgrzewka', '1', '5', '40'), g('Top set', '1', '4', '105', '8,5'), g('Back-off', '1', '5', '92,5', '7')])] }] },
] };
const types = (q: Plan) => q.weeks.map((w) => w.workouts[0].exercises[0].groups.map((x) => `${x.type} ${x.sets}×${x.reps} ${x.load}`));
it('Arkusz Google bez zmian w treści nie zmienia typów serii (synchronizacja)', async () => {
  const sheets = await readXlsxSheets(xlsx(fitowaWorkbook([p], { name: 'X' }, [])).buffer as ArrayBuffer);
  const imp = planFromRows(sheets[0].rows, p, '2026-12-18')!;
  const r = safeMerge(p, imp, [], '2026-12-18');
  expect(r.auto).toEqual([]);
  expect(types(r.plan)).toEqual(types(p));
});
it('wiersz szablonu: seria „Top set” tygodnia 2 nie stoi w wierszu „Rozgrzewka”', async () => {
  const sheets = await readXlsxSheets(xlsx(templateWorkbook(p, { name: 'X' })).buffer as ArrayBuffer);
  const row = sheets[0].rows.find((r) => r.includes('105'))!;
  expect(row[2]).not.toBe('Rozgrzewka');
});
