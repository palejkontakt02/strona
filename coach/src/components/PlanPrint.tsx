/**
 * 115. Wydruk planu z podglądem: po lewej ustawienia (zakres, kolumny na wpisy, wynik z ostatniego razu, wskazówki,
 * notatki, większa czcionka), po prawej kartka A4 taka, jaka wyjdzie z drukarki. Logika: lib/printSheet.ts.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Client, Plan, TrainingSession } from '../domain';
import { useTrainerProfile } from '../data/trainerProfile';
import { plural } from '../format';
import { todayISO } from '../lib/dates';
import { weekIndexAt } from '../lib/lighterWeek';
import { nextWorkout } from '../lib/plan';
import { A4_PX, DEFAULT_PRINT, pagesFor, printSheetHtml, type PrintOptions, type PrintScope } from '../lib/printSheet';
import { useStore } from '../data/store';
import { useSendMessage } from './Chat';
import { Icon, Modal } from './ui';
import '../styles/r10-plany.css';

const SCOPES: [PrintScope, string][] = [
  ['plan', 'Cały plan'],
  ['week', 'Jeden tydzień'],
  ['workout', 'Jeden trening'],
];

export function PrintModal({ plan, client, sessions, onClose }: { plan: Plan; client: Client; sessions: TrainingSession[]; onClose: () => void }) {
  const { profile } = useTrainerProfile();
  const start = useMemo(() => {
    const nx = nextWorkout(plan, sessions);
    const wi = weekIndexAt(plan, todayISO()) ?? (nx ? plan.weeks.indexOf(nx.week) : 0);
    return { weekIndex: Math.max(0, wi), workoutId: nx?.workout.id };
  }, [plan, sessions]);
  const [o, setO] = useState<PrintOptions>({ ...DEFAULT_PRINT, ...start });
  const html = useMemo(() => printSheetHtml(plan, client, sessions, o, profile.name?.split(' ')[0]), [plan, client, sessions, o, profile.name]);
  const frame = useRef<HTMLIFrameElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [h, setH] = useState(A4_PX.h);
  const [scale, setScale] = useState(0.5);
  useEffect(() => {
    const fit = () => box.current && setScale(Math.min(1, box.current.clientWidth / A4_PX.w));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  const measure = () => {
    const b = frame.current?.contentDocument?.body;
    if (b) setH(Math.max(A4_PX.h, b.scrollHeight));
  };
  // „Wyślij PDF w wiadomości”: plik powstaje na tym urządzeniu i idzie jako załącznik rozmowy
  const { ask, toast } = useStore();
  const sendMessage = useSendMessage(client, true);
  const [busy, setBusy] = useState(false);
  const sendPdf = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const { planPdf } = await import('../lib/planPdf');
      const pdf = await planPdf(plan, client, sessions, o, profile.name?.split(' ')[0]);
      const first = client.name.split(' ')[0];
      const size = pdf.blob.size >= 1e6 ? `${(pdf.blob.size / 1e6).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(pdf.blob.size / 1e3))} KB`;
      if (!(await ask(`Wysłać w rozmowie do: ${client.name}? Plik „${pdf.name}”, ${pdf.pages} ${plural(pdf.pages, 'strona', 'strony', 'stron')}, ${size}.`, { confirm: 'Wyślij PDF', danger: false }))) return;
      if (await sendMessage(`Plan do wydruku: ${plan.name}`, { draft: { kind: 'file', blob: pdf.blob, url: '', name: pdf.name }, okMessage: `PDF wysłany w rozmowie: ${first}.` })) onClose();
    } catch (e) {
      toast(`Nie udało się przygotować PDF (${(e as Error).message}). Zostaje „Drukuj lub zapisz PDF”.`);
    } finally {
      setBusy(false);
    }
  };
  const pages = pagesFor(h);
  const week = plan.weeks[o.weekIndex];
  const set = (p: Partial<PrintOptions>) => setO((cur) => ({ ...cur, ...p }));
  const print = () => {
    const w = frame.current?.contentWindow;
    if (!w) return;
    w.focus();
    w.print();
  };
  const check = (key: 'last' | 'cues' | 'notes' | 'big', label: string) => (
    <label className="r10-check">
      <input type="checkbox" checked={o[key]} onChange={(e) => set({ [key]: e.target.checked })} />
      <span>{label}</span>
    </label>
  );
  return (
    <Modal title="Wydruk planu" onClose={onClose} wide extraActions={<span className="muted small r10-print-pages">{pages} {plural(pages, 'strona', 'strony', 'stron')} A4</span>} onSubmit={print} submitLabel="Drukuj lub zapisz PDF">
      <div className="r10-print">
        <div className="r10-print-opts">
          <p className="eyebrow r10-eyebrow">Co wydrukować</p>
          <div className="r10-chips" role="group" aria-label="Zakres wydruku">
            {SCOPES.map(([k, t]) => (
              <button key={k} type="button" className={`chip ${o.scope === k ? 'active' : ''}`} aria-pressed={o.scope === k} onClick={() => set({ scope: k })}>
                {t}
              </button>
            ))}
          </div>
          {o.scope !== 'plan' && (
            <label className="field">
              <span>Tydzień</span>
              <select className="input" value={o.weekIndex} onChange={(e) => set({ weekIndex: Number(e.target.value), workoutId: plan.weeks[Number(e.target.value)]?.workouts[0]?.id })} aria-label="Tydzień do wydruku">
                {plan.weeks.map((w, i) => (
                  <option key={w.id} value={i}>
                    {w.name || `Tydzień ${i + 1}`}
                  </option>
                ))}
              </select>
            </label>
          )}
          {o.scope === 'workout' && week && (
            <label className="field">
              <span>Trening</span>
              <select className="input" value={week.workouts.some((k) => k.id === o.workoutId) ? o.workoutId : week.workouts[0]?.id} onChange={(e) => set({ workoutId: e.target.value })} aria-label="Trening do wydruku">
                {week.workouts.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <p className="eyebrow r10-eyebrow">Kolumny na wpisy</p>
          <div className="r10-stepper">
            <button type="button" className="icon-btn" aria-label="Mniej kolumn" onClick={() => set({ cols: Math.max(0, o.cols - 1) })}>
              <Icon name="minus" />
            </button>
            <output className="pt-num r10-pct-val" aria-label="Liczba kolumn na wpisy">
              {o.cols === 0 ? 'bez' : `${o.cols} ${plural(o.cols, 'seria', 'serie', 'serii')}`}
            </output>
            <button type="button" className="icon-btn" aria-label="Więcej kolumn" onClick={() => set({ cols: Math.min(6, o.cols + 1) })}>
              <Icon name="plus" />
            </button>
          </div>
          <div className="r10-checks">
            {check('last', 'Wynik z ostatniego razu')}
            {check('cues', 'Wskazówki trenera')}
            {check('notes', 'Miejsce na notatki')}
            {check('big', 'Większa czcionka')}
          </div>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void sendPdf()}>
            <Icon name="clip" size={16} /> {busy ? 'Przygotowuję PDF…' : 'Wyślij PDF w wiadomości'}
          </button>
          <p className="muted small">PDF powstaje z tymi samymi ustawieniami i trafia do rozmowy z podopiecznym. Żeby zapisać plik u siebie, w oknie drukowania wybierz „Zapisz jako PDF”.</p>
        </div>
        <div className="r10-print-view" ref={box} aria-label="Podgląd kartki">
          <div className="r10-paper" style={{ height: h * scale }}>
            <iframe ref={frame} title="Podgląd wydruku" srcDoc={html} onLoad={measure} style={{ width: A4_PX.w, height: h, transform: `scale(${scale})` }} />
            {Array.from({ length: pages - 1 }, (_, i) => (
              <span key={i} className="r10-page-cut" style={{ top: (i + 1) * A4_PX.h * scale }} aria-hidden="true">
                strona {i + 2}
              </span>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}
