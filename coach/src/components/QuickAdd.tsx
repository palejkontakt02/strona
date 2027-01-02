/**
 * 109. Przycisk „+”: pięć najczęstszych akcji (wizyta, wpłata, notatka, pomiar, nowy podopieczny). W karcie
 * podopiecznego każda akcja jest od razu dla niego.
 * 108. Szybkie akcje po przytrzymaniu podopiecznego na liście (na komputerze: prawy przycisk myszy).
 */
import { useRef, useState } from 'react';
import type { Client } from '../domain';
import { put } from '../data/db';
import { clientById, plansOf } from '../data/ops';
import { useStore } from '../data/store';
import { uid } from '../format';
import { todayISO } from '../lib/dates';
import { useNav } from '../nav';
import { openInbox } from '../views/Inbox';
import { Sheet } from './Sheet';
import { Icon } from './ui';
import '../styles/r10-plany.css';

type Stage = 'menu' | 'note' | 'pickMeasure';

function Row({ icon, text, hint, onClick }: { icon: string; text: string; hint?: string; onClick: () => void }) {
  return (
    <button type="button" className="btn btn-ghost pl-sheet-btn" onClick={onClick}>
      <Icon name={icon} size={18} />
      <span className="menu-item-text">
        {text}
        {hint && <span className="menu-item-hint">{hint}</span>}
      </span>
    </button>
  );
}

const sorted = (list: Client[]) => [...list].sort((a, b) => Number(a.status !== 'aktywny') - Number(b.status !== 'aktywny') || a.name.localeCompare(b.name, 'pl'));

/** Arkusz „Dodaj”: `clientId` = otwarta karta podopiecznego (akcje od razu dla niego). */
export function QuickAddSheet({ clientId, onClose, canPay = true, canAddClient = true, note = false }: { /** Od razu pole notatki (bez menu). */ note?: boolean; clientId?: string; onClose: () => void; canPay?: boolean; canAddClient?: boolean }) {
  const { db, latestDb, apply, toast } = useStore();
  const { openModal } = useNav();
  const ctx = clientById(db, clientId);
  const first = ctx?.name.split(' ')[0];
  const [stage, setStage] = useState<Stage>(note ? 'note' : 'menu');
  const [who, setWho] = useState(clientId ?? '');
  const [text, setText] = useState('');
  const busy = useRef(false);
  const go = (fn: () => void) => {
    onClose();
    window.setTimeout(fn, 0);
  };
  const saveNote = async () => {
    if (busy.current) return; // drugie kliknięcie w trakcie zapisu
    const c = clientById(db, who);
    if (!c) return toast('Wybierz, kogo dotyczy notatka.');
    if (!text.trim()) return toast('Wpisz treść notatki.');
    const tn = db.trainer_notes.find((n) => n.id === c.id) ?? { id: c.id, clientId: c.id };
    const note = { id: uid(), date: todayISO(), text: text.trim().slice(0, 2000) };
    busy.current = true;
    const ok = await apply([put('trainer_notes', { ...tn, visits: [...(tn.visits ?? []), note] })]);
    busy.current = false;
    if (!ok) return;
    toast(`Notatka zapisana: ${c.name}. Znajdziesz ją w karcie, w notatkach z wizyt.`, {
      label: 'Cofnij',
      // tylko ta notatka: reszta notatek mogła się w międzyczasie zmienić
      run: () => {
        const cur = latestDb().trainer_notes.find((n) => n.id === c.id);
        if (cur) void apply([put('trainer_notes', { ...cur, visits: (cur.visits ?? []).filter((v) => v.id !== note.id) })], 'Notatka usunięta.');
      },
    });
    onClose();
  };
  const people = sorted(db.clients.filter((c) => c.status !== 'zakończony' || c.id === clientId));
  return (
    <Sheet label="Dodaj" onClose={onClose}>
      {stage === 'menu' && (
        <>
          <strong className="pl-sheet-title">{ctx ? `Dodaj: ${ctx.name}` : 'Dodaj'}</strong>
          <div className="pl-sheet-list">
            <Row icon="calendar" text="Wizyta" hint={first ? `termin dla: ${first}` : 'termin w kalendarzu'} onClick={() => go(() => openModal({ kind: 'appt', clientId: ctx?.id }))} />
            {canPay && <Row icon="money" text="Wpłata" hint={first ? `zapisz, co wpłacił(a) ${first}` : 'sesja, pakiet albo inna pozycja'} onClick={() => go(() => openModal({ kind: 'payment', clientId: ctx?.id, type: 'pojedyncza' }))} />}
            <Row icon="edit" text="Notatka" hint="prywatna, widzisz ją tylko Ty" onClick={() => setStage('note')} />
            <Row icon="clipboard" text="Pomiar" hint="waga i obwody" onClick={() => (ctx ? go(() => openModal({ kind: 'measurement', clientId: ctx.id })) : setStage('pickMeasure'))} />
            {canAddClient && <Row icon="user" text="Nowy podopieczny" hint="imię i nazwisko wystarczą na start" onClick={() => go(() => openModal({ kind: 'client' }))} />}
          </div>
        </>
      )}
      {stage === 'note' && (
        <div className="r10-quick">
          <strong className="pl-sheet-title">Notatka</strong>
          <label className="field">
            <span>Kogo dotyczy</span>
            <select className="input" value={who} onChange={(e) => setWho(e.target.value)} aria-label="Kogo dotyczy notatka">
              <option value="">Wybierz osobę</option>
              {people.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Treść</span>
            <textarea className="input" rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder="np. plecy ok po masażu, bark bez bólu" aria-label="Treść notatki" autoFocus />
          </label>
          <div className="pt-actions">
            <button type="button" className="btn btn-ghost" onClick={() => (note ? onClose() : setStage('menu'))}>
              {note ? 'Anuluj' : 'Wróć'}
            </button>
            <button type="button" className="btn btn-primary" onClick={() => void saveNote()}>
              Zapisz notatkę
            </button>
          </div>
        </div>
      )}
      {stage === 'pickMeasure' && (
        <div className="r10-quick">
          <strong className="pl-sheet-title">Pomiar: dla kogo?</strong>
          <div className="pl-sheet-list r10-people">
            {people.map((c) => (
              <Row key={c.id} icon="user" text={c.name} onClick={() => go(() => openModal({ kind: 'measurement', clientId: c.id }))} />
            ))}
            {!people.length && <p className="muted small">Nie masz jeszcze podopiecznych.</p>}
          </div>
          <div className="pt-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setStage('menu')}>
              Wróć
            </button>
          </div>
        </div>
      )}
    </Sheet>
  );
}

/** Arkusz szybkich akcji dla jednej osoby z listy. */
export function ClientActionsSheet({ client, onClose, canPay = true }: { client: Client; onClose: () => void; canPay?: boolean }) {
  const { db } = useStore();
  const { go, openModal, openClient, startLive } = useNav();
  const [note, setNote] = useState(false);
  const plan = plansOf(db, client.id).find((p) => p.active && !p.extra && !p.parallel);
  const run = (fn: () => void) => {
    onClose();
    window.setTimeout(fn, 0);
  };
  if (note) return <QuickAddSheet clientId={client.id} note onClose={onClose} />;
  return (
    <Sheet label={`Szybkie akcje: ${client.name}`} onClose={onClose}>
      <strong className="pl-sheet-title">{client.name}</strong>
      <div className="pl-sheet-list">
        <Row icon="chat" text="Wiadomość" onClick={() => run(() => openInbox(go, { clientId: client.id }))} />
        <Row icon="edit" text="Notatka" hint="prywatna, widzisz ją tylko Ty" onClick={() => setNote(true)} />
        <Row icon="calendar" text="Umów wizytę" onClick={() => run(() => openModal({ kind: 'appt', clientId: client.id }))} />
        {canPay && <Row icon="money" text="Zapisz wpłatę" onClick={() => run(() => openModal({ kind: 'payment', clientId: client.id, type: 'pojedyncza' }))} />}
        <Row icon="clipboard" text="Otwórz plan" hint={plan ? plan.name : 'brak aktywnego planu'} onClick={() => run(() => openClient(client.id, 'Plan'))} />
        <Row icon="play" text="Zacznij trening teraz" hint="prowadzisz na swoim telefonie" onClick={() => run(() => startLive(client.id))} />
      </div>
    </Sheet>
  );
}

/**
 * Przytrzymanie (pół sekundy) albo prawy przycisk myszy. `props(id)` idą na element listy, `skipClick()` mówi, że właśnie
 * było przytrzymanie i zwykłe kliknięcie trzeba pominąć.
 */
export function useLongPress(onLong: (id: string) => void, ms = 500) {
  const timer = useRef<number | null>(null);
  const fired = useRef(false);
  const at = useRef<{ x: number; y: number } | null>(null);
  const clear = () => {
    if (timer.current != null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  return {
    skipClick: () => {
      const f = fired.current;
      fired.current = false;
      return f;
    },
    props: (id: string) => ({
      onPointerDown: (e: React.PointerEvent) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        fired.current = false;
        at.current = { x: e.clientX, y: e.clientY };
        clear();
        timer.current = window.setTimeout(() => {
          fired.current = true;
          timer.current = null;
          onLong(id);
        }, ms);
      },
      onPointerMove: (e: React.PointerEvent) => {
        // przewijanie listy palcem nie jest przytrzymaniem
        if (at.current && Math.hypot(e.clientX - at.current.x, e.clientY - at.current.y) > 10) clear();
      },
      onPointerUp: clear,
      onPointerLeave: clear,
      onPointerCancel: clear,
      onContextMenu: (e: React.MouseEvent) => {
        e.preventDefault();
        clear();
        if (!fired.current) onLong(id);
        // po menu z prawego przycisku nie ma kliknięcia do pominięcia
        if ((e.nativeEvent as PointerEvent).pointerType !== 'touch') fired.current = false;
      },
    }),
  };
}
