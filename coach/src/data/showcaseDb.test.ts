import { describe, expect, it } from 'vitest';
import { allowedUrl, memoryStorage } from '../lib/showcaseBoot';
import { createSeed, createSeedLeads } from './seed';
import { showcaseDb, showcaseLeads, SHOWCASE_PROFILE } from './showcaseDb';

const today = '2027-01-11';
describe('tryb pokazowy', () => {
  const db = showcaseDb(today);
  // bez identyfikatorów: są losowe i czasem same układają się w „acl”
  const text = JSON.stringify({ db: { ...db, library: [] }, leads: showcaseLeads(today), p: SHOWCASE_PROFILE }, (k, v) => (/^id$|Ids?$/.test(k) ? undefined : v));
  it('same przykładowe osoby, bez nazwisk z danych demo', () => {
    expect(db.clients.every((c) => /^\S+ Przykładow[ya]$/.test(c.name))).toBe(true);
    expect(new Set(db.clients.map((c) => c.name)).size).toBe(db.clients.length);
    for (const c of createSeed(today).clients) expect(text).not.toContain(c.name.split(' ')[1]);
    for (const l of createSeedLeads(today)) expect(text).not.toContain(l.name);
  });
  it('bez zdrowia i bólu, kwoty okrągłe', () => {
    expect(text).not.toMatch(/ACL|ból|boli|kolano|bark[ u]|uraz[uy]|Rehab|kontuzj|lędźw|kłucie|przeszczep/i);
    expect(db.sessions.every((s) => !s.pain && !s.notes)).toBe(true);
    expect(db.clients.flatMap((c) => c.payments).every((p) => p.amount % 100 === 0)).toBe(true);
    expect(db.clients.every((c) => !c.injuryLog.length && !c.injuries)).toBe(true);
  });
  it('sieć tylko do plików aplikacji', () => {
    const base = 'https://sebastianpalej.pl/app/';
    expect(allowedUrl('assets/x.js', 'GET', base)).toBe(true);
    expect(allowedUrl('blob:https://sebastianpalej.pl/1', 'GET', base)).toBe(true);
    expect(allowedUrl('/app/', 'POST', base)).toBe(false);
    expect(allowedUrl('https://x.supabase.co/rest/v1/clients', 'GET', base)).toBe(false);
  });
  it('pamięć tylko na czas pokazu', () => {
    const m = memoryStorage();
    m.setItem('a', '1');
    expect([m.getItem('a'), m.length, m.key(0), m.getItem('b')]).toEqual(['1', 1, 'a', null]);
    m.clear();
    expect(m.length).toBe(0);
  });
});
