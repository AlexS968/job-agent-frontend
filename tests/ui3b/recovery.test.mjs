import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transformWithOxc} from 'vite';
import {createRuntime} from '../../src/app/runtime.ts';
import {runRead} from '../../src/api/read-lifecycle.ts';
import {createOverrides} from '../../src/features/vacancies/comparison/override.ts';
import {evidencePosition,snapshotOf} from '../../src/features/vacancies/comparison/evidence.ts';
import {createSkillsRecovery} from '../../src/features/skills/recovery/coordinator.ts';
import {permitsRetry,retainedDetails} from '../../src/features/skills/recovery/contract.ts';
import {pendingNotice} from '../../src/features/skills/pending.ts';
import {readSkillsPage} from '../../src/features/skills/api.ts';
import {Browser,Storage,active,owner,assessment,decision,override,deferred,reply,skillId,requestId,revision,tick} from '../ui1/fixtures.mjs';

const slot = 'job-agent-skills-pending-v1:' + encodeURIComponent(owner);
const signal = () => new AbortController().signal;
const currentAssessment = {...assessment,payload:{...assessment.payload,fact:null}};
const classification = {...currentAssessment,action:'skills_v2_classify',payload:{classification:'SOFT',dictionaryVersion:'dictionary-v2'}};
const activate = {action:'skills_v2_activate',profile:'ALL',requestId,expectedRevision:revision,payload:{confirm:true}};
const correction = {...override,payload:{...override.payload,vacancyId:8,sourceId:99,identity:'123',sourceRevision:'source-digest',
  alternative:skillId,target:4,importance:null}};
const legacy = {...assessment,action:'skills_inventory',profile:'alex-at',payload:{dictionaryVersion:'dictionary-v2',
  evidence:'synthetic',from:[],languageLevel:null,level:'GOOD',qualificationConfirmed:null,version:null,years:null}};
const requests = [legacy,currentAssessment,classification,activate,correction];
const raw = request => JSON.stringify(request,null,2);
function receipt(request,replayed=false) {
  return request.action === 'skills_inventory'
    ? {saved:true,replayed,revision,requestId:request.requestId,skillId:request.skillId,payload:request.payload}
    : {saved:true,replayed,revision,request};
}

async function setup(t,respond,{storage=new Storage(),subject=active.subject,route='skills',enabled=true}={}) {
  const calls = [],host = new Browser('https://local.test/#'+route);
  const runtime = createRuntime({host,events:host,storage,request:async (url,options) => {
    if (url === '/config') return reply({feedbackEnabled:enabled});
    if (url === '/session') return reply({...active,subject});
    if (url === '/logout') return reply({ok:true});
    const target = new URL(url,'https://fixture.invalid');
    calls.push({target,options});
    return respond(target,options);
  }});
  t.after(runtime.mount());await runtime.session.ensure();
  const overrides = createOverrides(runtime,()=>requestId);
  const recover = () => createSkillsRecovery(runtime,overrides);
  return {runtime,overrides,recover,recovery:recover(),storage,calls,writes:()=>calls.filter(call=>call.options.method==='POST')};
}
function seed(env, request) {
  env.storage.setItem(slot,raw(request));
  const state = env.recovery.discover();
  assert.equal(state.kind,'ready');
  return state.lease;
}

test('all five operations use the original scope, UUID, revision and byte-for-byte HTTP body',async t => {
  for (const request of requests) await t.test(request.action,async inner => {
    const env = await setup(inner,(_url,options)=>{
      assert.equal(options.body,raw(request));
      return reply(receipt(JSON.parse(options.body),true));
    });
    const lease = seed(env,request);
    const notice = pendingNotice(env.runtime.pending);
    assert.equal(notice.profile,request.profile);
    assert.ok(retainedDetails(lease).length > 0);
    assert.equal(env.calls.length,0);
    assert.equal(permitsRetry(lease),true);
    const outcome = await env.recovery.retry(lease);
    assert.equal(outcome.kind,'confirmed');
    assert.match(outcome.message,/confirmed the earlier save/);
    assert.equal(env.writes().length,1);
    assert.equal(env.runtime.pending.skills(),null);
  });
});

test('failed receipts, errors and storage interruption retain exact requests',async t => {
  for (const variant of [400,401,403,409,503,'network','timeout','malformed','missing','revision','mismatch','legacy payload','storage']) {
    await t.test(String(variant),async inner => {
      const request = variant === 'legacy payload' ? legacy : currentAssessment;
      const env = await setup(inner,()=>{
        if (typeof variant === 'number') return reply({code:variant === 400 ? 'SKILLS_REQUIRED_EVIDENCE' : 'SKILLS_CONFLICT',
          error:'RAW_PRIVATE_SERVER_TEXT'},variant);
        if (variant === 'network') throw new TypeError('Connection dropped');
        if (variant === 'timeout') throw new DOMException('Aborted','AbortError');
        if (variant === 'malformed') return new Response('{bad');
        if (variant === 'missing') return reply({});
        const result = receipt(request);
        if (variant === 'revision') result.revision = 'bad';
        if (variant === 'mismatch') result.request = {...request,profile:'ALL'};
        if (variant === 'legacy payload') result.payload = {...request.payload,level:'EXCELLENT'};
        return reply(result);
      });
      const lease = seed(env,request);
      if (variant === 'storage') env.storage.removeItem = () => {throw new DOMException('Denied','SecurityError');};
      const outcome = await env.recovery.retry(lease);
      assert.equal(outcome.kind,'unconfirmed');
      assert.doesNotMatch(outcome.message,/RAW_PRIVATE/);
      assert.equal(env.storage.getItem(slot),lease.serialized);
      assert.equal(env.writes().length,1);
    });
  }
});

test('malformed, incomplete and foreign data never authorize replay or replacement',async t => {
  const env = await setup(t,()=>{throw Error('Protected request unexpected');});
  for (const value of ['{broken',raw({...currentAssessment,requestId:'bad'}),raw({...activate,action:'bogus'})]) {
    env.storage.setItem(slot,value);
    assert.equal(env.recovery.discover().kind,'unavailable');
    assert.equal(env.storage.getItem(slot),value);
  }
  for (const value of [
    {...currentAssessment,payload:{...currentAssessment.payload,fact:{held:'yes',expiry:null}}},
    {...correction,payload:{...correction.payload,sourceId:0}},
    {...currentAssessment,payload:{...currentAssessment.payload,fact:undefined}},
  ]) {
    const unsafe = seed(env,value);
    assert.equal((await env.recovery.retry(unsafe)).kind,'blocked');
    assert.equal(env.storage.getItem(slot),unsafe.serialized);
  }
  const original = seed(env,currentAssessment);
  const foreign = await setup(t,()=>{throw Error('Protected request unexpected');},{subject:'other',storage:env.storage});
  assert.equal(foreign.recovery.discover().kind,'empty');
  assert.equal((await foreign.recovery.retry(original)).kind,'blocked');
  assert.equal(foreign.recovery.discard(original).kind,'blocked');
  assert.equal(env.storage.getItem(slot),original.serialized);
  assert.equal(env.calls.length+foreign.calls.length,0);
});

test('local discard is explicit, exact and independent of server write permission',async t => {
  const env = await setup(t,()=>{throw Error('Server request unexpected');},{enabled:false});
  const old = seed(env,activate);
  const vacancyDecision = env.runtime.pending.reserveDecision(decision);
  assert.equal((await env.recovery.retry(old)).kind,'blocked');
  const current = seed(env,classification);
  assert.equal(env.recovery.discard(old).kind,'blocked');
  assert.equal(env.storage.getItem(slot),current.serialized);
  const remove = env.storage.removeItem.bind(env.storage);
  env.storage.removeItem = () => {throw new DOMException('Denied','SecurityError');};
  assert.match(env.recovery.discard(current).message,/could not remove/);
  assert.equal(env.storage.getItem(slot),current.serialized);
  env.storage.removeItem = remove;
  const outcome = env.recovery.discard(current);
  assert.equal(outcome.kind,'discarded');
  assert.match(outcome.message,/outcome remains unknown/);
  assert.equal(env.runtime.pending.skills(),null);
  assert.equal(env.runtime.pending.decision(decision.profile,decision.vacancyId).serialized,vacancyDecision.serialized);
  assert.equal(env.calls.length,0);
});

test('replacement coordinator and old discard callbacks share one runtime submission lock', {timeout:5000}, async t => {
  const sent = deferred(),response = deferred();
  const env = await setup(t,()=>{sent.resolve();return response.promise;});
  const lease = seed(env,currentAssessment);
  const events = [];
  t.after(env.runtime.api.subscribeWrites(()=>events.push(env.runtime.api.isSubmitting(lease))));
  const retrying = env.recovery.retry(lease);
  await sent.promise;
  assert.equal((await env.recovery.retry(lease)).kind,'blocked');
  assert.equal(env.recovery.discard(lease).kind,'blocked');
  env.runtime.navigation.navigate('vacancies');
  env.runtime.navigation.navigate('skills');
  const replacement = env.recover();
  assert.equal(replacement.submitting(lease),true);
  assert.equal(replacement.discard(lease).kind,'blocked');
  assert.equal((await replacement.retry(lease)).kind,'blocked');
  response.resolve(reply(receipt(currentAssessment)));
  assert.equal((await retrying).kind,'unconfirmed');
  assert.equal(replacement.submitting(lease),false);
  assert.equal(env.storage.getItem(slot),lease.serialized);
  assert.deepEqual(events,[true,false]);
  assert.equal(env.writes().length,1);
  assert.equal(replacement.discard(lease).kind,'discarded');
});

test('logout or a replaced slot during POST cannot clear or confirm a different lease', {timeout:5000},async t => {
  for (const variant of ['logout','replacement']) await t.test(variant,async inner => {
    const sent = deferred(),response = deferred();
    const env = await setup(inner,()=>{sent.resolve();return response.promise;});
    const lease = seed(env,correction);
    const retrying = env.recovery.retry(lease);
    await sent.promise;
    if (variant === 'logout') await env.runtime.session.logout();
    else env.storage.setItem(slot,raw(activate));
    response.resolve(reply(receipt(correction)));
    assert.equal((await retrying).kind,'unconfirmed');
    assert.equal(env.storage.getItem(slot),variant === 'logout' ? lease.serialized : raw(activate));
    assert.equal(env.runtime.api.isSubmitting(lease),false);
    assert.equal(env.writes().length,1);
  });
});

test('readback uses original action, scope and identity and never confirms by matching fields',async t => {
  const env = await setup(t,url=>{
    const params = url.searchParams, scope = params.get('profile'), action = params.get('action');
    if (action === 'card') return reply({scope,action,offset:0,state:'CONTEXT_CHANGED',reasonContext:'UPDATED',expectedCalculationId:'123'});
    if (action === 'inventory') return reply({scope,action,offset:0,v2Active:true});
    return reply({scope,action,offset:0,skill:{skillId,name:'Java',kind:'TECHNOLOGY',active:false},
      classification:'HARD',v2:{scale:'v2.0',level:0,fact:null}});
  });
  for (const request of requests) {
    const lease = seed(env,request);
    const current = await env.recovery.readback(lease,signal());
    const q = env.calls.at(-1).target.searchParams;
    assert.equal(q.get('profile'),request.profile);
    assert.equal(q.get('limit'),request === correction ? '20' : '1');
    if (request === activate) assert.match(current.join(' '),/matching is enabled/);
    else if (request === correction) {
      assert.equal(q.get('sourceId'),'99');
      assert.equal(q.get('vacancyId'),'8');
      assert.match(current.join(' '),/source is no longer current/);
    } else {
      assert.equal(q.get('skillId'),skillId);
      assert.match(current.join(' '),/inactive.*Hard.*0 — None/);
    }
    assert.equal(env.storage.getItem(slot),lease.serialized);
  }
  assert.equal(env.writes().length,0);
});

test('readback handles missing row, supersession, and a failed browse independently of recovery', {timeout:5000}, async t => {
  let phase = 'missing';
  const waking = deferred();
  const env = await setup(t,url=>{
    const params = url.searchParams;
    if (params.get('action') === 'demand') return reply({code:'READ_FAILED'},503);
    if (phase === 'missing') return reply({code:'SKILLS_NOT_FOUND'},404);
    if (phase === 'wake') {phase='ready';return reply({code:'DATABASE_RESUMING'},503);}
    return reply({scope:'alex-de',action:'assessment',offset:0,skill:{skillId,name:'Java',kind:'TECHNOLOGY'}});
  });
  t.after(env.runtime.subscribe(()=>{ if (env.runtime.getSnapshot().waking) waking.resolve(); }));
  const lease = seed(env,currentAssessment);
  await assert.rejects(readSkillsPage(env.runtime.api,{scope:'ALL',mode:'demand'},0,signal()));
  await assert.rejects(env.recovery.readback(lease,signal()),/missing/);
  phase = 'wake';
  const reading = env.recovery.readback(lease,signal()), wasInterrupted = assert.rejects(reading,/interrupted/);
  await waking.promise;
  assert.ok((await env.recovery.readback(lease,signal())).includes('Java'));
  await wasInterrupted;
  assert.equal(env.storage.getItem(slot),lease.serialized);
  assert.equal(env.writes().length,0);
});

const card = {vacancyId:8,title:'Engineer',skillsExclusion:{sourceId:99,sourceRevision:'source-digest',calculationId:'123'}};
const option = {id:skillId,kind:'TECHNOLOGY',mandatoryAllowed:true};
const group = {importance:'PREFERRED',alternatives:[option]};
const page = {scope:'alex-de',action:'card',offset:0,state:'CURRENT',sourceId:99,sourceRevision:'source-digest',
  formulaVersion:'v2.0',identity:'123',inventoryRevision:revision,dictionaryVersion:'dictionary-v2',writeRevision:revision,
  reasonContext:'UNCHANGED',expectedCalculationId:'123',items:[group],nextOffset:null};
const snapshot = snapshotOf(card,'alex-de',page);
const position = evidencePosition(0,0,group);
const freshCard = {...card,skillsExclusion:{...card.skillsExclusion,calculationId:'124'},
  comparison:{state:'CURRENT',identity:'124'}};

test('D7 pending assessment survives navigation and runtime recreation and blocks vacancy override',async t => {
  const env = await setup(t,()=>{throw Error('An existing Skills request must block the override');});
  const lease = seed(env,currentAssessment);
  env.runtime.navigation.navigate('vacancies');
  await assert.rejects(env.overrides.submit(card,snapshot,position,option,{target:4,importance:null},signal()),/already exists/);
  const recreated = await setup(t,()=>{throw Error('Discovery must not send');},{storage:env.storage});
  assert.equal(recreated.recovery.discover().lease.serialized,lease.serialized);
  assert.equal(pendingNotice(recreated.runtime.pending).label,'Assessment');
  assert.equal(env.calls.length+recreated.calls.length,0);
});

test('D7 runtime recreation replays a lost override with one logical synthetic mutation and fresh comparison tickets',async t => {
  const applied = new Map(),attempts = [];
  function server(url, options) {
    if (url.pathname !== '/feedback') return reply(page);
    const request = JSON.parse(options.body), previous = applied.get(request.requestId);
    attempts.push(options.body);
    if (previous) {assert.equal(options.body,previous.bytes);return reply({...previous.receipt,replayed:true});}
    applied.set(request.requestId,{bytes:options.body,receipt:receipt(request)});
    throw new TypeError('Synthetic response loss after commit');
  }
  const original = await setup(t,server,{route:'vacancies'});
  await assert.rejects(original.overrides.submit(card,snapshot,position,option,{target:4,importance:null},signal()));
  const retained = original.runtime.pending.skills();
  assert.equal(original.overrides.mark(8,99).status,'unconfirmed');
  const recreated = await setup(t,server,{storage:original.storage});
  const readBefore = recreated.overrides.beginRead();
  const lease = recreated.recovery.discover().lease;
  assert.equal(lease.serialized,retained.serialized);
  assert.equal((await recreated.recovery.retry(lease)).kind,'confirmed');
  assert.equal(recreated.overrides.mark(8,99).status,'saved');
  assert.equal(recreated.overrides.observe(freshCard,'alex-de',readBefore),false);
  assert.equal(recreated.overrides.observe(freshCard,'alex-de',recreated.overrides.beginRead()),true);
  assert.equal(recreated.runtime.pending.skills(),null);
  assert.deepEqual(attempts,[retained.serialized,retained.serialized]);
  assert.equal(applied.size,1);
});

test('D7 Skills cannot discard or retry an override POST started from Vacancies', {timeout:5000}, async t => {
  const sent = deferred(),response = deferred();
  const env = await setup(t,(url,opts)=>{
    if (url.pathname !== '/feedback') return reply(page);
    sent.resolve(opts.body);return response.promise;
  },{route:'vacancies'});
  const write = env.overrides.submit(card,snapshot,position,option,{target:4,importance:null},signal());
  const rejected = assert.rejects(write);
  const bytes = await sent.promise;
  env.runtime.navigation.navigate('skills');
  const recovery = env.recover(), lease = recovery.discover().lease;
  assert.equal(recovery.submitting(lease),true);
  assert.equal(recovery.discard(lease).kind,'blocked');
  assert.equal((await recovery.retry(lease)).kind,'blocked');
  response.resolve(reply(receipt(JSON.parse(bytes))));
  await rejected;
  const beforeDiscard = env.overrides.beginRead();
  assert.equal(recovery.discard(lease).kind,'discarded');
  assert.equal(env.overrides.mark(8,99).status,'resolved');
  assert.equal(env.overrides.observe(freshCard,'alex-de',beforeDiscard),false);
  env.runtime.navigation.navigate('vacancies');
  env.runtime.navigation.setProfile('alex-at');
  assert.equal(env.overrides.observe(freshCard,'alex-at',env.overrides.beginRead()),true);
  assert.equal(env.writes().length,1);
});

test('D7 replacement retained override protects its mark after the old replay completes', {timeout:5000}, async t => {
  const sent = deferred(),response = deferred();
  const env = await setup(t,()=>{sent.resolve();return response.promise;});
  const lease = seed(env,correction);
  const pending = env.recovery.retry(lease);
  await sent.promise;
  const replacement = {...correction,requestId:'abcdefab-1234-4234-8234-123456789012'};
  env.storage.setItem(slot,raw(replacement));
  env.overrides.reconcilePending();
  const mark = env.overrides.mark(8,99);
  response.resolve(reply(receipt(correction)));
  assert.equal((await pending).kind,'unconfirmed');
  assert.equal(env.overrides.mark(8,99),mark);
  assert.equal(env.storage.getItem(slot),raw(replacement));
  assert.equal(env.recovery.discard(lease).kind,'blocked');
});

test('closing readback suppresses obsolete completions and leaves the original bytes', {timeout:5000}, async t => {
  const sent = deferred(), response = deferred(), states = [];
  const env = await setup(t,()=>{sent.resolve();return response.promise;});
  const lease = seed(env,currentAssessment);
  const stop = runRead(current=>env.recovery.readback(lease,current),data=>states.push(data),()=> 'error');
  await sent.promise;
  stop();
  response.resolve(reply({scope:'alex-de',action:'assessment',offset:0,skill:{skillId,name:'Java',kind:'TECHNOLOGY'}}));
  await tick();
  assert.deepEqual(states,[]);
  assert.equal(env.storage.getItem(slot),lease.serialized);
  assert.equal(env.writes().length,0);
});

async function loadPanel(t) {
  const url = new URL('../../src/features/skills/recovery/RecoveryPanel.tsx',import.meta.url);
  const file = fileURLToPath(url);
  const {code} = await transformWithOxc(await readFile(file,'utf8'),file,{jsx:{runtime:'automatic'}});
  const hook = registerHooks({load(id,context,next) {
    return id === url.href ? {format:'module',source:code,shortCircuit:true} : next(id,context);
  }});
  t.after(()=>hook.deregister());
  return import(url);
}

test('React recovery shows original override outside the table and exposes no raw payload',async t => {
  const {RecoveryPanel} = await loadPanel(t);
  const env = await setup(t,()=>{throw Error('Static rendering must not send');});
  const lease = seed(env,correction);
  const marked = renderToStaticMarkup(createElement(RecoveryPanel,{recovery:env.recovery,notice:pendingNotice(env.runtime.pending),onResolved(){}}));
  for (const needle of [/Vacancy requirement correction/,/Austria/,/Vacancy 8/,/Source 99/,/Original calculation 123/,
    /Read current server state/,/Retry saved request/,/Discard local retry record/,/role="status"/]) assert.match(marked,needle);
  assert.doesNotMatch(marked,/source-digest|expectedRevision|Confirm local discard/);
  assert.equal(env.storage.getItem(slot),lease.serialized);
  assert.equal(env.calls.length,0);
});

test('throwing observers cannot alter receipt, lock lifecycle or transport errors',async t => {
  let fail = false;
  const env = await setup(t,(_url,options)=>fail ? reply({code:'SKILLS_CONFLICT'},409) : reply(receipt(JSON.parse(options.body))));
  const {api} = env.runtime;
  const lease = seed(env,currentAssessment);
  const observed = [];
  let removed = 0;
  const unsubscribe = api.subscribeWrites(()=>removed++);
  unsubscribe();
  const throws = [];
  for (const phase of [true,false]) {
    t.after(api.subscribeWrites(()=>{
      if (api.isSubmitting(lease) === phase) {
        throws.push(phase);
        throw Error('Observer failed');
      }
    }));
  }
  t.after(api.subscribeWrites(()=>observed.push(api.isSubmitting(lease))));
  assert.equal((await env.recovery.retry(lease)).kind,'confirmed');
  assert.equal(env.writes().length,1);
  assert.equal(env.storage.getItem(slot),null);
  assert.equal(api.isSubmitting(lease),false);
  const next = seed(env,classification);
  fail = true;
  await assert.rejects(api.submit(next),{code:'WRITE_UNCONFIRMED',status:409,body:{code:'SKILLS_CONFLICT'}});
  assert.equal(env.storage.getItem(slot),next.serialized);
  assert.equal(api.isSubmitting(next),false);
  fail = false;
  assert.deepEqual(await api.submit(next),receipt(classification));
  assert.equal(env.storage.getItem(slot),null);
  assert.equal(env.writes().length,3);
  assert.equal(api.isSubmitting(next),false);
  assert.deepEqual(observed,[true,false,true,false,true,false]);
  assert.deepEqual(throws,observed);
  assert.equal(removed,0);
});

test('missing resources identify the operation without resolving any lease',async t => {
  const env = await setup(t,()=>reply({},404));
  for (const request of requests) {
    const lease = seed(env,request);
    const expected = new Map([[activate,/activation status/],[correction,/vacancy or source context/]]);
    await assert.rejects(env.recovery.readback(lease,signal()),expected.get(request) ?? /original skill is missing/);
    assert.equal(env.storage.getItem(slot),lease.serialized);
  }
  assert.equal(env.writes().length,0);
});

test('original identity survives current reads and discard explains its consequences',async t => {
  const {RecoveryPanel,DiscardConfirmation} = await loadPanel(t);
  const env = await setup(t,url=>{
    const params = url.searchParams;
    return reply({action:params.get('action'),scope:params.get('profile'),offset:0,v2Active:false,
      skill:{skillId,name:'Java',kind:'TECHNOLOGY'},state:'CONTEXT_CHANGED',reasonContext:'UPDATED',
      expectedCalculationId:'123',v2Revision:requestId,inventoryRevision:requestId});
  });
  for (const request of requests) {
    const lease = seed(env,request);
    await env.recovery.readback(lease,signal());
    const html = renderToStaticMarkup(createElement(RecoveryPanel,{recovery:env.recovery,listLoading:true}));
    assert.ok(html.includes('Request ID: '+request.requestId));
    assert.ok(html.includes('Original expected revision: '+request.expectedRevision));
    assert.doesNotMatch(html,/expectedRevision|&quot;payload|job-agent-skills-pending|source-digest/);
    assert.equal(html.includes('Wait for the Skills list'),request === activate);
  }
  const html = renderToStaticMarkup(createElement(DiscardConfirmation));
  assert.match(html,/id="discard-consequences".*aria-describedby="discard-consequences">Keep saved request.*Confirm local discard/s);
});

test('ordinary reads keep the activation control waiting through database recovery', {timeout:10000},async t => {
  const {RecoveryPanel} = await loadPanel(t);
  for (const mode of ['inventory','demand']) await t.test(mode,async inner=>{
    const waiting = deferred();
    let attempts = 0;
    const env = await setup(inner,url=>{
      const action = url.searchParams.get('action');
      if (++attempts === 1) return reply({code:'DATABASE_RESUMING'},503);
      return reply({scope:'ALL',action,offset:0,items:[],nextOffset:null,v2Active:true});
    });
    inner.after(env.runtime.subscribe(()=>{if (env.runtime.getSnapshot().waking) waiting.resolve();}));
    const lease = seed(env,activate);
    const render = listLoading=>renderToStaticMarkup(createElement(RecoveryPanel,{recovery:env.recovery,listLoading}));
    const list = readSkillsPage(env.runtime.api,{mode,scope:'ALL'},0,signal());
    await waiting.promise;
    assert.match(render(true),/disabled="">Read current server state.*Wait for the Skills list/s);
    assert.equal(attempts,1);
    assert.deepEqual((await list).rows,[]);
    assert.doesNotMatch(render(false),/disabled="">Read current server state|Wait for the Skills list/);
    assert.deepEqual(await env.recovery.readback(lease,signal()),['Skills matching is enabled.']);
    assert.equal(attempts,3);
    assert.equal(env.storage.getItem(slot),lease.serialized);
    assert.equal(env.writes().length,0);
  });
});

test('list reload and sample changes cancel activation inspection and allow another read',{timeout:5000},async t=>{
  for (const scope of ['ALL','alex-at']) {
    const started = deferred(), states = [];
    let inspections = 0;
    const env = await setup(t,(url,options)=>{
      const params = url.searchParams;
      if (params.get('limit') === '1') {
        inspections++;
        if (inspections === 1) {
          started.resolve();
          return new Promise((_,reject)=>options.signal.addEventListener('abort',()=>reject(options.signal.reason),{once:true}));
        }
        if (inspections === 2) return reply({},404);
      }
      return reply({scope:params.get('profile'),action:'inventory',offset:0,items:[],nextOffset:null,v2Active:false});
    });
    const lease = seed(env,activate);
    const stop = runRead(s=>env.recovery.readback(lease,s),state=>states.push(state),()=> 'error');
    await started.promise;
    stop();
    const list = await readSkillsPage(env.runtime.api,{scope,mode:'inventory'},0,signal());
    assert.deepEqual(list.rows,[]);
    assert.deepEqual(states,[]);
    await assert.rejects(env.recovery.readback(lease,signal()),/activation status/);
    assert.deepEqual(await env.recovery.readback(lease,signal()),['Skills matching is inactive.']);
    assert.equal(env.storage.getItem(slot),lease.serialized);
    assert.equal(env.writes().length,0);
  }
});


test('advisory dictionary decisions use the same exact retained request and receipt',async t=>{
  const request={action:'skills_llm_dictionary',profile:'alex-de',requestId,expectedRevision:revision,
    payload:{vacancyId:8,sourceId:99,extractionId:'123',nameKey:'synthetic skill',decision:'LINK',targetSkillId:skillId}};
  const env=await setup(t,(_url,options)=>{
    assert.equal(options.body,raw(request));return reply(receipt(request,true));
  });
  const lease=seed(env,request);
  assert.equal(permitsRetry(lease),true);
  assert.match(pendingNotice(env.runtime.pending).label,/Discovered skill/);
  assert.ok(retainedDetails(lease).some(item=>item.includes('synthetic skill')));
  assert.equal((await env.recovery.retry(lease)).kind,'confirmed');
  assert.equal(env.runtime.pending.skills(),null);
  assert.throws(()=>env.runtime.pending.reserveSkills({...request,payload:{...request.payload,targetSkillId:null}}));
  assert.throws(()=>env.runtime.pending.reserveSkills({...request,payload:{...request.payload,decision:'REJECT'}}));
});
