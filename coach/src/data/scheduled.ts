import { useCallback, useEffect, useState } from 'react';
import type { CoachReply } from '../domain';
import { put } from './db';
import { useStore } from './store';
import { supabase } from './supabase';

/**
 * „Wyślij jutro rano” (180). W chmurze: tabela scheduled_messages (sekcja 72), czyta ją tylko trener, a wysyła baza.
 * Nic z tego nie trafia do rekordu podopiecznego przed czasem. W wersji próbnej nie ma serwera: lista leży w tej
 * przeglądarce, a wiadomość wychodzi, gdy panel jest otwarty (mówi o tym podpis pod dymkiem).
 */
export interface Scheduled {
  id: string;
  clientId: string;
  text: string;
  dueAt: string;
  replyTo?: string;
}

const KEY = 'fitowa-scheduled';
const EVT = 'fitowa-scheduled';

function readLocal(): Scheduled[] {
  try {
    const l = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    return Array.isArray(l) ? l.filter((x): x is Scheduled => !!x && typeof x.id === 'string' && typeof x.text === 'string' && typeof x.dueAt === 'string') : [];
  } catch {
    return [];
  }
}
function writeLocal(l: Scheduled[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(l));
  } catch {
    /* brak miejsca */
  }
  window.dispatchEvent(new Event(EVT));
}

type Row = { id: string; client_id: string; text: string; due_at: string; reply_to?: { id?: string } | null };
const fromRow = (r: Row): Scheduled => ({ id: r.id, clientId: r.client_id, text: r.text, dueAt: r.due_at, ...(r.reply_to?.id ? { replyTo: r.reply_to.id } : {}) });
const rows = new Map<string, Scheduled[]>();

const outdated = (e: { code?: string; message: string }) => /schema cache|does not exist|PGRST20|42P01/i.test(`${e.code ?? ''} ${e.message}`);
export function schedError(e: unknown): string {
  const m = (e as Error)?.message ?? '';
  if (m === 'DB_OUTDATED') return 'Planowanie wymaga aktualizacji bazy (Supabase, sekcja 72 w hardening.sql).';
  if (/^(Zła|Najwyżej|Nie ma)/.test(m)) return `${m.replace(/\.$/, '')}.`;
  return 'Nie udało się. Planowanie wymaga internetu, spróbuj za chwilę.';
}

/** Zaplanowane do tej osoby i działania na nich. */
export function useScheduled(clientId: string, on: boolean) {
  const { cloud, refresh, apply, latestDb } = useStore();
  const [list, setList] = useState<Scheduled[]>(() => (!on ? [] : cloud ? (rows.get(clientId) ?? []) : readLocal().filter((x) => x.clientId === clientId)));

  const load = useCallback(async () => {
    if (!on) return;
    if (!cloud) return setList(readLocal().filter((x) => x.clientId === clientId));
    const { data, error } = await supabase.from('scheduled_messages').select('id, client_id, text, due_at, reply_to').eq('client_id', clientId).order('due_at');
    if (error) return; // starsza baza albo brak sieci: zostaje ostatnia lista
    const l = (data as Row[]).map(fromRow);
    rows.set(clientId, l);
    setList((cur) => {
      // coś zniknęło z kolejki, czyli właśnie wyszło: pobierz rozmowę
      if (cur.some((x) => !l.some((y) => y.id === x.id) && Date.parse(x.dueAt) <= Date.now())) refresh();
      return l;
    });
  }, [clientId, cloud, on, refresh]);

  useEffect(() => {
    void load();
    const go = () => document.visibilityState === 'visible' && void load();
    window.addEventListener(EVT, go);
    document.addEventListener('visibilitychange', go);
    return () => {
      window.removeEventListener(EVT, go);
      document.removeEventListener('visibilitychange', go);
    };
  }, [load]);

  // po godzinie wysyłki: co 30 s sprawdź, czy już wyszła
  const first = list[0]?.dueAt;
  useEffect(() => {
    if (!cloud || !first) return;
    const t = setInterval(() => Date.parse(first) <= Date.now() && void load(), 30_000);
    return () => clearInterval(t);
  }, [cloud, first, load]);

  const save = async (s: Scheduled, isNew: boolean): Promise<'ok' | 'gone'> => {
    if (!cloud) {
      const all = readLocal();
      if (!isNew && !all.some((x) => x.id === s.id)) return 'gone';
      writeLocal([...all.filter((x) => x.id !== s.id), s].sort((a, b) => a.dueAt.localeCompare(b.dueAt)));
      return 'ok';
    }
    const { data, error } = await supabase.rpc('schedule_message', { p_id: s.id, p_client_id: s.clientId, p_text: s.text, p_due: s.dueAt, p_reply_to: s.replyTo ? { id: s.replyTo } : null, p_new: isNew });
    if (error) throw new Error(outdated(error) ? 'DB_OUTDATED' : error.message);
    await load();
    if (!data) {
      refresh();
      return 'gone';
    }
    return 'ok';
  };

  /** Zwraca treść (wraca do pola pisania) albo null, gdy wiadomość już wyszła. */
  const cancel = async (id: string): Promise<string | null> => {
    if (!cloud) {
      const x = readLocal().find((y) => y.id === id);
      if (x) writeLocal(readLocal().filter((y) => y.id !== id));
      return x?.text ?? null;
    }
    const { data, error } = await supabase.rpc('cancel_scheduled', { p_id: id });
    if (error) throw new Error(outdated(error) ? 'DB_OUTDATED' : error.message);
    await load();
    if (data == null) refresh();
    return (data as string | null) ?? null;
  };

  const sendNow = async (id: string): Promise<boolean> => {
    if (!cloud) {
      const x = readLocal().find((y) => y.id === id);
      return x ? deliverLocal(x, { apply, latestDb }) : false;
    }
    const { error } = await supabase.rpc('send_scheduled_now', { p_id: id });
    if (error) throw new Error(outdated(error) ? 'DB_OUTDATED' : error.message);
    await load();
    refresh();
    return true;
  };

  return { list, save, cancel, sendNow };
}

async function deliverLocal(x: Scheduled, { apply, latestDb }: Pick<ReturnType<typeof useStore>, 'apply' | 'latestDb'>): Promise<boolean> {
  // najpierw znika z listy (druga karta przeglądarki już jej nie zobaczy), potem trafia do rozmowy
  const all = readLocal();
  if (!all.some((y) => y.id === x.id)) return false;
  writeLocal(all.filter((y) => y.id !== x.id));
  const c = latestDb().clients.find((y) => y.id === x.clientId);
  if (!c || (c.replies ?? []).some((r) => r.id === `sched-${x.id}`)) return true;
  const r: CoachReply = { id: `sched-${x.id}`, at: new Date().toISOString(), text: x.text, sched: true, ...(x.replyTo ? { replyTo: x.replyTo } : {}) };
  return apply([put('clients', { ...c, replies: [...(c.replies ?? []), r].slice(-200) })]);
}

/** Wersja próbna: otwarty panel trenera wysyła zaległe. W chmurze nic nie robi (wysyła baza). */
export function useLocalScheduler() {
  const { cloud, apply, latestDb } = useStore();
  useEffect(() => {
    if (cloud) return;
    const go = () => {
      for (const x of readLocal()) if (Date.parse(x.dueAt) <= Date.now()) void deliverLocal(x, { apply, latestDb });
    };
    go();
    const t = setInterval(go, 20_000);
    return () => clearInterval(t);
  }, [cloud, apply, latestDb]);
}
