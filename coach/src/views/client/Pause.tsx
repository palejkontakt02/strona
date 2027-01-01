/**
 * 203. Przerwa z datą powrotu: okno „Pauza”, karta trwającej pauzy na Przeglądzie i przypomnienie na Pulpicie.
 * Logika (plany, stałe terminy, wizyty): lib/pause.ts. Rozliczeń nie zmienia.
 */
import { useState } from 'react';
import { CallOrWrite } from '../../components/CallOrWrite';
import { Sheet } from '../../components/Sheet';
import { Icon } from '../../components/ui';
import { put, type Change } from '../../data/db';
import { plansOf, sessionsOf } from '../../data/ops';
import { useStore } from '../../data/store';
import type { Client, TrainerNotes } from '../../domain';
import { plural, uid } from '../../format';
import { packageStatus } from '../../lib/billing';
import { addDays, daysBetween, todayISO } from '../../lib/dates';
import { isFemale } from '../../lib/gender';
import { callDay, datedPackage, dayMonth, endPause, hasPause, movePause, onWeekday, PAUSE_REASONS, pausePreview, pauseProblem, pausesDue, slotTaken, startPause, type ClientPause, type PauseReason } from '../../lib/pause';
import { currentPlan, nextWorkout } from '../../lib/plan';
import { slotTitle } from '../../lib/standing';
import { useNav } from '../../nav';
import { trainerNotesOf } from './Health';
import '../../styles/b7-f.css';

const slotName = (s: Parameters<typeof slotTitle>[0]) => slotTitle(s).replace(/^(\S+)/, (x) => x.toLowerCase());

export function withPauseReason(tn: TrainerNotes, reason: PauseReason | null): TrainerNotes {
  const { pauseReason: _r, ...rest } = tn;
  void _r;
  return reason ? { ...rest, pauseReason: reason } : rest;
}

/** Oś: dziś stop, przerywana przerwa, tydzień przed powrotem telefon. */
function PauseLine({ from, to }: { from: string; to: string }) {
  const call = callDay({ from, to });
  const k = Math.max(0, Math.min(1, daysBetween(from, call) / Math.max(1, daysBetween(from, to))));
  const x = 70 + k * 140;
  return (
    <svg className="pz-line" viewBox="0 0 280 78" role="img" aria-label={`Plan stoi od ${dayMonth(from)} do ${dayMonth(to)}, rozmowa ${dayMonth(call)}`}>
      <path className="a" pathLength={1} d="M4 34H60" />
      <path className="ds" d="M70 34H210" />
      <path className="b" pathLength={1} d="M220 34H276" />
      <g className="e">
        <path d={`M${x} 22V46`} />
        <text className="n" x={Math.min(206, Math.max(74, x))} y="12" textAnchor="middle">
          {dayMonth(call)}, telefon
        </text>
      </g>
      <text x="62" y="64" textAnchor="middle">
        {dayMonth(from)}
      </text>
      <text x="218" y="64" textAnchor="middle">
        {dayMonth(to)}
      </text>
    </svg>
  );
}

export function PauseSheet({ client, onClose }: { client: Client; onClose: () => void }) {
  const { db, apply, latestDb } = useStore();
  const today = todayISO();
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(addDays(today, 28));
  const [reason, setReason] = useState<PauseReason | null>(null);
  const [easy, setEasy] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const easyOn = easy ?? reason !== 'zdrowie';
  const problem = pauseProblem(from, to, today);
  const plan = currentPlan(plansOf(db, client.id));
  const nx = nextWorkout(plan, sessionsOf(db, client.id));
  const week = plan && nx ? plan.weeks.indexOf(nx.week) + 1 : 0;
  const pk = packageStatus(client, sessionsOf(db, client.id));
  const dated = datedPackage(client);
  const pv = pausePreview(db, client, problem ? today : from, problem ? today : to, today);
  const go = async () => {
    if (problem || busy) return;
    setBusy(true);
    const d = latestDb();
    const cur = d.clients.find((c) => c.id === client.id) ?? client;
    const changes: Change[] = [...startPause(d, cur, { from, to, easy: easyOn }, today), put('trainer_notes', withPauseReason(trainerNotesOf(d.trainer_notes, client.id), reason))];
    const ok = await apply(changes, `Pauza do ${dayMonth(addDays(to, -1))}. Tydzień przed powrotem przypomnę na Pulpicie.`);
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Sheet label="Pauza" onClose={onClose}>
      <p className="muted small">{client.name}</p>
      <h2 className="f-disp">Pauza</h2>
      {!problem && <PauseLine key={`${from}${to}`} from={from} to={to} />}
      <div className="f-two">
        <label className="field">
          <span>Przerwa od</span>
          <input className="input" type="date" value={from} max={today} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="field">
          <span>Wracamy</span>
          <input className="input" type="date" value={to} min={addDays(today, 1)} onChange={(e) => setTo(e.target.value)} />
        </label>
      </div>
      {problem && <p className="small warn-text">{problem}</p>}
      <div className="chips" role="radiogroup" aria-label="Powód pauzy (widzisz tylko Ty)">
        {PAUSE_REASONS.map(([k, l]) => (
          <button key={k} type="button" role="radio" aria-checked={reason === k} className={`chip ${reason === k ? 'active' : ''}`} onClick={() => setReason(reason === k ? null : k)}>
            {l}
          </button>
        ))}
      </div>
      <p className="muted small">Powód widzisz tylko Ty.</p>
      <ul className="f-facts">
        <li>
          <span>Plan</span>
          <b>{week ? `stoi na ${week}. tygodniu` : 'brak planu'}</b>
        </li>
        {pk && pk.left > 0 && (
          <li>
            <span>Pakiet</span>
            <b>
              {pk.left} {plural(pk.left, 'trening czeka', 'treningi czekają', 'treningów czeka')}
            </b>
          </li>
        )}
        {pv.slots.map((s) => (
          <li key={s.id}>
            <span>Stały termin, {slotName(s)}</span>
            <b>wolny</b>
          </li>
        ))}
        {pv.cancel.length > 0 && (
          <li>
            <span>Umówione wizyty w przerwie</span>
            <b>
              {pv.cancel.length} do odwołania
            </b>
          </li>
        )}
      </ul>
      <label className="tp-check">
        <input type="checkbox" checked={easyOn} onChange={(e) => setEasy(e.target.checked)} />
        <span>Pokaż lekki ruch na czas przerwy (spacer, rozciąganie)</span>
      </label>
      <p className="muted small">
        Wpłat i kwot to nie zmienia.
        {dated ? ` Pakiet ma datę ważności ${dayMonth(dated.validTo!)}: możesz ją przesunąć przy powrocie. Zasady ustala umowa.` : ''}
      </p>
      <button type="button" className="btn btn-primary btn-lg btn-block" disabled={!!problem || busy} onClick={() => void go()}>
        Zacznij pauzę
      </button>
    </Sheet>
  );
}

/** Powrót z pauzy: dzień, stałe terminy i (osobno) ważność pakietu. */
export function ResumeSheet({ client, onClose }: { client: Client & { pause: ClientPause }; onClose: () => void }) {
  const { db, apply, latestDb } = useStore();
  const today = todayISO();
  const slots = (client.standing ?? []).filter((s) => client.pause.slots?.includes(s.id) && s.paused);
  const taken = new Map(slots.map((s) => [s.id, slotTaken(s, db.clients, client.id)] as const));
  const [pick, setPick] = useState<string[]>(() => slots.filter((s) => !taken.get(s.id)).map((s) => s.id));
  const [ext, setExt] = useState(false);
  const [busy, setBusy] = useState(false);
  const dated = datedPackage(client);
  const days = Math.max(0, daysBetween(client.pause.from, today));
  const go = async () => {
    if (busy) return;
    setBusy(true);
    const d = latestDb();
    const cur = d.clients.find((c) => c.id === client.id);
    if (!cur || !hasPause(cur)) return onClose();
    const tn = trainerNotesOf(d.trainer_notes, client.id);
    const ok = await apply([...endPause(d, cur, { back: today, slots: pick, extendValid: ext }, uid), ...(tn.pauseReason ? [put('trainer_notes', withPauseReason(tn, null))] : [])], `${client.name.split(' ')[0]}: koniec przerwy, plan rusza dalej.`);
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Sheet label="Koniec pauzy" onClose={onClose}>
      <p className="muted small">{client.name}</p>
      <h2 className="f-disp">Wracamy dziś</h2>
      <p className="small">Plan rusza od miejsca, w którym stanął. Najbliższy trening wypadnie dziś albo w najbliższych dniach.</p>
      {slots.map((s) => {
        const who = taken.get(s.id);
        return (
          <label key={s.id} className="tp-check">
            <input type="checkbox" checked={pick.includes(s.id)} onChange={(e) => setPick(e.target.checked ? [...pick, s.id] : pick.filter((x) => x !== s.id))} />
            <span>
              Przywróć stały termin, {slotName(s)}
              {who && <span className="small warn-text f-block">Ten czas ma teraz {who.name}.</span>}
            </span>
          </label>
        );
      })}
      {dated && days > 0 && (
        <label className="tp-check">
          <input type="checkbox" checked={ext} onChange={(e) => setExt(e.target.checked)} />
          <span>
            Przesuń ważność pakietu o {days} {plural(days, 'dzień', 'dni', 'dni')}, na {dayMonth(addDays(dated.validTo!, days))}
            <span className="muted small f-block">Zaznacz, jeśli tak mówi Wasza umowa. Data jest informacją, kwoty się nie zmieniają.</span>
          </span>
        </label>
      )}
      <button type="button" className="btn btn-primary btn-lg btn-block" disabled={busy} onClick={() => void go()}>
        Zakończ pauzę
      </button>
    </Sheet>
  );
}

function MoveSheet({ client, onClose }: { client: Client & { pause: ClientPause }; onClose: () => void }) {
  const { apply, latestDb } = useStore();
  const today = todayISO();
  const [to, setTo] = useState(client.pause.to > today ? client.pause.to : addDays(today, 7));
  // trwająca przerwa może być dłuższa niż 60 dni: tu sprawdzamy tylko nowy dzień powrotu
  const floor = addDays(today, -60);
  const problem = pauseProblem(client.pause.from < floor ? floor : client.pause.from, to, today);
  const go = async () => {
    const d = latestDb();
    const cur = d.clients.find((c) => c.id === client.id);
    if (!cur || !hasPause(cur)) return onClose();
    if (await apply(movePause(d, cur, to, today), `Nowy dzień powrotu: ${dayMonth(to)}.`)) onClose();
  };
  return (
    <Sheet label="Zmień dzień powrotu" onClose={onClose}>
      <h2>Kiedy wracacie?</h2>
      <label className="field">
        <span>Dzień powrotu</span>
        <input className="input" type="date" value={to} min={addDays(today, 1)} onChange={(e) => setTo(e.target.value)} />
      </label>
      {problem && <p className="small warn-text">{problem}</p>}
      <button type="button" className="btn btn-primary btn-lg btn-block" disabled={!!problem} onClick={() => void go()}>
        Zapisz nowy dzień
      </button>
    </Sheet>
  );
}

/** Przyciski trwającej pauzy (Przegląd i Pulpit). */
function PauseActions({ client, call }: { client: Client & { pause: ClientPause }; call?: boolean }) {
  const [open, setOpen] = useState<'end' | 'move' | null>(null);
  return (
    <>
      <div className="f-actions">
        {call && <CallOrWrite client={client} label="Zadzwoń" />}
        <button type="button" className={`btn ${call ? 'btn-secondary' : 'btn-primary'}`} onClick={() => setOpen('end')}>
          Zakończ pauzę
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => setOpen('move')}>
          Zmień dzień
        </button>
      </div>
      {open === 'end' && <ResumeSheet client={client} onClose={() => setOpen(null)} />}
      {open === 'move' && <MoveSheet client={client} onClose={() => setOpen(null)} />}
    </>
  );
}

/** Przegląd: trwająca pauza (z datą albo stara, bez daty). */
export function PauseCard({ client }: { client: Client }) {
  const { db } = useStore();
  const [set, setSet] = useState(false);
  if (client.status !== 'pauza') return null;
  if (!hasPause(client))
    return (
      <section className="card pz-card" aria-label="Pauza bez daty">
        <h3>Pauza nie ma daty powrotu</h3>
        <p className="muted small">Ustaw ją, a tydzień wcześniej przypomnę Ci o telefonie.</p>
        <button type="button" className="btn btn-primary" onClick={() => setSet(true)}>
          Ustaw dzień powrotu
        </button>
        {set && <PauseSheet client={client} onClose={() => setSet(false)} />}
      </section>
    );
  const reason = trainerNotesOf(db.trainer_notes, client.id).pauseReason;
  const late = client.pause.to < todayISO();
  return (
    <section className="card pz-card" aria-label="Trwająca pauza">
      <div className="card-head">
        <h4>Pauza</h4>
        {reason && <span className="muted small">{PAUSE_REASONS.find(([k]) => k === reason)?.[1].toLowerCase()}</span>}
      </div>
      <p className="muted small">{late ? 'Powrót miał być' : `Wracamy ${onWeekday(client.pause.to)}`}</p>
      <div className="pz-big">{dayMonth(client.pause.to)}</div>
      <PauseLine from={client.pause.from} to={client.pause.to} />
      <PauseActions client={client} />
    </section>
  );
}

/** Pulpit: tydzień przed powrotem i gdy dzień powrotu minął. */
export function PauseDashCards() {
  const { db } = useStore();
  const { openClient } = useNav();
  const due = pausesDue(db.clients, todayISO());
  return (
    <>
      {due.map(({ client, kind }) => (
        <section key={client.id} className="card pz-card" aria-label={`Powrót z pauzy: ${client.name}`}>
          <button type="button" className="f-name" onClick={() => openClient(client.id, 'Przegląd')}>
            {client.name}
          </button>
          <p className="muted">
            {kind === 'late' ? `miał${isFemale(client) ? 'a' : ''} wrócić ${dayMonth(client.pause.to)}` : kind === 'today' ? 'wraca dziś po przerwie' : `wraca ${onWeekday(client.pause.to)}, ${dayMonth(client.pause.to)}`}
          </p>
          <PauseActions client={client} call />
        </section>
      ))}
    </>
  );
}

/** Przycisk „Pauza” na Przeglądzie aktywnej osoby. */
export function PauseButton({ client }: { client: Client }) {
  const [open, setOpen] = useState(false);
  if (client.status !== 'aktywny') return null;
  return (
    <>
      <button type="button" className="btn btn-ghost btn-sm" title="Przerwa z datą powrotu: plan stoi, termin wolny, przypomnienie tydzień wcześniej" onClick={() => setOpen(true)}>
        <Icon name="pause" size={16} /> Pauza
      </button>
      {open && <PauseSheet client={client} onClose={() => setOpen(false)} />}
    </>
  );
}
