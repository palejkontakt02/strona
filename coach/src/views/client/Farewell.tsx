/**
 * 204. „Na własną rękę”: przy końcu współpracy (albo później, z karty) plik PDF: plan na 8 tygodni, sprawdzone ciężary,
 * filmy i zdanie, kiedy warto wrócić. Plik trafia do pobrania i do materiałów podopiecznego.
 */
import { useEffect, useMemo, useState } from 'react';
import { workoutMinutes } from '../../athlete/estimate';
import { Sheet } from '../../components/Sheet';
import { Icon } from '../../components/ui';
import { put } from '../../data/db';
import { deleteClientFile, fmtSize, saveClientFile } from '../../data/files';
import { plansOf, sessionsOf } from '../../data/ops';
import { useStore } from '../../data/store';
import { useTrainerProfile } from '../../data/trainerProfile';
import type { Client, Material } from '../../domain';
import { plural, uid } from '../../format';
import { todayISO } from '../../lib/dates';
import { baseWeek, DEFAULT_WORDS, farewellPlan, farewellVideos, provenLoads } from '../../lib/farewell';
import { dayMonth } from '../../lib/pause';
import { currentPlan } from '../../lib/plan';
import type { Recontact } from '../../lib/recontact';
import { RecontactForm, RecontactRow } from './Recontact';
import '../../styles/b7-f.css';

export interface Pack {
  file: File;
  material: Material | null;
}

const timesN = (n: number) => `${n} ${plural(n, 'trening', 'treningi', 'treningów')} w tygodniu, bez Ciebie`;

function Row({ title, sub, on, off, onToggle, children }: { title: string; sub: string; on: boolean; off?: boolean; onToggle: () => void; children?: React.ReactNode }) {
  return (
    <li className={off ? 'is-off' : ''}>
      <button type="button" role="checkbox" aria-checked={on && !off} disabled={off} onClick={onToggle}>
        <span className="grow">
          <b>{title}</b>
          <span className="muted small f-block">{sub}</span>
        </span>
        <span className="fw-check" aria-hidden="true">
          {on && !off && <Icon name="check" size={16} />}
        </span>
      </button>
      {on && !off && children}
    </li>
  );
}

/** Lista „Co dać na drogę”. `onDone` dostaje gotowy plik; zapis na karcie robi wywołujący. */
export function FarewellForm({ client, submitLabel, onDone, onSkip }: { client: Client; submitLabel: string; onDone: (p: Pack) => Promise<boolean>; onSkip?: () => void }) {
  const { db, toast } = useStore();
  const { profile } = useTrainerProfile();
  const today = todayISO();
  const sessions = sessionsOf(db, client.id);
  const plan = currentPlan(plansOf(db, client.id));
  const week = useMemo(() => baseWeek(plan, sessions), [plan, sessions]);
  const [n, setN] = useState(Math.min(2, week.length) || 1);
  const own = useMemo(() => (week.length ? farewellPlan(week, n, client.id) : null), [week, n, client.id]);
  const proven = useMemo(() => provenLoads(sessions, today), [sessions, today]);
  const videos = useMemo(() => farewellVideos(own, db.library), [own, db.library]);
  const [on, setOn] = useState({ plan: true, loads: true, films: true, words: true });
  const [words, setWords] = useState(DEFAULT_WORDS);
  const [busy, setBusy] = useState(false);
  const flip = (k: keyof typeof on) => setOn((x) => ({ ...x, [k]: !x[k] }));
  const any = (on.plan && own) || (on.loads && proven.length) || (on.films && videos.length) || (on.words && words.trim());
  const go = async () => {
    if (busy || !any) return;
    setBusy(true);
    try {
      const { farewellPdf } = await import('../../lib/farewellPdf');
      const minutes = own && plan ? own.weeks[0].workouts.map((k) => workoutMinutes(k, sessions, client.run, plan)).filter((m): m is number => !!m) : [];
      const { file } = await farewellPdf(client, sessions, {
        plan: on.plan ? own : null,
        minutes: minutes.length ? Math.max(...minutes) : null,
        proven: on.loads ? proven : [],
        videos: on.films ? videos : [],
        words: on.words ? words : '',
        trainer: profile.name?.trim().split(/\s+/)[0],
      }, today);
      let material: Material | null = null;
      try {
        const saved = await saveClientFile(file, client.id);
        material = { id: uid(), kind: 'file', title: 'Na własną rękę: plan na 8 tygodni', ...saved, note: 'Od trenera na koniec współpracy', at: new Date().toISOString() };
        if (!on.plan || !own) material.title = 'Na własną rękę';
      } catch {
        toast('Plik jest gotowy, ale nie udało się go zapisać w aplikacji podopiecznego. Pobierz go i wyślij.');
      }
      const ok = await onDone({ file, material });
      if (!ok && material?.ref) void deleteClientFile(material.ref);
    } catch (e) {
      toast(`Nie udało się zrobić pliku (${(e as Error).message}).`);
    }
    setBusy(false);
  };
  return (
    <>
      <div className="between">
        <span className="muted small">{client.name}</span>
        <span className="muted small">koniec {dayMonth(client.endedAt ?? today)}</span>
      </div>
      <h2 className="f-disp">Co dać na drogę</h2>
      <ul className="fw-list">
        <Row title="Plan na 8 tygodni" sub={own ? timesN(own.weeks[0].workouts.length) : 'brak planu z ćwiczeniami'} on={on.plan} off={!own} onToggle={() => flip('plan')}>
          {week.length > 1 && (
            <div className="chips" role="radiogroup" aria-label="Ile treningów w tygodniu">
              {Array.from({ length: Math.min(4, week.length) }, (_, i) => i + 1).map((k) => (
                <button key={k} type="button" role="radio" aria-checked={n === k} className={`chip ${n === k ? 'active' : ''}`} onClick={() => setN(k)}>
                  {k} w tygodniu
                </button>
              ))}
            </div>
          )}
        </Row>
        <Row title="Sprawdzone ciężary" sub={proven.length ? `${proven.length} ${plural(proven.length, 'ćwiczenie', 'ćwiczenia', 'ćwiczeń')} z ostatnich 4 tygodni` : 'brak ciężarów z ostatnich 4 tygodni'} on={on.loads} off={!proven.length} onToggle={() => flip('loads')} />
        <Row title="Filmy do ćwiczeń" sub={videos.length ? `${videos.length} ${plural(videos.length, 'kod do zeskanowania', 'kody do zeskanowania', 'kodów do zeskanowania')}` : 'te ćwiczenia nie mają filmów w bibliotece'} on={on.films} off={!videos.length} onToggle={() => flip('films')} />
        <Row title="Kiedy warto wrócić" sub="Twoje jedno zdanie" on={on.words} onToggle={() => flip('words')}>
          <textarea className="input" rows={3} maxLength={240} value={words} aria-label="Kiedy warto wrócić" onChange={(e) => setWords(e.target.value)} />
        </Row>
      </ul>
      <div className="f-stack">
        <button type="button" className="btn btn-primary btn-lg btn-block" disabled={busy || !any} onClick={() => void go()}>
          {busy ? 'Robię plik…' : submitLabel}
        </button>
        {onSkip && (
          <button type="button" className="btn btn-ghost btn-block" disabled={busy} onClick={onSkip}>
            Zakończ bez pliku
          </button>
        )}
      </div>
    </>
  );
}

/** Gotowy plik: pobranie i udostępnienie po osobnym dotknięciu (telefon blokuje pobieranie bez dotknięcia). */
export function PackReady({ pack, client, onClose }: { pack: Pack; client: Client; onClose: () => void }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const u = URL.createObjectURL(pack.file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [pack]);
  const share = typeof navigator.canShare === 'function' && navigator.canShare({ files: [pack.file] });
  return (
    <Sheet label="Plik gotowy" onClose={onClose}>
      <h2 className="f-disp">Plik gotowy</h2>
      <p className="muted small">
        {pack.file.name}, {fmtSize(pack.file.size)}. {pack.material ? `${client.name.split(' ')[0]} znajdzie go też w swojej aplikacji, w materiałach od trenera.` : ''}
      </p>
      <div className="f-stack">
        <a className="btn btn-primary btn-lg btn-block" href={url || undefined} download={pack.file.name}>
          <Icon name="download" size={18} /> Pobierz PDF
        </a>
        {share && (
          <button type="button" className="btn btn-secondary btn-block" onClick={() => void navigator.share({ files: [pack.file], title: pack.file.name }).catch(() => undefined)}>
            Wyślij
          </button>
        )}
        <button type="button" className="btn btn-ghost btn-block" onClick={onClose}>
          Gotowe
        </button>
      </div>
    </Sheet>
  );
}

/** Dwa kroki po rozliczeniu: „Kiedy się odezwać?”, potem „Co dać na drogę”. Zamknięcie niczego nie zmienia. */
export function EndExtras({ client, onClose, onFinish }: { client: Client; onClose: () => void; onFinish: (x: { recontact: Recontact | null; material: Material | null }) => Promise<boolean> }) {
  const [step, setStep] = useState<1 | 2>(1);
  const [rec, setRec] = useState<Recontact | null>(null);
  const [ready, setReady] = useState<Pack | null>(null);
  if (ready) return <PackReady pack={ready} client={client} onClose={onClose} />;
  return (
    <Sheet label={step === 1 ? 'Kiedy się odezwać?' : 'Co dać na drogę'} onClose={onClose}>
      {step === 1 ? (
        <RecontactForm client={client} submitLabel="Zapisz i dalej" onSave={(r) => (setRec(r), setStep(2))} onSkip={() => (setRec(null), setStep(2))} />
      ) : (
        <>
          <button type="button" className="link small" onClick={() => setStep(1)}>
            ‹ Kiedy się odezwać
          </button>
          <FarewellForm
            client={client}
            submitLabel="Zrób plik i zakończ"
            onDone={async (p) => {
              const ok = await onFinish({ recontact: rec, material: p.material });
              if (ok) setReady(p);
              return ok;
            }}
            onSkip={() => void onFinish({ recontact: rec, material: null }).then((ok) => ok && onClose())}
          />
        </>
      )}
    </Sheet>
  );
}

/** Przegląd zakończonej osoby: to samo, co przy pożegnaniu, dostępne także później. */
export function AfterEndCard({ client }: { client: Client }) {
  const { apply, latestDb } = useStore();
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState<Pack | null>(null);
  if (client.status !== 'zakończony') return null;
  return (
    <section className="card f-after" aria-label="Po zakończeniu współpracy">
      <div className="card-head">
        <h4>Po zakończeniu</h4>
      </div>
      <button type="button" className="f-rowbtn" onClick={() => setOpen(true)}>
        <span className="grow">
          <b>Na własną rękę</b>
          <span className="muted small f-block">plan na 8 tygodni i sprawdzone ciężary w pliku PDF</span>
        </span>
        <span aria-hidden="true">›</span>
      </button>
      <RecontactRow client={client} />
      {open && (
        <Sheet label="Co dać na drogę" onClose={() => setOpen(false)}>
          <FarewellForm
            client={client}
            submitLabel="Zrób plik"
            onDone={async (p) => {
              const cur = latestDb().clients.find((c) => c.id === client.id) ?? client;
              const ok = !p.material || (await apply([put('clients', { ...cur, materials: [...(cur.materials ?? []), p.material] })]));
              if (ok) {
                setOpen(false);
                setReady(p);
              }
              return ok;
            }}
          />
        </Sheet>
      )}
      {ready && <PackReady pack={ready} client={client} onClose={() => setReady(null)} />}
    </section>
  );
}
