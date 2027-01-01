/**
 * 120. Wyszukiwarka, która rozumie polecenia: „wpłata Marta 200”, „wizyta Kacper jutro 18”, „notatka Paweł plecy ok”,
 * „waga Ola 64,5”, „plan Kacper”. Karta „Gotowa akcja” pokazuje, co aplikacja zrozumiała, i zapisuje po potwierdzeniu.
 * Rozpoznawanie: lib/searchCommands.ts.
 */
import { useEffect, useRef, useState } from 'react';
import type { Appointment, Client, Payment } from '../domain';
import { put, del, type Change } from '../data/db';
import { clientById } from '../data/ops';
import { useStore } from '../data/store';
import { getTrainerProfileCache } from '../data/trainerProfile';
import { pln, uid } from '../format';
import { addDays, todayISO } from '../lib/dates';
import { COMMAND_EXAMPLES, dueMatch, slotClash, type Command } from '../lib/searchCommands';
import { useNav } from '../nav';
import { Icon } from './ui';
import '../styles/r10-plany.css';

const TITLE: Record<Command['kind'], string> = { payment: 'Zapisz wpłatę', appt: 'Umów wizytę', note: 'Zapisz notatkę', weight: 'Zapisz wagę', plan: 'Otwórz plan' };
const kgText = (v: number) => `${String(v).replace('.', ',')} kg`;
const longDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' });
const dayText = (d: string, today: string) => (d === today ? 'dziś' : d === addDays(today, 1) ? `jutro, ${longDay(d)}` : longDay(d));
const payLabel = (p: Payment) => (p.type === 'pakiet' ? 'pakiet' : p.type === 'abonament' ? 'abonament' : p.type === 'pojedyncza' ? 'sesja' : p.desc || 'pozycja');

export function CommandExamples({ onPick }: { onPick: (q: string) => void }) {
  return (
    <div className="r10-cmd-ex">
      <p className="eyebrow">Możesz też wpisać polecenie</p>
      <div className="r10-chips">
        {COMMAND_EXAMPLES.map((x) => (
          <button key={x} type="button" className="chip" onClick={() => onPick(x)}>
            {x}
          </button>
        ))}
      </div>
    </div>
  );
}

export function CommandCard({ cmd, onDone, onClose }: { cmd: Command; /** Zapisane: wyczyść pole szukania. */ onDone: () => void; onClose: () => void }) {
  const { db, latestDb, apply, toast } = useStore();
  const { openModal, openClient } = useNav();
  // drugie kliknięcie w trakcie zapisu nie tworzy drugiej wpłaty ani wizyty
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  const today = todayISO();
  const ids = cmd.clients.map((c) => c.id).join(',');
  const [who, setWho] = useState(cmd.clients.length === 1 ? cmd.clients[0].id : '');
  useEffect(() => setWho(cmd.clients.length === 1 ? cmd.clients[0].id : ''), [ids]); // eslint-disable-line react-hooks/exhaustive-deps
  const client: Client | undefined = clientById(db, who);
  const many = cmd.clients.length > 1;
  const due = cmd.kind === 'payment' && client && cmd.amount != null ? dueMatch(client, cmd.amount) : undefined;
  const duration = getTrainerProfileCache()?.defaultDuration ?? 60;
  const clash = cmd.kind === 'appt' && cmd.date && cmd.time ? slotClash(db.appointments, cmd.date, cmd.time, duration) : undefined;
  const ready = !cmd.missing.length && !!client;

  const rows: [string, string][] = [];
  if (cmd.kind === 'payment') {
    rows.push(['Kwota', cmd.amount != null ? pln(cmd.amount) : 'brak']);
    rows.push(['Kiedy', cmd.date ? dayText(cmd.date, today) : 'brak']);
    if (client && cmd.amount != null) rows.push(['Na co', due ? `zamyka nieopłaconą pozycję: ${payLabel(due)}, ${pln(due.amount)}` : 'nowa wpłata, bez przypisania do pakietu']);
  }
  if (cmd.kind === 'appt') {
    rows.push(['Kiedy', cmd.date ? dayText(cmd.date, today) : 'brak']);
    rows.push(['Godzina', cmd.time ?? 'brak']);
    rows.push(['Czas', `${duration} min`]);
  }
  if (cmd.kind === 'note') rows.push(['Treść', cmd.text || 'brak']);
  if (cmd.kind === 'weight') {
    rows.push(['Waga', cmd.weight != null ? kgText(cmd.weight) : 'brak']);
    rows.push(['Kiedy', 'dziś']);
  }

  const save = async (changes: Change[], undo: () => Change[], message: string) => {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    const ok = await apply(changes);
    busy.current = false;
    setSaving(false);
    if (!ok) return;
    toast(message, {
      label: 'Cofnij',
      run: () => {
        const back = undo();
        if (back.length) void apply(back, 'Cofnięto.');
      },
    });
    onDone();
  };
  // cofnięcie działa na aktualnych danych: usuwa tylko ten jeden wpis, a nie przywraca całej karty sprzed zapisu
  const undoClient = (id: string, fn: (c: Client) => Client) => () => {
    const cur = latestDb().clients.find((c) => c.id === id);
    return cur ? [put('clients', fn(cur))] : [];
  };
  const run = async () => {
    if (!ready || !client) return;
    if (cmd.kind === 'plan') {
      onClose();
      return openClient(client.id, 'Plan');
    }
    if (cmd.kind === 'payment') {
      const date = cmd.date ?? today;
      const pid = due?.id ?? uid();
      const payments = due ? client.payments.map((p) => (p.id === due.id ? { ...p, status: 'paid' as const, paidDate: date } : p)) : [...client.payments, { id: pid, type: 'inna' as const, amount: cmd.amount!, date, status: 'paid' as const, paidDate: date, desc: 'Wpłata' }];
      return save([put('clients', { ...client, payments })], undoClient(client.id, (c) => ({ ...c, payments: due ? c.payments.map((p) => (p.id === pid ? due : p)) : c.payments.filter((p) => p.id !== pid) })), `Zapisano wpłatę ${pln(cmd.amount!)}: ${client.name}.`);
    }
    if (cmd.kind === 'appt') {
      const a: Appointment = { id: uid(), clientId: client.id, date: cmd.date!, time: cmd.time!, duration, status: 'planned', ...(client.locationId ? { locationId: client.locationId } : {}) };
      return save([put('appointments', a)], () => [del('appointments', a.id)], `Umówiono: ${client.name}, ${longDay(a.date)}, ${a.time}.`);
    }
    if (cmd.kind === 'note') {
      const tn = db.trainer_notes.find((n) => n.id === client.id) ?? { id: client.id, clientId: client.id };
      const nid = uid();
      const undo = () => latestDb().trainer_notes.filter((n) => n.id === client.id).map((n) => put('trainer_notes', { ...n, visits: (n.visits ?? []).filter((v) => v.id !== nid) }));
      return save([put('trainer_notes', { ...tn, visits: [...(tn.visits ?? []), { id: nid, date: today, text: cmd.text!.slice(0, 2000) }] })], undo, `Notatka zapisana: ${client.name}.`);
    }
    const mid = uid();
    return save([put('clients', { ...client, measurements: [...client.measurements, { id: mid, date: today, weight: cmd.weight! }] })], undoClient(client.id, (c) => ({ ...c, measurements: c.measurements.filter((x) => x.id !== mid) })), `Zapisano wagę ${kgText(cmd.weight!)}: ${client.name}.`);
  };
  /** Pełny formularz z tym, co już wiadomo. */
  const fix = () => {
    onClose();
    window.setTimeout(() => {
      if (cmd.kind === 'payment') openModal({ kind: 'payment', clientId: client?.id, type: due?.type ?? 'inna', ...(due ? { payment: due } : {}) });
      else if (cmd.kind === 'appt') openModal({ kind: 'appt', clientId: client?.id, date: cmd.date, time: cmd.time });
      else if (cmd.kind === 'weight' && client) openModal({ kind: 'measurement', clientId: client.id });
      else if (client) openClient(client.id, cmd.kind === 'plan' ? 'Plan' : 'Przegląd');
    }, 0);
  };

  return (
    <section className="r10-cmd" aria-label="Gotowa akcja">
      <div className="r10-cmd-head">
        <span className="eyebrow">Gotowa akcja</span>
        <strong>{TITLE[cmd.kind]}</strong>
      </div>
      {many && (
        <div className="r10-cmd-who" role="radiogroup" aria-label="O którą osobę chodzi">
          <span className="muted small">Pasuje kilka osób. O którą chodzi?</span>
          {cmd.clients.map((c) => (
            <label key={c.id} className={`r10-way-main ${who === c.id ? 'on' : ''}`}>
              <input type="radio" name="r10-cmd-who" checked={who === c.id} onChange={() => setWho(c.id)} />
              <span>
                <b>{c.name}</b>
                <span className="muted small">{[c.status !== 'aktywny' ? c.status : '', c.goal].filter(Boolean).join(' · ') || 'aktywny'}</span>
              </span>
            </label>
          ))}
        </div>
      )}
      <dl className="r10-cmd-rows">
        <div>
          <dt>Kto</dt>
          <dd>{client ? client.name : many ? 'wybierz powyżej' : 'brak'}</dd>
        </div>
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd className={v === 'brak' ? 'r10-miss' : ''}>{v}</dd>
          </div>
        ))}
      </dl>
      {cmd.missing.length > 0 && <p className="warn-box">Dopisz jeszcze: {cmd.missing.join('; ')}.</p>}
      {clash && (
        <p className="warn-box">
          <Icon name="alert" size={14} /> O tej porze jest już wizyta: {clientById(db, clash.clientId)?.name ?? 'inna osoba'}, {clash.time}. Możesz zapisać mimo to.
        </p>
      )}
      <div className="pt-actions">
        {cmd.kind !== 'plan' && cmd.kind !== 'note' && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={fix}>
            Popraw w formularzu
          </button>
        )}
        <button type="button" className="btn btn-primary btn-sm" disabled={!ready || saving} onClick={() => void run()}>
          {TITLE[cmd.kind]}
        </button>
      </div>
    </section>
  );
}
