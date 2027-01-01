import { describe, expect, it, vi } from 'vitest';
import { guardedFetch, lostSession } from './authGuard';
import { isNetworkError } from './outbox';

const KEY = 'sb_publishable_x';
const REST = 'https://x.supabase.co/rest/v1/sessions';

describe('zapytanie bez ważnej sesji', () => {
  it('zalogowana osoba, token nieodświeżony: błąd jak brak sieci (wpis zostaje w kolejce), nic nie idzie do bazy', async () => {
    const base = vi.fn();
    const e = await guardedFetch(KEY, () => true, base as unknown as typeof fetch)(REST, { headers: { Authorization: `Bearer ${KEY}` } }).catch((x: unknown) => x);
    expect(base).not.toHaveBeenCalled();
    expect(isNetworkError(e)).toBe(true);
  });
  it('z tokenem, bez zapisanej sesji, logowanie i funkcje publiczne: bez zmian', () => {
    expect(lostSession(REST, 'Bearer a.b.c', KEY, true)).toBe(false);
    expect(lostSession(REST, `Bearer ${KEY}`, KEY, false)).toBe(false);
    expect(lostSession('https://x.supabase.co/auth/v1/token?grant_type=refresh_token', `Bearer ${KEY}`, KEY, true)).toBe(false);
    for (const f of ['class_live_join', 'class_live_screen', 'trial_open', 'trial_send', 'trial_join', 'submit_lead']) expect(lostSession(`https://x.supabase.co/rest/v1/rpc/${f}`, null, KEY, true)).toBe(false);
    expect(lostSession('https://x.supabase.co/rest/v1/rpc/save_checkin', null, KEY, true)).toBe(true);
  });
});
