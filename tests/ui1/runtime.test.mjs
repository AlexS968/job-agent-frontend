import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRuntime } from '../../src/app/runtime.ts';
import { decodeConfig } from '../../src/api/config.ts';
import { Browser, Storage, active, reply, assessment, tick } from './fixtures.mjs';

test('shared runtime sign-in return, config and repeated mount keep unresolved storage', async () => {
  const host = new Browser(), storage = new Storage();
  storage.setItem('sign-in-view', 'skills'); storage.setItem('job-agent-vacancy-sort', 'OLDEST');
  const app = createRuntime({host, events: host, storage, request: async url => reply(url === '/config' ? {feedbackEnabled: false} : active)});
  let stop = app.mount(); await app.session.ensure(); await tick();
  assert.equal(app.navigation.getSnapshot().route, 'skills'); assert.equal(app.getSnapshot().config.feedbackEnabled, false);
  const lease = app.pending.reserveSkills(assessment); stop(); assert.equal(storage.getItem(lease.key), lease.serialized);
  stop = app.mount(); await app.session.ensure(); assert.equal(app.pending.skills().serialized, lease.serialized); stop();
  assert.equal(storage.getItem('job-agent-vacancy-sort'), 'OLDEST');
});
test('failed config is visible and decoder rejects untyped flag', async () => {
  const host = new Browser(), app = createRuntime({host, events: host, storage: new Storage(), request: async url => url === '/config' ? reply({}, 503) : reply(active)});
  const stop = app.mount(); await app.session.ensure(); await tick(); assert.match(app.getSnapshot().configError, /unavailable/); stop();
  assert.throws(() => decodeConfig({feedbackEnabled: 'true'}));
});

test('U2 oversize/quota/unavailable return storage permits exactly one login and exposes a safe notice', async (t) => {
  for (const failure of ['oversize', 'quota', 'unavailable']) await t.test(failure, async () => {
    const host = new Browser('https://local.test/?assess=' + (failure === 'oversize' ? 'x'.repeat(9000) : 'private-skill') + '#skills');
    const storage = new Storage(); let logins = 0;
    storage.setItem('job-agent-sign-in-query-v1', JSON.stringify({version: 1, search: 'assess=old-skill'}));
    const app = createRuntime({host, events: host, storage, request: async url => {
      if (url === '/auth/login') {logins++; return reply({url: 'https://issuer.example.test/login'});}
      return reply(url === '/config' ? {feedbackEnabled: true} : active);
    }});
    const stop = app.mount(); await app.session.ensure(); await tick();
    if (failure === 'quota') storage.setItem = () => {throw new DOMException('quota', 'QuotaExceededError');};
    if (failure === 'unavailable') for (const method of ['getItem', 'setItem', 'removeItem']) storage[method] = () => {throw new DOMException('unavailable', 'SecurityError');};
    assert.equal(await app.signIn(), 'https://issuer.example.test/login'); assert.equal(logins, 1);
    assert.match(app.getSnapshot().returnNotice, /return link could not be saved/);
    assert.doesNotMatch(app.getSnapshot().returnNotice, /private-skill|old-skill/);
    if (failure !== 'unavailable') assert.equal(storage.data.has('job-agent-sign-in-query-v1'), false);
    host.history.replaceState(null, '', '/'); await app.session.ensure();
    assert.equal(host.location.search, ''); stop();
  });
});
test('U3 repeated active notifications with failed cleanup do not repeat corrupt-record notices or block authentication', async () => {
  const host = new Browser(), storage = new Storage();
  storage.setItem('sign-in-view', 'skills'); storage.setItem('job-agent-sign-in-query-v1', '{broken');
  storage.setItem('job-agent-skills-pending-v1:protected', 'untouched');
  storage.removeItem = () => {throw new DOMException('unavailable', 'SecurityError');};
  const app = createRuntime({host, events: host, storage, request: async url => reply(url === '/config' ? {feedbackEnabled: true} : active)});
  let notices = 0, prior = '';
  const unsubscribe = app.subscribe(() => {const current = app.getSnapshot().returnNotice; if (current && current !== prior) {notices++; prior = current;}});
  const before = host.location.href, stop = app.mount(); await app.session.ensure(); await tick();
  await app.session.ensure(); await app.session.ensure();
  assert.equal(app.session.getSnapshot().state, 'active'); assert.equal(notices, 1);
  assert.equal(host.location.href, before); assert.equal(storage.data.get('job-agent-skills-pending-v1:protected'), 'untouched');
  stop(); unsubscribe();
});
