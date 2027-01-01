import { useMemo, useState } from 'react';
import { Field, Modal } from '../components/ui';
import type { Client } from '../domain';
import { put } from '../data/db';
import { useStore } from '../data/store';
import { plural } from '../format';
import { AUDIENCE_LABEL, audience, broadcastClients, fillName, type Audience } from '../lib/broadcast';
import { labelCounts, sameLabel } from '../lib/labels';
import { todayISO } from '../lib/dates';
import { announce } from '../lib/groups';

const KINDS: Audience[] = ['active', 'picked', 'club', 'idle7'];
const osob = (n: number) => `${n} ${plural(n, 'osoby', 'osób', 'osób')}`;

/** Wiadomości → „Nowa wiadomość do…”: ta sama wiadomość (z {imię}) do wielu podopiecznych naraz. */
export function BroadcastModal({ onClose, label: preset = '' }: { onClose: () => void; /** Etykieta osób wybrana od razu (lista podopiecznych). */ label?: string }) {
  const { db, apply, ask, toast } = useStore();
  const today = todayISO();
  const [kind, setKind] = useState<Audience>('active');
  const [loc, setLoc] = useState(db.locations[0]?.id ?? '');
  const [ids, setIds] = useState<Set<string>>(new Set());
  const [text, setText] = useState('Cześć {imię}! ');
  // stała grupa jako odbiorca: ogłoszenie (widać, kto przeczytał; odpowiedzi wracają prywatnie) — lib/groups.ts
  const groups = useMemo(() => (db.groups ?? []).filter((g) => !g.archived && g.memberIds.length > 0).sort((a, b) => a.name.localeCompare(b.name, 'pl')), [db.groups]);
  const [groupId, setGroupId] = useState('');
  const group = groups.find((g) => g.id === groupId);
  // własna etykieta osób jako odbiorcy (lib/labels.ts): zwykła wiadomość do każdego osobno, słowa nikt nie widzi
  const labels = useMemo(() => labelCounts(db.clients.filter((c) => c.status === 'aktywny'), db.trainer_notes), [db.clients, db.trainer_notes]);
  const [label, setLabel] = useState(preset);
  const tagged = labels.find((l) => label && sameLabel(l.label, label));
  const [busy, setBusy] = useState(false);
  const active = useMemo(() => db.clients.filter((c) => c.status === 'aktywny').sort((a, b) => a.name.localeCompare(b.name, 'pl')), [db.clients]);
  const toKind: Client[] = useMemo(() => audience(db.clients, db.sessions, kind, today, { locationId: loc, ids: [...ids] }), [db.clients, db.sessions, kind, today, loc, ids]);
  const to: Client[] = group ? db.clients.filter((c) => group.memberIds.includes(c.id) && c.status !== 'zakończony').sort((a, b) => a.name.localeCompare(b.name, 'pl')) : label ? active.filter((c) => tagged?.ids.includes(c.id)) : toKind;
  const sample = to[0] ?? active[0];
  const body = text.trim();

  const send = async () => {
    if (busy) return;
    if (!body) return toast('Wpisz treść wiadomości.');
    if (!to.length) return toast('Brak odbiorców. Wybierz inną grupę.');
    if (!(await ask(`Wyślesz do ${osob(to.length)}: ${to.slice(0, 5).map((c) => c.name.split(' ')[0]).join(', ')}${to.length > 5 ? ` i ${to.length - 5} innych` : ''}. Każdy dostanie ją w swojej rozmowie (i powiadomienie na telefon, jeśli je włączył).`, { confirm: `Wyślij do ${osob(to.length)}`, danger: false }))) return;
    setBusy(true);
    const ann = group ? announce(group, db.clients, body) : null;
    const ok = ann
      ? await apply([put('groups', ann.group), ...ann.clients.map((c) => put('clients', c))], `Ogłoszenie wysłane do grupy „${group!.name}”.`)
      : await apply(broadcastClients(to, body).map((c) => put('clients', c)), `Wysłano do ${osob(to.length)}.`);
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Modal title="Nowa wiadomość do…" onClose={onClose} onSubmit={() => void send()} submitLabel={busy ? 'Wysyłam…' : to.length ? `Wyślij do ${osob(to.length)}` : 'Wyślij'}>
      <div className="bc-kinds chips" role="radiogroup" aria-label="Odbiorcy">
        {KINDS.map((k) => (
          <button key={k} type="button" role="radio" aria-checked={!group && !label && kind === k} className={`chip${!group && !label && kind === k ? ' active' : ''}`} onClick={() => (setKind(k), setGroupId(''), setLabel(''))}>
            {AUDIENCE_LABEL[k]}
          </button>
        ))}
        {groups.length > 0 && (
          <button type="button" role="radio" aria-checked={!!group} className={`chip${group ? ' active' : ''}`} onClick={() => (setGroupId(groupId || groups[0].id), setLabel(''))}>
            Stała grupa
          </button>
        )}
        {labels.map((l) => (
          <button key={l.label} type="button" role="radio" aria-checked={tagged === l} className={`chip${tagged === l ? ' active' : ''}`} onClick={() => (setLabel(l.label), setGroupId(''))}>
            {l.label}
          </button>
        ))}
      </div>
      {group && (
        <Field label="Grupa" wide hint="Ogłoszenie do grupy: w karcie grupy (Podopieczni → Grupy → Ogłoszenia) zobaczysz, kto przeczytał. Odpowiedzi wracają tylko do Ciebie.">
          <select className="input" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} ({g.memberIds.length} os.)
              </option>
            ))}
          </select>
        </Field>
      )}
      {!group && !label && kind === 'club' && (
        <Field label="Miejsce treningów (domyślne u podopiecznego)" wide>
          <select className="input" value={loc} onChange={(e) => setLoc(e.target.value)}>
            {db.locations.length === 0 && <option value="">Brak miejsc (dodaj w Ustawieniach)</option>}
            {db.locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      {!group && !label && kind === 'picked' && (
        <ul className="bc-pick rows" aria-label="Wybierz odbiorców">
          {active.map((c) => (
            <li key={c.id} className="row">
              <label className="tp-check grow">
                <input
                  type="checkbox"
                  checked={ids.has(c.id)}
                  onChange={(e) =>
                    setIds((s) => {
                      const x = new Set(s);
                      if (e.target.checked) x.add(c.id);
                      else x.delete(c.id);
                      return x;
                    })
                  }
                />
                <span className="ellipsis">{c.name}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <p className="small bc-count" aria-live="polite">
        {to.length ? (
          <>
            <b>{osob(to.length)}</b>
            <span className="muted">
              {' · '}
              {to.slice(0, 6).map((c) => c.name.split(' ')[0]).join(', ')}
              {to.length > 6 ? '…' : ''}
            </span>
          </>
        ) : (
          <span className="muted">Brak odbiorców w tej grupie (tylko aktywni podopieczni).</span>
        )}
      </p>
      <Field label="Treść" wide hint="{imię} zamieni się na imię każdego podopiecznego.">
        <textarea className="input" rows={4} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} aria-label="Treść wiadomości do wielu" />
      </Field>
      {body && sample && (
        <div className="bc-preview">
          <span className="eyebrow">Podgląd: {sample.name.split(' ')[0]}</span>
          <p className="pre">{fillName(body, sample)}</p>
        </div>
      )}
    </Modal>
  );
}
