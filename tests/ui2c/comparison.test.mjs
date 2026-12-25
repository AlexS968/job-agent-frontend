import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transformWithOxc} from 'vite';
import {createRuntime} from '../../src/app/runtime.ts';
import {readDetails,readSkillsCard,startRead} from '../../src/features/vacancies/api.ts';
import {acceptPage,correctionKey,evidencePosition,snapshotOf} from '../../src/features/vacancies/comparison/evidence.ts';
import {detailsFailure,transitionDetails} from '../../src/features/vacancies/comparison/details.ts';
import {createAssessmentNavigation} from '../../src/app/assessment-target.ts';
import {assessmentTarget,buildOverride,canAcceptRefresh,createOverrides} from '../../src/features/vacancies/comparison/override.ts';
import {Browser,Storage,active,owner,assessment,decision,deferred,reply,revision,requestId,skillId,tick} from '../ui1/fixtures.mjs';

const profile = 'alex-de', scope = profile, sourceId = 99;
const identity = '9007199254740991', sourceRevision = 'digest', dictionaryVersion = 'd1';
const writeRevision = 'a1111111-1111-1111-8111-111111111111';
const item = {vacancyId:7,title:'Engineer',skillsExclusion:{sourceId,sourceRevision,calculationId:identity}};
const option = {id:skillId,name:'C++',kind:'TECHNOLOGY',target:3,floor:2,targetSource:'default',evidence:[{text:'<b>C++</b>'}]};
const group = {importance:'REQUIRED',eligibility:'BLOCKER',alternatives:[option],assessed:{[skillId]:0},points:0};
const later = {importance:'PREFERRED',alternatives:[option],assessmentEffects:{[skillId]:'PREFERRED_ONLY'},importanceUncertain:true};
const page = (extra={}) => ({scope,action:'card',offset:0,state:'CURRENT',formulaVersion:'v2.0',sourceId,sourceRevision,identity,
  inventoryRevision:revision,dictionaryVersion,writeRevision,reasonContext:'UNCHANGED',expectedCalculationId:identity,
  items:[group],nextOffset:null,...extra});
const position = evidencePosition(0,0,group);
const fresh = snapshotOf(item,profile,page());
const changes = {target:4,importance:null};
const signal = () => new AbortController().signal;
const slot = 'job-agent-skills-pending-v1:' + encodeURIComponent(owner);
const saved = request => ({saved:true,revision,request});

async function setup(t, respond, {enabled=true,storage=new Storage(),uuid=()=>requestId}={}) {
  const calls = [],host = new Browser();
  const runtime = createRuntime({host,events:host,storage,request:async (url,options) => {
    if (url === '/config') return reply({feedbackEnabled:enabled});
    if (url === '/session') return reply(active);
    if (url === '/logout') return reply({ok:true});
    const target = new URL(url,'https://fixture.invalid');
    calls.push({target,options});
    return respond(target,options);
  }});
  t.after(runtime.mount());await runtime.session.ensure();
  return {runtime,host,storage,calls,service:createOverrides(runtime,uuid),writes:()=>calls.filter(x=>x.target.pathname==='/feedback')};
}

test('F3 binds every continuation version and refuses missing, changed or malformed pages', () => {
  const first = acceptPage(item,profile,page({nextOffset:1}),0).evidence;
  assert.equal(first.next,1);
  const incoming = page({offset:1,items:[later]});
  const result = acceptPage(item,profile,incoming,1,first);
  assert.deepEqual(result.evidence.entries.map(e => e.offset),[0,1]);
  assert.equal(result.evidence.next,null);
  assert.equal(acceptPage(item,profile,incoming,1,result.evidence).kind,'invalidated');
  for (const mismatch of [{inventoryRevision:'other'}, {dictionaryVersion:'d2'}, {identity:'123'},
    {sourceRevision:'changed'}, {sourceId:100}, {formulaVersion:'legacy'}, {scope:'alex-at'}, {state:'PENDING'}, {state:'UNAVAILABLE'},
    {reasonContext:'UPDATED'}, {offset:2}, {items:[null]}, {nextOffset:1}]) {
    assert.equal(acceptPage(item,profile,{...incoming,...mismatch},1,first).kind,'invalidated',JSON.stringify(mismatch));
  }
  assert.equal(acceptPage({...item,vacancyId:9},profile,incoming,1,first).kind,'invalidated');
  assert.equal(acceptPage(item,profile,null,1,first).kind,'invalidated');
});

test('legacy proof uses a hash and omits expectedCalculationId',async t => {
  const legacy = {...item,skillsExclusion:{sourceId,calculationId:null},comparison:{sourceId,identity:'a'.repeat(64),state:'CURRENT'}};
  const env = await setup(t,url => {
    assert.equal(url.searchParams.has('expectedCalculationId'),false);
    if (!url.searchParams.has('view')) return reply({profile,items:[legacy]});
    return reply({state:'CURRENT',scope,action:'card',offset:0,sourceId,identity:legacy.comparison.identity,inventoryRevision:revision,dictionaryVersion,
      items:[{index:0,operator:'AND',strength:'REQUIRED'}],nextOffset:null});
  });
  const result = await readDetails(env.runtime.api,profile,legacy,signal());
  assert.equal(acceptPage(legacy,profile,result.reason,0).kind,'ready');
});

test('target-only, importance-only and combined payloads preserve null and no floor change',() => {
  for (const draft of [changes,{target:null,importance:'MENTIONED'},{target:1,importance:'PREFERRED'}]) {
    const req = buildOverride(fresh,skillId,draft,writeRevision,requestId);
    assert.deepEqual(req.payload,{vacancyId:7,sourceId,identity,sourceRevision,alternative:skillId,...draft});
    assert.equal(req.expectedRevision,writeRevision);
  }
  for (const draft of [{target:null,importance:null},{target:0,importance:null},{target:5,importance:'REQUIRED'},
    {target:null,importance:'OPTIONAL'}]) assert.throws(()=>buildOverride(fresh,skillId,draft,writeRevision,requestId));
  assert.throws(()=>buildOverride(fresh,'other',changes,writeRevision,requestId));
});

test('later-page preflight uses current writeRevision, reserves canonical bytes and invalidates before POST',async t => {
  const gate = deferred(), arrived = deferred(), sent = deferred(), post = deferred();
  const env = await setup(t,(url,opts) => {
    if (url.pathname === '/feedback') {
      assert.equal(env.service.mark(7,sourceId).status,'submitting');
      assert.equal(env.storage.getItem(slot),opts.body);sent.resolve();
      return post.promise;
    }
    assert.equal(url.searchParams.get('offset'),'21');
    assert.equal(url.searchParams.get('expectedCalculationId'),identity);
    arrived.resolve();return gate.promise;
  });
  const submitting = env.service.submit(item,fresh,evidencePosition(21,0,later),option,changes,signal());
  await arrived.promise;
  await assert.rejects(env.service.submit(item,fresh,evidencePosition(21,0,later),option,changes,signal()),/already/);
  gate.resolve(reply(page({offset:21,items:[later]})));
  await sent.promise;
  const wire = env.runtime.pending.skills();
  assert.equal(wire.request.expectedRevision,writeRevision);
  assert.equal(wire.request.requestId,requestId);
  assert.deepEqual(Object.keys(JSON.parse(wire.serialized)),['action','expectedRevision','payload','profile','requestId']);
  assert.equal(env.service.mark(8,sourceId),undefined);
  assert.equal(env.service.mark(7,100),undefined);
  const duringWrite = env.service.beginRead();
  post.resolve(reply(saved(wire.request)));
  await submitting;
  assert.equal(env.writes().length,1);
  assert.equal(env.storage.getItem(slot),null);
  const mark = env.service.mark(7,sourceId);
  assert.equal(mark.status,'saved');
  assert.equal(canAcceptRefresh(mark,fresh,page()),false);
  assert.equal(canAcceptRefresh(mark,null,{state:'PENDING'}),true);
  const next = page({identity:'1000',writeRevision:revision});
  assert.equal(canAcceptRefresh(mark,snapshotOf(item,profile,next),next),true);
  const projected = {...item,comparison:next,skillsExclusion:{...item.skillsExclusion,calculationId:'1000'}};
  assert.equal(env.service.observe(projected,profile,duringWrite),false);
  assert.equal(env.service.observe(projected,profile,env.service.beginRead()),true);
});

test('stale, invalid, superseded or departed preflight sends no correction',async t => {
  for (const label of ['disabled','stale','wrong alternative','missing scope','write revision','changed dictionary','changed inventory','HTTP error','abort','collapsed','profile','logout','slot acquired']) {
    await t.test(label,async inner => {
      const gate = deferred(), arrived = deferred(),controller = new AbortController();
      const env = await setup(inner,() => {arrived.resolve();return gate.promise;},{enabled:label !== 'disabled'});
      let open = true;
      const run = env.service.submit(item,fresh,position,option,changes,controller.signal,()=>open);
      const rejected = assert.rejects(run);
      if (label !== 'disabled') {
        await arrived.promise;
        if (label === 'abort') controller.abort();
        if (label === 'collapsed') open = false;
        if (label === 'profile') env.runtime.navigation.setProfile('alex-at');
        if (label === 'logout') await env.runtime.session.logout();
        if (label === 'slot acquired') env.runtime.pending.reserveSkills(assessment);
        const replacements = {stale:{state:'STALE'},'wrong alternative':{items:[{...group,alternatives:[]}]},
          'missing scope':{scope:undefined},'write revision':{writeRevision:null},'changed dictionary':{dictionaryVersion:'d2'},'changed inventory':{inventoryRevision:'other'}};
        gate.resolve(label === 'HTTP error' ? reply({},403) : reply(page(replacements[label])));
      }
      await rejected;
      assert.equal(env.writes().length,0);
      if (label === 'slot acquired') assert.equal(env.runtime.pending.skills().request.action,'skills_v2_assess');
    });
  }
});

test('D7 pending assessment blocks override, lost response exposes original override for exact replay',async t => {
  let first = true;
  const env = await setup(t,(url,opts) => {
    if (url.pathname !== '/feedback') return reply(page());
    if (first) {first = false;throw new TypeError('Lost response');}
    return reply(saved(JSON.parse(opts.body)));
  });
  const assessmentLease = env.runtime.pending.reserveSkills(assessment);
  await assert.rejects(env.service.submit(item,fresh,position,option,changes,signal()),/already exists/);
  assert.equal(env.calls.length,0);
  assert.equal(env.storage.getItem(slot),assessmentLease.serialized);
  env.runtime.pending.discardLocal(assessmentLease);
  const decisionLease = env.runtime.pending.reserveDecision(decision);
  await assert.rejects(env.service.submit(item,fresh,position,option,changes,signal()),/not confirmed/);
  const mark = env.service.mark(7,sourceId);
  assert.equal(mark.status,'unconfirmed');
  assert.equal(canAcceptRefresh(mark,fresh,page()),false);
  const retained = env.runtime.pending.skills();
  assert.equal(retained.request.payload.alternative,skillId);
  assert.equal(retained.request.payload.sourceRevision,sourceRevision);
  assert.throws(()=>env.runtime.pending.reserveSkills(assessment),/Resolve/);
  const recovered = await setup(t,(url,opts)=>reply(saved(JSON.parse(opts.body))),{storage:env.storage});
  const restored = recovered.service.mark(7,sourceId);
  assert.equal(restored.status,'unconfirmed');
  assert.equal(canAcceptRefresh(restored,fresh,page()),false);
  assert.equal(recovered.service.mark(7,100),undefined);
  const retry = recovered.runtime.pending.skills();
  assert.equal(retry.serialized,retained.serialized);
  await recovered.runtime.api.submit(retry);
  assert.equal(recovered.writes()[0].options.body,env.writes()[0].options.body);
  assert.equal(env.storage.getItem(slot),null);
  assert.equal(env.runtime.pending.decision(profile,7).serialized,decisionLease.serialized);
});

test('unconfirmed overrides retain lease on malformed receipts and HTTP errors',async t => {
  for (const label of [400,401,403,409,503,'mismatch','invalid revision','malformed']) {
    await t.test(String(label),async inner => {
      const env = await setup(inner,(url,opts) => {
        if (url.pathname !== '/feedback') return reply(page());
        if (typeof label === 'number') return reply({},label);
        const receipt = saved(JSON.parse(opts.body));
        if (label === 'mismatch') receipt.request.payload.target = 1;
        if (label === 'invalid revision') receipt.revision = 'bad';
        return label === 'malformed' ? new Response('{bad') : reply(receipt);
      });
      await assert.rejects(env.service.submit(item,fresh,position,option,changes,signal()));
      assert.equal(env.writes().length,1);
      assert.equal(env.storage.getItem(slot),env.writes()[0].options.body);
      assert.equal(env.service.mark(7,sourceId).status,'unconfirmed');
    });
  }
});

test('assessment links carry authority and return context without reserving or writing',async t => {
  const env = await setup(t,()=>{throw Error('No requests expected');});
  assert.equal(assessmentTarget(fresh,group,option,true),null);
  assert.equal(assessmentTarget(fresh,later,{...option,kind:'CERTIFICATION'},true),null);
  const target = assessmentTarget(fresh,later,option,true);
  const during = [];
  t.after(env.runtime.navigation.subscribe(() => {
    if (env.runtime.navigation.getSnapshot().route === 'skills') during.push(env.runtime.assessment.current());
  }));
  env.service.openAssessment(target);
  assert.equal(env.runtime.navigation.getSnapshot().route,'skills');
  assert.deepEqual(env.runtime.assessment.current(),{...target,returnTo:{route:'vacancies',profile,
    vacancyId:7,query:env.host.location.search}});
  assert.deepEqual(during,[env.runtime.assessment.current()]);
  env.runtime.navigation.navigate('vacancies');
  env.runtime.navigation.navigate('skills');
  assert.equal(env.runtime.assessment.current(),undefined);
  env.runtime.navigation.navigate('vacancies');
  env.service.openAssessment(target);
  assert.ok(env.runtime.assessment.current());
  assert.equal(env.storage.getItem(slot),null);
  assert.equal(env.writes().length,0);
  await env.runtime.session.logout();
  assert.equal(env.runtime.assessment.current(),undefined);
});

test('storage access and failed readback produce zero POST',async t => {
  for (const phase of ['access','quota','readback']) await t.test(phase,async inner => {
    const storage = new Storage();
    const env = await setup(inner,()=>reply(page()),{storage});
    const get = storage.getItem.bind(storage), set = storage.setItem.bind(storage);
    storage.getItem = key => {
      if (key === slot && (phase === 'access' || phase === 'readback' && get(key))) throw new DOMException('Unavailable','SecurityError');
      return get(key);
    };
    storage.setItem = (key,value) => {
      if (key === slot && phase === 'quota') throw new DOMException('Full','QuotaExceededError');
      set(key,value);
    };
    await assert.rejects(env.service.submit(item,fresh,position,option,changes,signal()),/storage|retained/);
    assert.equal(env.writes().length,0);
    assert.equal(Boolean(get(slot)),phase === 'readback');
  });
});

test('obsolete evidence cannot publish after Details disposal',async () => {
  const read = deferred(), entries = [];
  const stop = startRead(()=>read.promise,state=>entries.push(state));
  stop();read.resolve(page());await tick();
  assert.deepEqual(entries,[]);
});

async function comparisonViews(t) {
  const paths = ['VacancyCard.tsx','comparison/Comparison.tsx','comparison/Advisory.tsx'];
  const urls = paths.map(p=>new URL('../../src/features/vacancies/' + p,import.meta.url));
  const sources = new Map(await Promise.all(urls.map(async url=>{
    const filename=fileURLToPath(url);
    const {code}=await transformWithOxc(await readFile(filename,'utf8'),filename,{jsx:{runtime:'automatic'}});
    return [url.href,code];
  })));
  const hooks=registerHooks({load(url,context,next) {
    return sources.has(url) ? {format:'module',source:sources.get(url),shortCircuit:true} : next(url,context);
  }});
  t.after(()=>hooks.deregister());
  return Promise.all(urls.map(url=>import(url)));
}

test('Advisory evidence uses only supplied preference provenance at both levels',async t=>{
  const [,,{AdvisoryEvidence}]=await comparisonViews(t);
  const render=items=>renderToStaticMarkup(createElement(AdvisoryEvidence,{
    item,profile,source:sourceId,offset:0,service:{enabled:()=>false},onSaved(){},
    page:{state:'CURRENT',items,comparisonStale:true,extractionState:'PARTIAL'}
  }));
  const term=(name,strength,strengthOrigin)=>({name,strength,strengthOrigin,matchState:'PENDING_REFRESH'});
  const single=(importance,importanceOrigin)=>({importance,importanceOrigin,alternatives:[term('Java',importance,importanceOrigin)]});
  for(const origin of ['EXPLICIT','INHERITED',null,undefined,'FUTURE']) {
    const html=render([single('PREFERRED',origin)]);
    assert.doesNotMatch(html,/inferred/);
    assert.equal(html.match(/· Preferred ·/g).length,2);
  }
  const legacy=render([{importance:'PREFERRED',alternatives:[{name:'Java',strength:'PREFERRED'}]}]);
  assert.doesNotMatch(legacy,/inferred/);
  const mixed={operator:'AND',importance:'UNKNOWN',importanceOrigin:null,alternatives:[
    term('Java','REQUIRED','EXPLICIT'),{...term('Kotlin','UNKNOWN',null),negated:true}]};
  const preferred={operator:'AND',importance:'PREFERRED',importanceOrigin:'DEFAULT',alternatives:[
    term('Java','PREFERRED','DEFAULT'),term('Docker','PREFERRED','EXPLICIT')]};
  const html=render([preferred,mixed,single('REQUIRED','DEFAULT'),single('UNKNOWN','DEFAULT'),single(undefined,undefined)]);
  assert.equal(html.match(/· Preferred \(inferred\) ·/g).length,2);
  assert.equal(html.match(/means Job Agent treated the skill as desirable/g).length,1);
  assert.match(html,/Docker · Preferred ·/);
  assert.match(html,/All requirements \(AND\) · Unknown ·/);
  assert.match(html,/Kotlin · Unknown · Pending refresh · Negated/);
  assert.match(html,/Java · Required ·/);
  assert.match(html,/pending refresh/);
  assert.match(html,/Partial extraction/);
  assert.doesNotMatch(html,/undefined|null|REQUIRED|PREFERRED/);
  assert.match(render([{...mixed,alternatives:[term('Java','PREFERRED','DEFAULT'),term('Go','REQUIRED','EXPLICIT')]}]),
    /All requirements \(AND\) · Unknown ·/);
});

test('React shows compatible evidence during a continuation and retry, and hides it on invalidation',async t => {
  const [{DetailsView},{ComparisonEvidence}]=await comparisonViews(t);
  const reason=page({nextOffset:1});
  const evidence=acceptPage(item,profile,reason,0).evidence;
  const props={visible:{result:{item,reason,updated:false},evidence},loading:true,conflict:false,refresh(){},retry(){},more(){}};
  const render = extra => renderToStaticMarkup(createElement(DetailsView,{...props,...extra}));
  assert.match(render(),/Loading more Skills evidence/);
  assert.match(render(),/Your assessment: 0/);
  assert.match(render(),/&lt;b&gt;C\+\+&lt;\/b&gt;/);
  assert.match(render({loading:false,error:'Temporary read failure'}),/Your assessment: 0/);
  assert.match(render({loading:false,error:'Temporary read failure'}),/Retry details/);
  assert.doesNotMatch(render({conflict:true}),/Your assessment: 0/);
  assert.match(render({conflict:true}),/Refresh comparison/);
  const retry=page({offset:1,items:[{...later,alternatives:[{...option,name:'Other'}]}]});
  const appended=acceptPage(item,profile,retry,1,evidence).evidence;
  const success=render({loading:false,visible:{result:{item,reason:retry,updated:false},evidence:appended}});
  assert.equal((success.match(/Your assessment: 0/g) ?? []).length,1);
  assert.match(success,/Your assessment: Not assessed/);
  assert.match(success,/Eligibility floor 2/);
  assert.match(success,/Importance unclear/);
  const mixed = page({items:[
    {importance:'MENTIONED', unresolved:{text:'ambiguous wording'}},
    {...later, alternatives:[{...option,name:'Java'},{...option,name:'C++'}], overrides:[{recordedAt:'2026-01-02T03:04:05Z'}]},
    {...group, alternatives:[{...option,kind:'CERTIFICATION'}], assessed:{[skillId]:{held:false}}},
  ]});
  const markup=renderToStaticMarkup(createElement(ComparisonEvidence,{item,reason:mixed}));
  for (const [label, permission, allowed] of mandatoryCases) {
    const currentGroup = mandatoryGroup(permission);
    const reason = page({items:[currentGroup]});
    const evidence = acceptPage(item,profile,reason,0).evidence;
    const rendered = renderToStaticMarkup(createElement(ComparisonEvidence,
      {item,reason,evidence,service:{enabled:()=>true}}));
    assert.match(rendered,allowed ? /<option value="REQUIRED">/ : /<option value="REQUIRED" disabled="">/, label);
    assert.match(rendered,/<option value="PREFERRED">/,label);
  }
  assert.match(markup,/Java or C\+\+/);
  assert.match(markup,/Owner correction recorded/);
  assert.match(markup,/Qualification not held/);
  assert.match(markup,/Unresolved requirement wording: ambiguous wording/);
  assert.match(markup,/affects only the preferred contribution/);
  assert.match(markup,/Missing an optional skill does not exclude/);
  const legacy=renderToStaticMarkup(createElement(ComparisonEvidence,{item,reason:{state:'CURRENT',items:[
    {index:0,operator:'OR',strength:'REQUIRED',outcome:'GAP',sourceExcerpt:'either',excerptTruncated:true},
    {index:2,strength:'REQUIRED',outcome:'NOT_ASSESSED',reason:'UNMAPPED'},
    {index:1,parent:0,displayOnly:true,reason:'NEGATED_REQUIREMENT',constraints:[{kind:'YEARS',sourceExcerpt:'two years'}]},
  ]}}));
  assert.match(legacy,/ANY alternative/);
  assert.match(legacy,/Negated requirement/);
  assert.match(legacy,/Within group 1/);
  assert.match(legacy,/excerpt shortened/);
  assert.match(legacy,/Assessment or comparable evidence is still needed/);
});

test('late override confirmation after profile change or lease replacement leaves the retained operation intact',async t => {
  for (const variant of ['profile','replacement']) await t.test(variant,async inner => {
    const post = deferred(), sent = deferred();
    const env = await setup(inner,(url,opts)=>{
      if (url.pathname !== '/feedback') return reply(page());
      sent.resolve(opts.body);return post.promise;
    });
    const sending = env.service.submit(item,fresh,position,option,changes,signal());
    const rejected = assert.rejects(sending);
    const bytes = await sent.promise;
    if (variant === 'profile') env.runtime.navigation.setProfile('alex-at');
    else env.storage.setItem(slot, JSON.stringify(assessment));
    post.resolve(reply(saved(JSON.parse(bytes))));
    await rejected;
    assert.equal(env.service.mark(7,sourceId).status,'unconfirmed');
    assert.equal(env.storage.getItem(slot),variant === 'profile' ? bytes : JSON.stringify(assessment));
    assert.equal(env.writes().length,1);
  });
});

test('server evidence offset limit retains the final returned rows',async t => {
  const env = await setup(t,()=>reply(page({offset:1024,nextOffset:1025})));
  const last = await readSkillsCard(env.runtime.api,profile,item.vacancyId,sourceId,1024,signal(),identity);
  assert.deepEqual(last.items,[group]);
  assert.equal(last.nextOffset,null);
  assert.equal(last.pageTruncated,true);
});

test('UPDATED first page supplies the continuation and retry anchor used by Details',async t => {
  const priorId = '123', updated = {...item,skillsExclusion:{...item.skillsExclusion,calculationId:identity}};
  const original = {...item,skillsExclusion:{...item.skillsExclusion,calculationId:priorId}};
  const queries = [];
  let failed = false;
  const env = await setup(t,url => {
    if (url.searchParams.get('view') !== 'skills') return reply({profile,items:[updated]});
    const id = url.searchParams.get('expectedCalculationId'), offset = Number(url.searchParams.get('offset'));
    queries.push([id,offset]);
    if (offset > 0 && !failed) {failed = true;return reply({code:'READ_FAILED'},503);}
    return reply(page({reasonContext:id === priorId ? 'UPDATED' : 'UNCHANGED',expectedCalculationId:id,
      offset,items:offset ? [later] : [group],nextOffset:offset ? null : 1}));
  });
  const result = await readDetails(env.runtime.api,profile,original,signal());
  const first = transitionDetails(result,profile,0);
  assert.equal(first.kind,'display');
  assert.equal(first.anchor.skillsExclusion.calculationId,identity);
  assert.equal(first.evidence.entries.length,1);
  const more = () => readDetails(env.runtime.api,profile,first.anchor,signal(),first.evidence.next);
  await assert.rejects(more(),error => {
    assert.equal(detailsFailure(error).hide,false);
    return true;
  });
  assert.equal(first.evidence.entries.length,1);
  const second = transitionDetails(await more(),profile,1,first.evidence);
  assert.deepEqual(second.evidence.entries.map(entry => entry.group),[group,later]);
  assert.deepEqual(queries,[[priorId,0],[identity,1],[identity,1]]);
  assert.equal(transitionDetails({item:updated,reason:page({identity:'1000',offset:1}),updated:true},profile,1,first.evidence).kind,'invalidated');
});

test('scoped authoritative projections retire the correction while old reads stay masked',async t => {
  const display = (id,state='CURRENT') => ({...item,comparison:{state,formulaVersion:'v2.0',
    ...state === 'CURRENT' && {identity:id}},skillsExclusion:{...item.skillsExclusion,calculationId:id}});
  const env = await setup(t,(url,opts) => url.pathname === '/feedback' ?
    reply(saved(JSON.parse(opts.body))) : reply(page()));
  const oldTicket = env.service.beginRead(), oldCard = display(identity);
  const sending = env.service.submit(item,fresh,position,option,changes,signal());
  await sending;
  const ticket = env.service.beginRead();
  const updatedCard = display('2000'), recoveryCard = display('2000');
  assert.equal(env.service.observe(updatedCard,profile,oldTicket),false);
  assert.equal(env.service.observe(oldCard,profile,ticket),false);
  assert.equal(env.service.observe(updatedCard,profile,ticket),true);
  assert.equal(env.service.covers(updatedCard,profile),true);
  assert.equal(env.service.covers(recoveryCard,profile),false);
  assert.equal(env.service.observe(recoveryCard,profile,ticket),true);
  assert.equal(env.service.covers(oldCard,profile),false);
  env.runtime.navigation.setProfile('alex-at');
  const at = display(null,'PENDING');
  assert.equal(env.service.observe(at,'alex-at',env.service.beginRead()),true);
  assert.equal(env.service.mark(7,sourceId).status,'retired');
  assert.equal(env.service.covers(updatedCard,profile),true);
  assert.equal(env.service.covers(oldCard,profile),false);
  assert.equal(env.service.covers({...item,vacancyId:8},profile),true);
});

test('preflight mismatch is cleared by an authoritative list read without a write',async t => {
  const env = await setup(t,()=>reply(page({items:[later]})));
  const old = env.service.beginRead();
  await assert.rejects(env.service.submit(item,fresh,position,option,changes,signal()),/context changed/);
  const list = {...item,comparison:{state:'CURRENT',identity,formulaVersion:'v2.0'}};
  assert.equal(env.service.observe(list,profile,old),false);
  assert.equal(env.service.observe(list,profile,env.service.beginRead()),true);
  assert.equal(env.service.mark(7,sourceId).status,'retired');
  assert.equal(env.service.covers(list,profile),true);
  assert.equal(env.writes().length,0);
});

test('local reconciliation requires new server evidence and preserves a replacement lease',async t => {
  const env = await setup(t,(url,opts) => {
    if (url.pathname === '/feedback') throw new TypeError('Lost response');
    return reply(page());
  });
  await assert.rejects(env.service.submit(item,fresh,position,option,changes,signal()));
  const old = env.runtime.pending.skills(), oldTicket = env.service.beginRead();
  env.runtime.pending.discardLocal(old);
  env.service.reconcilePending();
  const list = {...item,comparison:{state:'CURRENT',identity,formulaVersion:'v2.0'}};
  assert.equal(env.service.mark(7,sourceId).status,'resolved');
  assert.equal(env.service.observe(list,profile,oldTicket),false);
  assert.equal(env.service.covers(list,profile),false);
  assert.equal(env.service.observe(list,profile,env.service.beginRead()),true);
  const replacement = env.runtime.pending.reserveSkills({...old.request,requestId:'11111111-1111-4111-8111-111111111111'});
  env.service.reconcilePending();
  assert.throws(()=>env.runtime.pending.discardLocal(old));
  env.service.reconcilePending();
  assert.equal(env.runtime.pending.skills().serialized,replacement.serialized);
  assert.equal(env.service.mark(7,sourceId).status,'unconfirmed');
  assert.equal(env.service.covers(list,profile),false);
});

test('last addressable page uses exact row and never substitutes another occurrence',async t => {
  let response = page({offset:1024,items:[later,group]});
  const env = await setup(t,(url,opts) => {
    if (url.pathname === '/feedback') return reply(saved(JSON.parse(opts.body)));
    assert.equal(url.searchParams.get('offset'),'1024');
    return reply(response);
  });
  const row = evidencePosition(1024,1,group);
  const differentGroup = {...group,alternatives:[{...option,evidence:[{text:'A different C++ requirement'}]}]};
  response = page({offset:1024,items:[group,differentGroup]});
  await assert.rejects(env.service.submit(item,fresh,row,option,changes,signal()),/context changed/);
  await assert.rejects(env.service.submit(item,fresh,{...row,row:20},option,changes,signal()),/valid/);
  await assert.rejects(env.service.submit(item,fresh,{...row,pageOffset:1025},option,changes,signal()),/valid/);
  assert.equal(env.writes().length,0);
  response = page({offset:1024,items:[later,group]});
  await env.service.submit(item,fresh,row,option,changes,signal());
  assert.equal(env.writes().length,1);
});

test('access-denial transition hides evidence while transient errors preserve it', () => {
  for (const error of [Object.assign(Error('rejected'),{status:401}),Object.assign(Error('denied'),{status:403}),
    Object.assign(Error('ended'),{code:'SESSION_ENDED'})]) {
    const next = detailsFailure(error);
    assert.equal(next.hide,true);
    assert.equal(next.reason,'access');
    assert.match(next.message,/Access expired or denied/);
  }
  assert.equal(detailsFailure(new SyntaxError()).hide,true);
  assert.equal(detailsFailure(new SyntaxError()).reason,'malformed');
  assert.equal(detailsFailure(Object.assign(Error('unavailable'),{status:503})).hide,false);
});

test('correction identity changes with calculation, source or alternative at the same row', () => {
  const key = correctionKey(fresh,position,skillId);
  assert.equal(correctionKey({...fresh},{...position},skillId),key);
  for (const snapshot of [{...fresh,identity:'1234'},{...fresh,sourceRevision:'new-source'},
    {...fresh,sourceId:100},{...fresh,inventoryRevision:'changed'}]) {
    assert.notEqual(correctionKey(snapshot,position,skillId),key);
  }
  assert.notEqual(correctionKey(fresh,position,requestId),key);
});

test('assessment target is unavailable during failed navigation and after authority replacement', () => {
  const original = {owner:'synthetic',generation:1,state:'active'};
  let authority = original, nav = {route:'vacancies',profile,query:'',generation:1}, succeed = false;
  let observed;
  const producer = createAssessmentNavigation({
    getSnapshot:()=>nav,
    navigate(route) {
      if (!succeed) {observed=producer.current();throw Error('Navigation interrupted');}
      nav = {...nav,route,generation:nav.generation+1};
      observed = producer.current();
    },
  },()=>authority);
  const target = assessmentTarget(fresh,later,option,false);
  assert.throws(()=>producer.open(target),/interrupted/);
  assert.equal(observed,undefined);
  assert.equal(producer.current(),undefined);
  succeed = true;
  producer.open(target);
  assert.equal(observed.skillId,skillId);
  authority = {...authority,owner:'replacement',generation:2};
  assert.equal(producer.current(),undefined);
});

test('a late completion cannot replace a newer retained operation mark',async t => {
  const post = deferred(), sent = deferred();
  const env = await setup(t,(url,opts)=>{
    if (url.pathname !== '/feedback') return reply(page());
    sent.resolve(opts.body);return post.promise;
  });
  const writing = env.service.submit(item,fresh,position,option,changes,signal());
  const rejected = assert.rejects(writing);
  const bytes = await sent.promise;
  const replacement = {...JSON.parse(bytes),requestId:'11111111-1111-4111-8111-111111111111'};
  env.storage.setItem(slot,JSON.stringify(replacement));
  env.service.reconcilePending();
  const mark = env.service.mark(7,sourceId);
  assert.equal(mark.status,'unconfirmed');
  assert.equal(mark.leaseBytes,JSON.stringify(replacement));
  post.resolve(reply(saved(JSON.parse(bytes))));
  await rejected;
  assert.equal(env.service.mark(7,sourceId),mark);
  assert.equal(env.runtime.pending.skills().serialized,JSON.stringify(replacement));
});

test('a later AT preflight mismatch preserves the earlier DE write fence',async t => {
  let at = false;
  const env = await setup(t,(url,opts)=>{
    if (url.pathname === '/feedback') return reply(saved(JSON.parse(opts.body)));
    return reply(at ? page({scope:'alex-at',identity:'456',expectedCalculationId:'456',items:[later]}) : page());
  });
  await env.service.submit(item,fresh,position,option,changes,signal());
  env.runtime.navigation.setProfile('alex-at');at = true;
  const atSnapshot = {...fresh,profile:'alex-at',identity:'456'};
  await assert.rejects(env.service.submit(item,atSnapshot,position,option,changes,signal()),/context changed/);
  const oldDe = {...item,comparison:{identity,state:'CURRENT',formulaVersion:'v2.0'}};
  assert.equal(env.service.mark(7,sourceId).snapshot.identity,identity);
  assert.equal(env.service.observe(oldDe,profile,env.service.beginRead()),false);
  assert.equal(env.writes().length,1);
});

const mandatoryCases = [
  ['all explicitly true',true,true],
  ['false',false,false],
  ['missing',undefined,false],
  ['null',null,false],
  ['malformed string','true',false],
  ['malformed number',1,false],
];
function mandatoryGroup(permission) {
  const alternative = {...option,id:'12345678-1234-1234-8234-123456789015',
    ...(permission === undefined ? {} : {mandatoryAllowed:permission})};
  return {...later, alternatives:[{...option,mandatoryAllowed:true},alternative]};
}

test('REQUIRED promotion requires every authoritative alternative to explicitly allow it',async t => {
  for (const [label,permission,allowed] of mandatoryCases) {
    await t.test(label,async inner => {
      const currentGroup = mandatoryGroup(permission);
      const env = await setup(inner,(url,opts)=>{
        if (url.pathname !== '/feedback') return reply(page({items:[currentGroup]}));
        assert.equal(env.storage.getItem(slot),opts.body);
        assert.equal(JSON.parse(opts.body).payload.importance,'REQUIRED');
        return reply(saved(JSON.parse(opts.body)));
      });
      const promote = env.service.submit(item,fresh,evidencePosition(0,0,currentGroup),option,
        {target:null,importance:'REQUIRED'},signal());
      if (allowed) await promote;
      else await assert.rejects(promote,/without evidence for mandatory importance/);
      assert.equal(env.writes().length,allowed ? 1 : 0);
      assert.equal(env.storage.getItem(slot),null);
    });
  }
});

test('stale mandatory permission cannot reserve, but refreshed optional and target-only corrections work',async t => {
  const stale = mandatoryGroup(true), currentGroup = mandatoryGroup(undefined);
  const env = await setup(t,(url,opts)=>url.pathname === '/feedback' ?
    reply(saved(JSON.parse(opts.body))) : reply(page({items:[currentGroup]})));
  await assert.rejects(env.service.submit(item,fresh,evidencePosition(0,0,stale),option,
    {target:null,importance:'REQUIRED'},signal()),/context changed/);
  assert.equal(env.writes().length,0);
  assert.equal(env.storage.getItem(slot),null);
  for (const draft of [{target:null,importance:'MENTIONED'},changes]) {
    await env.service.submit(item,fresh,evidencePosition(0,0,currentGroup),option,draft,signal());
    const body = JSON.parse(env.writes().at(-1).options.body);
    assert.equal(body.payload.target,draft.target);
    assert.equal(body.payload.importance,draft.importance);
    assert.equal(Object.hasOwn(body.payload,'floor'),false);
  }
  assert.equal(env.writes().length,2);
});

test('65 corrections remain available and the first source still fences its obsolete reads',async t => {
  let serial = 0;
  const env = await setup(t,(url,opts)=>url.pathname === '/feedback' ?
    reply(saved(JSON.parse(opts.body))) : reply(page({sourceId:Number(url.searchParams.get('sourceId'))})),
    {uuid:()=> '12345678-1234-4234-8234-' + String(++serial).padStart(12,'0')});
  const before = env.service.beginRead();
  let firstMark;
  for (let index = 0; index < 65; index++) {
    const current = {...item,vacancyId:item.vacancyId+index,
      skillsExclusion:{...item.skillsExclusion,sourceId:sourceId+index}};
    await env.service.submit(current,{...fresh,vacancyId:current.vacancyId,sourceId:sourceId+index},position,option,changes,signal());
    if (index === 0) firstMark = env.service.mark(item.vacancyId,sourceId);
  }
  assert.equal(env.writes().length,65);
  assert.equal(new Set(env.writes().map(write => JSON.parse(write.options.body).requestId)).size,65);
  assert.equal(env.service.mark(item.vacancyId,sourceId),firstMark);
  const updated = {...item,comparison:{identity:'1234',state:'CURRENT',formulaVersion:'v2.0'},
    skillsExclusion:{...item.skillsExclusion,calculationId:'1234'}};
  assert.equal(env.service.observe(updated,profile,before),false);
  assert.equal(env.service.covers(updated,profile),false);
  assert.equal(env.service.observe(updated,profile,env.service.beginRead()),true);
  assert.equal(env.service.covers(updated,profile),true);
});


test('advisory dictionary decisions progress with fresh revisions and resolve only definitive conflicts',async t=>{
  const revisions=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333'];
  let current=0,mode='saved';
  const env=await setup(t,(url,options)=>{
    if(url.pathname==='/vacancies')return reply({state:'CURRENT',scope:profile,action:'llm_card',offset:0,sourceId:Number(url.searchParams.get('sourceId')),extractionId:'123',dictionaryRevision:revisions[current],comparisonStale:current>0,items:[],nextOffset:null});
    if(mode==='conflict')return reply({code:'SKILLS_CONFLICT'},409);
    if(mode==='lost')return reply({},503);
    const request=JSON.parse(options.body);assert.equal(request.expectedRevision,revisions[current]);current++;
    return reply({saved:true,revision:revisions[current],request});
  });
  const build=(page,vacancyId,nameKey,decision='ACCEPT')=>({action:'skills_llm_dictionary',profile,requestId:crypto.randomUUID(),expectedRevision:page.dictionaryRevision,
    payload:{vacancyId,sourceId,extractionId:page.extractionId,nameKey,decision,targetSkillId:null}});
  let page=await env.service.readAdvisory(profile,7,sourceId,0,signal());
  await env.service.saveAdvisory(build(page,7,'synthetic one'));
  page=await env.service.readAdvisory(profile,8,sourceId,0,signal());assert.equal(page.comparisonStale,true);
  await env.service.saveAdvisory(build(page,8,'synthetic two','REJECT'));
  mode='conflict';await assert.rejects(env.service.saveAdvisory(build(page,8,'synthetic three')),e=>e.dictionaryConflict===true);
  assert.equal(env.runtime.pending.skills(),null);
  page=await env.service.readAdvisory(profile,8,sourceId,0,signal());
  mode='lost';const lost=build(page,8,'synthetic three');await assert.rejects(env.service.saveAdvisory(lost));
  const lease=env.runtime.pending.skills();assert.equal(lease.request.requestId,lost.requestId);
  assert.equal(env.writes().at(-1).options.body,lease.serialized);
  assert.equal(JSON.parse(lease.serialized).expectedRevision,revisions[2]);
});
