import { useState } from 'react';
import { Sheet } from '../components/Sheet';
import { Field, Icon, Modal } from '../components/ui';
import { del, put } from '../data/db';
import { useStore } from '../data/store';
import type { CoachReply, GroupClass } from '../domain';
import { plural, uid } from '../format';
import { addDays, todayISO } from '../lib/dates';
import { DEFAULT_CAPACITY, GROUP_LEVELS, roster } from '../lib/groups';
import { oneOffClass, oneOffProblem, type OneOffForm } from '../lib/oneOffClass';
import { classWhen } from './groupBits';

/** Zajęcia jednorazowe bez stałej grupy (36): nowe albo edycja, z usunięciem. */
export function OneOffModal({ cls, onClose, onSaved }: { cls?: GroupClass; onClose: () => void; onSaved: (id: string | null) => void }) {
  const { db, apply, ask, toast } = useStore();
  const today = todayISO();
  const [f, setF] = useState<OneOffForm>(() => ({
    name: cls?.name ?? '',
    date: cls?.date ?? addDays(today, 1),
    time: cls?.time ?? '18:00',
    duration: cls?.duration ?? 60,
    locationId: cls?.locationId ?? (cls ? '' : db.locations[0]?.id ?? ''),
    level: cls?.level ?? '',
    capacity: cls?.capacity ?? DEFAULT_CAPACITY,
    open: cls ? !!cls.open : true,
    ids: cls ? roster(cls).in : [],
    note: cls?.note ?? '',
  }));
  const [cap, setCap] = useState(String(f.capacity));
  const set = (p: Partial<OneOffForm>) => setF((x) => ({ ...x, ...p }));
  const pick = db.clients.filter((c) => c.status !== 'zakończony' || f.ids.includes(c.id)).sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  const capacity = Math.round(Number(cap)) || 0;

  const save = async () => {
    const form = { ...f, capacity };
    const bad = oneOffProblem(form);
    if (bad) return toast(bad);
    if (form.date < today && form.date !== cls?.date && !(await ask('Ta data już minęła. Zapisać zajęcia z datą wsteczną?', { confirm: 'Zapisz', danger: false }))) return;
    const next = oneOffClass(form, cls?.id ?? uid(), cls);
    if (await apply([put('group_classes', next)], cls ? 'Zajęcia zapisane.' : 'Zajęcia dodane.')) onSaved(next.id);
  };
  const remove = async () => {
    if (!cls) return;
    const n = roster(cls).in.length;
    if (!(await ask(`Usunąć zajęcia „${cls.name}” (${classWhen(cls)}) razem z listą i obecnością? Tego nie da się cofnąć.${n && cls.date >= today ? ' Zapisane osoby nie dostaną wiadomości. Jeśli zajęcia się nie odbędą, lepiej je odwołaj.' : ''}`, { confirm: 'Usuń zajęcia' }))) return;
    if (await apply([del('group_classes', cls.id)], 'Zajęcia usunięte.')) onSaved(null);
  };

  return (
    <Modal
      title={cls ? 'Edytuj zajęcia' : 'Nowe zajęcia jednorazowe'}
      onClose={onClose}
      onSubmit={save}
      extraActions={
        cls && (
          <button type="button" className="btn btn-ghost btn-sm grp-danger" onClick={() => void remove()}>
            Usuń
          </button>
        )
      }
    >
      {!cls && <p className="small muted">Jeden termin bez stałej grupy, np. zajęcia pokazowe albo świąteczny trening.</p>}
      <Field label="Nazwa zajęć" wide>
        <input className="input" value={f.name} maxLength={60} onChange={(e) => set({ name: e.target.value })} placeholder="np. Trening noworoczny" autoFocus={!cls} />
      </Field>
      <Field label="Data">
        <input className="input" type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} required />
      </Field>
      <Field label="Godzina">
        <input className="input" type="time" value={f.time} onChange={(e) => set({ time: e.target.value })} required />
      </Field>
      <Field label="Czas trwania">
        <select className="input" value={f.duration} onChange={(e) => set({ duration: Number(e.target.value) })}>
          {[...new Set([30, 45, 60, 75, 90, 120, f.duration])].sort((a, b) => a - b).map((m) => (
            <option key={m} value={m}>
              {m} min
            </option>
          ))}
        </select>
      </Field>
      <Field label="Miejsce">
        <select className="input" value={f.locationId} onChange={(e) => set({ locationId: e.target.value })}>
          <option value="">nie wybrano</option>
          {db.locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Poziom">
        <select className="input" value={f.level} onChange={(e) => set({ level: e.target.value })}>
          <option value="">nie ustawiono</option>
          {[...new Set([...GROUP_LEVELS, ...(f.level ? [f.level] : [])])].map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Limit miejsc">
        <input className="input" type="number" inputMode="numeric" min={1} max={200} value={cap} onChange={(e) => setCap(e.target.value)} />
      </Field>
      <label className="tp-check grp-open">
        <input type="checkbox" checked={f.open} onChange={(e) => set({ open: e.target.checked })} />
        <span>
          Zapisy otwarte
          <span className="small muted"> · zajęcia widzą w grafiku wszyscy podopieczni i mogą się zapisać. Bez tego widzą je tylko osoby dopisane przez Ciebie</span>
        </span>
      </label>
      <Field label="Dopisek dla zapisanych (opcjonalnie)" wide>
        <input className="input" value={f.note} maxLength={300} onChange={(e) => set({ note: e.target.value })} placeholder="np. Weź matę i wodę" />
      </Field>
      <div className="grp-pick">
        <span className="eyebrow">
          Od razu na liście · {f.ids.length} z {capacity || '?'}
        </span>
        <ul className="bc-pick rows" aria-label="Osoby na liście">
          {pick.map((c) => (
            <li key={c.id} className="row">
              <label className="tp-check grow">
                <input type="checkbox" checked={f.ids.includes(c.id)} onChange={(e) => set({ ids: e.target.checked ? [...f.ids, c.id] : f.ids.filter((x) => x !== c.id) })} />
                <span className="ellipsis">{c.name}</span>
              </label>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}

/** Jedna wiadomość do osób z listy zajęć (i rezerwy), każdej w jej własnej rozmowie. */
export function ClassMessageSheet({ cls, onClose }: { cls: GroupClass; onClose: () => void }) {
  const { db, apply } = useStore();
  const r = roster(cls);
  const people = db.clients.filter((c) => r.in.includes(c.id) || r.wait.includes(c.id));
  const [text, setText] = useState(cls.cancelled ? `Zajęcia „${cls.name}” (${classWhen(cls)}) są odwołane. Przepraszam za zmianę.` : `Zajęcia „${cls.name}”, ${classWhen(cls)}: `);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    const body = text.trim().slice(0, 2000);
    if (!body || busy) return;
    setBusy(true);
    const at = new Date().toISOString();
    const ok = await apply(people.map((c) => put('clients', { ...c, replies: [...(c.replies ?? []), { id: uid(), at, text: body } as CoachReply].slice(-200) })), `Wysłano do ${people.length} ${plural(people.length, 'osoby', 'osób', 'osób')}.`);
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Sheet label="Wiadomość do zapisanych" onClose={onClose}>
      <div className="between sheet-top">
        <h2>Napisz do zapisanych</h2>
        <button className="icon-btn" aria-label="Zamknij" onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      <p className="small muted">Dostaną: {people.map((c) => c.name.split(' ')[0]).join(', ')}. Każda osoba w swojej rozmowie z Tobą.</p>
      <textarea className="input" rows={4} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} aria-label="Treść wiadomości" />
      <button type="button" className="btn btn-primary btn-lg btn-block" disabled={busy || !text.trim()} onClick={() => void send()}>
        Wyślij
      </button>
    </Sheet>
  );
}
