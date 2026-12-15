import { test } from 'node:test';
import assert from 'node:assert/strict';
import { acquireSessionStorage } from '../../src/app/browser-storage.ts';
import { createRuntime } from '../../src/app/runtime.ts';
import { Browser, Storage, active, reply, owner, decision, assessment } from './fixtures.mjs';

const retentionMessage = 'Pending decision may not have been retained. Check session storage before retrying. No request was sent.';

test('V1 acquisition catches a throwing sessionStorage getter; every adapter operation fails explicitly', () => {
  let acquisitions = 0;
  const host = {get sessionStorage() {acquisitions++; throw new DOMException('synthetic blocked storage', 'SecurityError');}};
  const storage = acquireSessionStorage(host);
  assert.equal(acquisitions, 1);
  for (const action of [() => storage.length, () => storage.getItem('key'), () => storage.setItem('key', 'value'),
    () => storage.key(0), () => storage.removeItem('key'), () => storage.clear()]) {
    assert.throws(action, {name: 'SecurityError', message: 'Session storage is unavailable.'});
  }
  assert.ok(Object.isFrozen(storage));
});
test('V1 actual acquisition boundary permits runtime mount and one login but no decision/Skills reservation or POST', async (t) => {
  const host = new Browser(); let acquisitions = 0, logins = 0, writes = 0;
  Object.defineProperty(host, 'sessionStorage', {get() {acquisitions++; throw new DOMException('blocked', 'SecurityError');}});
  const storage = acquireSessionStorage(host);
  const app = createRuntime({host, events: host, storage, request: async url => {
    if (url === '/auth/login') {logins++; return reply({url: 'https://issuer.example.test/login'});}
    if (url === '/feedback') {writes++; throw Error('A write must not be sent');}
    return reply(url === '/config' ? {feedbackEnabled: true} : active);
  }});
  t.after(app.mount()); await app.session.ensure();
  assert.equal(acquisitions, 1); assert.equal(app.session.getSnapshot().state, 'active');
  assert.equal(await app.signIn(), 'https://issuer.example.test/login'); assert.equal(logins, 1);
  assert.match(app.getSnapshot().returnNotice, /return link could not be saved/);
  await app.session.ensure();
  await assert.rejects(async () => app.api.submit(app.pending.reserveDecision(decision)), {message: retentionMessage});
  await assert.rejects(async () => app.api.submit(app.pending.reserveSkills(assessment)), {name: 'SecurityError'});
  assert.equal(writes, 0); assert.equal(logins, 1);
});
test('V1 normal acquisition returns the original durable store and preserves reservation/confirmation', async (t) => {
  const host = new Browser(), durable = new Storage(); let acquisitions = 0, writes = 0;
  durable.setItem('job-agent-vacancy-sort', 'OLDEST');
  Object.defineProperty(host, 'sessionStorage', {get() {acquisitions++; return durable;}});
  const storage = acquireSessionStorage(host); assert.equal(storage, durable);
  const app = createRuntime({host, events: host, storage, request: async (url, init) => {
    if (url === '/feedback') {writes++; return reply({...JSON.parse(init.body), reviewed: true, feedbackId: 1});}
    return reply(url === '/config' ? {feedbackEnabled: true} : active);
  }});
  t.after(app.mount()); await app.session.ensure();
  const lease = app.pending.reserveDecision(decision);
  assert.equal(durable.getItem(lease.key), lease.serialized);
  await app.api.submit(lease); assert.equal(writes, 1); assert.equal(durable.getItem(lease.key), null);
  assert.equal(durable.getItem('job-agent-vacancy-sort'), 'OLDEST'); assert.equal(acquisitions, 1);
});
test('V2 write success plus failed readback reports uncertainty, preserves bytes and allows only explicit exact retry', async (t) => {
  const host = new Browser(), durable = new Storage(), bodies = [];
  const key = 'job-agent-pending-decision-v1:' + encodeURIComponent(owner) + ':alex-de:7';
  durable.setItem('job-agent-vacancy-sort', 'NEWEST');
  durable.setItem('job-agent-skills-pending-v1:foreign', 'untouched');
  const oldKey = key.slice(0, -1) + '99'; durable.setItem(oldKey, JSON.stringify({...decision, vacancyId: 99}));
  const original = [...durable.data], get = durable.getItem.bind(durable), set = durable.setItem.bind(durable);
  let readbackUnavailable = false;
  durable.setItem = (name, value) => {set(name, value); if (name === key) readbackUnavailable = true;};
  durable.getItem = name => {if (name === key && readbackUnavailable) throw new DOMException('readback unavailable', 'SecurityError'); return get(name);};
  Object.defineProperty(host, 'sessionStorage', {get() {return durable;}});
  const app = createRuntime({host, events: host, storage: acquireSessionStorage(host), request: async (url, init) => {
    if (url === '/feedback') {bodies.push(init.body); return reply({...JSON.parse(init.body), reviewed: true, feedbackId: 2});}
    return reply(url === '/config' ? {feedbackEnabled: true} : active);
  }});
  t.after(app.mount()); await app.session.ensure();
  await assert.rejects(async () => app.api.submit(app.pending.reserveDecision(decision)), {message: retentionMessage});
  assert.equal(bodies.length, 0);
  const retainedBytes = durable.data.get(key); assert.equal(retainedBytes, JSON.stringify(decision));
  for (const [name, value] of original) assert.equal(durable.data.get(name), value);
  readbackUnavailable = false;
  const lease = app.pending.decision('alex-de', 7); assert.equal(lease.serialized, retainedBytes);
  assert.equal(lease.request.requestId, decision.requestId);
  await app.api.submit(lease); assert.deepEqual(bodies, [retainedBytes]); assert.equal(durable.data.has(key), false);
  for (const [name, value] of original) assert.equal(durable.data.get(name), value);
});
