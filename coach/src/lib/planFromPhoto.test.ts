import { describe, expect, it } from 'vitest';
import { extractJson, matchLibrary, nameSimilarity, PHOTO_SAMPLE, photoToPlan, planPhotoError, unsureCount, unsureFields, validatePhotoPlan, weekdayOf } from './planFromPhoto';

const LIB = ['Przysiad ze sztangą', 'Martwy ciąg rumuński', 'Wykroki z hantlami', 'Deska', 'Wyciskanie sztangi na ławce', 'Wiosłowanie hantlem', 'Podciąganie nachwytem', 'Face pull'];

describe('planFromPhoto: JSON', () => {
  it('wyciąga obiekt z tekstu z komentarzem i blokiem kodu', () => {
    expect(extractJson('Proszę:\n```json\n{"dni": []}\n```')).toEqual({ dni: [] });
    expect(extractJson('brak')).toBeNull();
    expect(extractJson('{zepsute')).toBeNull();
  });
  it('odrzuca odpowiedź bez ćwiczeń', () => {
    expect(validatePhotoPlan(null)).toBeNull();
    expect(validatePhotoPlan({ dni: 'x' })).toBeNull();
    expect(validatePhotoPlan({ dni: [{ nazwa: 'A', ćwiczenia: [] }] })).toBeNull();
    expect(validatePhotoPlan({ dni: [{ nazwa: 'A', ćwiczenia: [{ serie: 3 }] }] })).toBeNull();
  });
});

describe('planFromPhoto: walidacja pól', () => {
  it('przykład: dni, dopasowania i niepewne pola', () => {
    const p = validatePhotoPlan(PHOTO_SAMPLE, LIB)!;
    expect(p.days).toHaveLength(2);
    expect(p.days[0].day).toBe(1);
    expect(p.days[1].day).toBe(4);
    const [squat, rdl, lunge] = p.days[0].exercises;
    expect(squat).toMatchObject({ name: 'Przysiad ze sztangą', match: 'sure', sets: '4', reps: '6', load: '80', unsure: [] });
    expect(rdl.reps).toBe('8-10');
    expect(lunge.unsure).toContain('ciężar');
    expect(lunge.load).toBe('2x14');
    const bench = p.days[1].exercises[0];
    expect(bench).toMatchObject({ load: '70', rpe: '8' });
    const pull = p.days[1].exercises[2];
    expect(pull.name).toBe('Podciąganie nachwytem');
    expect(p.note).toMatch(/Przykładowy/);
    expect(unsureCount(p)).toBeGreaterThanOrEqual(1);
  });
  it('licznik „do sprawdzenia” liczy pola widoczne w podglądzie, nie ćwiczenia', () => {
    const p = validatePhotoPlan({ dni: [{ nazwa: 'A', ćwiczenia: [{ nazwa: 'Kosmiczny ruch', serie: '40', powtórzenia: '5', niepewne: ['uwagi'] }, { nazwa: 'Deska', serie: '3', powtórzenia: '30 s' }] }] }, LIB)!;
    expect(p.days[0].exercises[0].unsure).toEqual(expect.arrayContaining(['nazwa', 'serie']));
    expect(unsureFields(p)).toBe(2);
    p.days[0].exercises[0].unsure = ['uwagi'];
    expect(unsureFields(p)).toBe(0);
  });
  it('„4x8” w powtórzeniach rozdziela na serie i powtórzenia', () => {
    const p = validatePhotoPlan({ dni: [{ nazwa: 'A', ćwiczenia: [{ nazwa: 'Deska', powtórzenia: '3x30 s' }] }] }, LIB)!;
    expect(p.days[0].exercises[0]).toMatchObject({ sets: '3', reps: '30 s' });
  });
  it('dziwne wartości są oznaczone do sprawdzenia', () => {
    const p = validatePhotoPlan({ dni: [{ nazwa: 'A', ćwiczenia: [{ nazwa: 'Deska', serie: '40', powtórzenia: 'dużo', ciężar: 'ciężko' }] }] }, LIB)!;
    expect(p.days[0].exercises[0].unsure).toEqual(expect.arrayContaining(['serie', 'powtórzenia', 'ciężar']));
  });
  it('liczby zamiast tekstu i angielskie klucze', () => {
    const p = validatePhotoPlan({ days: [{ name: 'B', exercises: [{ name: 'Face pull', sets: 3, reps: 15, load: 0 }] }] }, LIB)!;
    expect(p.days[0].exercises[0]).toMatchObject({ sets: '3', reps: '15', load: '0', match: 'sure' });
  });
  it('nazwa spoza biblioteki zostaje jak odczytana, oznaczona', () => {
    const p = validatePhotoPlan({ dni: [{ ćwiczenia: [{ nazwa: 'Turecki wstaw', serie: '3', powtórzenia: '3' }] }] }, LIB)!;
    expect(p.days[0].name).toBe('Trening A');
    expect(p.days[0].exercises[0]).toMatchObject({ name: 'Turecki wstaw', match: 'none' });
    expect(p.days[0].exercises[0].unsure).toContain('nazwa');
  });
});

describe('planFromPhoto: dopasowanie nazw', () => {
  it('literówki i ogonki', () => {
    expect(nameSimilarity('przysiad ze sztanga', 'Przysiad ze sztangą')).toBe(1);
    expect(matchLibrary('Przysad ze sztangom', LIB)).toMatchObject({ name: 'Przysiad ze sztangą', match: 'sure' });
    expect(matchLibrary('Wioslowanie hantla', LIB).name).toBe('Wiosłowanie hantlem');
  });
  it('polska nazwa ze słownika = angielska z biblioteki', () => {
    expect(matchLibrary('Przysiad ze sztangą', ['Back Squat', 'Deadlift']).name).toBe('Back Squat');
  });
  it('podobna nazwa: propozycja do sprawdzenia', () => {
    const m = matchLibrary('Wyciskanie hantli', LIB);
    expect(m).toMatchObject({ name: 'Wyciskanie sztangi na ławce', match: 'guess' });
    expect(matchLibrary('Pompki', LIB).name).not.toBe('Podciąganie nachwytem');
  });
  it('brak podobnej nazwy', () => {
    expect(matchLibrary('Bieg', LIB).match).toBe('none');
  });
  it('dzień tygodnia z nazwy', () => {
    expect(weekdayOf('Środa – nogi')).toBe(3);
    expect(weekdayOf('Pt')).toBe(5);
    expect(weekdayOf('Trening A')).toBeUndefined();
  });
});

describe('planFromPhoto: zapis jako plan', () => {
  it('jeden tydzień, dzień = jednostka, serie jako blok', () => {
    const p = validatePhotoPlan(PHOTO_SAMPLE, LIB)!;
    const plan = photoToPlan(p, { clientId: 'c1', name: 'Kartka', startDate: '2026-12-28', active: true });
    expect(plan).toMatchObject({ clientId: 'c1', name: 'Kartka', startDate: '2026-12-28', active: true });
    expect(plan.weeks).toHaveLength(1);
    expect(plan.weeks[0].workouts.map((w) => w.day)).toEqual([1, 4]);
    const ex = plan.weeks[0].workouts[0].exercises[0];
    expect(ex.name).toBe('Przysiad ze sztangą');
    expect(ex.notes).toBe('tempo 3-1-1-0');
    expect(ex.groups).toEqual([{ type: 'Robocze', sets: '4', reps: '6', load: '80', rpe: '' }]);
  });
  it('komunikaty błędów', () => {
    expect(planPhotoError(404, null)).toMatch(/read-plan/);
    expect(planPhotoError(500, { error: 'Coś' })).toBe('Coś');
    expect(planPhotoError(undefined, null)).toMatch(/internet/);
  });
});
