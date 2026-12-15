import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRuntime } from '../../src/app/runtime.ts';
import { createReadRecovery } from '../../src/api/released-read-recovery.mjs';
import { Browser, Storage, active, reply, deferred, tick, assessment, revision, owner, decision } from './fixtures.mjs';

async function runtime(t, handler) {
  const browser = new Browser(), storage = new Storage();
  const app = createRuntime({host: browser, events: browser, storage, request: async (url, init) => {
    if (url === '/session') return reply(active);
    if (url === '/config') return reply({feedbackEnabled: true});
    return handler(url, init);
  }});
  t.after(app.mount()); await app.session.ensure(); return {app, browser, storage};
}
test('per-read AbortSignal cancels HTTP and never retries a cancelled operation', async (t) => {
  const started = deferred(); let calls = 0;
  const {app} = await runtime(t, (_url, init) => {
    calls++; started.resolve();
    return new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('stop', 'AbortError')), {once: true}));
  });
  const controller = new AbortController(), read = app.api.read('/vacancies?profile=alex-de', body => body, controller.signal);
  await started.promise; controller.abort(); await assert.rejects(read, {name: 'AbortError'}); assert.equal(calls, 1);
});
test('external cancellation fences json even after the response is delivered', async () => {
  const recovery = createReadRecovery({fetcher: async () => reply({private: true})});
  const controller = new AbortController(); const response = await recovery.read('/quality', {signal: controller.signal});
  controller.abort(); await assert.rejects(response.json(), {name: 'AbortError'}); recovery.cancel();
});
test('profile/navigation changes reject late data even when the network ignores abort', async (t) => {
  const network = deferred(), started = deferred(); let decoded = false;
  const {app} = await runtime(t, () => {started.resolve(); return network.promise;});
  const read = app.api.read('/vacancies?profile=alex-de', body => {decoded = true; return body;});
  await started.promise; app.navigation.setProfile('alex-at'); network.resolve(reply({items: ['old']}));
  await assert.rejects(read); assert.equal(decoded, false);
});
test('independent concurrent reads share one active HTTP attempt', async (t) => {
  const release = deferred(), started = deferred(); let activeReads = 0, maximum = 0;
  const {app} = await runtime(t, async url => {
    activeReads++; maximum = Math.max(maximum, activeReads);
    if (url === '/quality') {started.resolve(); await release.promise;}
    activeReads--; return reply({path: url});
  });
  const first = app.api.read('/quality', body => body); await started.promise;
  const second = app.api.read('/yield', body => body); await tick();
  assert.equal(maximum, 1); release.resolve(); await Promise.all([first, second]); assert.equal(maximum, 1);
});
test('uncertain write remains exact across retry and confirmed replay clears only its record', async (t) => {
  const posts = []; let fail = true;
  const {app, storage} = await runtime(t, (url, init) => {
    assert.equal(url, '/feedback'); posts.push(init);
    if (fail) throw TypeError('uncertain send');
    return reply({saved: true, request: JSON.parse(init.body), revision, replayed: true});
  });
  const lease = app.pending.reserveSkills(assessment), bytes = lease.serialized;
  await assert.rejects(app.api.submit(lease), {code: 'WRITE_UNCONFIRMED'});
  assert.equal(app.pending.skills().serialized, bytes); assert.equal(posts.length, 1);
  fail = false; await app.api.submit(lease);
  assert.equal(posts.length, 2); assert.equal(posts[0].body, bytes); assert.equal(posts[1].body, bytes);
  assert.equal(posts[1].headers['X-CSRF-Token'], active.csrf); assert.equal(app.pending.skills(), null);
  assert.doesNotMatch(JSON.stringify([...storage.data]), /synthetic-csrf/);
});
test('a successful HTTP status or matching current fields alone does not confirm a write', async (t) => {
  const {app} = await runtime(t, () => reply({saved: true, revision, level: 0}));
  const lease = app.pending.reserveSkills(assessment);
  await assert.rejects(app.api.submit(lease)); assert.equal(app.pending.skills().serialized, lease.serialized);
});
test('late successful write cannot clear retained state after a profile change; duplicate submit is fenced', async (t) => {
  const response = deferred(), started = deferred(); let posts = 0;
  const {app} = await runtime(t, () => {posts++; started.resolve(); return response.promise;});
  const lease = app.pending.reserveSkills(assessment), send = app.api.submit(lease); await started.promise;
  await assert.rejects(app.api.submit(lease), /already/);
  app.navigation.setProfile('alex-at'); response.resolve(reply({saved: true, revision, request: assessment}));
  await assert.rejects(send, {code: 'WRITE_UNCONFIRMED'});
  assert.equal(posts, 1); assert.equal(app.pending.skills().serialized, lease.serialized);
});
test('read URL validation preserves API route boundary', async (t) => {
  const {app} = await runtime(t, () => {throw Error('must not fetch');});
  for (const url of ['https://outside.test/vacancies', '//outside.test/vacancies', '/auth/login', '/skills']) await assert.rejects(app.api.read(url, body => body));
});

test('JSON authorization and non-JSON failures preserve HTTP status without a write replay', async (t) => {
  let posts = 0;
  const {app} = await runtime(t, url => {
    if (url === '/feedback') {posts++; return new Response('denied', {status: 403});}
    if (url === '/quality') return reply({code: 'FORBIDDEN'}, 403);
    return new Response('denied', {status: 403});
  });
  await assert.rejects(app.api.read('/quality', body => body), error => error.status === 403 && error.body.code === 'FORBIDDEN');
  await assert.rejects(app.api.read('/yield', body => body), error => error.status === 403);
  const lease = app.pending.reserveSkills(assessment);
  await assert.rejects(app.api.submit(lease), error => error.code === 'WRITE_UNCONFIRMED' && error.status === 403);
  assert.equal(posts, 1); assert.equal(app.pending.skills().serialized, lease.serialized);
});

test('U1 malformed discovery never leases an alias or submits a POST', async (t) => {
  let posts = 0;
  const {app, storage} = await runtime(t, () => {posts++; throw Error('must not POST');});
  const prefix = 'job-agent-pending-decision-v1:' + encodeURIComponent(owner) + ':alex-de:';
  storage.setItem(prefix + '007', JSON.stringify(decision)); storage.setItem(prefix + '7', JSON.stringify(decision));
  const before = [...storage.data];
  await assert.rejects(async () => { for (const lease of app.pending.listDecisions('alex-de')) await app.api.submit(lease); }, /identity needs review/);
  assert.equal(posts, 0); assert.deepEqual([...storage.data], before);
});
test('U5 quota/unavailable decision storage returns a controlled error, preserves data and sends zero POSTs', async (t) => {
  for (const failure of ['quota', 'get', 'length', 'key']) await t.test(failure, async subtest => {
    let posts = 0;
    const {app, storage} = await runtime(subtest, () => {posts++; throw Error('must not POST');});
    storage.setItem('job-agent-vacancy-sort', 'OLDEST');
    storage.setItem('job-agent-skills-pending-v1:foreign', 'untouched');
    const prefix = 'job-agent-pending-decision-v1:' + encodeURIComponent(owner) + ':alex-de:';
    storage.setItem(prefix + '99', JSON.stringify({...decision, vacancyId: 99}));
    const before = [...storage.data];
    const unavailable = () => {throw new DOMException('synthetic unavailable', failure === 'quota' ? 'QuotaExceededError' : 'SecurityError');};
    if (failure === 'quota') storage.setItem = unavailable;
    if (failure === 'get') storage.getItem = unavailable;
    if (failure === 'length') Object.defineProperty(storage, 'length', {get: unavailable});
    if (failure === 'key') storage.key = unavailable;
    await assert.rejects(async () => { const lease = app.pending.reserveDecision(decision); await app.api.submit(lease); }, /may not have been retained.*No request was sent/);
    assert.equal(posts, 0); assert.deepEqual([...storage.data], before);
  });
});
