import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNavigation, routeFromHash } from '../../src/app/navigation.ts';
import { Browser, Storage } from './fixtures.mjs';

test('four hash routes, fallback, preserved query, Back/Forward and cleanup', () => {
  const browser = new Browser(), storage = new Storage(), navigation = createNavigation(browser, storage);
  const stop = navigation.connect();
  for (const value of ['#vacancies', '#skills', '#source-report', '#market-analysis']) assert.equal(routeFromHash(value), value.slice(1));
  assert.equal(routeFromHash(''), 'vacancies'); assert.equal(routeFromHash('#other'), 'vacancies');
  navigation.navigate('skills'); navigation.navigate('source-report'); browser.back();
  assert.equal(navigation.getSnapshot().route, 'skills'); browser.forward();
  assert.equal(navigation.getSnapshot().route, 'source-report');
  assert.equal(navigation.getSnapshot().query, '?skillId=keep');
  const generation = navigation.getSnapshot().generation; stop(); browser.back();
  assert.equal(navigation.getSnapshot().generation, generation);
});
test('sign-in-view return preserves original query/path and sort preference', () => {
  const browser = new Browser(), storage = new Storage(), navigation = createNavigation(browser, storage);
  storage.setItem('job-agent-vacancy-sort', 'OLDEST'); navigation.connect()();
  navigation.navigate('skills'); navigation.rememberSignIn(); navigation.navigate('vacancies');
  navigation.restoreSignIn();
  assert.equal(browser.location.hash, '#skills'); assert.equal(browser.location.search, '?skillId=keep');
  assert.equal(storage.getItem('sign-in-view'), null); assert.equal(storage.getItem('job-agent-vacancy-sort'), 'OLDEST');
  navigation.setProfile('alex-at'); assert.equal(navigation.getSnapshot().profile, 'alex-at');
  assert.throws(() => navigation.setProfile('ALL'));
});

test('root callback restores released Skills query fields without persisting OAuth parameters', () => {
  const browser = new Browser('https://local.test/?skillProfile=alex-at&assess=skill&skillVacancy=7&skillSource=9&skillContext=version&draft=zero&access_token=do-not-retain#skills');
  const storage = new Storage(), navigation = createNavigation(browser, storage);
  navigation.rememberSignIn(); assert.equal(storage.getItem('sign-in-view'), 'skills');
  assert.doesNotMatch(storage.getItem('job-agent-sign-in-query-v1'), /access_token|do-not-retain/);
  browser.history.replaceState(null, '', '/'); navigation.restoreSignIn();
  assert.equal(browser.location.hash, '#skills');
  const params = new URLSearchParams(browser.location.search);
  assert.equal(params.get('skillProfile'), 'alex-at'); assert.equal(params.get('skillContext'), 'version');
  assert.equal(params.get('draft'), 'zero'); assert.equal(params.has('access_token'), false);
  assert.equal(storage.getItem('job-agent-sign-in-query-v1'), null);
});
test('U3 corrupt return records clear only navigation metadata and warn once', async (t) => {
  const invalid = ['{bad', 'x'.repeat(8193), '[]', 'null', JSON.stringify({version: 2, search: ''}),
    JSON.stringify({version: 1}), JSON.stringify({version: 1, search: '', extra: true}),
    JSON.stringify({version: 1, search: 'access_token=private-value'})];
  for (const [index, raw] of invalid.entries()) await t.test('invalid record ' + index, () => {
    const browser = new Browser(), storage = new Storage(), notices = [];
    const navigation = createNavigation(browser, storage, message => notices.push(message));
    storage.setItem('sign-in-view', 'skills'); storage.setItem('job-agent-sign-in-query-v1', raw);
    storage.setItem('job-agent-pending-decision-v1:protected', 'decision-bytes');
    storage.setItem('job-agent-skills-pending-v1:protected', 'skills-bytes');
    storage.setItem('job-agent-vacancy-sort', 'OLDEST');
    const href = browser.location.href;
    assert.doesNotThrow(() => navigation.restoreSignIn()); navigation.restoreSignIn();
    assert.equal(browser.location.href, href); assert.equal(notices.length, 1);
    assert.doesNotMatch(notices[0], /private-value|access_token/);
    assert.equal(storage.getItem('sign-in-view'), null); assert.equal(storage.getItem('job-agent-sign-in-query-v1'), null);
    assert.equal(storage.getItem('job-agent-pending-decision-v1:protected'), 'decision-bytes');
    assert.equal(storage.getItem('job-agent-skills-pending-v1:protected'), 'skills-bytes');
    assert.equal(storage.getItem('job-agent-vacancy-sort'), 'OLDEST');
  });
});
test('U3 failed cleanup still warns once and never repeats restoration', () => {
  const browser = new Browser(), storage = new Storage(), notices = [];
  storage.setItem('sign-in-view', 'skills'); storage.setItem('job-agent-sign-in-query-v1', '{bad');
  storage.removeItem = () => { throw new DOMException('unavailable', 'SecurityError'); };
  const navigation = createNavigation(browser, storage, message => notices.push(message));
  const before = browser.location.href;
  for (let attempt = 0; attempt < 4; attempt++) assert.doesNotThrow(() => navigation.restoreSignIn());
  assert.equal(notices.length, 1); assert.equal(browser.location.href, before);
});
test('U2 oversized or failed query retention never restores an earlier query', () => {
  for (const failure of ['oversize', 'quota', 'cleanup']) {
    const browser = new Browser('https://local.test/?assess=' + (failure === 'oversize' ? 'x'.repeat(9000) : 'new-skill') + '#vacancies');
    const storage = new Storage(), notices = [];
    storage.setItem('sign-in-view', 'skills');
    storage.setItem('job-agent-sign-in-query-v1', JSON.stringify({version: 1, search: 'assess=old-skill'}));
    if (failure !== 'oversize') {
      const set = storage.setItem.bind(storage);
      storage.setItem = (key, value) => { if (key === 'job-agent-sign-in-query-v1') throw new DOMException('quota', 'QuotaExceededError'); set(key, value); };
    }
    if (failure === 'cleanup') storage.removeItem = () => { throw new DOMException('unavailable', 'SecurityError'); };
    const navigation = createNavigation(browser, storage, message => notices.push(message));
    assert.doesNotThrow(() => navigation.rememberSignIn());
    browser.history.replaceState(null, '', '/'); navigation.restoreSignIn();
    assert.equal(new URLSearchParams(browser.location.search).has('assess'), false);
    assert.equal(notices.length, 1);
    if (failure !== 'cleanup') assert.equal(storage.getItem('job-agent-sign-in-query-v1'), null);
  }
});
