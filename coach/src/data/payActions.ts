import type { Client, PayMethod } from '../domain';
import { PAY_METHOD_LABEL } from '../lib/paymentsReport';
import type { Change } from './db';
import { setPaymentStatus } from './ops';

type Api = { apply: (c: Change[], m?: string) => Promise<boolean>; toast: (m: string, a?: { label: string; run: () => void }) => void };

/** „Opłacone” jednym dotknięciem — z „Cofnij” w komunikacie (łatwo trafić przy przewijaniu). */
export async function markPaid({ apply, toast }: Api, client: Client, paymentId: string, today: string, method?: PayMethod) {
  if (!(await apply([setPaymentStatus(client, paymentId, true, today, method)]))) return;
  const note = method === 'gotówka' ? ' Gotówka: ta usługa nie korzysta ze zwolnienia z kasy i liczy się do limitu 20 000 zł rocznie.' : '';
  toast(`Opłacone${method ? ` (${PAY_METHOD_LABEL[method]})` : ''}.${note}`, { label: 'Cofnij', run: () => void apply([setPaymentStatus(client, paymentId, false, today)], 'Cofnięto. Znowu do zapłaty.') });
}

/** Szybkie „opłacone” z formą wpłaty (przelew / BLIK / gotówka) — do menu przy płatności. */
export const PAID_QUICK: PayMethod[] = ['przelew', 'blik', 'gotówka'];
