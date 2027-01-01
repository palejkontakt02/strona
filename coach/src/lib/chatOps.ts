import type { BadDayPlan, Client, MsgPrev, Plan, PlanWorkout, TalkItem, TrainingSession } from '../domain';
import { addDays } from './dates';
import { workoutDate } from './plan';

/**
 * Zmiany w rozmowie zapisywane przez funkcje bazy (sekcja 72): poprawka wysłanej wiadomości, tematy „O czym pogadamy?”
 * i „Mój plan na gorszy dzień”. Te same reguły liczy baza; tu są do ekranu, trybu próbnego i kolejki offline.
 */
export type ChatOp =
  | { t: 'edit'; clientId: string; by: 'client' | 'trainer'; id: string; text: string; at: string }
  | { t: 'talk'; clientId: string; by: 'client' | 'trainer'; op: 'add' | 'del' | 'done' | 'undone'; id: string; text?: string; at: string }
  | { t: 'badDay'; clientId: string; plan: BadDayPlan | null };

export const EDIT_MIN = 15;
export const TALK_MAX = 20;
export const TALK_LEN = 200;
export const ACTION_LEN = 40;

type Editable = { at: string; sat?: string; text: string; textAuto?: boolean; auto?: unknown; group?: unknown; move?: unknown };

/** Ile pełnych minut zostało na poprawkę (0 = już nie można). */
export function editLeft(m: Editable, now = Date.now()): number {
  if (m.textAuto || m.auto || m.group || m.move) return 0;
  const sent = Date.parse(m.sat ?? m.at);
  if (!Number.isFinite(sent)) return 0;
  const left = sent + EDIT_MIN * 60_000 - now;
  return left <= 0 ? 0 : Math.min(EDIT_MIN, Math.ceil(left / 60_000));
}

const cleanLine = (s: string, max: number) => s.replace(/\s+/g, ' ').trim().slice(0, max);

function editIn<T extends { id: string; at: string; text: string; editedAt?: string; prev?: MsgPrev[] }>(list: T[] | undefined, op: Extract<ChatOp, { t: 'edit' }>): T[] | undefined {
  return list?.map((m) => (m.id === op.id && m.text !== op.text ? { ...m, text: op.text, editedAt: op.at, prev: [...(m.prev ?? []), { text: m.text, at: m.editedAt ?? m.at }] } : m));
}

/** Klient po zmianie. Powtórzenie tej samej zmiany niczego nie psuje (kolejka offline). */
export function applyChatOp(c: Client, op: ChatOp): Client {
  if (c.id !== op.clientId) return c;
  if (op.t === 'edit') return op.by === 'trainer' ? { ...c, replies: editIn(c.replies, op) } : { ...c, inbox: editIn(c.inbox, op) };
  if (op.t === 'badDay') {
    const next = { ...c };
    if (op.plan) next.badDay = op.plan;
    else delete next.badDay;
    return next;
  }
  const list = c.talk ?? [];
  const has = list.some((x) => x.id === op.id);
  if (op.op === 'add') return has || !op.text ? c : { ...c, talk: [...list, { id: op.id, text: cleanLine(op.text, TALK_LEN), by: op.by, at: op.at }] };
  if (!has) return c;
  if (op.op === 'del') return { ...c, talk: list.filter((x) => x.id !== op.id) };
  return { ...c, talk: list.map((x) => (x.id !== op.id ? x : op.op === 'done' ? { ...x, doneAt: x.doneAt ?? op.at } : withoutDone(x))) };
}

export const withoutDone = (x: TalkItem): TalkItem => {
  const { doneAt: _, ...rest } = x;
  return rest;
};

/** Tematy jeszcze nieomówione, od najstarszego. */
export const openTalk = (list: TalkItem[] | undefined) => (list ?? []).filter((x) => !x.doneAt);

/** Do karty przed treningiem: nieomówione i te odhaczone dziś (żeby było widać skreślenie). */
export const talkForStart = (list: TalkItem[] | undefined, isToday: (at: string) => boolean) => (list ?? []).filter((x) => !x.doneAt || isToday(x.doneAt));

/** Zmieniony fragment: wspólny początek i koniec liczone całymi słowami. */
export function diffWords(before: string, after: string): { pre: string; was: string; now: string; post: string } {
  const a = before.split(/(\s+)/);
  const b = after.split(/(\s+)/);
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  // liczba zostaje razem z jednostką: „80 kg” → „60 kg”, nie samo „80”
  const unit = /^(kg|cm|km|m|min|s|g|l|%|zł|powt\.?|serie|serii|reps)[.,;:]?$/i;
  const tail = b.slice(b.length - j);
  if (j >= 2 && /\d$/.test(b[b.length - j - 1] ?? '') && /^\s+$/.test(tail[0]) && unit.test(tail[1])) j -= 2;
  const cut = (x: string[]) => x.slice(i, x.length - j).join('');
  const was = cut(a);
  const now = cut(b);
  // ten sam znak na końcu („80 kg,” i „60 kg,”) nie należy do zmiany
  const end = /[.,;:!?]$/.exec(now)?.[0] ?? '';
  const n = end && was.endsWith(end) ? 1 : 0;
  return { pre: b.slice(0, i).join(''), was: was.slice(0, was.length - n), now: now.slice(0, now.length - n), post: (n ? end : '') + b.slice(b.length - j).join('') };
}

/* ---------- plan na gorszy dzień ---------- */

export const BAD_DAY_ACTIONS: { kind: BadDayPlan['kind']; text: string }[] = [
  { kind: 'two', text: 'dwa pierwsze ćwiczenia' },
  { kind: 'walk', text: '20 minut spaceru' },
  { kind: 'warmup', text: 'samą rozgrzewkę' },
];

export const badDaySentence = (p: Pick<BadDayPlan, 'action'>) => `Zrobię ${p.action} i na tym koniec.`;

const OF_DAY = ['niedzieli', 'poniedziałku', 'wtorku', 'środy', 'czwartku', 'piątku', 'soboty'];
/** „z niedzieli”, „ze środy”, „z dzisiaj”, „z 03.12”. */
export function sinceWords(at: string, now = new Date()): string {
  const d = new Date(at);
  const day = (x: Date) => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) / 86_400_000;
  const n = day(now) - day(d);
  if (n <= 0) return 'z dzisiaj';
  if (n < 7) return `${d.getDay() === 3 ? 'ze' : 'z'} ${OF_DAY[d.getDay()]}`;
  return `z ${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** Czy pokazać na Dziś własne słowa: minęła ustalona godzina, a trening nadal czeka. */
export function badDayNow(p: BadDayPlan | undefined, waiting: boolean, now = new Date()): boolean {
  if (!p || !waiting) return false;
  const [h, m] = p.time.split(':').map(Number);
  const due = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m);
  // plan zapisany dziś już po tej godzinie działa od jutra
  return now >= due && Date.parse(p.at) <= due.getTime();
}

/** Trening z planu na dziś, który nadal czeka (ta sama reguła co waiting_workout w bazie, sekcja 72). */
export function waitingToday(plans: Plan[], sessions: TrainingSession[], today: string): PlanWorkout | undefined {
  if (sessions.some((s) => s.date === today)) return undefined;
  const since = addDays(today, -6);
  for (const p of plans) {
    if (p.template || !(p.active || p.extra)) continue;
    for (const [i, w] of p.weeks.entries())
      for (const k of w.workouts)
        if (!k.skipped && k.exercises.some((e) => e.name.trim()) && workoutDate(p, i, k) === today && !sessions.some((s) => s.workoutId === k.id && s.date >= since)) return k;
  }
  return undefined;
}

/** Czy plan mówi, w które dni są treningi (bez tego nie wiadomo, że któryś czeka). */
export const planHasDays = (plans: Plan[]): boolean => plans.some((p) => !p.template && (p.active || p.extra) && p.weeks.some((w, i) => w.workouts.some((k) => !!workoutDate(p, i, k))));
