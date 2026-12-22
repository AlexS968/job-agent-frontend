import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transformWithOxc} from 'vite';
import {decodePage, readDetails, readError, startRead} from '../../src/features/vacancies/api.ts';
import {readSort, saveSort, selectionFor, listUrl, changeFilter, dateRangeValid, filterKeys, initialPage, knownPages, nextPage, previousPage} from '../../src/features/vacancies/selection.ts';
import {listenForDateCommit} from '../../src/features/vacancies/dateCommit.ts';
import {grouped} from '../../src/features/vacancies/presentation.ts';
import {createRuntime} from '../../src/app/runtime.ts';
import {Browser, Storage, active, decision, owner, deferred, reply, tick} from '../ui1/fixtures.mjs';

const profile = 'alex-de';
const path = url => new URL(url, 'https://fixture.invalid');
const item = (vacancyId, extra = {}) => ({vacancyId, title: 'Engineer', ...extra});
const page = (extra = {}) => ({profile, offset: 0, total: 0, nextOffset: null, skills: 'NORMAL',
  skillsCounts: {normal: 0, excluded: 1}, items: [], ...extra});
const comparison = (extra = {}) => ({state: 'CURRENT', formulaVersion: 'v2.0', population: 'ACTIONABLE',
  section: 'BLOCKERS', score: 0, coverage: 0, ...extra});
const exclusion = {excluded: true, reason: 'MANDATORY_BLOCKER', blockerCount: 1, sourceId: 99,
  sourceRevision: 'current', calculationId: '9007199254740991', state: 'CURRENT'};
const card = item(1, {skillsExclusion: exclusion, reviewContext: {hash: 'context'}, comparison: comparison()});

test('selection defaults, all collections, DE/AT serialization, dates and reset contract', () => {
  for (const cohort of ['CURRENT', 'HISTORICAL', 'DECISIONS']) {
    const selection = selectionFor(cohort, 'DEFAULT');
    assert.equal(selection.skills, 'NORMAL');
    for (const key of filterKeys.filter(key => !['skills','sort','publishedFrom','publishedTo'].includes(key))) assert.equal(selection[key], 'ALL');
    for (const profile of ['alex-de', 'alex-at']) {
      const query = path(listUrl(profile, {...selection, skills: 'EXCLUDED', status: 'EXCLUDED', source: 'LINKEDIN',
        ownerDecision: 'NONE', availability: 'OPEN', geography: 'AUSTRIA', arrangement: 'REMOTE',
        reviewed: 'UNREVIEWED', sort: 'OLDEST', publication: 'KNOWN', publishedFrom: '2026-01-01', publishedTo: '2026-02-01'}, 3)).searchParams;
      assert.deepEqual(Object.fromEntries(query), {profile, cohort, skills: 'EXCLUDED', status: 'EXCLUDED', source: 'LINKEDIN',
        ownerDecision: 'NONE', availability: 'OPEN', geography: 'AUSTRIA', arrangement: 'REMOTE', reviewed: 'UNREVIEWED',
        sort: 'OLDEST', publication: 'KNOWN', publishedFrom: '2026-01-01', publishedTo: '2026-02-01', offset: '3', limit: '20'});
    }
    const bounds = {...selection, publishedFrom: '2026-03-01', publishedTo: '2026-01-01'};
    assert.equal(dateRangeValid(bounds), false);
    assert.deepEqual(changeFilter(bounds, 'publication', 'UNKNOWN'), {...selection, publication: 'UNKNOWN'});
    assert.deepEqual(selectionFor('CURRENT', 'DEFAULT'), {...selection, cohort: 'CURRENT'});
  }
});

test('sort preference accepts released values and falls back when absent, invalid or blocked', () => {
  const storage = new Storage();
  for (const value of ['DEFAULT', 'NEWEST', 'OLDEST', 'SKILL_MATCH']) {
    saveSort(storage, value);
    assert.equal(storage.getItem('job-agent-vacancy-sort'), value);
    assert.equal(readSort(storage), value);
  }
  saveSort(storage, 'invalid');
  assert.equal(readSort(storage), 'DEFAULT');
  saveSort(storage, null);
  assert.equal(storage.getItem('job-agent-vacancy-sort'), null);
  const unavailable = new Proxy(storage, {get() {throw new DOMException('blocked', 'SecurityError');}});
  assert.equal(readSort(unavailable), 'DEFAULT');
  assert.doesNotThrow(() => saveSort(unavailable, 'NEWEST'));
});

test('selected totals and bounded variable continuation are authoritative', () => {
  const counts = {normal: 6, excluded: 1};
  const first = decodePage(page({total: 6, skillsCounts: counts, nextOffset: 2, items: [item(1), item(2)]}), profile, 'NORMAL', 0);
  assert.equal(first.nextOffset, 2);
  const second = nextPage(initialPage, first.nextOffset);
  const third = nextPage(second, 5);
  assert.deepEqual(third, {offset:5, visited:[0,2]});
  assert.deepEqual(previousPage(third), second);
  assert.deepEqual(previousPage(second), initialPage);
  assert.equal(nextPage(third, null), third);

  assert.equal(path(listUrl(profile, selectionFor('CURRENT', 'DEFAULT'), first.nextOffset)).searchParams.get('offset'), '2');
  const final = decodePage(page({offset: 2, total: 6, skillsCounts: counts, items: [item(3)], pageLimitReached: true}), profile, 'NORMAL', 2);
  assert.equal(final.nextOffset, null);
  assert.equal(final.pageLimitReached, true);
  assert.deepEqual(decodePage(page(), profile, 'NORMAL', 0).items, []);
  assert.equal(decodePage(page({skills: 'EXCLUDED', items: [card], total: 1}), profile, 'EXCLUDED', 0).counts.excluded, 1);
  for (const wrong of [{items: null}, {items: [item(1), item(1)]}, {nextOffset: 20}, {skills: 'EXCLUDED'},
    {skillsCounts: {normal: 2, excluded: 1}}, {profile: 'alex-at'}, {offset: 20}]) {
    assert.throws(() => decodePage(page(wrong), profile, 'NORMAL', 0), /Invalid|inconsistent/);
  }
});

test('server classifications and grouping retain server order for mandatory zero, optional zero, OR, unknown and absent', () => {
  const normal = [
    item(2, {comparison: comparison({section:'FITS', score: 80}), skillsExclusion: {excluded: false, reason:'NO_MANDATORY_BLOCKER'}}),
    item(3, {comparison: comparison({section:'FITS', score: 100}), skillsExclusion: {excluded: false, reason:'NO_MANDATORY_BLOCKER'}}),
    item(4, {comparison: comparison({section:'INSUFFICIENT_DATA', score: null}), skillsExclusion: {excluded: false, reason:'CALCULATION_REQUIRED'}}),
    item(5, {comparison: {state:'NO_EVIDENCE', population:'ACTIONABLE', formulaVersion:'v2.0'}}),
    item(6, {...card, vacancyId: 6, countryEligibility: 'INCOMPATIBLE'}),
  ];
  const payload = decodePage(page({items: normal, total: normal.length, skillsCounts: {normal: normal.length, excluded: 1}}), profile, 'NORMAL', 0);
  assert.deepEqual(payload.items.map(row => row.vacancyId), [2,3,4,5,6]);
  assert.deepEqual(grouped(payload.items, 'DEFAULT').map(g => g.section), ['FITS', 'INSUFFICIENT_DATA', 'OTHER']);
  assert.deepEqual(grouped(payload.items, 'NEWEST').map(g => g.section), ['']);
  assert.deepEqual(grouped([item(8, {comparison:{state:'CURRENT'}})], 'SKILL_MATCH').map(g => g.section), ['']);
  assert.deepEqual(grouped([card], 'SKILL_MATCH').map(g => g.section), ['BLOCKERS']);
});

test('Details binds decimal calculation string and refreshes exact card after source change', async () => {
  const calls = [];
  const refreshed = item(1, {skillsExclusion: {...exclusion, sourceId: 100, excluded: false}});
  const api = {async read(url, decode) {
    calls.push(path(url).searchParams);
    const results = [page({items:[card]}), {scope:profile, action:'card', offset:0, state:'CONTEXT_CHANGED', reasonContext:'UPDATED', expectedCalculationId: exclusion.calculationId}, page({items:[refreshed]})];
    return decode(results[calls.length - 1]);
  }};
  const result = await readDetails(api, profile, card, new AbortController().signal);
  assert.deepEqual(result, {item: refreshed, updated: true, reason: null});
  assert.equal(calls[0].get('expectedCalculationId'), exclusion.calculationId);
  assert.equal(calls[1].get('expectedCalculationId'), exclusion.calculationId);
  assert.equal(calls[1].get('sourceId'), '99');
  assert.equal(calls[2].has('expectedCalculationId'), false);
  assert.ok(calls.every(call => call.get('profile') === profile));
});

test('obsolete successes and errors are fenced independently of transport cancellation', async () => {
  for (const lateOutcome of ['success','error']) {
    const old = deferred(), current = deferred(), published = [];
    let abandoned;
    const stop = startRead(signal => {abandoned = signal; return old.promise;}, entry => published.push(entry));
    stop();
    const cleanup = startRead(() => current.promise, entry => published.push(entry));
    current.resolve('Current selection');
    if (lateOutcome === 'error') old.reject(Error('Obsolete error'));
    else old.resolve('Obsolete success');
    await tick();
    assert.equal(abandoned.aborted, true);
    assert.deepEqual(published, [{data:'Current selection'}]);
    cleanup();
  }
});

test('active external cancellation is retryable, while local cancellation is silent', async () => {
  for (const [status, message] of [[400,/filters/],[401,/Sign in/],[403,/denied/],[413,/response limit/],[503,/unavailable/]]) {
    assert.match(readError(Object.assign(Error('http'), {status})), message);
  }
  assert.match(readError(new SyntaxError()), /Invalid vacancy response/);
  const entries = [];
  const append = value => entries.push(value);
  let externalSignal;
  startRead(async signal => {
    externalSignal = signal;
    throw new DOMException('', 'AbortError');
  }, append, true);
  const local = deferred();
  const dispose = startRead(() => local.promise, append, true);
  dispose();
  local.reject(new DOMException('disposed', 'AbortError'));
  startRead(async () => {throw Error('Temporary error');}, append);
  await tick();
  startRead(async () => page(), append);
  await tick();
  assert.equal(externalSignal.aborted, false);
  assert.deepEqual(entries, [{error:'This details read was interrupted. Retry details.'}, {error:'Temporary error'}, {data:page()}]);
});

test('actual shared transport reads through current profile without touching retained writes', async t => {
  const host = new Browser(), storage = new Storage(), requests = [];
  const key = 'job-agent-pending-decision-v1:' + encodeURIComponent(owner) + ':alex-de:7';
  const retained = JSON.stringify(decision, null, 2);
  storage.setItem(key, retained);
  const runtime = createRuntime({host, storage, events:host, request:async (url, init) => {
    requests.push([url, init?.method ?? 'GET']);
    if (url.startsWith('/vacancies?')) return reply(page({profile:path(url).searchParams.get('profile')}));
    return reply(url === '/config' ? {feedbackEnabled:true} : active);
  }});
  t.after(runtime.mount());
  await runtime.session.ensure();
  runtime.navigation.setProfile('alex-at');
  const result = await runtime.api.read(listUrl('alex-at', selectionFor('DECISIONS', 'NEWEST'), 0),
    value => decodePage(value, 'alex-at', 'NORMAL', 0));
  assert.deepEqual(result.items, []);
  assert.ok(requests.every(([,method]) => method === 'GET'));
  assert.equal(storage.getItem(key), retained);
});

test('actual React card and detail render stored facts, safe links, evidence and explicit zero', async t => {
  const urls = ['features/vacancies/VacancyCard.tsx', 'features/vacancies/Vacancies.tsx',
    'features/vacancies/decisions/DecisionEditor.tsx', 'features/vacancies/decisions/RecoveryPanel.tsx', 'features/vacancies/comparison/Comparison.tsx',
    'features/vacancies/comparison/Advisory.tsx']
    .map(name => new URL('../../src/' + name, import.meta.url));
  const sources = new Map(await Promise.all(urls.map(async url => {
    const filename = fileURLToPath(url);
    const source = await readFile(filename, 'utf8');
    const {code} = await transformWithOxc(source, filename, {jsx:{runtime:'automatic'}});
    return [url.href, code];
  })));
  const hooks = registerHooks({load(url, context, next) {
    return sources.has(url) ? {format:'module', source:sources.get(url), shortCircuit:true} : next(url, context);
  }});
  t.after(() => hooks.deregister());
  const {VacancyCard, DetailContent} = await import(urls[0]);
  const vacancy = {...card, title:'<script>Title</script>', url:'https://example.test/role', applicationUrl:'javascript:alert(1)',
    ownerDecision:'INTERESTED', sourceFacts:{salary:{minSalary:210000,maxSalary:300000,currency:'USD',period:'YEAR'},salaryEvidence:'USD range'},
    unknowns:['SALARY_NOT_COMPARABLE'], descriptionExcerpt:'<img onerror=alert(1)>'};
  const rendered = renderToStaticMarkup(createElement(VacancyCard, {item:vacancy, profile, api:{}, suspended:false}));
  for (const expected of [/&lt;script&gt;Title/, /target="_blank" rel="noopener noreferrer"/, /Interested/, /210,000–300,000 USD/, /cannot be compared/, /0\/100/, /Excluded by Skills/, /Details/]) assert.match(rendered, expected);
  assert.doesNotMatch(rendered, /javascript:|<script>|Save decision/);
  const detail = renderToStaticMarkup(createElement(DetailContent,{result:{item:vacancy,updated:true,reason:{state:'CURRENT',items:[{
    importance:'REQUIRED',eligibility:'BLOCKER',alternatives:[{id:'cpp',name:'C++',target:3,floor:2,evidence:[{text:'C++ required'}]}],assessed:{cpp:0},
  }]}}}));
  assert.match(detail, /Your assessment: 0/);
  assert.match(detail, /C\+\+ required/);
  assert.match(detail, /&lt;img onerror/);
  assert.match(detail, /USD range/);
  assert.match(detail, /current observation/);
  const {Vacancies} = await import(urls[1]);
  const storage = new Storage();
  saveSort(storage, 'OLDEST');
  const screen = renderToStaticMarkup(createElement(Vacancies, {profile:'alex-at', storage, api:{}}));
  assert.match(screen, /Historical archive/);
  assert.match(screen, /My decisions/);
  assert.match(screen, /Excluded by Skills/);
  assert.match(screen, /value="OLDEST" selected=""/);
  assert.match(screen, /Loading vacancies/);
  assert.match(screen, /Austria evaluation profile/);
});

test('profile change fences an in-flight read through the real UI-1 runtime', async t => {
  const host = new Browser(), pendingRead = deferred(), sent = deferred(), storage = new Storage();
  const runtime = createRuntime({host, storage, events:host, request:async url => {
    if (url.startsWith('/vacancies?')) {
      const current = path(url).searchParams.get('profile');
      if (current === 'alex-de') {sent.resolve(); return pendingRead.promise;}
      return reply(page({profile:current}));
    }
    return reply(url === '/config' ? {feedbackEnabled:true} : active);
  }});
  t.after(runtime.mount());
  await runtime.session.ensure();
  const selection = selectionFor('CURRENT', 'DEFAULT');
  const stale = runtime.api.read(listUrl(profile, selection, 0), value => decodePage(value, profile, 'NORMAL', 0));
  const rejected = assert.rejects(stale);
  await sent.promise;
  runtime.navigation.setProfile('alex-at');
  pendingRead.resolve(reply(page({items:[item(1)],total:1,skillsCounts:{normal:1,excluded:0}})));
  await rejected;
  const result = await runtime.api.read(listUrl('alex-at', selection, 0), value => decodePage(value, 'alex-at', 'NORMAL', 0));
  assert.deepEqual(result.items, []);
});

test('concurrent Details supersede the shared Skills slot during wake-up and retry explicitly', {timeout: 5000}, async t => {
  const first = card;
  const second = item(2, {...card, vacancyId: 2, reviewContext:{hash:'second'},
    skillsExclusion:{...exclusion, sourceId: 100, sourceRevision:'other', calculationId:'1000'}});
  const byId = new Map([[1, first], [2, second]]);
  const host = new Browser(), storage = new Storage(), waking = deferred();
  const exactReads = [], evidenceReads = [];
  const runtime = createRuntime({host, storage, events:host, request:async url => {
    if (!url.startsWith('/vacancies?')) return reply(url === '/config' ? {feedbackEnabled:true} : active);
    const query = path(url).searchParams;
    const id = Number(query.get('vacancyId'));
    const vacancy = byId.get(id);
    assert.ok(vacancy);
    assert.equal(query.get('profile'), profile);
    const expected = vacancy.skillsExclusion;
    assert.equal(query.get('expectedCalculationId'), expected.calculationId);
    if (query.get('view') !== 'skills') {
      exactReads.push(id);
      return reply(page({items:[vacancy]}));
    }
    assert.equal(query.get('sourceId'), String(expected.sourceId));
    evidenceReads.push(id);
    if (evidenceReads.length === 1) return reply({code:'DATABASE_RESUMING'}, 503);
    return reply({scope:profile, action:'card', offset:0, state:'CURRENT', reasonContext:'UNCHANGED', expectedCalculationId:expected.calculationId,
      identity:expected.calculationId, sourceId:expected.sourceId, sourceRevision:expected.sourceRevision,
      skillsExclusion:expected, items:[{unresolved:{text:'Evidence for vacancy ' + id}}]});
  }});
  t.after(runtime.mount());
  t.after(runtime.subscribe(() => { if (runtime.getSnapshot().waking) waking.resolve(); }));
  await runtime.session.ensure();
  const results = [];
  function open(vacancy) {
    const complete = deferred();
    let signal;
    const stop = startRead(current => {
      signal = current;
      return readDetails(runtime.api, profile, vacancy, current);
    }, value => {
      results.push({vacancy:vacancy.vacancyId, value});
      complete.resolve(value);
    }, true);
    t.after(stop);
    return {result:complete.promise, signal};
  }
  const a = open(first);
  await waking.promise;
  assert.deepEqual(evidenceReads, [1]);
  assert.deepEqual(results, []);
  const b = open(second);
  const [interrupted, loaded] = await Promise.all([a.result, b.result]);
  assert.equal(a.signal.aborted, false);
  assert.match(interrupted.error, /Retry details/);
  assert.equal(loaded.data.item.vacancyId, 2);
  assert.equal(loaded.data.reason.items[0].unresolved.text, 'Evidence for vacancy 2');
  assert.deepEqual(evidenceReads, [1,2]);
  assert.deepEqual(exactReads, [1,2]);
  const retried = await open(first).result;
  assert.equal(retried.data.item.vacancyId, 1);
  assert.equal(retried.data.reason.items[0].unresolved.text, 'Evidence for vacancy 1');
  assert.deepEqual(evidenceReads, [1,2,1]);
  assert.deepEqual(exactReads, [1,2,1]);
  assert.equal(results.length, 3);
});

class DateFieldFixture extends EventTarget {
  value = '';
  disabled = false;
  validity = {valid:true};
  edit(value) { this.value = value; this.dispatchEvent(new Event('input')); }
  commit() { this.dispatchEvent(new Event('change')); }
}

test('date input commits once at native change and preserves clearing and inclusive ranges', () => {
  let selected = selectionFor('CURRENT', 'DEFAULT');
  const field = new DateFieldFixture(), requests = [], selections = [];
  const dispose = listenForDateCommit(field, selected.publishedFrom, value => {
    selected = changeFilter(selected, 'publishedFrom', value);
    selections.push(selected);
    if (dateRangeValid(selected)) requests.push(path(listUrl(profile, selected, initialPage.offset)).searchParams);
  });
  field.edit('0002-01-01');
  field.edit('0202-01-01');
  field.edit('2026-01-01');
  assert.deepEqual(requests, []);
  field.commit();
  field.commit();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].get('publishedFrom'), '2026-01-01');
  assert.equal(requests[0].get('offset'), '0');
  selected = changeFilter(selected, 'publishedTo', '2026-02-01');
  field.edit('2026-03-01');
  field.commit();
  assert.equal(selections.at(-1).publishedFrom, '2026-03-01');
  assert.equal(dateRangeValid(selections.at(-1)), false);
  assert.equal(requests.length, 1);
  field.edit('');
  field.commit();
  assert.equal(requests[1].get('publishedFrom'), '');
  assert.equal(requests[1].get('publishedTo'), '2026-02-01');
  dispose();
});

test('date field teardown, reset and UNKNOWN cannot commit a discarded draft', () => {
  const previous = {...selectionFor('HISTORICAL', 'OLDEST'), publishedFrom:'2026-01-01', publishedTo:'2026-02-01'};
  const field = new DateFieldFixture(), commits = [];
  const dispose = listenForDateCommit(field, previous.publishedFrom, value => commits.push(value));
  field.edit('2027-01-01');
  dispose();
  field.commit();
  assert.deepEqual(commits, []);
  const reset = selectionFor('CURRENT', 'DEFAULT');
  const unknown = changeFilter(previous, 'publication', 'UNKNOWN');
  assert.deepEqual([reset.publishedFrom,reset.publishedTo,unknown.publishedFrom,unknown.publishedTo], ['','','','']);
  const next = new DateFieldFixture();
  const cleanup = listenForDateCommit(next, unknown.publishedFrom, value => commits.push(value));
  next.disabled = true;
  next.edit('2027-01-01');
  next.commit();
  next.disabled = false;
  next.validity.valid = false;
  next.commit();
  assert.deepEqual(commits, []);
  cleanup();
});

test('numbered pages use the exact server offsets of short pages', () => {
  const page = nextPage(nextPage(initialPage, 2), 5);
  assert.deepEqual(knownPages(page, 8).map(position => position.offset), [0, 2, 5, 8]);
  assert.deepEqual(knownPages(page, null).map(position => position.offset), [0, 2, 5]);
  assert.deepEqual(knownPages(page, null)[1], {offset: 2, visited: [0]});
});
