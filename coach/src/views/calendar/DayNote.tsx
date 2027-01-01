import { useRef, useState } from 'react';
import { Icon } from '../../components/ui';
import { useStore } from '../../data/store';
import { saveDayNote, useTrainerProfile } from '../../data/trainerProfile';
import type { Appointment, ISODate } from '../../domain';
import { fmtShort, plural } from '../../format';
import { clientById } from '../../data/ops';
import { DAY_NOTE_MAX } from '../../lib/dayNotes';
import '../../styles/dzien-trenera.css';

const FAIL = 'Notatka się nie zapisała. Sprawdź połączenie i spróbuj jeszcze raz.';

/** Jedna linijka nad dniem w kalendarzu: dotknij i pisz. Widzi ją tylko trener. */
export function DayNoteLine({ date }: { date: ISODate }) {
  const { toast } = useStore();
  const { profile, loaded } = useTrainerProfile();
  const note = profile.dayNotes?.[date];
  const [text, setText] = useState<string | null>(null);
  const busy = useRef(false);
  const save = async () => {
    if (text === null || busy.current) return;
    if (text.trim() === (note?.text ?? '')) return setText(null);
    busy.current = true;
    const ok = await saveDayNote(date, { text });
    busy.current = false;
    if (ok) setText(null);
    else toast(FAIL);
  };
  if (!loaded) return null;
  if (text !== null)
    return (
      <div className="dn dn-edit">
        <textarea
          className="input"
          rows={2}
          autoFocus
          maxLength={DAY_NOTE_MAX}
          value={text}
          aria-label={`Notatka na ${fmtShort(date)}`}
          placeholder="np. Odebrać klucze do 7:00"
          onChange={(e) => setText(e.target.value)}
          onBlur={() => void save()}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              setText(null);
            } else if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void save();
            }
          }}
        />
      </div>
    );
  return (
    <button type="button" className={`dn ${note ? 'is-set' : ''} ${note?.done ? 'is-done' : ''}`} onClick={() => setText(note?.text ?? '')} aria-label={note ? `Notatka na ${fmtShort(date)}: ${note.text}${note.done ? ' (zrobione)' : ''}. Zmień` : `Dodaj notatkę na ${fmtShort(date)}`}>
      {note ? (
        note.text
      ) : (
        <>
          <Icon name="plus" size={12} /> notatka
        </>
      )}
    </button>
  );
}

const NUM = ['', 'jedna', 'dwie', 'trzy', 'cztery', 'pięć', 'sześć', 'siedem', 'osiem', 'dziewięć', 'dziesięć'];

/** Notatka na dziś na samej górze Pulpitu, z ptaszkiem. Pod spodem: co jest potem. */
export function DayNoteHero({ date, appts, nowMin }: { date: ISODate; appts: Appointment[]; nowMin: number }) {
  const { db, toast } = useStore();
  const { profile } = useTrainerProfile();
  const note = profile.dayNotes?.[date];
  const [going, setGoing] = useState(false);
  if (!note || (note.done && !going)) return null;
  const left = appts.filter((a) => a.status === 'planned' && Number(a.time.slice(0, 2)) * 60 + Number(a.time.slice(3, 5)) + (a.duration || 60) > nowMin);
  const check = async () => {
    if (going) return;
    setGoing(true);
    const ok = await saveDayNote(date, { done: true });
    if (!ok) {
      setGoing(false);
      return toast(FAIL);
    }
    toast('Zrobione.', { label: 'Cofnij', run: () => void saveDayNote(date, { done: false }).then((u) => !u && toast(FAIL)) });
    // krótka chwila na ptaszek, potem notatka schodzi z góry (zostaje w kalendarzu)
    window.setTimeout(() => setGoing(false), 700);
  };
  return (
    <section className={`card dn-hero ${going ? 'is-done' : ''}`} aria-label="Notatka na dziś">
      <label className="dn-hero-main">
        <input type="checkbox" checked={going} onChange={() => void check()} />
        <span className="dn-box" aria-hidden>
          <Icon name="check" size={20} />
        </span>
        <span className="dn-hero-text">{note.text}</span>
      </label>
      {left.length > 0 && (
        <div className="dn-next">
          <p className="muted small">
            potem {NUM[left.length] ?? left.length} {plural(left.length, 'wizyta', 'wizyty', 'wizyt')}
          </p>
          <ul>
            {left.slice(0, 4).map((a) => (
              <li key={a.id}>
                <b>{a.time.replace(/^0/, '')}</b> <span className="ellipsis">{clientById(db, a.clientId)?.name ?? 'Podopieczny'}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
