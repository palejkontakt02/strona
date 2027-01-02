/**
 * 238. Przenoszenie wizyty palcem na osi godzin (widok Dzień i Tydzień): przytrzymana wizyta się unosi, wolne
 * miejsca się odsłaniają, a pasek na dole mówi, co się stanie po puszczeniu. Mysz: wystarczy przeciągnąć.
 * Klawiatura: Alt i strzałki na wizycie, Enter zapisuje, Escape zostawia. Godzinę zmienia się też w oknie wizyty.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../components/ui';
import { clientById, groupOf } from '../../data/ops';
import { useStore } from '../../data/store';
import { useTrainerProfile } from '../../data/trainerProfile';
import type { Appointment, ISODate } from '../../domain';
import { fmtWeekday } from '../../format';
import { canMove } from '../../lib/calendarMove';
import { addDays, todayISO, toMinutes } from '../../lib/dates';
import { clockOf, dropAt, durOf, freeStarts, SNAP, snapTo, type DragDay, type DropInfo } from '../../lib/dragVisit';
import { hhmm } from '../../lib/freeSlots';
import { blockAppts } from '../../lib/timeBlocks';
import '../../styles/przenies-wizyte.css';

const HOLD_MS = 320;

interface Drag {
  a: Appointment;
  date: ISODate;
  start: number;
  /** Puszczona na zajętym (albo przesuwana klawiaturą): czeka na decyzję w pasku. */
  parked: boolean;
}

export interface VisitDrag {
  drag: Drag | null;
  info: DropInfo | null;
  dayOf: (date: ISODate) => DragDay;
  /** Zdarzenia kafelka wizyty; puste, gdy wizyty nie można przenieść. */
  tile: (a: Appointment) => React.HTMLAttributes<HTMLElement>;
  drop: (start?: number) => void;
  cancel: () => void;
  /** Ponowne złapanie wizyty zostawionej na zajętym miejscu. */
  grab: (e: React.PointerEvent) => void;
}

interface Axis {
  date: ISODate;
  from: number;
  to: number;
  px: number;
  box: DOMRect;
}
const axes = (): Axis[] =>
  [...document.querySelectorAll<HTMLElement>('.day-axis[data-date]')].map((el) => ({ date: el.dataset.date!, from: Number(el.dataset.from), to: Number(el.dataset.to), px: Number(el.dataset.px), box: el.getBoundingClientRect() }));

const nowMin = () => new Date().getHours() * 60 + new Date().getMinutes();

export function useVisitDrag({ can, onDrop }: { can: (a: Appointment) => boolean; onDrop: (a: Appointment, date: ISODate, time: string) => void }): VisitDrag {
  const { db, ask, toast } = useStore();
  const { profile } = useTrainerProfile();
  const [drag, setDragState] = useState<Drag | null>(null);
  const cur = useRef<Drag | null>(null);
  const setDrag = useCallback((d: Drag | null) => {
    cur.current = d;
    setDragState(d);
  }, []);
  const live = useRef(false); // palec trzyma uniesioną wizytę
  const skipClick = useRef(false);
  const stop = useRef<(() => void) | null>(null);

  const dayOf = (date: ISODate): DragDay => ({
    date,
    today: todayISO(),
    nowMin: nowMin(),
    appts: [...db.appointments, ...blockAppts(profile.blocks, date, date)],
    workHours: profile.workHours,
    vacation: profile.vacation,
    travel: profile.travel,
  });
  const info = drag ? dropAt(drag.a, dayOf(drag.date), drag.start) : null;

  const cancel = useCallback(() => {
    stop.current?.();
    setDrag(null);
  }, [setDrag]);

  const commit = (d: Drag, start: number) => {
    setDrag(null);
    onDrop(d.a, d.date, hhmm(start));
  };
  const drop = async (start?: number) => {
    const d = cur.current;
    if (!d) return;
    if (start != null) return commit(d, start);
    const i = dropAt(d.a, dayOf(d.date), d.start);
    if (i.state === 'ok') return commit(d, d.start);
    const names = i.hits.map((id) => db.appointments.find((x) => x.id === id)).map((x) => (x ? `${clientById(db, x.clientId)?.name ?? '—'} ${x.time}` : 'Twój czas')).join(', ');
    const q = i.state === 'busy' ? `Kolizja: ${names}. Przesunąć mimo to?` : i.state === 'travel' ? `Nie zdążysz dojechać: ${names}. Przesunąć mimo to?` : 'To poza Twoimi godzinami pracy. Przesunąć mimo to?';
    if (await ask(q, { confirm: 'Przesuń mimo to', danger: false })) commit(d, d.start);
  };
  const release = useRef<() => void>(() => undefined);
  release.current = () => {
    const d = cur.current;
    if (!d) return;
    const s = dropAt(d.a, dayOf(d.date), d.start).state;
    if (s === 'same') return setDrag(null);
    if (s === 'past') {
      setDrag(null);
      return toast('Ta godzina już minęła.');
    }
    if (s === 'ok') return commit(d, d.start);
    setDrag({ ...d, parked: true });
  };

  /** Od uniesienia do puszczenia: położenie palca zamienia się na dzień i kwadrans. */
  const follow = (a: Appointment, e: { clientX: number; clientY: number }, top: number) => {
    const grabY = e.clientY - top;
    const at = { x: e.clientX, y: e.clientY };
    live.current = true;
    skipClick.current = true;
    document.documentElement.classList.add('is-moving-visit');
    const place = () => {
      const list = axes();
      if (!list.length) return;
      const ax = list.find((x) => at.x >= x.box.left && at.x <= x.box.right) ?? list.find((x) => x.date === cur.current?.date) ?? list[0];
      const start = snapTo(ax.from + (at.y - grabY - ax.box.top) / ax.px, ax, durOf(a));
      const d = cur.current;
      if (d && !d.parked && d.date === ax.date && d.start === start) return;
      setDrag({ a, date: ax.date, start, parked: false });
    };
    const move = (ev: PointerEvent) => {
      at.x = ev.clientX;
      at.y = ev.clientY;
      place();
    };
    // przy krawędzi ekranu strona jedzie razem z wizytą
    let raf = 0;
    const edge = () => {
      const dy = at.y < 110 ? at.y - 110 : at.y > innerHeight - 190 ? at.y - (innerHeight - 190) : 0;
      if (dy) {
        window.scrollBy(0, Math.max(-9, Math.min(9, dy / 7)));
        place();
      }
      raf = requestAnimationFrame(edge);
    };
    const done = () => {
      live.current = false;
      cancelAnimationFrame(raf);
      document.documentElement.classList.remove('is-moving-visit');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      stop.current = null;
      window.setTimeout(() => (skipClick.current = false), 60);
    };
    const up = () => {
      done();
      release.current();
    };
    stop.current = done;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    raf = requestAnimationFrame(edge);
    place();
  };

  // uniesiona wizyta nie przewija strony; nasłuch musi istnieć przed dotknięciem (Safari)
  useEffect(() => {
    const hold = (e: Event) => live.current && e.cancelable && e.preventDefault();
    document.addEventListener('touchmove', hold, { passive: false });
    document.addEventListener('contextmenu', hold);
    return () => {
      document.removeEventListener('touchmove', hold);
      document.removeEventListener('contextmenu', hold);
      stop.current?.();
    };
  }, []);
  const on = !!drag;
  useEffect(() => {
    if (!on) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      cancel();
    };
    const away = (e: PointerEvent) => cur.current?.parked && !(e.target as Element).closest?.('.mvv-bar, .mvv-card, [role="dialog"], [role="alertdialog"], .modal-backdrop, .sheet-backdrop') && cancel();
    window.addEventListener('keydown', esc);
    window.addEventListener('pointerdown', away);
    return () => {
      window.removeEventListener('keydown', esc);
      window.removeEventListener('pointerdown', away);
    };
  }, [on, cancel]);

  const tile = (a: Appointment): React.HTMLAttributes<HTMLElement> => {
    if (!canMove(a) || !can(a)) return {};
    return {
      onPointerDown: (e) => {
        if (e.button !== 0 || live.current) return;
        const el = e.currentTarget;
        const touch = e.pointerType !== 'mouse';
        const from = { clientX: e.clientX, clientY: e.clientY };
        let timer = 0;
        const off = () => {
          window.clearTimeout(timer);
          window.removeEventListener('pointermove', watch);
          window.removeEventListener('pointerup', off);
          window.removeEventListener('pointercancel', off);
        };
        const lift = () => {
          off();
          navigator.vibrate?.(10);
          follow(a, from, el.getBoundingClientRect().top);
        };
        // palec: krótkie przytrzymanie bez ruchu (ruch = przewijanie strony); mysz: od razu po ruszeniu
        const watch = (ev: PointerEvent) => {
          const far = Math.hypot(ev.clientX - from.clientX, ev.clientY - from.clientY);
          if (touch) far > 8 && off();
          else if (far > 5) lift();
        };
        window.addEventListener('pointermove', watch);
        window.addEventListener('pointerup', off);
        window.addEventListener('pointercancel', off);
        if (touch) timer = window.setTimeout(lift, HOLD_MS);
      },
      onClickCapture: (e) => {
        if (!skipClick.current) return;
        skipClick.current = false;
        e.preventDefault();
        e.stopPropagation();
      },
      onKeyDown: (e) => {
        const d = cur.current?.a.id === a.id ? cur.current : null;
        if (e.key === 'Enter' && d) {
          e.preventDefault();
          const i = dropAt(a, dayOf(d.date), d.start);
          if (i.state === 'same') return cancel();
          if (i.state === 'ok') return commit(d, d.start);
          if (i.suggest != null) return commit(d, i.suggest);
          return;
        }
        const step = e.altKey ? { ArrowUp: [0, -SNAP], ArrowDown: [0, SNAP], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key] : undefined;
        if (!step) return;
        e.preventDefault();
        const date = addDays(d?.date ?? a.date, step[0]);
        const ax = axes().find((x) => x.date === date);
        if (!ax) return;
        setDrag({ a, date, start: snapTo((d?.start ?? toMinutes(a.time)) + step[1], ax, durOf(a)), parked: true });
      },
      'aria-keyshortcuts': 'Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight',
    };
  };

  const grab = (e: React.PointerEvent) => {
    const d = cur.current;
    if (!d || e.button !== 0) return;
    follow(d.a, e, e.currentTarget.getBoundingClientRect().top);
  };
  return { drag, info, dayOf, tile, drop: (s) => void drop(s), cancel, grab };
}

const nameOf = (db: ReturnType<typeof useStore>['db'], a: Appointment) =>
  groupOf(db.appointments, a).length > 1
    ? groupOf(db.appointments, a).filter((x) => x.status !== 'cancel').map((x) => clientById(db, x.clientId)?.name.split(' ')[0] ?? '—').join(' + ')
    : (clientById(db, a.clientId)?.name ?? '—');

/** Warstwa na osi jednego dnia: puste miejsce po wizycie, wolne miejsca i uniesiona wizyta. */
export function DragLayer({ vd, date, range, px }: { vd: VisitDrag; date: ISODate; range: { from: number; to: number }; px: number }) {
  const { db } = useStore();
  const { drag, info } = vd;
  if (!drag || !info) return null;
  const { a } = drag;
  const y = (m: number) => (m - range.from) * px;
  const h = Math.max(durOf(a) * px - 2, 30);
  const here = drag.date === date;
  const bad = info.state === 'busy' || info.state === 'travel';
  return (
    <div className="mvv" aria-hidden="true">
      {a.date === date && <i className="mvv-hole" style={{ top: y(toMinutes(a.time)) + 1, height: h }} />}
      {freeStarts(a, vd.dayOf(date)).map((m, i) => (
        <span key={m} className="mvv-free" style={{ top: y(m) + 1, height: h, ['--d' as string]: i }}>
          <i />
          {clockOf(m)}
        </span>
      ))}
      {here && (
        <div className={`mvv-card ${bad ? 'is-bad' : ''} ${drag.parked ? 'is-parked' : ''}`} style={{ height: Math.max(h, 40), transform: `translate3d(0, ${y(drag.start)}px, 0)` }} onPointerDown={vd.grab}>
          <b>{clockOf(drag.start)}</b>
          <span>{nameOf(db, a)}</span>
          {info.state !== 'ok' && info.state !== 'same' && <Icon name="alert" size={18} />}
        </div>
      )}
    </div>
  );
}

/** Pasek na dole: co się stanie po puszczeniu, a na zajętym miejscu najbliższa wolna godzina. */
export function DragBar({ vd }: { vd: VisitDrag }) {
  const { drag, info } = vd;
  if (!drag || !info) return null;
  const { a } = drag;
  const other = drag.date !== a.date;
  const d = (date: ISODate) => (other ? `${fmtWeekday(date)} ` : '');
  const text = {
    same: 'Przesuń na wolne miejsce',
    ok: drag.parked ? 'Wolne, Enter zapisuje' : 'Puść, żeby zapisać',
    busy: `Zajęte do ${clockOf(info.until ?? 0)}`,
    travel: 'Za mało czasu na dojazd',
    off: 'Poza godzinami pracy',
    past: 'Ta godzina już minęła',
  }[info.state];
  const asks = drag.parked && ['busy', 'travel', 'off'].includes(info.state);
  return createPortal(
    <div className={`mvv-bar ${drag.parked ? 'is-parked' : ''}`} role="status">
      <span className="mvv-text">{text}</span>
      {(info.state === 'ok' || info.state === 'same') && (
        <b className="mvv-when">
          {d(a.date)}
          {clockOf(toMinutes(a.time))}
          {info.state === 'ok' && (
            <>
              <Icon name="chevR" size={14} />
              {d(drag.date)}
              {clockOf(drag.start)}
            </>
          )}
        </b>
      )}
      {asks && (
        <button type="button" className="btn btn-ghost" onClick={() => vd.drop()}>
          Mimo to
        </button>
      )}
      {info.suggest != null && info.state !== 'past' && (
        <button type="button" className="btn btn-primary" tabIndex={drag.parked ? 0 : -1} onClick={() => vd.drop(info.suggest)}>
          Ustaw {clockOf(info.suggest)}
        </button>
      )}
      {drag.parked && (
        <button type="button" className="icon-btn" aria-label="Zostaw wizytę na miejscu" onClick={vd.cancel}>
          <Icon name="x" size={16} />
        </button>
      )}
    </div>,
    document.body,
  );
}
