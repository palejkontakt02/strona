import { describe, expect, it } from 'vitest';
import type { Client, TrainingSession } from '../domain';
import { muscleBoard, nextBoard, recordBoard, totalBoard } from './doneBoards';
import { exSign, signBones, SIGNS, tempoParts, type Bone, type SignId } from './exSign';
import { finishLeft, secondTap } from './finishAsk';
import { odoColumns } from './odometer';
import { setNewStarts } from './recordStart';
import { recordStory } from './recordStory';
import { checkRecord } from './strength';
import { workoutLetter } from './workoutLetter';

const ses = (date: string, name: string, sets: [number, number][], extra: Partial<TrainingSession> = {}): TrainingSession =>
  ({ id: date, clientId: 'c', date, exercises: [{ name, sets: String(sets.length), reps: '5', load: '', setsLog: sets.map(([load, reps]) => ({ load, reps })) }], ...extra }) as unknown as TrainingSession;

describe('223 licznik', () => {
  const end = (a: string, b: string) => odoColumns(a, b)!.columns.map((c) => c.strip[c.to]).join('').trim();
  const start = (a: string, b: string) => odoColumns(a, b)!.columns.map((c) => c.strip[c.from]).join('').trim();
  it('zaczyna od starej i kończy na nowej wartości', () => {
    for (const [a, b] of [['80', '85'], ['97,5', '100'], ['100', '97,5'], ['82.5', '85'], ['9', '10'], ['10', '9']]) {
      expect(start(a, b)).toBe(a.replace('.', ','));
      expect(end(a, b)).toBe(b);
    }
  });
  it('kierunek zgodny ze zmianą, bez zmiany nic się nie rusza', () => {
    expect(odoColumns('80', '85')!.dir).toBe(1);
    expect(odoColumns('85', '80')!.dir).toBe(-1);
    expect(odoColumns('80', '85')!.columns[0].strip).toEqual(['8']);
    expect(odoColumns('80', '80,0')).toBeNull();
    expect(odoColumns('', '80')).toBeNull();
    expect(odoColumns('75%', '80')).toBeNull();
  });
});

describe('228 litera treningu', () => {
  it('rozpoznaje literę tylko, gdy jest oznaczeniem', () => {
    expect(workoutLetter('A – dół ciała')).toEqual({ letter: 'A', title: 'Dół ciała' });
    expect(workoutLetter('Trening B: góra')).toEqual({ letter: 'B', title: 'Góra' });
    expect(workoutLetter('Góra ciała, trening B')).toEqual({ letter: 'B', title: 'Góra ciała' });
    expect(workoutLetter('Trening A')).toEqual({ letter: 'A', title: 'Trening A' });
    expect(workoutLetter('FBW')).toEqual({ letter: null, title: 'FBW' });
    expect(workoutLetter('w domu')).toEqual({ letter: null, title: 'W domu' });
    expect(workoutLetter('Bieg 5 km')).toEqual({ letter: null, title: 'Bieg 5 km' });
  });
});

describe('227 historia rekordów', () => {
  const hist = [ses('2026-11-02', 'Przysiad', [[80, 5]]), ses('2026-11-30', 'Przysiad', [[82.5, 5], [85, 5]]), ses('2026-12-07', 'Przysiad', [[70, 5]]), ses('2026-12-21', 'Przysiad', [[87.5, 5]])];
  it('stos poprzednich wyników z datami', () => {
    const hit = checkRecord(hist, 'Przysiad', [], { load: 90, reps: 5 })!;
    const s = recordStory(hist, 'Przysiad', [], hit);
    expect(s).toMatchObject({ kind: 'load', value: 90, gain: 2.5 });
    expect(s.past).toEqual([{ value: 87.5, date: '2026-12-21' }, { value: 85, date: '2026-11-30' }, { value: 80, date: '2026-11-02' }]);
  });
  it('wcześniejsza seria z dziś jest pierwsza na stosie, bez daty', () => {
    const today = [{ load: 90, reps: 5 }];
    const s = recordStory(hist, 'Przysiad', today, checkRecord(hist, 'Przysiad', today, { load: 92.5, reps: 5 })!);
    expect(s.past[0]).toEqual({ value: 90 });
  });
  it('nowy start rekordów: wyniki sprzed startu nie trafiają na stos', () => {
    setNewStarts([{ id: 'c', prefs: [{ id: 'newStart', from: '2026-11-15' }] } as unknown as Client]);
    try {
      const s = recordStory(hist, 'Przysiad', [], checkRecord(hist, 'Przysiad', [], { load: 90, reps: 5 })!);
      expect(s.past.map((x) => x.value)).toEqual([87.5, 85]);
    } finally {
      setNewStarts([]);
    }
  });
  it('sam szacowany maks ma własny opis', () => {
    const hit = checkRecord(hist, 'Przysiad', [], { load: 85, reps: 8 })!;
    expect(hit.kind).toBe('e1');
    const s = recordStory(hist, 'Przysiad', [], hit);
    expect(s.kind).toBe('e1');
    expect(s.value).toBeGreaterThan(s.past[0].value);
  });
});

describe('232 plansze', () => {
  const mix = { ...ses('2027-01-11', 'Przysiad ze sztangą', [[80, 5], [80, 5], [80, 5]]) };
  mix.exercises = [...mix.exercises, { name: 'Plank', sets: '1', reps: '45', load: '', setsLog: [{ load: null, reps: 45 }] }] as never;
  it('partie', () => {
    expect(muscleBoard(mix)).toMatchObject({ title: 'Uda i pośladki', legs: true, text: '3 z 4 serii na nogi, reszta na brzuch' });
    expect(muscleBoard(ses('2027-01-11', 'Bieg spokojny', [[0, 1]]))).toBeNull();
  });
  it('razem: porównanie tylko, gdy jest lepiej', () => {
    const b = { tonnage: 8420, sets: 18, duration: 52, date: '2027-01-11' };
    expect(totalBoard({ ...b, diff: { tonnage: 320, sets: 0, date: '2027-01-04' } })).toEqual({ big: '8420', unit: 'kilogramów', text: '18 serii w 52 minuty, o 320 kg więcej niż tydzień temu' });
    expect(totalBoard({ ...b, diff: { tonnage: -320, sets: 0, date: '2027-01-04' } }).text).toBe('18 serii w 52 minuty');
    expect(totalBoard({ ...b, tonnage: 0, km: 5.2, diff: null })).toMatchObject({ big: '5,2', unit: 'kilometrów' });
    expect(totalBoard({ tonnage: 0, sets: 3, diff: null, date: '2027-01-11' })).toMatchObject({ big: '3', unit: 'serie' });
  });
  it('rekord i co dalej', () => {
    expect(recordBoard([])).toBeNull();
    expect(recordBoard([{ name: 'Przysiad', story: { kind: 'load', value: 90, load: 90, reps: 5, gain: 2.5, past: [{ value: 87.5, date: '2026-12-21' }] } }])).toEqual({ big: '90', title: 'Przysiad, 90 kg × 5', text: 'poprzednio 87,5 kg, 21 grudnia' });
    expect(nextBoard({ name: 'Góra', date: '2027-01-13' }, '2027-01-11')).toEqual({ word: 'środa', big: '13.01', title: 'Góra' });
    expect(nextBoard({ name: 'Góra', date: '2027-01-12' }, '2027-01-11')!.word).toBe('jutro');
    expect(nextBoard(null, '2027-01-11')).toBeNull();
  });
});

describe('235 zakończenie', () => {
  const ex = (name: string, done: number, all: number) => ({ name, sets: Array.from({ length: all }, (_, i) => ({ done: i < done })) });
  it('co zostało', () => {
    expect(finishLeft({ ex: [ex('Przysiad', 3, 3)] } as never)).toBeNull();
    expect(finishLeft({ ex: [ex('Przysiad', 3, 3), ex('Plank', 1, 3)] } as never)).toEqual({ done: 4, total: 6, text: 'zostały 2 serie: Plank' });
    expect(finishLeft({ ex: [ex('A', 0, 2), ex('B', 0, 2), ex('C', 0, 1)] } as never)!.text).toBe('zostało 5 serii: A i jeszcze 2 ćwiczenia');
  });
  it('drugie dotknięcie: nie podwójny stuk i nie po czasie', () => {
    expect(secondTap(1000, 1200)).toBe(false);
    expect(secondTap(1000, 1800)).toBe(true);
    expect(secondTap(1000, 6000)).toBe(false);
    expect(secondTap(0, 1800)).toBe(false);
  });
});

describe('237 znaki', () => {
  it('rozpoznaje wzorce, reszta bez znaku', () => {
    const want: [string, SignId | null][] = [['Przysiad ze sztangą', 'squat'], ['Martwy ciąg rumuński', 'hinge'], ['Wyciskanie sztangi leżąc', 'bench'], ['Podciąganie', 'pullup'], ['Wiosłowanie hantlem', 'row'], ['Plank', 'plank'], ['Wykrok z hantlami', 'lunge'], ['Przysiad bułgarski', 'bulgarian'], ['Wyciskanie żołnierskie', 'press'], ['Pompki', 'pushup'], ['Hip thrust', 'thrust'], ['Copenhagen plank', null], ['Skok na skrzynię', null], ['Face pull', null], ['Wykroki z wyskokiem', null], ['', null]];
    for (const [n, s] of want) expect([n, exSign(n)]).toEqual([n, s]);
  });
  it('obroty kości prowadzą dokładnie do drugiej pozycji', () => {
    const ang = (p: readonly [number, number], q: readonly [number, number]) => (Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI;
    for (const id of Object.keys(SIGNS) as SignId[]) {
      const walk = (x: Bone[], y: Bone[], acc: number) =>
        x.forEach((b, i) => {
          const abs = acc + b.turn;
          const d = ang(b.from, b.to) + abs - ang(y[i].from, y[i].to);
          expect(Math.abs(((d + 540) % 360) - 180)).toBeLessThan(1);
          walk(b.next, y[i].next, abs);
        });
      walk(signBones(id, 'a'), signBones(id, 'b'), 0);
    }
  });
  it('tempo w kolejności ćwiczenia', () => {
    expect(tempoParts('squat', [3, 1, 1, 0]).map((p) => `${p.sec} ${p.text} ${p.to}`)).toEqual(['3 w dół 1', '1 stop 1', '1 w górę 0']);
    expect(tempoParts('pullup', [3, 0, 1, 1]).map((p) => `${p.sec} ${p.text} ${p.to}`)).toEqual(['1 w górę 1', '1 stop 1', '3 w dół 0']);
    expect(tempoParts('plank', [3, 1, 1, 0])).toEqual([]);
  });
});
