import { useState } from 'react';
import { useStore } from '../data/store';
import { TEST_CATALOGUE } from '../lib/tests';
import type { ModalState } from '../nav';
import { ApptModal } from './ApptModal';
import { ClientModal, DataModal, ExerciseModal, InjuryModal, MeasurementModal, PaymentModal, TestModal } from './SimpleModals';
import { PlanEditor } from './PlanEditor';
import { LocationModal, LocationsModal } from './LocationModals';
import { SessionModal } from './SessionModal';
import { ReviewModal } from './ReviewModal';
import { AssignModal } from './AssignModal';
import { AutoMessages } from '../views/AutoMessages';
import { TrainerProfileModal } from '../views/TrainerProfile';

export function ModalHost({ modal }: { modal: ModalState }) {
  const { db } = useStore();
  const testNames = [...new Set([...TEST_CATALOGUE, ...db.clients.flatMap((c) => c.tests.map((t) => t.name))])];
  return (
    <>
      <datalist id="lib-exercises">
        {db.library.map((e) => (
          <option key={e.id} value={e.name} />
        ))}
      </datalist>
      <datalist id="test-names">
        {testNames.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      {/* key: na tablecie karta wizyty jest panelem obok kalendarza — dotknięcie innej wizyty otwiera ją od nowa */}
      {modal.kind === 'appt' && <ApptModal key={modal.appt?.id ?? 'new'} m={modal} />}
      {modal.kind === 'session' && <SessionModal m={modal} />}
      {modal.kind === 'review' && <ReviewModal m={modal} />}
      {modal.kind === 'plan' && <PlanEditor m={modal} />}
      {modal.kind === 'assign' && <AssignModal m={modal} />}
      {modal.kind === 'client' && <ClientModal m={modal} />}
      {modal.kind === 'measurement' && <MeasurementModal m={modal} />}
      {modal.kind === 'test' && <TestModal m={modal} />}
      {modal.kind === 'payment' && <PaymentModal m={modal} />}
      {modal.kind === 'injury' && <InjuryModal m={modal} />}
      {modal.kind === 'exercise' && <ExerciseModal m={modal} />}
      {modal.kind === 'data' && <DataModal />}
      {modal.kind === 'locations' && <LocationsModal />}
      {modal.kind === 'autoMessages' && <AutoMessages />}
      {modal.kind === 'trainerProfile' && <TrainerProfileModal />}
      {modal.kind === 'location' && <LocationModal m={modal} />}
    </>
  );
}

/** Lista klientów do wyboru (aktywni pierwsi). */
export function ClientSelect({ value, onChange, required = true, searchable }: { value: string; onChange: (id: string) => void; required?: boolean; searchable?: boolean }) {
  const { db } = useStore();
  const [q, setQ] = useState('');
  const sorted = [...db.clients].sort((a, b) => Number(b.status === 'aktywny') - Number(a.status === 'aktywny') || a.name.localeCompare(b.name, 'pl'));
  const norm = (x: string) => x.toLocaleLowerCase('pl').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l');
  const shown = q.trim() ? sorted.filter((c) => c.id === value || norm(c.name).includes(norm(q.trim()))) : sorted;
  const select = (
    <select className="input" value={value} onChange={(e) => onChange(e.target.value)} required={required}>
      <option value="" disabled>
        Wybierz podopiecznego…
      </option>
      {shown.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
          {c.status !== 'aktywny' ? ` (${c.status})` : ''}
        </option>
      ))}
    </select>
  );
  if (!searchable || sorted.length < 8) return select;
  return (
    <span className="client-search">
      <input
        className="input"
        type="search"
        placeholder="Szukaj podopiecznego…"
        aria-label="Szukaj podopiecznego"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          // jedno trafienie — wybieramy od razu
          const hits = sorted.filter((c) => norm(c.name).includes(norm(e.target.value.trim())));
          if (e.target.value.trim() && hits.length === 1 && hits[0].id !== value) onChange(hits[0].id);
        }}
      />
      {select}
    </span>
  );
}
