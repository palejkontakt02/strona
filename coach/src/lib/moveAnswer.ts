import type { Appointment, Client, CoachReply, ISODate } from '../domain';
import { put, type Change, type Db } from '../data/db';
import { fmtShort, fmtWeekday } from '../format';
import { canMove, moveVisit } from './calendarMove';

/*
 * Propozycja przełożenia wizyty (38): wiadomość trenera niesie termin (`reply.move`), a podopieczny odpowiada jednym
 * dotknięciem. Odpowiedź to zwykła wiadomość o stałej treści: podopieczny niczego w kalendarzu nie zmienia.
 * Wizytę przenosi trener przyciskiem na liście „Kto wymaga uwagi”.
 */

export type MoveOffer = NonNullable<CoachReply['move']>;

/** Dopisek przy wizycie, do której poszła propozycja (wizyta nie wraca do paska „wizyty w święta”). */
export const PROPOSED = 'Propozycja przełożenia';

export const offerDay = (d: ISODate) => `${fmtWeekday(d).replace('.', '')} ${fmtShort(d)}`;
export const offerAnswer = (m: Pick<MoveOffer, 'date' | 'time'>, yes: boolean) =>
  yes ? `Pasuje mi nowy termin: ${offerDay(m.date)} o ${m.time}.` : `Nie pasuje mi nowy termin: ${offerDay(m.date)} o ${m.time}. Poproszę o inną propozycję.`;

/** Dopisek „Propozycja przełożenia: …” dodany do notatki wizyty (poprzedni znika) albo zdjęty (`offer` = null). */
export function offerNote(note: string | undefined, offer: Pick<MoveOffer, 'date' | 'time'> | null): string | undefined {
  const rest = (note ?? '').split(' · ').filter((x) => x && !x.startsWith(PROPOSED));
  return [...rest, ...(offer ? [`${PROPOSED}: ${offerDay(offer.date)} ${offer.time}`] : [])].join(' · ') || undefined;
}

const SKEW = 10 * 60_000; // różnica zegarów telefonu trenera i serwera

function answerOf(c: Pick<Client, 'inbox'>, r: CoachReply): { at: string; yes: boolean; id?: string } | null {
  const from = Date.parse(r.at) - SKEW;
  for (const n of [...(c.inbox ?? [])].sort((a, b) => b.at.localeCompare(a.at))) {
    if (!(Date.parse(n.at) >= from)) continue;
    if (n.text === offerAnswer(r.move!, true)) return { at: n.at, yes: true, id: n.id };
    if (n.text === offerAnswer(r.move!, false)) return { at: n.at, yes: false, id: n.id };
  }
  return null;
}

/** Najnowsza propozycja do każdej wizyty, od najstarszej. */
function offers(c: Pick<Client, 'replies'>): CoachReply[] {
  const last = new Map<string, CoachReply>();
  for (const r of c.replies ?? []) if (r.move && (last.get(r.move.apptId)?.at ?? '') <= r.at) last.set(r.move.apptId, r);
  return [...last.values()].sort((a, b) => a.at.localeCompare(b.at));
}

/** Propozycja jest aktualna: wizyta nadal stoi w starym terminie, a nowy jeszcze nie minął. */
const live = (m: MoveOffer, appts: readonly Appointment[], today: ISODate) => {
  const a = appts.find((x) => x.id === m.apptId);
  return a && canMove(a) && a.date === m.fromDate && a.time === m.fromTime && m.date >= today ? a : undefined;
};

/** Propozycje, na które podopieczny jeszcze nie odpowiedział (przyciski „Pasuje” / „Nie pasuje”). */
export const openOffers = (c: Pick<Client, 'id' | 'replies' | 'inbox'>, appts: readonly Appointment[], today: ISODate): { id: string; move: MoveOffer }[] =>
  offers(c)
    .filter((r) => live(r.move!, appts, today)?.clientId === c.id && !answerOf(c, r))
    .map((r) => ({ id: r.id, move: r.move! }));

export interface AcceptedMove {
  appt: Appointment;
  move: MoveOffer;
  at: string;
  noteId?: string;
}

/** Propozycje z odpowiedzią „Pasuje”, których trener jeszcze nie wykonał. */
export const acceptedMoves = (c: Pick<Client, 'id' | 'replies' | 'inbox'>, appts: readonly Appointment[], today: ISODate): AcceptedMove[] =>
  offers(c).flatMap((r) => {
    const appt = live(r.move!, appts, today);
    const a = appt?.clientId === c.id ? answerOf(c, r) : null;
    return appt && a?.yes ? [{ appt, move: r.move!, at: a.at, noteId: a.id }] : [];
  });

/** Podopieczny odpowiedział „Nie pasuje” na ostatnią propozycję do tej wizyty: można zaproponować inny termin. */
export function offerRefused(c: Pick<Client, 'replies' | 'inbox'> | undefined, apptId: string): boolean {
  const r = c && offers(c).find((x) => x.move!.apptId === apptId);
  return !!r && answerOf(c, r)?.yes === false;
}

/** Przeniesienie wizyty na zaproponowany termin: bez dopisku o propozycji, para przenosi się razem. */
export const acceptMove = (db: Db, x: AcceptedMove): Change[] =>
  moveVisit(db, x.appt, x.move.date, x.move.time).map((ch) => (ch.op === 'put' && ch.col === 'appointments' ? put('appointments', { ...(ch.item as Appointment), note: offerNote((ch.item as Appointment).note, null) }) : ch));
