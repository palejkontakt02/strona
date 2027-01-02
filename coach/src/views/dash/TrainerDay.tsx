import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Sheet } from '../../components/Sheet';
import { SwipeRow, type SwipeAction } from '../../components/SwipeRow';
import { Avatar, Empty, Icon, IconBtn } from '../../components/ui';
import { LocationTag } from '../../components/location';
import { useCan } from '../../data/access';
import { put } from '../../data/db';
import { apptStart, clientById, plansOf, sessionsOf } from '../../data/ops';
import { useStore } from '../../data/store';
import { useTrainerProfile } from '../../data/trainerProfile';
import { plural } from '../../format';
import { clock, dayLine, gapPeople, spanText, visitTiming, type DayLine, type LineVisit } from '../../lib/dayLine';
import { visitBrief } from '../../lib/dayPlan';
import { todayISO } from '../../lib/dates';
import { freeSlots, hhmm, type Span } from '../../lib/freeSlots';
import { blockIdOf } from '../../lib/timeBlocks';
import { useNav } from '../../nav';
import { ApptStatusTag } from '../CalendarView';
import { BlockModal, useBlockAppts } from '../calendar/CalendarExtras';
import { DayNoteHero } from '../calendar/DayNote';
import { useStandingSync } from '../calendar/standingSync';
import { CloseDayCard } from './CloseDay';
import { PromisedCard } from './PromisedCard';
import '../../styles/os-dnia.css';

const nowMinutes = () => {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
};

/** Minuta dnia, odświeżana razem z zegarem i po powrocie do aplikacji. */
function useNowMin(): number {
  const [m, setM] = useState(nowMinutes);
  useEffect(() => {
    const tick = () => setM(nowMinutes());
    const t = window.setInterval(tick, 20_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  return m;
}

/** Kreska i kropka jadą od rana do teraz tylko przy pierwszym wejściu po otwarciu aplikacji. */
let played = false;

/**
 * 230. Dzień trenera jako jedna oś: notatka dnia, wizyty i wolne okna w stałej skali, koniec dnia, obiecane
 * i „Zamknij dzień”. `children`: jutro i tydzień pod osią.
 */
export function TrainerDay({ children }: { children?: ReactNode }) {
  useStandingSync();
  const { db } = useStore();
  const { profile } = useTrainerProfile();
  const today = todayISO();
  const now = useNowMin();
  const blocks = useBlockAppts(today, today);
  const [gap, setGap] = useState<Span | null>(null);
  const [block, setBlock] = useState<{ id?: string; span?: Span } | null>(null);
  const [intro] = useState(() => !played);
  useEffect(() => {
    played = true;
  }, []);
  const appts = useMemo(() => db.appointments.filter((a) => a.date === today && a.status !== 'cancel' && a.time), [db.appointments, today]);
  const free = freeSlots([...db.appointments, ...blocks], today, profile.workHours, { min: 30, notBefore: now, off: profile.vacation });
  const line = dayLine([...appts, ...blocks], free, now);
  const wide = line ? line.widest : free[0];
  const day = new Date(`${today}T12:00:00`).toLocaleDateString('pl-PL', { weekday: 'long' });
  const editBlock = block?.id ? (profile.blocks ?? []).find((b) => b.id === block.id) : undefined;
  return (
    <section className="card span-2 ax-card" aria-label="Dziś w kalendarzu">
      <header className="ax-head">
        <h3>{day}</h3>
        <p>
          {appts.length} {plural(appts.length, 'wizyta', 'wizyty', 'wizyt')}
          {wide && (
            <b>
              wolne od {clock(wide.from)} do {clock(wide.to)}
            </b>
          )}
        </p>
      </header>
      <DayNoteHero date={today} />
      {line ? (
        <Axis line={line} now={now} intro={intro} onGap={setGap} onBlock={(id) => setBlock({ id })} />
      ) : (
        <div className="ax-empty">
          <Empty>Brak wizyt na dziś.</Empty>
          {wide && (
            <button type="button" className="btn btn-secondary" onClick={() => setGap(wide)}>
              <Icon name="plus" size={16} /> Wypełnij wolny czas
            </button>
          )}
        </div>
      )}
      <PromisedCard />
      <CloseDayCard nowMin={now} />
      {children}
      {gap && (
        <GapSheet
          span={gap}
          onClose={() => setGap(null)}
          onBlock={() => {
            setBlock({ span: gap });
            setGap(null);
          }}
        />
      )}
      {block && (!block.id || editBlock) && <BlockModal date={today} edit={editBlock} span={block.span && { from: hhmm(block.span.from), to: hhmm(block.span.to) }} onClose={() => setBlock(null)} />}
    </section>
  );
}

function Axis({ line, now, intro, onGap, onBlock }: { line: DayLine; now: number; intro: boolean; onGap: (s: Span) => void; onBlock: (id: string) => void }) {
  const y = (min: number) => ((min - line.from) / 60) * line.hour;
  const at = Math.min(line.to, Math.max(line.from, now));
  const inside = now >= line.from && now < line.to;
  // podpis godziny wizyty znika, gdy nachodzi na zegar
  const near = (min: number) => inside && Math.abs(y(min) - y(now)) < 22;
  const nearest = line.visits.find((v) => !v.block && !v.appt.kind && v.appt.status === 'planned' && v.to > now)?.appt.id;
  const places = new Set(line.visits.filter((v) => !v.block).map((v) => v.appt.locationId ?? '')).size;
  const stop = (s: Span | undefined, text: string) =>
    s ? (
      <button type="button" className="ax-more" onClick={() => onGap(s)}>
        {text} <Icon name="plus" size={18} />
      </button>
    ) : null;
  return (
    <div className={`ax ${intro ? 'is-intro' : ''}`}>
      {now < line.from && (
        <div className="ax-edge">
          <span className="ax-time ax-now-t">{clock(now)}</span>
          <i className="ax-now-dot" aria-hidden="true" />
          {stop(line.before, `${spanText(line.from - Math.max(now, line.before?.from ?? now))} wolne`) ?? <span className="muted">pierwsza za {spanText(line.from - now)}</span>}
        </div>
      )}
      <ol className="ax-line" style={{ height: y(line.to) }}>
        {line.visits.map((v) => (
          <li key={`r${v.appt.id}`} className="ax-rail" aria-hidden="true" style={{ top: y(v.from), height: y(v.to) - y(v.from) }} />
        ))}
        {line.gaps.map((g) => {
          const box = { top: y(g.from), height: y(g.to) - y(g.from) };
          const text = `${spanText(g.to - g.from)} ${g.free ? 'wolne' : 'przerwy'}`;
          return (
            <li key={`g${g.from}`} className={`ax-gap ${g.past ? 'is-past' : ''}`} style={box}>
              {g.free ? (
                <button type="button" onClick={() => onGap(g.free!)} aria-label={`${text}, od ${clock(g.free.from)} do ${clock(g.free.to)}: wypełnij`}>
                  <span>{text}</span> <Icon name="plus" size={20} />
                </button>
              ) : (
                <span>{text}</span>
              )}
            </li>
          );
        })}
        {line.visits.map((v) => (
          <Visit key={v.appt.id} v={v} now={now} nearest={v.appt.id === nearest} places={places} hideTime={near(v.from)} top={y(v.from)} height={y(v.to) - y(v.from)} onBlock={onBlock} />
        ))}
        {now > line.from && <li className="ax-done" aria-hidden="true" style={{ height: y(at) }} />}
        {inside && (
          <li className="ax-now" style={{ transform: `translateY(${y(now)}px)`, ['--y' as string]: `${y(now)}px` }} aria-label={`Teraz ${clock(now)}`}>
            <span className="ax-time ax-now-t">{clock(now)}</span>
            <i className="ax-now-dot" aria-hidden="true" />
          </li>
        )}
      </ol>
      <div className="ax-edge ax-end">
        <span className="ax-time">{clock(line.to)}</span>
        {stop(line.after, `koniec, potem wolne do ${line.after ? clock(line.after.to) : ''}`) ?? <span className="muted">koniec</span>}
      </div>
      {now >= line.to && (
        <div className="ax-edge">
          <span className="ax-time ax-now-t">{clock(now)}</span>
          <i className="ax-now-dot" aria-hidden="true" />
          <span className="muted">po wizytach</span>
        </div>
      )}
    </div>
  );
}

function Visit({ v, now, nearest, places, hideTime, top, height, onBlock }: { v: LineVisit; now: number; nearest: boolean; /** Ile różnych miejsc dziś: przy jednym nazwa miejsca nic nie mówi. */ places: number; hideTime: boolean; top: number; height: number; onBlock: (id: string) => void }) {
  const { db, apply, toast, latestDb } = useStore();
  const { openModal, startLive } = useNav();
  const can = useCan();
  const a = v.appt;
  const today = todayISO();
  const c = clientById(db, a.clientId);
  const brief = useMemo(() => (v.block ? {} : visitBrief(a, c, sessionsOf(db, a.clientId), plansOf(db, a.clientId), db.locations, today)), [v.block, a, c, db, today]);
  const time = <span className="ax-time">{hideTime || v.lane > 0 ? '' : clock(v.from)}</span>;
  const col = { left: `calc(82px + (100% - 82px) * ${v.lane / v.of})`, width: `calc((100% - 82px) / ${v.of})` };
  const state = v.to <= now || a.status !== 'planned' ? 'is-past' : v.from <= now ? 'is-on' : '';
  const tight = height < 40 ? 'is-tight' : '';
  const box = { top, height, ...col };
  if (v.block)
    return (
      <>
        <li className={`ax-tl ${state}`} style={{ top }} aria-hidden="true">
          {time}
        </li>
        <li className={`ax-v ax-block ${state} ${tight}`} style={box}>
          <button type="button" className="ax-main" disabled={can.staff} onClick={() => onBlock(blockIdOf(a.id))} aria-label={`${a.kind}, ${clock(v.from)} do ${clock(v.to)}: blokada czasu`}>
            <b>
              <Icon name="lock" size={14} /> {a.kind}
            </b>
            <span>do {clock(v.to)}</span>
          </button>
        </li>
      </>
    );
  const saved = a.sessionId ? db.sessions.find((x) => x.id === a.sessionId) : undefined;
  const late = (a.status === 'planned' && !nearest && v.to <= now) || (a.status === 'done' && !a.sessionId);
  const timing = a.status === 'planned' ? visitTiming(v.from, v.to, now) : '';
  const name = c?.name ?? 'Podopieczny';
  const others = v.with.map((x) => clientById(db, x.clientId)?.name.split(' ')[0] ?? '').filter(Boolean);
  // trwająca wizyta: przede wszystkim ile zostało; reszta: plan (uwaga o bólu albo płatności przed nim)
  const on = v.from <= now && !!timing;
  const warn = brief.note?.tone === 'warn' && v.to > now ? <em className="is-warn">{brief.note.text}</em> : null;
  const line = on ? timing : [timing, brief.plan, v.to > now && brief.note?.tone === 'neutral' ? brief.note.text : ''].filter(Boolean).join(', ');
  const row = (
    <div className="ax-row" data-status={a.status}>
      <button type="button" className="ax-main" onClick={() => openModal({ kind: 'appt', appt: a })} aria-label={`${a.time} ${name}${others.length ? ` i ${others.join(', ')}` : ''}: szczegóły wizyty`}>
        <b>
          <span className="ellipsis">{name}</span>
          {others.length > 0 && <span className="muted">+ {others.join(', ')}</span>}
          {a.kind && <span className="visit-kind-tag">{a.kind}</span>}
          {places > 1 && <LocationTag id={a.locationId} short />}
        </b>
        <span>
          {!on && warn}
          {line && <span className="ellipsis">{line}</span>}
          {on && warn}
        </span>
      </button>
      {a.status === 'noshow' && <ApptStatusTag status={a.status} />}
      {nearest && (
        <button type="button" className="ax-go" onClick={() => startLive(a.clientId, a.id, undefined, apptStart(a))} aria-label="Prowadź trening" title="Prowadź trening na żywo, seria po serii">
          <Icon name="play" size={18} />
        </button>
      )}
      {(nearest || late) && !a.kind && <IconBtn icon="edit" label="Wpisz wykonany trening" onClick={() => openModal({ kind: 'session', appt: a, clientId: a.clientId, date: a.date })} />}
      {saved && <IconBtn icon="eye" label="Pokaż zapisany trening" onClick={() => openModal({ kind: 'session', session: saved })} />}
    </div>
  );
  const cancel = () => {
    const cur = latestDb().appointments.find((x) => x.id === a.id) ?? a;
    void apply([put('appointments', { ...cur, status: 'cancel' })]).then((ok) => {
      if (ok) toast(`Odwołano wizytę ${a.time}: ${name}.`, { label: 'Cofnij', run: () => void apply([put('appointments', { ...(latestDb().appointments.find((x) => x.id === a.id) ?? cur), status: cur.status })], 'Przywrócono wizytę.') });
    });
  };
  const actions: SwipeAction[] = [
    { label: 'Przenieś', run: () => openModal({ kind: 'appt', appt: a }) },
    { label: 'Odwołaj', tone: 'danger', run: cancel },
  ];
  const cls = `ax-v ${state} ${tight} ${v.of > 1 ? 'is-lane' : ''}`;
  return (
    <>
      <li className={`ax-tl ${state}`} style={{ top }} aria-hidden="true">
        {time}
      </li>
      {a.status === 'planned' ? (
        <SwipeRow className={cls} style={box} label={`Akcje wizyty: ${name}`} actions={actions}>
          {row}
        </SwipeRow>
      ) : (
        <li className={cls} style={box}>
          {row}
        </li>
      )}
    </>
  );
}

/** Dotknięta przerwa: kto by się w niej zmieścił, blokada czasu i nowa wizyta. */
function GapSheet({ span, onClose, onBlock }: { span: Span; onClose: () => void; onBlock: () => void }) {
  const { db } = useStore();
  const { openModal } = useNav();
  const can = useCan();
  const today = todayISO();
  const [all, setAll] = useState(false);
  const people = useMemo(() => gapPeople(db, today), [db, today]);
  const title = `Wolne od ${clock(span.from)} do ${clock(span.to)}`;
  const book = (clientId?: string) => {
    onClose();
    openModal({ kind: 'appt', date: today, time: hhmm(span.from), ...(clientId ? { clientId } : {}) });
  };
  const shown = all ? people : people.slice(0, 4);
  return (
    <Sheet label={title} onClose={onClose}>
      <div className="ax-sheet">
        <div className="between sheet-top">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" aria-label="Zamknij" onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        {people.length ? (
          <ul>
            {shown.map(({ client, why }) => (
              <li key={client.id}>
                <Avatar name={client.name} size={40} />
                <span>
                  <b>{client.name}</b>
                  <small>{why}</small>
                </span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => book(client.id)} aria-label={`Zapisz na ${clock(span.from)}: ${client.name}`}>
                  Zapisz
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Każda aktywna osoba ma już umówioną wizytę.</p>
        )}
        {people.length > 4 && (
          <button type="button" className="btn btn-ghost btn-sm" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? 'Pokaż mniej' : `Jeszcze ${people.length - 4}`}
          </button>
        )}
        <div className="ax-two">
          {!can.staff && (
            <button type="button" className="btn btn-secondary btn-lg" onClick={onBlock}>
              <Icon name="lock" size={18} /> Zablokuj
            </button>
          )}
          <button type="button" className="btn btn-primary btn-lg" onClick={() => book()}>
            <Icon name="plus" size={18} /> Wizyta
          </button>
        </div>
      </div>
    </Sheet>
  );
}
