import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSessionOwner } from '../../src/session/owner.ts';
import { Browser, active, reply, deferred, tick } from './fixtures.mjs';

test('one bootstrap flight; StrictMode attach/detach/attach ignores obsolete completion', async () => {
  const browser = new Browser(), old = deferred(); let calls = 0;
  const session = createSessionOwner({events: browser, request: async () => ++calls === 1 ? old.promise : reply(active)});
  const first = session.connect(); first(); first(); const stop = session.connect();
  await session.ensure(); old.resolve(reply({...active, subject: 'obsolete'})); await tick();
  assert.equal(session.getSnapshot().owner, JSON.stringify([active.issuer, active.subject]));
  assert.equal(calls, 2); stop(); assert.equal(session.getSnapshot().owner, undefined);
});
test('concurrent subscribers clean up whichever disconnects last', async () => {
  let requests = 0; const browser = new Browser();
  const session = createSessionOwner({events: browser, request: async () => {requests++; return reply(active);}});
  const first = session.connect(), second = session.connect(); await session.ensure();
  assert.equal(requests, 1); first(); assert.equal(session.getSnapshot().state, 'active'); second();
  browser.dispatchEvent(new Event('focus')); await tick(); assert.equal(requests, 1);
  assert.equal(session.getSnapshot().owner, undefined);
});
test('refresh uncertainty reconciles once; no refresh replay', async () => {
  let sessions = 0, refreshes = 0;
  const session = createSessionOwner({events: new Browser(), request: async (url, init) => {
    if (url === '/auth/refresh') {refreshes++; assert.equal(init.headers['X-CSRF-Token'], active.csrf); throw TypeError('lost response');}
    return reply(++sessions === 1 ? {...active, state: 'REFRESH_REQUIRED'} : active);
  }});
  const stop = session.connect(); await session.ensure();
  assert.equal(session.getSnapshot().state, 'active'); assert.equal(refreshes, 1); assert.equal(sessions, 2); stop();
});
test('account replacement and cross-tab logout clear the verified owner', async () => {
  let metadata = active, listener, closed = false;
  const channel = {addEventListener(_type, value) {listener = value;}, removeEventListener() {listener = undefined;}, close() {closed = true;}, postMessage() {}};
  const session = createSessionOwner({events: new Browser(), channel: () => channel, request: async () => reply(metadata)});
  const stop = session.connect(); await session.ensure(); const before = session.getSnapshot().generation;
  metadata = {...active, subject: 'next-owner'}; await session.ensure();
  assert.ok(session.getSnapshot().generation > before); assert.match(session.getSnapshot().owner, /next-owner/);
  listener({data: 'ended'}); assert.equal(session.getSnapshot().owner, undefined); stop(); assert.ok(closed);
});
test('logout failure clears private authority but retains actionable retry; login uses released intent', async () => {
  const calls = []; let fail = true;
  const session = createSessionOwner({events: new Browser(), request: async (url, init) => {
    calls.push({url, init});
    if (url === '/logout') return reply({}, fail ? 503 : 200);
    if (url === '/auth/login') return reply({url: 'https://issuer.example.test/login'});
    return reply(active);
  }});
  const stop = session.connect(); await session.ensure();
  await assert.rejects(session.logout()); assert.equal(session.getSnapshot().owner, undefined); assert.equal(session.getSnapshot().logoutUnconfirmed, true);
  fail = false; await session.logout(); assert.equal(session.getSnapshot().logoutUnconfirmed, false);
  assert.equal(await session.login(), 'https://issuer.example.test/login');
  const call = calls.find(value => value.url === '/auth/login');
  assert.equal(call.init.headers['X-Job-Agent-Intent'], 'login'); assert.equal(call.init.body, '{}'); stop();
});
test('session expiry clears owner and advances generation', async () => {
  const expires = Math.floor(Date.now()/1000) + 1;
  const session = createSessionOwner({events: new Browser(), request: async () => reply({...active, expires})});
  const stop = session.connect(); await session.ensure(); const generation = session.getSnapshot().generation;
  await new Promise(resolve => setTimeout(resolve, 1100));
  assert.equal(session.getSnapshot().owner, undefined); assert.ok(session.getSnapshot().generation > generation); stop();
});

test('session retry is offered after a failed check and cleared on a normal signed-out response', async () => {
  let unavailable = true;
  const session = createSessionOwner({events: new Browser(), request: async () => {
    if (unavailable) throw TypeError('service unavailable');
    return reply({state: 'ENDED'});
  }});
  const stop = session.connect();
  await assert.rejects(session.ensure());
  await tick();
  assert.equal(session.getSnapshot().state, 'signed-out');
  assert.equal(session.getSnapshot().checkFailed, true);
  unavailable = false;
  await session.ensure();
  assert.equal(session.getSnapshot().state, 'signed-out');
  assert.equal(session.getSnapshot().checkFailed, false);
  stop();
});
