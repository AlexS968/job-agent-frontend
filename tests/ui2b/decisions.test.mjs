import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transformWithOxc} from 'vite';
import {createRuntime} from '../../src/app/runtime.ts';
import {startRead} from '../../src/features/vacancies/api.ts';
import {listUrl, selectionFor} from '../../src/features/vacancies/selection.ts';
import {buildRequest, decisionAffectsList, decodeHistory, newDraft, readHistory} from '../../src/features/vacancies/decisions/contract.ts';
import {createDecisions} from '../../src/features/vacancies/decisions/coordinator.ts';
import {Browser, Storage, active, decision, owner, deferred, reply, tick} from '../ui1/fixtures.mjs';

const profile = 'alex-de';
const vacancy = {vacancyId:7,title:'Engineer',reviewContext:decision.context};
const recent = {...vacancy, reviewContext:{version:'review-v1',hash:'b'.repeat(64)},ownerDecision:'NOT_INTERESTED',ownerReasons:['OTHER']};
const signal = () => new AbortController().signal;
const key = (who = owner, scope = profile, id = 7) => 'job-agent-pending-decision-v1:' + encodeURIComponent(who) + ':' + scope + ':' + id;
const skillKey = 'job-agent-skills-pending-v1:' + encodeURIComponent(owner);
const interested = newDraft('INTERESTED');
const saved = (req, id = 101) => ({reviewed:true, feedbackId:id, decision:req.decision, context:req.context,
  reasons:req.reasons ?? [req.reason].filter(Boolean)});

async function setup(t, respond, {enabled = true, storage = new Storage()} = {}) {
  const calls = [], host = new Browser();
  const runtime = createRuntime({host,events:host,storage,request:async (url,options) => {
    const target = new URL(url,'https://test.invalid');
    calls.push({target,options});
    if (url === '/config') return reply({feedbackEnabled:enabled});
    if (url === '/session') return reply(active);
    if (url === '/logout') return reply({ok:true});
    return respond(target,options);
  }});
  t.after(runtime.mount());
  await runtime.session.ensure();
  const service = scope => {
    const epoch = runtime.navigation.getSnapshot().generation, generation = runtime.session.getSnapshot().generation;
    let issued = 0;
    return createDecisions({profile:scope, api:runtime.api, pending:runtime.pending,
      current:() => {
        const session = runtime.session.getSnapshot(), nav = runtime.navigation.getSnapshot();
        return session.state === 'active' && session.owner === owner && session.generation === generation &&
          nav.profile === scope && nav.generation === epoch && nav.route === 'vacancies';
      },
      writable:() => runtime.getSnapshot().config?.feedbackEnabled === true,
      uuid:() => '12345678-1234-4234-8234-' + String(++issued).padStart(12,'0'),
    });
  };
  return {runtime,storage,calls,host,service:service(profile),newService:service,
    writes:() => calls.filter(({target}) => target.pathname === '/feedback')};
}

test('new decisions preserve released scalar and canonical array shapes and reject invalid choices', () => {
  const make = draft => buildRequest(vacancy,profile,draft,()=>decision.requestId);
  assert.equal(make(interested).reason,null);
  assert.equal(make({choice:'NOT_INTERESTED',reasons:['SALARY']}).reason,'SALARY');
  assert.deepEqual(make({choice:'NEED_MORE_INFO',reasons:['OTHER','SALARY_UNKNOWN']}).reasons,['SALARY_UNKNOWN','OTHER']);
  for (const draft of [newDraft(),newDraft('NOT_INTERESTED'),newDraft('NEED_MORE_INFO'),
    {choice:'NEED_MORE_INFO',reasons:['SALARY']},{choice:'INTERESTED',reasons:['OTHER']},
    {choice:'NOT_INTERESTED',reasons:['SALARY','OTHER']},{choice:'NEED_MORE_INFO',reasons:['OTHER','OTHER']}]) {
    assert.throws(() => make(draft));
  }
  assert.deepEqual(newDraft('NEED_MORE_INFO').reasons,[]);
  assert.throws(() => buildRequest({...vacancy,reviewContext:null},profile,interested,()=>decision.requestId),/context/);
});

test('one reservation before POST, duplicate clicks coalesce, confirmed item and history update together',async t => {
  const post = deferred(), seen = deferred();
  const env = await setup(t, (_url,options) => {
    assert.equal(env.storage.getItem(key()),options.body);
    seen.resolve(options.body);
    return post.promise;
  });
  const a = env.service.save(vacancy,interested);
  await env.service.save(vacancy,{choice:'NOT_INTERESTED',reasons:['OTHER']});
  const body = await seen.promise;
  await env.service.retry(env.service.retained(7).lease);
  assert.equal(env.writes().length,1);
  assert.equal(env.service.state(7).busy,true);
  post.resolve(reply(saved(JSON.parse(body)),201));
  await a;
  assert.equal(env.storage.getItem(key()),null);
  assert.equal(env.service.saveRevision(),1);
  assert.equal(env.service.state(7).historyRevision,1);
  assert.equal(env.service.card(vacancy).ownerDecision,'INTERESTED');
  assert.equal(env.service.card(recent).earlierDecisionContext,true);
});

test('new draft discovers a retained scalar request without writing, retry uses exact bytes once',async t => {
  const env = await setup(t, (_url,options) => reply(saved(JSON.parse(options.body))));
  const {reasons,...rest} = decision;
  assert.ok(reasons.length);
  const legacy = {...rest,reason:'SALARY_UNKNOWN'}, bytes = JSON.stringify(legacy,null,2);
  env.storage.setItem(key(),bytes);
  env.storage.setItem(skillKey,'untouched');
  env.storage.setItem(key(owner,'alex-at'),'other profile');
  await env.service.save(vacancy,interested);
  assert.equal(env.writes().length,0);
  assert.match(env.service.state(7).message,/earlier saved request/);
  const lease = env.service.retained(7).lease;
  assert.equal(lease.request.reason,'SALARY_UNKNOWN');
  await env.service.retry(lease);
  assert.equal(env.writes()[0].options.body,bytes);
  assert.equal(env.storage.getItem(skillKey),'untouched');
  assert.equal(env.storage.getItem(key(owner,'alex-at')),'other profile');
});

test('lost response and exact replay create only one synthetic history event',async t => {
  const events = new Map(), attempts = [];
  const env = await setup(t,(_url,options) => {
    const req = JSON.parse(options.body);
    attempts.push(options.body);
    const previous = events.get(req.requestId);
    if (previous) { assert.equal(options.body,previous.bytes); return reply(previous.receipt); }
    events.set(req.requestId,{bytes:options.body,receipt:saved(req)});
    throw new TypeError('Synthetic response loss');
  });
  await env.service.save(vacancy,interested);
  assert.match(env.service.state(7).message,/not confirmed/);
  assert.equal(env.service.saveRevision(),0);
  const lease = env.service.retained(7).lease;
  assert.equal(lease.serialized,attempts[0]);
  await env.service.retry(lease);
  assert.deepEqual(attempts,[attempts[0],attempts[0]]);
  assert.equal(events.size,1);
  assert.equal(env.service.saveRevision(),1);
  assert.equal(env.storage.getItem(key()),null);
});

test('non-409 failures cannot authorize local retirement or clear original bytes',async t => {
  const cases = {
    timeout: () => {throw new DOMException('timeout','AbortError');},
    invalidJson: () => new Response('bad json',{status:200}),
    mismatch: req => reply({...saved(req),decision:'NOT_INTERESTED'}),
    missing: () => reply({}),
    input: () => reply({},400),
    unauthenticated: () => reply({},401),
    denied: () => reply({},403),
    unavailable: () => reply({},503),
  };
  for (const [label,respond] of Object.entries(cases)) await t.test(label,async inner => {
    const env = await setup(inner,(_url,options) => respond(JSON.parse(options.body)));
    await env.service.save(vacancy,interested);
    assert.equal(env.writes().length,1);
    assert.equal(env.storage.getItem(key()),env.writes()[0].options.body);
    assert.match(env.service.state(7).message,/not confirmed/);
    await assert.rejects(env.service.refresh(vacancy,signal()),/changed/);
    env.service.retire(7);
    assert.equal(env.storage.getItem(key()),env.writes()[0].options.body);
  });
});

test('409, exact refresh and explicit retirement permit a new UUID and refreshed context',async t => {
  let writes = 0;
  const env = await setup(t,(url,options) => {
    if (url.pathname === '/feedback') {
      if (++writes === 1) return reply({},409);
      return reply(saved(JSON.parse(options.body)),201);
    }
    assert.deepEqual(Object.fromEntries(url.searchParams),{profile,source:'ALL',status:'ALL',vacancyId:'7',limit:'1'});
    return reply({profile,items:[recent]});
  });
  await env.service.save(vacancy,interested);
  const first = env.service.retained(7).lease;
  env.service.retire(7);
  assert.equal(env.storage.getItem(key()),first.serialized);
  assert.ok(env.service.state(7).rejected);
  await env.service.retry(first);
  assert.equal(writes,1);
  await env.service.refresh(vacancy,signal());
  assert.equal(env.service.state(7).rejected.refreshed.ownerDecision,'NOT_INTERESTED');
  assert.equal(env.storage.getItem(key()),first.serialized);
  env.storage.setItem(key(owner,profile,8),JSON.stringify({...decision,vacancyId:8}));
  env.service.retire(7);
  assert.equal(env.storage.getItem(key()),null);
  assert.ok(env.storage.getItem(key(owner,profile,8)));
  await env.service.save(env.service.card(vacancy),interested);
  const second = JSON.parse(env.writes().at(-1).options.body);
  assert.notEqual(second.requestId,first.request.requestId);
  assert.deepEqual(second.context,recent.reviewContext);
});

test('failed or mismatched 409 refresh never grants retirement; changed bytes invalidate prior refresh',async t => {
  for (const variant of ['error','wrong profile','wrong vacancy','missing context','replacement','abort']) await t.test(variant,async inner => {
    const env = await setup(inner,(url) => {
      if (url.pathname === '/feedback') return reply({},409);
      if (variant === 'error') return reply({},403);
      return reply({profile:variant === 'wrong profile' ? 'alex-at' : profile,
        items:[{...recent,vacancyId:variant === 'wrong vacancy' ? 8 : 7,reviewContext:variant === 'missing context' ? null : recent.reviewContext}]});
    });
    await env.service.save(vacancy,interested);
    const original = env.storage.getItem(key());
    if (variant === 'replacement') {
      await env.service.refresh(vacancy,signal());
      env.storage.setItem(key(),JSON.stringify(decision));
    } else {
      const controller = new AbortController();
      if (variant === 'abort') controller.abort();
      await assert.rejects(env.service.refresh(vacancy,controller.signal));
    }
    env.service.retire(7);
    assert.equal(env.storage.getItem(key()),variant === 'replacement' ? JSON.stringify(decision) : original);
  });
});

test('profile, logout and changed retained bytes fence delayed confirmation',async t => {
  for (const variant of ['profile','logout','replacement']) await t.test(variant,async inner => {
    const post = deferred(), arrived = deferred();
    const env = await setup(inner,(_url,options) => {arrived.resolve(options.body);return post.promise;});
    const sending = env.service.save(vacancy,interested);
    const payload = await arrived.promise;
    if (variant === 'profile') env.runtime.navigation.setProfile('alex-at');
    if (variant === 'logout') await env.runtime.session.logout();
    if (variant === 'replacement') env.storage.setItem(key(),JSON.stringify(decision));
    post.resolve(reply(saved(JSON.parse(payload))));
    await sending;
    assert.equal(env.service.saveRevision(),0);
    assert.equal(env.storage.getItem(key()),variant === 'replacement' ? JSON.stringify(decision) : payload);
    assert.equal(env.writes().length,1);
  });
});

test('write-disabled and corrupt or unavailable storage fail closed but history is readable',async t => {
  const env = await setup(t,url => {
    assert.equal(url.searchParams.get('history'),'decisions');
    return reply({items:[],nextBefore:null});
  },{enabled:false});
  env.storage.setItem(key(),JSON.stringify(decision));
  await env.service.save(vacancy,interested);
  await env.service.retry(env.service.retained(7).lease);
  assert.equal(env.writes().length,0);
  assert.ok(env.storage.getItem(key()));
  assert.deepEqual(await readHistory(env.runtime.api,profile,7,null,signal()),{items:[],nextBefore:null});
  env.storage.setItem(key(),'{broken');
  assert.match(env.service.list().error,/storage/);
  assert.match(env.service.retained(7).error,/storage/);
});

test('recovery is independent of ordinary-list failure and checks identity after reading',async t => {
  const release = deferred(), requested = deferred();
  let hold = false;
  const env = await setup(t,url => {
    if (!url.searchParams.has('vacancyId')) return reply({code:'READ_FAILED'},503);
    assert.equal(url.searchParams.get('status'),'ALL');
    assert.equal(url.searchParams.get('source'),'ALL');
    if (hold) {requested.resolve(); return release.promise;}
    return reply({profile,items:[recent]});
  });
  for (const id of [7,8]) env.storage.setItem(key(owner,profile,id),JSON.stringify({...decision,vacancyId:id}));
  env.storage.setItem(key(owner,'alex-at'),JSON.stringify({...decision,profile:'alex-at'}));
  env.storage.setItem(key('foreign'),JSON.stringify(decision));
  const result = env.service.list();
  assert.deepEqual(result.leases.map(lease=>lease.request.vacancyId),[7,8]);
  await assert.rejects(env.runtime.api.read('/vacancies?cohort=HISTORICAL',value=>value,signal()));
  assert.equal((await env.service.recover(result.leases[0],signal())).title,'Engineer');
  hold = true;
  const stale = env.service.recover(result.leases[0],signal());
  const rejected = assert.rejects(stale,/changed/);
  await requested.promise;
  env.storage.removeItem(key());
  release.resolve(reply({profile,items:[recent]}));
  await rejected;
  assert.equal(env.writes().length,0);
});

const history = (id,extra={}) => ({feedbackId:id, decision:'INTERESTED',reason:null,recordedAt:'2026-01-02T03:04:05Z',...extra});
test('history follows the server cursor, preserves reasons and rejects repeated or non-advancing rows',async t => {
  const calls = [];
  const env = await setup(t,url => {
    const before = url.searchParams.get('before'); calls.push(before);
    assert.equal(url.searchParams.get('history'),'decisions');
    return before ? reply({items:[history(7,{decision:'NOT_INTERESTED',reason:'OTHER'})],nextBefore:null}) :
      reply({items:[history(12),history(8,{decision:'NEED_MORE_INFO',reasons:['SALARY_UNKNOWN','OTHER']})],nextBefore:8});
  });
  const first = await readHistory(env.runtime.api,profile,7,null,signal());
  const second = await readHistory(env.runtime.api,profile,7,first.nextBefore,signal());
  await readHistory(env.runtime.api,profile,7,null,signal());
  assert.deepEqual(calls,[null,'8',null]);
  assert.deepEqual([...first.items,...second.items].map(item=>item.feedbackId),[12,8,7]);
  assert.deepEqual(first.items[1].reasons,['SALARY_UNKNOWN','OTHER']);
  assert.deepEqual(second.items[0].reasons,['OTHER']);
  for (const data of [{items:[history(8)],nextBefore:8},{items:[history(7)],nextBefore:6},
    {items:[history(7),history(7)],nextBefore:null},{items:[],nextBefore:8}]) assert.throws(()=>decodeHistory(data,8));
});

test('storage quota/readback failure sends zero POST, and preserves a record if the write succeeded',async t => {
  for (const variant of ['quota','readback','access']) await t.test(variant,async inner => {
    const storage = new Storage();
    const env = await setup(inner,() => {throw Error('Unexpected request');},{storage});
    const write = storage.setItem.bind(storage), get = storage.getItem.bind(storage);
    let wrote = false;
    storage.setItem = (name,value) => {
      if (variant === 'quota') throw new DOMException('quota','QuotaExceededError');
      write(name,value); wrote = true;
    };
    storage.getItem = name => {
      if (variant === 'access' || wrote) throw new DOMException('unavailable','SecurityError');
      return get(name);
    };
    await env.service.save(vacancy,interested);
    assert.equal(env.writes().length,0);
    assert.equal(Boolean(get(key())),variant === 'readback');
    if (variant !== 'access') assert.match(env.service.state(7).message,/may not have been retained/);
  });
});

test('superseded history is retryable through shared recovery and old rows cannot publish after disposal', {timeout:5000}, async t => {
  const waking = deferred();
  let requests = 0;
  const env = await setup(t,() => ++requests === 1 ?
    reply({code:'DATABASE_RESUMING'},503) : reply({items:[history(requests)],nextBefore:null}));
  t.after(env.runtime.subscribe(() => {if(env.runtime.getSnapshot().waking) waking.resolve();}));
  const first = deferred();
  t.after(startRead(current=>readHistory(env.runtime.api,profile,7,null,current),first.resolve));
  await waking.promise;
  const second = await readHistory(env.runtime.api,profile,7,null,signal());
  const superseded = await first.promise;
  assert.match(superseded.error,/Retry/);
  assert.equal(second.items[0].feedbackId,2);
  assert.equal((await readHistory(env.runtime.api,profile,7,null,signal())).items[0].feedbackId,3);
  const old = deferred(), updates = [];
  const dispose = startRead(()=>old.promise,value=>updates.push(value));
  dispose();old.resolve(second);
  await tick();
  assert.deepEqual(updates,[]);
});

test('real React editor and pending panel render disabled saving, earlier context and retained recovery',async t => {
  const urls = ['DecisionEditor.tsx','RecoveryPanel.tsx'].map(name=>new URL('../../src/features/vacancies/decisions/' + name,import.meta.url));
  const sources = new Map(await Promise.all(urls.map(async url=>{
    const filename=fileURLToPath(url);
    const {code}=await transformWithOxc(await readFile(filename,'utf8'),filename,{jsx:{runtime:'automatic'}});
    return [url.href,code];
  })));
  const hooks=registerHooks({load(url,context,next) {
    return sources.has(url) ? {format:'module',source:sources.get(url),shortCircuit:true} : next(url,context);
  }});
  t.after(()=>hooks.deregister());
  const {DecisionEditor,HistoryView}=await import(urls[0]);
  const {RecoveryPanel}=await import(urls[1]);
  const env=await setup(t,()=>{throw Error('No automatic reads or writes expected');},{enabled:false});
  const stored={...vacancy,ownerDecision:'NEED_MORE_INFO',ownerReasons:['OTHER'],earlierDecisionContext:true};
  const disabled=renderToStaticMarkup(createElement(DecisionEditor,{item:stored,service:env.service}));
  assert.match(disabled,/Earlier|earlier/);
  assert.match(disabled,/Needs clarification — Other/);
  assert.match(disabled,/Decision history/);
  assert.doesNotMatch(disabled,/Save decision|Retry saved request/);
  assert.match(renderToStaticMarkup(createElement(DecisionEditor,{item:vacancy,service:env.service})),/No owner decision recorded/);
  env.storage.setItem(key(),JSON.stringify(decision));
  assert.match(renderToStaticMarkup(createElement(RecoveryPanel,{service:env.service,draw:()=>null})),/Review saved request 1/);
  assert.match(renderToStaticMarkup(createElement(HistoryView,{items:[],loaded:true,next:null,loading:false,error:'',read:()=>{}})),/No decision history recorded/);
  assert.equal(env.writes().length,0);
});

test('saved decisions invalidate owner-filtered, My decisions and ranked lists without coupling confirmation to refresh',async t => {
  const ordinary = selectionFor('CURRENT','NEWEST');
  assert.equal(decisionAffectsList(ordinary),false);
  for (const selection of [{...ordinary,reviewed:'UNREVIEWED'}, {...ordinary,ownerDecision:'NONE'},
    selectionFor('DECISIONS','OLDEST'), selectionFor('CURRENT','DEFAULT'), selectionFor('CURRENT','SKILL_MATCH')]) {
    assert.equal(decisionAffectsList(selection),true);
  }
  assert.equal(decisionAffectsList(selectionFor('HISTORICAL','DEFAULT')),false);
  const env = await setup(t,(url,options) => url.pathname === '/feedback' ?
    reply(saved(JSON.parse(options.body))) : reply({code:'READ_FAILED'},503));
  const representation = {...vacancy};
  await env.service.save(vacancy,interested);
  assert.equal(env.service.card(representation).ownerDecision,'INTERESTED');
  assert.equal(env.service.card(representation).reviewed,true);
  assert.equal(env.service.saveRevision(),1);
  await assert.rejects(env.runtime.api.read(listUrl(profile,selectionFor('DECISIONS','DEFAULT'),0),value=>value,signal()));
  assert.equal(env.service.saveRevision(),1);
  assert.match(env.service.state(7).message,/Decision saved/);
  assert.equal(env.storage.getItem(key()),null);
  assert.equal(env.writes().length,1);
});
