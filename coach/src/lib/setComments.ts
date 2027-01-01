/**
 * Komentarz trenera do konkretnej serii. Widoczny dla podopiecznego: zapisany przy serii w treningu (SetLog.coachNote)
 * i pokazywany przy tym samym ćwiczeniu na następnym treningu. Prywatny: tylko w notatkach trenera (trainer_notes).
 */
import type { SetLog, TrainerNotes, TrainingSession } from '../domain';
import { normalize } from '../format';

export interface PrivateSetNote {
  /** `${sessionId}:${exIndex}:${setIndex}`. */
  id: string;
  text: string;
  at: string;
}

export const MAX_SET_NOTE = 400;
export const setNoteId = (sessionId: string, exIndex: number, setIndex: number) => `${sessionId}:${exIndex}:${setIndex}`;
const key = (s: string) => normalize(s).replace(/\s+/g, ' ').trim();
const nf = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',');

/** „100 kg × 4”, „× 6” (bez ciężaru), „30 s”. */
export function setShort(x: SetLog): string {
  const reps = x.reps != null ? (x.unit ? `${x.reps} ${x.unit}` : `× ${x.reps}`) : '';
  return [x.load != null && x.load > 0 ? `${nf(x.load)} kg` : '', reps].filter(Boolean).join(' ') || 'seria';
}

/** Numer serii roboczej (rozgrzewki się nie liczą); dla rozgrzewki null. */
export function workNo(sets: SetLog[], i: number): number | null {
  if (!sets[i] || sets[i].warmup) return null;
  return sets.slice(0, i + 1).filter((s) => !s.warmup).length;
}

/** Trening z komentarzem przy serii (pusty tekst usuwa komentarz). Obrazek z rysunkiem zostaje przy zmianie samego tekstu. Czysta funkcja. */
export function withSetComment(s: TrainingSession, exIndex: number, setIndex: number, text: string, at = new Date().toISOString(), img?: string): TrainingSession {
  const t = text.trim().slice(0, MAX_SET_NOTE);
  return {
    ...s,
    exercises: s.exercises.map((e, i) =>
      i !== exIndex
        ? e
        : {
            ...e,
            setsLog: (e.setsLog ?? []).map((x, j) => {
              if (j !== setIndex) return x;
              const { coachNote: old, ...rest } = x;
              const pic = img ?? old?.img;
              return t ? { ...rest, coachNote: { text: t, at, ...(pic ? { img: pic } : {}) } } : rest;
            }),
          },
    ),
  };
}

/** Notatki trenera z prywatnym komentarzem do serii (pusty tekst usuwa). */
export function withPrivateSetNote(tn: TrainerNotes, id: string, text: string, at = new Date().toISOString()): TrainerNotes {
  const t = text.trim().slice(0, MAX_SET_NOTE);
  const rest = (tn.setNotes ?? []).filter((n) => n.id !== id);
  return { ...tn, setNotes: t ? [...rest, { id, text: t, at }].slice(-300) : rest };
}

export interface SetCommentView {
  /** Klucz do „Rozumiem” na urządzeniu podopiecznego. */
  key: string;
  text: string;
  at: string;
  sessionDate: string;
  /** Numer serii roboczej (albo null dla rozgrzewki). */
  setNo: number | null;
  setText: string;
  /** Klatka z rysunkiem trenera (156) i nagranie tej serii. */
  img?: string;
  video?: string;
}

/**
 * Komentarze trenera do pokazania przy ćwiczeniu `name`: z OSTATNIEGO treningu z tym ćwiczeniem (starsze uwagi
 * już się zdezaktualizowały). `excludeId` — trening właśnie edytowany, `before` — tylko treningi do tego dnia.
 */
export function commentsForExercise(sessions: TrainingSession[], name: string, opts: { excludeId?: string; before?: string } = {}): SetCommentView[] {
  const k = key(name);
  if (!k) return [];
  const last = sessions
    .filter((s) => s.id !== opts.excludeId && (!opts.before || s.date <= opts.before) && s.exercises.some((e) => key(e.name) === k && (e.setsLog?.length ?? 0) > 0))
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))[0];
  if (!last) return [];
  const out: SetCommentView[] = [];
  last.exercises.forEach((e, ei) => {
    if (key(e.name) !== k) return;
    (e.setsLog ?? []).forEach((x, si) => {
      const t = x.coachNote?.text?.trim();
      if (t) out.push({ key: `${setNoteId(last.id, ei, si)}@${x.coachNote!.at}`, text: t, at: x.coachNote!.at, sessionDate: last.date, setNo: workNo(e.setsLog!, si), setText: setShort(x), ...(x.coachNote!.img ? { img: x.coachNote!.img, ...(x.video ? { video: x.video } : {}) } : {}) });
    });
  });
  return out;
}

/** Ile serii treningu ma komentarz widoczny dla podopiecznego. */
export const countSetComments = (s: TrainingSession) => s.exercises.reduce((a, e) => a + (e.setsLog ?? []).filter((x) => x.coachNote?.text).length, 0);
