import { hasPicture, SetRows } from '../components/SetNotes';
import { feelText } from '../lib/playerFocus';
import { REACTIONS } from '../lib/comms';
import { downloadXlsx } from '../lib/xlsxWrite';
import { sessionWorkbook, xlsxName } from '../lib/excelExport';
import { LOAD_PER_TEXT } from '../lib/run';
import { VideoChip } from '../components/SetVideo';
import { needsReview, sessionVideos } from '../data/videos';
import { useMemo, useState } from 'react';
import '../styles/historia-os.css';
import { gapRange, HISTORY_FILTERS, historyTimeline, type HistoryFilter } from '../lib/historyTimeline';
import { Sheet } from '../components/Sheet';
import { LocationTag } from '../components/location';
import { SendMark } from '../components/SendMark';
import { SessionMark } from '../components/SessionMark';
import { whereIs } from '../lib/queueView';
import { Icon } from '../components/ui';
import { RefComment, RefThread } from '../components/RefComment';
import type { Appointment, TrainingSession } from '../domain';
import { put } from '../data/db';
import { isSolo, sessionsOf } from '../data/ops';
import { useStore } from '../data/store';
import { StartButtons } from './StartButtons';
import { WorkoutShareSheet } from './WorkoutShareSheet';
import { records } from '../lib/strength';
import { sessionRecordsFrom } from '../lib/workoutShare';
import { fmtDay, fmtLong, fnum, nEx } from '../format';
import { todayISO } from '../lib/dates';
import { sessionLoad, tonnage } from '../lib/load';
import { num, repsN } from '../lib/parse';
import { fmtDur, fmtKm, paceText, runTotals } from '../lib/running';
import { isStopped, sessionMarks } from '../lib/sessionMarks';
import { fmtTon, isAsym, painTextClass, repsLabel, spotsText, stoppedLabel } from '../lib/sessionBadges';

/** Najbliższe zaplanowane wizyty klienta. */
/** Zaplanowane wizyty, które jeszcze się nie skończyły (dzisiejsze po czasie trwania już nie). */
export function upcomingVisits(appts: Appointment[], clientId: string, now = new Date()): Appointment[] {
  const today = todayISO();
  const mins = now.getHours() * 60 + now.getMinutes();
  const toMin = (t: string) => (parseInt(t.slice(0, 2), 10) || 0) * 60 + (parseInt(t.slice(3, 5), 10) || 0);
  return appts
    .filter((a) => a.clientId === clientId && a.status === 'planned' && (a.date > today || (a.date === today && toMin(a.time) + (a.duration || 60) > mins)))
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
}

export function Upcoming({ clientId, limit = 4 }: { clientId: string; limit?: number }) {
  const { db } = useStore();
  const today = todayISO();
  const next = upcomingVisits(db.appointments, clientId);
  const [all, setAll] = useState(false);
  if (next.length === 0) return null;
  return (
    <section className="acard">
      <h3>Najbliższe wizyty z trenerem</h3>
      <ul className="rows">
        {(all ? next.slice(0, 8) : next.slice(0, limit)).map((a) => (
          <li key={a.id} className="row">
            <span className="row-time">{a.time}</span>
            <div className="grow">
              <span className="first-cap">{a.date === today ? 'Dziś' : fmtLong(a.date)}</span>
              {a.kind && <span className="visit-kind-tag">{a.kind}</span>}
              <div>
                <LocationTag id={a.locationId} />
              </div>
            </div>
          </li>
        ))}
      </ul>
      {next.length > limit && (
        <button className="btn btn-ghost btn-sm" onClick={() => setAll(!all)}>
          {all ? 'Mniej' : `Więcej (${Math.min(8, next.length) - limit})`}
        </button>
      )}
    </section>
  );
}

/** Seria jako tekst: „8 × 45 kg”, „8/str. × 20 kg”, „30/25 s” (lewa/prawa), „45 s”. */
export function setText(x: { reps?: number; repsR?: number; unit?: 's' | 'min'; load?: number; dist?: number; hr?: number; label?: string }, perSide?: boolean, cardio?: boolean): string {
  // cardio / bieg: „schł. 3:05 · 800 m · 3:51/km · 172 ud./min”
  if (cardio || x.dist != null || x.hr != null)
    return [
      x.label === 'Schłodzenie' && 'schł.',
      x.label === 'Przerwa' && 'trucht',
      x.reps != null && fmtDur(x.reps),
      x.dist != null && fmtKm(x.dist),
      paceText(x.reps, x.dist),
      x.hr != null && `${fnum(x.hr)} ud./min`,
    ]
      .filter(Boolean)
      .join(' · ');
  // jednolicie z listą i nagraniami: „5/5 L/P”, „8/str.”, „1:30/str.”, „15/10 s L/P”
  const main = repsLabel(x, perSide);
  return x.load != null ? `${main} × ${fnum(x.load)} kg` : x.unit ? main : `${main} × —`;
}

/** Historia odbytych treningów ze szczegółami serii. */
interface HistoryActions {
  onEdit?: (s: TrainingSession) => void;
  /** Ten sam trening jeszcze raz (zawodnik). */
  onRepeat?: (s: TrainingSession) => void;
  /** Ten sam trening jeszcze raz, prowadzony przez trenera. */
  onTrainer?: (s: TrainingSession) => void;
  /** Oznacz jako niewykonany (usuwa zapis, jednostka wraca do listy). */
  onUndo?: (s: TrainingSession) => void;
  canUndo?: (s: TrainingSession) => boolean;
}

export function History({ clientId, onEdit, onRepeat, onTrainer, onUndo, canUndo, plain }: { clientId: string; /** Widok podopiecznego: bez skrótów trenerskich. */ plain?: boolean } & HistoryActions) {
  const { db } = useStore();
  const sessions = sessionsOf(db, clientId);
  const client = db.clients.find((c) => c.id === clientId);
  const [limit, setLimit] = useState(8);
  const [open, setOpen] = useState<TrainingSession | null>(null);
  const [filter, setFilter] = useState<HistoryFilter>('wszystko');
  // oś czasu: miesiące z licznikiem, rekordy przy treningu, przerwy jako osobny wpis (lib/historyTimeline)
  const groups = useMemo(() => historyTimeline(sessions, records(sessions), client?.absences, filter, (x) => isSolo(db, x)), [sessions, client?.absences, filter, db]);
  let left = limit;
  const shown = groups
    .map((g) => {
      const items = g.items.filter((it) => (it.kind === 'gap' ? left > 0 : left-- > 0));
      return { ...g, items };
    })
    .filter((g) => g.items.length);
  const total = groups.reduce((a, g) => a + g.items.filter((it) => it.kind === 'session').length, 0);
  return (
    <section className="acard">
      <h3>Historia treningów</h3>
      {sessions.length === 0 ? (
        <p className="muted small">Tu pojawią się Twoje treningi: z trenerem i samodzielne.</p>
      ) : (
        <>
          <div className="chips ht-filters" role="group" aria-label="Filtr historii">
            {HISTORY_FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                className={`chip ${filter === f ? 'active' : ''}`}
                aria-pressed={filter === f}
                onClick={() => {
                  setFilter(f);
                  setLimit(8);
                }}
              >
                {f}
              </button>
            ))}
          </div>
          {shown.length === 0 && <p className="muted small">{filter === 'rekordy' ? 'Jeszcze bez rekordów.' : 'Brak treningów z trenerem.'}</p>}
          {shown.map((g) => (
            <div key={g.month} className="ht-month">
              <div className="ht-month-head">
                <b>{g.title}</b>
                <span className="muted small">{g.summary}</span>
              </div>
              <ul className="hist-list ht-list">
                {g.items.map((it) =>
                  it.kind === 'gap' ? (
                    <li key={`gap${it.from}`} className="ht-gap">
                      <span className="ht-dot" aria-hidden="true" />
                      <span className="grow">
                        <b>Przerwa {it.days} dni</b>
                        <span className="muted small">
                          {gapRange(it.from, it.to)}
                          {it.reason ? `, ${it.reason}` : ''}
                        </span>
                      </span>
                    </li>
                  ) : (
                    <li key={it.session.id}>
                      <HistRow s={it.session} record={it.record} withTrainer={it.withTrainer} plain={plain} onOpen={() => setOpen(it.session)} />
                    </li>
                  ),
                )}
              </ul>
            </div>
          ))}
        </>
      )}
      {total > limit && (
        <button className="btn btn-ghost btn-block" onClick={() => setLimit(limit + 10)}>
          Pokaż starsze
        </button>
      )}
      {open && (
        <SessionSheet
          plain={plain}
          s={open}
          onClose={() => setOpen(null)}
          onEdit={onEdit && (!canUndo || canUndo(open)) ? () => (setOpen(null), onEdit(open)) : undefined}
          onRepeat={onRepeat && (() => (setOpen(null), onRepeat(open)))}
          onTrainer={onTrainer && (() => (setOpen(null), onTrainer(open)))}
          onUndo={onUndo && (!canUndo || canUndo(open)) ? () => (setOpen(null), onUndo(open)) : undefined}
        />
      )}
    </section>
  );
}

/** Wiersz treningu na osi czasu historii. */
function HistRow({ s, record, withTrainer, plain, onOpen }: { s: TrainingSession; record?: string; withTrainer: boolean; plain?: boolean; onOpen: () => void }) {
  const { unsent, rejected } = useStore();
  const here = plain && whereIs(`sessions:${s.id}`, unsent, rejected) === 'phone';
  return (
    <button className="hist-item" onClick={onOpen}>
      <span className="hist-date">
        <b>{fmtDay(s.date)}</b>
      </span>
      <span className="grow">
        <b>{s.workoutName || 'Trening'}</b>
        {s.coachReact && <span className="hist-react" title="Reakcja trenera" aria-label={`Reakcja trenera: ${s.coachReact}`}> {s.coachReact}</span>}
        {s.repeatOf && <span className="muted small"> · powtórka z {fmtDay(s.repeatOf.date)}</span>}
        <span className="muted small">
          {nEx(s.exercises.length)}
          {s.duration ? ` · ${s.duration} min` : ''}
          {s.srpe != null ? (plain ? ` · wysiłek ${s.srpe}/10` : ` · sRPE ${s.srpe}`) : ''}
          {(s.pain ?? 0) > 0 && !s.stoppedForPain ? <span className={painTextClass(s.pain)}>{` · ból ${s.pain}/10`}</span> : ''}
        </span>
        {(record || withTrainer) && (
          <span className="ht-tags">
            {record && <span className="tag tag-ok">{record}</span>}
            {withTrainer && <span className="tag">z trenerem</span>}
          </span>
        )}
        {isStopped(s) && <span className="sb-stop small">{stoppedLabel(s)}</span>}
      </span>
      {here && <span role="img" aria-label="Zapisane w telefonie, czeka na wysłanie"><SendMark where="phone" /></span>}
      <span className="wo-go"><Icon name="chevR" size={16} /></span>
    </button>
  );
}

export function SessionSheet({
  plain,
  s,
  onClose,
  onEdit,
  onRepeat,
  onTrainer,
  onUndo,
  onReview,
  onAssign,
}: {
  plain?: boolean;
  s: TrainingSession;
  onClose: () => void;
  onEdit?: () => void;
  onRepeat?: () => void;
  onTrainer?: () => void;
  onUndo?: () => void;
  /** Trener: zadaj ten trening jeszcze raz (temu samemu albo innemu podopiecznemu). */
  onAssign?: (other: boolean) => void;
  /** Trener: przegląd nagrań i komentarz. */
  onReview?: () => void;
}) {
  const { db, apply } = useStore();
  // po przełączeniu „sam / z trenerem” pokazujemy aktualny zapis, nie migawkę z otwarcia
  const live = db.sessions.find((x) => x.id === s.id);
  s = live ?? s;
  const solo = isSolo(db, s);
  const ton = tonnage(s);
  const nVid = sessionVideos(s).length;
  const load = sessionLoad(s);
  // widok podopiecznego (także podgląd trenera w trybie podopiecznego) — komentarze piszę jako podopieczny
  const athleteView = plain || (!onReview && !onAssign);
  // grafika do udostępnienia (podopieczny): arkusz z podglądem zamiast szczegółów, „Zamknij” wraca tutaj
  const [sharing, setSharing] = useState(false);
  if (sharing) return <WorkoutShareSheet session={s} records={sessionRecordsFrom(records(sessionsOf(db, s.clientId)), s)} onClose={() => setSharing(false)} />;
  return (
    <Sheet label={`Trening ${fmtDay(s.date)}`} onClose={onClose}>
        <div className="between">
          <div>
            <span className="eyebrow first-cap">{fmtLong(s.date)}</span>
            <h2>{s.workoutName || 'Trening'}</h2>
            {s.repeatOf && <p className="muted small">Powtórka treningu z {fmtDay(s.repeatOf.date)}</p>}
          </div>
          <span className="actions">
            <button className="btn btn-ghost btn-sm" onClick={() => void downloadXlsx(xlsxName('trening', s.workoutName, s.date), sessionWorkbook(s))} title="Ten trening do Excela, seria po serii">
              <Icon name="download" size={16} /> Excel
            </button>
            <button className="btn btn-primary btn-sm" onClick={onClose}>
              Zamknij
            </button>
          </span>
        </div>
        {plain && live && <SessionMark sessionId={s.id} sets={s.exercises.reduce((a, e) => a + (e.setsLog ?? []).filter((x) => !x.warmup).length, 0)} />}
        {s.stoppedForPain && (
          <div className="sb-stop-box" role="note">
            <b>{plain ? 'Przerwałeś trening z powodu bólu' : 'Trening przerwany z powodu bólu'}</b>
            <span>
              ból <b>{s.stoppedForPain.level}/10</b>
              {s.stoppedForPain.exName ? ` · przy ćwiczeniu: ${s.stoppedForPain.exName}` : ''}
            </span>
            {spotsText(s.stoppedForPain.spots?.length ? s.stoppedForPain.spots : s.painMap) && (
              <span>gdzie: {spotsText(s.stoppedForPain.spots?.length ? s.stoppedForPain.spots : s.painMap)}</span>
            )}
          </div>
        )}
        {s.stopped && (
          <div className="sb-stop-box" role="note">
            <b>{plain ? 'Trening przerwany przed końcem' : 'Trening przerwany przez podopiecznego'}</b>
            <span>
              o {s.stopped.at}, zrobione {s.stopped.done} z {s.stopped.of} ćwiczeń. Nie liczy się do rekordów ani do planu.
            </span>
          </div>
        )}
        {/* zapis zbiorczy to sprawa trenera: podopieczny widzi wynik bez tego dopisku */}
        {sessionMarks(athleteView ? { ...s, bulk: undefined } : s).map((m) => (
          <p key={m.text} className="muted small">
            {m.title}
          </p>
        ))}
        {s.coachNote && (
          <div className="coach-note">
            <span className="eyebrow">Komentarz trenera</span>
            <p>{s.coachNote}</p>
          </div>
        )}
        {onAssign && live ? (
          <div className="sess-reacts" role="group" aria-label="Reakcja na trening">
            <span className="muted small">Reakcja dla podopiecznego</span>
            {REACTIONS.map((e) => (
              <button
                key={e}
                type="button"
                className={`chat-react${s.coachReact === e ? ' on' : ''}`}
                aria-pressed={s.coachReact === e}
                aria-label={`Reakcja ${e}`}
                onClick={() => void apply([put('sessions', { ...s, coachReact: s.coachReact === e ? undefined : e })])}
              >
                {e}
              </button>
            ))}
          </div>
        ) : (
          s.coachReact && (
            <p className="sess-reacted">
              <span aria-hidden="true">{s.coachReact}</span> Reakcja trenera
            </p>
          )
        )}
        {onReview && (
          <button className={`btn ${needsReview(s) ? 'btn-primary' : 'btn-secondary'} btn-block`} onClick={onReview}>
            <Icon name={nVid ? 'cam' : 'chat'} size={16} /> {nVid ? `Przejrzyj nagrania (${nVid})` : 'Komentarz dla podopiecznego'}
            {s.reviewedAt ? ' · obejrzane' : ''}
          </button>
        )}
        <div className="hist-stats">
          {/* usunięty w międzyczasie — bez przełącznika (zapis przywróciłby trening) */}
          {!live ? <span className="tag tag-neutral">{solo ? 'samodzielnie' : 'z trenerem'}</span> : <span className="seg seg-sm" role="radiogroup" aria-label="Z kim był trening">
            {([true, false] as const).map((v) => (
              <button
                key={String(v)}
                type="button"
                role="radio"
                aria-checked={solo === v}
                className={solo === v ? 'active' : ''}
                onClick={() => solo !== v && void apply([put('sessions', { ...s, solo: v })], v ? 'Oznaczono: samodzielnie.' : 'Oznaczono: z trenerem.')}
              >
                {v ? 'samodzielnie' : 'z trenerem'}
              </button>
            ))}
          </span>}
          {s.withIds?.length ? (
            <span>
              <Icon name="users" size={15} /> w parze{(() => {
                // podopieczny w aplikacji nie widzi innych osób — wtedy samo „w parze”
                const names = s.withIds.map((id) => db.clients.find((c) => c.id === id)?.name.split(' ')[0]).filter(Boolean);
                return names.length ? `: ${names.join(', ')}` : '';
              })()}
            </span>
          ) : null}
          {(() => {
            // suma cardio / biegu w treningu (z tempem, gdy są czasy i dystanse)
            const t = runTotals(s);
            if (!t) return null;
            return (
              <span>
                <Icon name={t.km ? 'run' : 'heart'} size={15} /> {t.km ? <b>{fmtKm(t.km)}</b> : null}
                {t.km && t.min ? ' · ' : ''}
                {t.min ? <b>{fmtDur(t.min)}</b> : null}
                {t.pace ? ` · śr. ${t.pace}` : ''}
              </span>
            );
          })()}
          {s.duration != null && (
            <span>
              <b>{s.duration}</b> min
            </span>
          )}
          {s.srpe != null && (
            <span>
              {plain ? 'wysiłek' : 'sRPE'} <b>{s.srpe}</b>
              {plain && '/10'}
            </span>
          )}
          {feelText(s.feel) && <span title="Ocena treningu podopiecznego">{feelText(s.feel)}</span>}
          {s.warmup && s.warmup.total > 0 && (
            // rozgrzewka z planu (biblioteka rozgrzewek): ile pozycji odhaczono w odtwarzaczu
            <span title={`Rozgrzewka: ${s.warmup.name}`}>
              rozgrzewka <b>{s.warmup.done}</b>/{s.warmup.total}
            </span>
          )}
          {s.pain != null && s.pain > 0 && (
            <span className={painTextClass(s.pain) || undefined}>
              ból <b>{s.pain}</b>/10
              {!s.stoppedForPain && s.painMap?.length ? ` · ${spotsText(s.painMap)}` : ''}
            </span>
          )}
          {ton > 0 && (
            <span title="Suma: ciężar × powtórzenia ze wszystkich serii">
              <b>{fmtTon(ton)}</b> {plain ? 'podniesione łącznie' : 'tonażu'}
            </span>
          )}
          {load != null && !plain && (
            <span>
              <b>{fnum(load, 0)}</b> AU
            </span>
          )}
          <LocationTag id={s.locationId} />
        </div>
        <div className="hist-ex">
          {s.exercises.map((e, i) => {
            const work = (e.setsLog ?? []).filter((x) => !x.warmup);
            const warm = (e.setsLog ?? []).filter((x) => x.warmup);
            return (
              <div key={i} className="hist-ex-row">
                <div className="between">
                  <b>
                    {e.label && <span className="ex-label">{e.label}</span>} {e.name}
                  </b>
                  {e.perSide && <span className="muted small">na każdą stronę</span>}
                  {e.loadPer && !e.cardio && <span className="muted small">kg: {LOAD_PER_TEXT[e.loadPer]}</span>}
                  {e.cardio && <span className="muted small">cardio</span>}
                </div>
                {hasPicture(e) ? (
                  <SetRows e={e} />
                ) : work.length + warm.length > 0 ? (
                  <div className="hist-sets">
                    {warm.length > 0 && <span className="muted">rozgrzewka: {warm.map((x) => setText(x, e.perSide, e.cardio)).join(', ')}{warm.filter((x) => x.video).map((x, j) => <VideoChip key={j} video={x.video!} title={`${e.name} · rozgrzewka`} />)}</span>}
                    {work.map((x, j) => (
                      <span key={j} className={`set-chip${isAsym(x) ? ' set-asym' : ''}`} title={isAsym(x) ? 'Różnica między stronami' : undefined}>
                        {setText(x, e.perSide, e.cardio)}
                        {x.rpe != null && <i>{plain ? ` · trudność ${fnum(x.rpe)}/10` : ` @${fnum(x.rpe)}`}</i>}
                        {x.video && <VideoChip video={x.video} title={`${e.name} · seria ${j + 1}`} />}
                      </span>
                    ))}
                  </div>
                ) : (
                  <div className="hist-sets">
                    {Array.from({ length: Math.min(20, Math.max(1, repsN(e.sets) ?? 1)) }, (_, j) => (
                      <span key={j} className="set-chip">
                        <i>{j + 1}.</i> {e.reps || '?'} × {num(e.load) != null ? `${fnum(num(e.load))} kg` : '—'}
                        {e.rpe && <i> @{e.rpe}</i>}
                      </span>
                    ))}
                  </div>
                )}
                {e.notes && <div className="muted small">{e.notes}</div>}
                {athleteView && live && (
                  <div className="hist-ex-ref">
                    <RefComment clientId={s.clientId} sessionId={s.id} exIndex={i} label={e.name} reply={hasPicture(e)} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {s.notes && (
          <div className="hist-note">
            <span className="eyebrow">Notatka</span>
            <p>{s.notes}</p>
          </div>
        )}
        {live && <RefThread clientId={s.clientId} sessionId={s.id} side={athleteView ? 'client' : 'coach'} />}
        {athleteView && live && (
          <div className="hist-ref">
            <RefComment clientId={s.clientId} sessionId={s.id} label="Komentarz do treningu" />
          </div>
        )}
        {athleteView && s.exercises.length > 0 && (
          <button type="button" className="btn btn-secondary btn-block hist-share" onClick={() => setSharing(true)}>
            <Icon name="image" size={16} /> Udostępnij grafikę
          </button>
        )}
        {onRepeat && s.exercises.length > 0 && <StartButtons onStart={onRepeat} onTrainer={onTrainer} label="Zrób ten trening jeszcze raz" />}
        {onAssign && s.exercises.length > 0 && (
          <div className="sheet-assign">
            <button className="btn btn-secondary" onClick={() => onAssign(false)}>
              <Icon name="repeat" size={16} /> Powtórz trening
            </button>
            <button className="btn btn-secondary" onClick={() => onAssign(true)}>
              <Icon name="copy" size={16} /> Kopiuj na innego
            </button>
          </div>
        )}
        <div className="sheet-actions">
          {onEdit && (
            <button className="btn btn-secondary" onClick={onEdit}>
              <Icon name="edit" size={16} /> Popraw
            </button>
          )}
          {onUndo && (
            <button className="btn btn-ghost btn-danger-text" onClick={onUndo}>
              <Icon name="x" size={16} /> Oznacz jako niewykonany
            </button>
          )}
        </div>
      </Sheet>
  );
}
