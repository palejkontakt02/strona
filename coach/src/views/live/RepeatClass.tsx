import { useMemo, useRef, useState } from 'react';
import { Sheet } from '../../components/Sheet';
import { Icon, IconBtn } from '../../components/ui';
import { put } from '../../data/db';
import { useStore } from '../../data/store';
import type { Group, GroupClass } from '../../domain';
import { fmtDay, plural, uid } from '../../format';
import { addDays, todayISO } from '../../lib/dates';
import { attendedCount, formatOf, minutesAfter, repeatedClass, restText, suggestDate, VARIANTS, withVariant, type ClassFormat, type Variant } from '../../lib/repeatClass';
import { hm, occurrences } from '../../lib/groups';
import '../../styles/budowa7-a.css';

const long = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(`${iso}T12:00:00`).toLocaleDateString('pl-PL', o);

/** Rundy × stacje w kropkach; `from`: od której rundy kropki są nowe (obrysowane). */
function Dots({ f, from }: { f: ClassFormat; from?: number }) {
  const rounds = Math.min(f.rounds, 10);
  return (
    <div className="a7-dots" role="img" aria-label={`${f.rounds} ${plural(f.rounds, 'runda', 'rundy', 'rund')}, ${f.stations.length} ${plural(f.stations.length, 'stacja', 'stacje', 'stacji')}`}>
      {Array.from({ length: rounds }, (_, r) => (
        <div key={r} className={from != null && r >= from ? 'new' : ''}>
          <b>{r + 1}</b>
          {f.stations.slice(0, 12).map((e) => (
            <span key={e.id} className={f.mode === 'list' && r >= e.sets ? 'off' : ''}>
              <i />
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * „Powtórz te zajęcia” (161) na zakończonych zajęciach: jak wyglądały (rundy i stacje), dopisek i przycisk,
 * który otwiera wybór daty i jednej zmiany. Nowy termin to osobne zajęcia z pustą listą osób (lib/repeatClass.ts).
 */
export function RepeatClassCard({ cls, group, onOpenClass }: { cls: GroupClass; group?: Group; onOpenClass: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const f = useMemo(() => formatOf(cls, group), [cls, group]);
  const people = attendedCount(cls);
  return (
    <div className="card a7-rep">
      {f && (
        <>
          <p className="small muted">
            {[`${long(cls.date, { day: 'numeric', month: 'long' })}, ${hm(cls.time)}`, people > 0 && `${people} ${plural(people, 'osoba', 'osoby', 'osób')}`, `${cls.duration ?? 60} min`].filter(Boolean).join(' · ')}
          </p>
          <Dots f={f} />
          <ul className="a7-stn">
            {f.stations.map((e) => (
              <li key={e.id}>{e.name}</li>
            ))}
          </ul>
        </>
      )}
      {cls.note && (
        <blockquote className="a7-quote">
          „{cls.note}”<span>Twoja notatka</span>
        </blockquote>
      )}
      <button type="button" className="btn btn-primary btn-lg btn-block" onClick={() => setOpen(true)}>
        <Icon name="repeat" size={18} /> Powtórz te zajęcia
      </button>
      {open && <RepeatSheet cls={cls} group={group} f={f} onClose={() => setOpen(false)} onDone={(id) => (setOpen(false), onOpenClass(id))} />}
    </div>
  );
}

function RepeatSheet({ cls, group, f, onClose, onDone }: { cls: GroupClass; group?: Group; f?: ClassFormat; onClose: () => void; onDone: (id: string) => void }) {
  const { db, apply, toast } = useStore();
  const today = todayISO();
  const [date, setDate] = useState(() => suggestDate(cls, today));
  const [time, setTime] = useState(hm(cls.time));
  const [v, setV] = useState<Variant>('same');
  const [signups, setSignups] = useState(true);
  const [when, setWhen] = useState(false);
  const busy = useRef(false);
  const next = f && withVariant(f, v);
  const base = cls.duration ?? 60;
  const min = f && next ? minutesAfter(base, f, next) : base;
  const okDate = /^\d{4}-\d{2}-\d{2}$/.test(date);
  // co już stoi w kalendarzu o tej porze (sama podpowiedź, nie blokuje)
  const clash = useMemo(() => {
    if (!okDate || !/^\d{2}:\d{2}$/.test(time)) return '';
    const at = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    const a = at(time);
    const over = (t: string, d = 60) => at(hm(t)) < a + min && a < at(hm(t)) + d;
    const appt = db.appointments.find((x) => x.date === date && x.status === 'planned' && x.time && over(x.time, x.duration));
    if (appt) return `O tej porze masz wizytę: ${db.clients.find((c) => c.id === appt.clientId)?.name ?? 'podopieczny'}, ${hm(appt.time)}.`;
    const other = occurrences((db.groups ?? []).filter((g) => !g.archived), db.group_classes ?? [], date, addDays(date, 1)).find((o) => o.cls.date === date && !o.cls.cancelled && over(o.cls.time, o.cls.duration));
    return other ? `O tej porze są już zajęcia: ${other.cls.name}, ${hm(other.cls.time)}.` : '';
  }, [db.appointments, db.groups, db.group_classes, db.clients, date, time, min, okDate]);
  const add = async () => {
    if (!okDate) return toast('Wybierz datę zajęć.');
    if (!/^\d{2}:\d{2}$/.test(time)) return toast('Wpisz godzinę zajęć.');
    if (date < today) return toast('Ta data już minęła. Wybierz dzisiejszą albo późniejszą.');
    if (busy.current) return;
    busy.current = true;
    try {
      const id = `zaj-${uid()}`;
      if (await apply([put('group_classes', repeatedClass(cls, group, { id, date, time, duration: min, open: signups, format: next }))], `Dodano do kalendarza: ${fmtDay(date)}, ${time}.`)) onDone(id);
    } finally {
      busy.current = false;
    }
  };
  const row = (label: string, was: string | number, now: string | number) => (
    <div>
      <dt>{label}</dt>
      <dd>
        {was !== now && <s>{was}</s>}
        {was !== now ? <b>{now}</b> : now}
      </dd>
    </div>
  );
  return (
    <Sheet label="Powtórz zajęcia" onClose={onClose}>
      <div className="a7-rep">
        <div className="a7-bar">
          <span>Powtórz zajęcia</span>
          <IconBtn icon="x" label="Zamknij" onClick={onClose} />
        </div>
        <div>
          <div className="between">
            <h2 className="a7-disp">{okDate ? long(date, { day: 'numeric', month: 'long' }) : 'Wybierz datę'}</h2>
            <IconBtn icon="calendar" label="Zmień datę i godzinę" onClick={() => setWhen(!when)} />
          </div>
          <p className="muted small">
            {okDate ? `${long(date, { weekday: 'long' })}, ` : ''}
            {time}
          </p>
        </div>
        {when && (
          <div className="a7-when">
            <label className="field">
              <span>Data</span>
              <input className="input" type="date" value={date} min={today} onChange={(e) => setDate(e.target.value)} />
            </label>
            <label className="field">
              <span>Godzina</span>
              <input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </label>
          </div>
        )}
        {clash && <p className="small warn-text">{clash}</p>}
        {f && next ? (
          <>
            <div className="a7-opts" role="radiogroup" aria-label="Co zmienić">
              {VARIANTS.map(([k, t]) => (
                <button key={k} type="button" role="radio" aria-checked={v === k} className={v === k ? 'on' : ''} onClick={() => setV(k)}>
                  {t}
                </button>
              ))}
            </div>
            <Dots f={next} from={next.rounds > f.rounds ? f.rounds : undefined} />
          </>
        ) : (
          <p className="muted small">Te zajęcia nie mają zapisanego układu rund, więc skopiują się nazwa, miejsce, limit i bloki.</p>
        )}
        <dl className="a7-diff">
          {f && next && row('Rundy', f.rounds, next.rounds)}
          {f && next && row('Przerwa', restText(f.rest), restText(next.rest))}
          {row('Razem', `${base} min`, `${min} min`)}
          <div>
            <dt>Lista osób</dt>
            <dd>{signups ? 'pusta, do zapisów' : 'pusta, dopiszesz sam'}</dd>
          </div>
        </dl>
        <label className="row-inline small">
          <input type="checkbox" checked={signups} onChange={(e) => setSignups(e.target.checked)} /> Zapisy otwarte dla wszystkich podopiecznych
        </label>
        <button type="button" className="btn btn-primary btn-lg btn-block" onClick={() => void add()}>
          Dodaj do kalendarza
        </button>
      </div>
    </Sheet>
  );
}
