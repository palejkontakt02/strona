import { useStore } from '../data/store';
import { plural } from '../format';
import { whereIs } from '../lib/queueView';
import { SendMarkButton } from './SendMark';

/** Zapisany trening: w telefonie czy już u trenera. Kółko domyka się, gdy serwer potwierdzi zapis. */
export function SessionMark({ sessionId, sets }: { sessionId: string; sets: number }) {
  const { unsent, rejected, sentLog } = useStore();
  const key = `sessions:${sessionId}`;
  const where = whereIs(key, unsent, rejected);
  const n = `${sets} ${plural(sets, 'seria', 'serie', 'serii')}`;
  const bad = where === 'phone' && !unsent.has(key);
  const just = sentLog.some((s) => s.key === key);
  const wait = sets % 10 >= 2 && sets % 10 <= 4 && !(sets % 100 >= 12 && sets % 100 <= 14) ? 'czekają' : 'czeka';
  return <SendMarkButton where={where} sub={bad ? 'Nie przeszło. Otwórz „Niewysłane” u góry ekranu Dziś' : where === 'phone' ? `${n} ${wait} na sieć` : just ? `${n}, przed chwilą` : n} />;
}
