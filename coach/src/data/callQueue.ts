import type { Change } from './db';

/**
 * Wpisy podopiecznego bez zasięgu (samopoczucie, nawyki, pomiar, raport, wiadomość, ankieta) — kolejka wywołań
 * funkcji bazy w localStorage tego konta. Serwer zapisuje je po dacie albo identyfikatorze (sekcja 36 dla
 * wiadomości i pomiarów), więc ponowna wysyłka niczego nie dubluje. Kolejne zapisy tego samego klucza
 * (np. odhaczenia jednego dnia) to jeden wpis z najnowszą wersją.
 *
 * Tu jest też lista „Niewysłane”: zmiany, których baza nie przyjęła (nie sieć) — nie znikają po cichu,
 * można je ponowić, pobrać albo odrzucić.
 */

export type CallMethod = 'saveCheckin' | 'saveHabitDay' | 'addClientNote' | 'addMeasurement' | 'saveIntake' | 'saveClientEntry' | 'chatOp' | 'saveDayTags';

export interface QueuedCall {
  key: string;
  method: CallMethod;
  args: unknown[];
  label: string;
  at: string;
}

export interface Rejected {
  id: string;
  at: string;
  label: string;
  error: string;
  change?: Change;
  call?: QueuedCall;
}

const CALLS = 'fitowa-calls:';
const REJECTED = 'fitowa-rejected:';

function storage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

function read<T>(key: string, ok: (x: unknown) => x is T, st = storage()): T[] {
  try {
    const raw = st?.getItem(key);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? list.filter(ok) : [];
  } catch {
    return [];
  }
}

function write(key: string, list: readonly unknown[], st = storage()) {
  try {
    if (list.length) st?.setItem(key, JSON.stringify(list));
    else st?.removeItem(key);
  } catch {
    // brak miejsca — lista zostaje w pamięci tej karty
  }
}

const isCall = (x: unknown): x is QueuedCall => !!x && typeof x === 'object' && typeof (x as QueuedCall).key === 'string' && typeof (x as QueuedCall).method === 'string' && Array.isArray((x as QueuedCall).args);
const isRejected = (x: unknown): x is Rejected => !!x && typeof x === 'object' && typeof (x as Rejected).id === 'string' && (!!(x as Rejected).change || !!(x as Rejected).call);

export const readCalls = (scope: string, st?: Storage) => read(CALLS + scope, isCall, st ?? storage());
export const writeCalls = (scope: string, list: readonly QueuedCall[], st?: Storage) => write(CALLS + scope, list, st ?? storage());
export const readRejected = (scope: string, st?: Storage) => read(REJECTED + scope, isRejected, st ?? storage());
export const writeRejected = (scope: string, list: readonly Rejected[], st?: Storage) => write(REJECTED + scope, list.slice(-100), st ?? storage());

/** Dopisuje wywołanie; ten sam klucz — nowsza wersja zastępuje starszą w jej miejscu. */
export function enqueueCall(list: readonly QueuedCall[], call: QueuedCall): QueuedCall[] {
  const i = list.findIndex((x) => x.key === call.key);
  if (i < 0) return [...list, call];
  const out = [...list];
  out[i] = call;
  return out;
}

/**
 * Co zapisać na urządzeniu: kolejka razem z wywołaniami, które właśnie lecą do bazy. Zamknięcie albo odświeżenie
 * aplikacji w trakcie wysyłania (słaby zasięg) nie gubi wpisu: po starcie pójdzie jeszcze raz, a serwer nie dubluje.
 * W locie = starsze od kolejki; nowsza wersja tego samego klucza w kolejce wygrywa.
 */
export const journal = (queue: readonly QueuedCall[], inflight: readonly QueuedCall[]): QueuedCall[] => [...inflight.filter((c) => !queue.some((q) => q.key === c.key)), ...queue];

const COL_LABEL: Record<string, string> = {
  sessions: 'Trening',
  clients: 'Profil podopiecznego',
  plans: 'Plan',
  appointments: 'Wizyta',
  library: 'Ćwiczenie w bibliotece',
  locations: 'Miejsce',
  trainer_notes: 'Notatka',
  groups: 'Grupa',
  group_classes: 'Zajęcia grupowe',
};

/** Czytelny opis zmiany do listy „Niewysłane”. */
export function changeLabel(c: Change): string {
  const base = COL_LABEL[c.col] ?? c.col;
  if (c.op === 'del') return `${base}: usunięcie`;
  const it = c.item as { name?: string; workoutName?: string; date?: string; title?: string };
  const what = it.workoutName ?? it.name ?? it.title;
  return [base, what, it.date].filter(Boolean).join(' · ');
}

export function errorText(e: unknown): string {
  const x = (e ?? {}) as { message?: unknown; code?: unknown };
  const msg = typeof x.message === 'string' ? x.message : String(e);
  return [typeof x.code === 'string' ? x.code : '', msg].filter(Boolean).join(' · ').slice(0, 300);
}
