import { useRef, useState } from 'react';
import type { Plan } from '../domain';
import { AI_PLAN_ENABLED, cloudMode } from '../data/config';
import { useStore } from '../data/store';
import { todayISO } from '../lib/dates';
import { plural } from '../format';
import { nextMonday } from '../lib/analytics';
import { shrinkForOcr } from '../lib/nutritionOcr';
import { extractJson, PHOTO_SAMPLE, photoToPlan, planPhotoError, unsureFields, validatePhotoPlan, type PhotoExercise, type PhotoField, type PhotoPlan } from '../lib/planFromPhoto';
import { Field, Icon, Modal, Tag } from './ui';
import '../styles/kamera.css';

/** Odczyt AI dostępny: wdrożona funkcja i aplikacja online (do testów localStorage['fitowa-ai-plan'] = '1'). */
export function planPhotoAvailable(): boolean {
  try {
    if (localStorage.getItem('fitowa-ai-plan') === '1') return true;
  } catch {
    // brak localStorage
  }
  return AI_PLAN_ENABLED && cloudMode();
}

async function readPlanPhoto(file: Blob): Promise<unknown> {
  const image = await shrinkForOcr(file);
  const { supabase } = await import('../data/supabase');
  const { data, error } = await supabase.functions.invoke('read-plan', { body: { image } });
  if (error) {
    const ctx = (error as { context?: unknown }).context;
    let status: number | undefined;
    let body: unknown = null;
    if (ctx instanceof Response) {
      status = ctx.status;
      body = await ctx.json().catch(() => null);
    }
    throw new Error(planPhotoError(status, body));
  }
  return typeof data === 'string' ? extractJson(data) : data;
}

const FIELD_COLS: { f: PhotoField; k: keyof PhotoExercise; label: string; w: string }[] = [
  { f: 'serie', k: 'sets', label: 'Serie', w: 'pp-n' },
  { f: 'powtórzenia', k: 'reps', label: 'Powt.', w: 'pp-n' },
  { f: 'ciężar', k: 'load', label: 'Ciężar', w: 'pp-n' },
];

/**
 * „Ze zdjęcia”: zdjęcie kartki z planem → odczyt przez AI → podgląd do poprawienia (nazwy dopasowane do biblioteki,
 * niepewne pola zaznaczone) → nowy plan w edytorze. Bez wdrożonej funkcji: przykładowy odczyt z opisem.
 */
export function PlanFromPhoto({ clientId, active, onClose, onDone }: { clientId: string; active: boolean; onClose: () => void; onDone: (plan: Plan) => void }) {
  const { db, toast } = useStore();
  const lib = db.library.map((l) => l.name);
  const live = planPhotoAvailable();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [plan, setPlan] = useState<PhotoPlan | null>(null);
  const [sample, setSample] = useState(false);
  const [preview, setPreview] = useState('');
  const [name, setName] = useState('Plan ze zdjęcia');
  const [start, setStart] = useState(nextMonday(todayISO()));
  const [makeActive, setMakeActive] = useState(active);

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setErr('');
    setPreview((old) => (old && URL.revokeObjectURL(old), URL.createObjectURL(f)));
    if (!live) {
      setSample(true);
      setPlan(validatePhotoPlan(PHOTO_SAMPLE, lib));
      return;
    }
    setBusy(true);
    try {
      const raw = await readPlanPhoto(f);
      const p = validatePhotoPlan(raw, lib);
      if (!p) throw new Error('Nie znaleziono ćwiczeń na zdjęciu. Spróbuj wyraźniejszego zdjęcia.');
      setSample(false);
      setPlan(p);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Nie udało się odczytać planu.');
    } finally {
      setBusy(false);
    }
  };

  const edit = (di: number, ei: number, patch: Partial<PhotoExercise>, field?: PhotoField) =>
    setPlan((p) => {
      if (!p) return p;
      const days = p.days.map((d, i) =>
        i !== di ? d : { ...d, exercises: d.exercises.map((e, j) => (j !== ei ? e : { ...e, ...patch, unsure: field ? e.unsure.filter((u) => u !== field) : e.unsure })) },
      );
      return { ...p, days };
    });
  const removeEx = (di: number, ei: number) => setPlan((p) => (p ? { ...p, days: p.days.map((d, i) => (i !== di ? d : { ...d, exercises: d.exercises.filter((_, j) => j !== ei) })).filter((d) => d.exercises.length) } : p));
  const renameDay = (di: number, v: string) => setPlan((p) => (p ? { ...p, days: p.days.map((d, i) => (i === di ? { ...d, name: v } : d)) } : p));

  const submit = () => {
    if (!plan) return fileRef.current?.click();
    if (!plan.days.some((d) => d.exercises.some((e) => e.name.trim()))) return toast('Plan nie ma ćwiczeń.');
    onDone(photoToPlan(plan, { clientId, name, startDate: start, active: makeActive }));
  };
  const left = plan ? unsureFields(plan) : 0;
  const exCount = plan ? plan.days.reduce((n, d) => n + d.exercises.length, 0) : 0;

  return (
    <Modal title="Plan ze zdjęcia" wide onClose={onClose} onSubmit={plan ? submit : undefined} submitLabel="Utwórz plan i otwórz w edytorze">
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => (void onFile(e.target.files?.[0]), (e.target.value = ''))} />
      {!plan && (
        <div className="pp-start">
          <button type="button" className="start-tile" disabled={busy} onClick={() => fileRef.current?.click()}>
            <Icon name="photo" size={22} />
            <b>{busy ? 'Czytam plan…' : 'Zrób zdjęcie albo wybierz plik'}</b>
            <span className="start-tile-hint">kartka, wydruk, tablica albo zrzut z notatek; najlepiej prosto i w dobrym świetle</span>
          </button>
          {busy && <div className="pp-busy" role="status" aria-live="polite"><span className="pp-spin" aria-hidden /> Odczyt trwa zwykle 10–30 sekund.</div>}
          {!live && (
            <p className="muted small">
              Odczyt AI nie jest jeszcze włączony. Po wybraniu zdjęcia zobaczysz przykładowy odczyt, żeby sprawdzić, jak to działa.{' '}
              <button type="button" className="link" onClick={() => (setSample(true), setPlan(validatePhotoPlan(PHOTO_SAMPLE, lib)))}>
                Pokaż przykład
              </button>
            </p>
          )}
          {err && <p className="pp-err" role="alert">{err}</p>}
          <p className="muted small">Zdjęcie jest tylko odczytywane i nie zapisuje się w aplikacji.</p>
        </div>
      )}
      {plan && (
        <>
          {sample && (
            <div className="pp-note" role="note">
              <b>Przykładowy odczyt.</b> Tak wygląda wynik dla kartki z dwoma treningami. Po wdrożeniu funkcji „read-plan” tu pojawi się plan z Twojego zdjęcia.
            </div>
          )}
          <div className="pp-summary">
            {preview && <img className="pp-thumb" src={preview} alt="Wybrane zdjęcie" />}
            <div>
              <p className="small">
                Odczytano {plan.days.length} {plural(plan.days.length, 'trening', 'treningi', 'treningów')}, {exCount} {plural(exCount, 'ćwiczenie', 'ćwiczenia', 'ćwiczeń')}.{' '}
                {left > 0 ? <span className="pp-warn">Sprawdź zaznaczone pola ({left}).</span> : 'Wszystko czytelne, i tak rzuć okiem.'}
              </p>
              {plan.note && !sample && <p className="muted small">{plan.note}</p>}
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => fileRef.current?.click()} disabled={busy}>
                <Icon name="photo" size={16} /> Inne zdjęcie
              </button>
            </div>
          </div>
          <datalist id="pp-lib">
            {lib.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
          {plan.days.map((d, di) => (
            <section key={di} className="pp-day">
              <input className="input pp-day-name" value={d.name} onChange={(e) => renameDay(di, e.target.value)} aria-label={`Nazwa treningu ${di + 1}`} />
              <div className="pp-head" aria-hidden>
                <span>Ćwiczenie</span>
                {FIELD_COLS.map((c) => (
                  <span key={c.f}>{c.label}</span>
                ))}
                <span />
              </div>
              {d.exercises.map((e, ei) => {
                const un = (f: PhotoField) => (e.unsure.includes(f) ? ' pp-unsure' : '');
                return (
                  <div key={ei} className="pp-row">
                    <div className="pp-name">
                      <input
                        className={`input${un('nazwa')}`}
                        list="pp-lib"
                        value={e.name}
                        onChange={(ev) => edit(di, ei, { name: ev.target.value, match: lib.includes(ev.target.value) ? 'sure' : e.match }, 'nazwa')}
                        aria-label={`Ćwiczenie ${ei + 1}`}
                      />
                      {e.match === 'guess' && e.unsure.includes('nazwa') && <span className="pp-hint">na kartce: „{e.read}”, sprawdź dopasowanie</span>}
                      {e.match === 'none' && e.unsure.includes('nazwa') && <span className="pp-hint">nie ma w bibliotece ćwiczeń, sprawdź nazwę</span>}
                      {e.notes && <span className="pp-hint pp-hint-n">{e.notes}</span>}
                    </div>
                    {FIELD_COLS.map((c) => (
                      <input
                        key={c.f}
                        className={`input ${c.w}${un(c.f)}`}
                        value={String(e[c.k] ?? '')}
                        onChange={(ev) => edit(di, ei, { [c.k]: ev.target.value } as Partial<PhotoExercise>, c.f)}
                        aria-label={`${c.label}: ${e.name}`}
                        placeholder={c.label.toLowerCase()}
                        title={e.unsure.includes(c.f) ? 'Niepewny odczyt, sprawdź' : undefined}
                      />
                    ))}
                    <button type="button" className="icon-btn" aria-label={`Usuń: ${e.name}`} onClick={() => removeEx(di, ei)}>
                      <Icon name="x" size={16} />
                    </button>
                  </div>
                );
              })}
            </section>
          ))}
          <div className="form-grid">
            <Field label="Nazwa planu">
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="Start planu">
              <input className="input" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
            </Field>
          </div>
          <label className="check">
            <input type="checkbox" checked={makeActive} onChange={(e) => setMakeActive(e.target.checked)} /> Aktywny plan
          </label>
          <p className="muted small pp-legend">
            <Tag tone="warn">do sprawdzenia</Tag> pole zaznaczone, gdy odczyt jest niepewny. Po poprawce zaznaczenie znika. Plan otworzy się jeszcze w edytorze przed zapisem.
          </p>
        </>
      )}
    </Modal>
  );
}
