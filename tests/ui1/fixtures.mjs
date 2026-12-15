export class Storage {
  data = new Map();
  get length() { return this.data.size; }
  key(index) { return [...this.data.keys()][index] ?? null; }
  getItem(key) { return this.data.get(key) ?? null; }
  setItem(key, value) { this.data.set(key, String(value)); }
  removeItem(key) { this.data.delete(key); }
}
export class Browser extends EventTarget {
  constructor(url = 'https://local.test/?skillId=keep#vacancies') {
    super(); this.url = new URL(url); this.entries = [this.url.href]; this.index = 0;
    const browser = this;
    this.location = {
      get hash() { return browser.url.hash; }, get search() { return browser.url.search; },
      get href() { return browser.url.href; },
      set hash(value) { browser.url.hash = value; browser.entries.splice(++browser.index); browser.entries.push(browser.url.href); browser.dispatchEvent(new Event('hashchange')); },
    };
    this.history = {replaceState(_state, _unused, value) { browser.url = new URL(value, browser.url); browser.entries[browser.index] = browser.url.href; }};
  }
  back() { this.url = new URL(this.entries[--this.index]); this.dispatchEvent(new Event('popstate')); this.dispatchEvent(new Event('hashchange')); }
  forward() { this.url = new URL(this.entries[++this.index]); this.dispatchEvent(new Event('popstate')); this.dispatchEvent(new Event('hashchange')); }
}
export const active = {state: 'ACTIVE', issuer: 'https://issuer.example.test', subject: 'owner', expires: Math.floor(Date.now()/1000) + 7200, csrf: 'synthetic-csrf'};
export const owner = JSON.stringify([active.issuer, active.subject]);
export const reply = (body, status = 200) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});
export const tick = () => new Promise(resolve => setImmediate(resolve));
export function deferred() { let resolve, reject; const promise = new Promise((yes, no) => {resolve = yes; reject = no;}); return {promise, resolve, reject}; }
export const requestId = '12345678-1234-4234-8234-123456789012';
export const revision = '12345678-1234-1234-8234-123456789013';
export const skillId = '12345678-1234-1234-8234-123456789014';
export const decision = {requestId, profile: 'alex-de', vacancyId: 7, context: {version: 'review-v1', hash: 'a'.repeat(64)}, decision: 'NEED_MORE_INFO', reasons: ['SALARY_UNKNOWN', 'OTHER']};
export const assessment = {action: 'skills_v2_assess', profile: 'alex-de', requestId, expectedRevision: revision, skillId,
  payload: {scale: 'v2.0', source: 'self', level: 0, classification: 'HARD', dictionaryVersion: 'dict-v1', from: []}};
export const override = {action: 'skills_v2_override', profile: 'alex-at', requestId, expectedRevision: revision,
  payload: {identity: '123', alternative: skillId, vacancyId: 7, sourceId: 9, sourceRevision: 'original', importance: 'PREFERRED'}};
