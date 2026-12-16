import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transformWithOxc} from 'vite';
import {createRuntime} from '../../src/app/runtime.ts';
import {changePage,changeSelection,createSkillsBookmark,decodeSkillsPage,firstPage,initialSelection,loadSkillsPage,readSkillsPage} from '../../src/features/skills/api.ts';
import {assessmentLabel,frequencyLabel} from '../../src/features/skills/assessment.ts';
import {pendingNotice} from '../../src/features/skills/pending.ts';
import {Browser,Storage,active,owner,assessment,decision,override,deferred,reply,skillId,tick} from '../ui1/fixtures.mjs';

const inventory = {scope:'alex-de',mode:'inventory'};
const demand = {scope:'ALL',mode:'demand'};
const secondId = '12345678-1234-1234-8234-123456789015';
const thirdId = '12345678-1234-1234-8234-123456789016';
const slot = 'job-agent-skills-pending-v1:' + encodeURIComponent(owner);
const row = {skillId,name:'Java',kind:'TECHNOLOGY',classification:'HARD',frequencyObserved:0,frequencyComplete:true,assessment:null,v2:null};
const response = (select = inventory,overrides = {}) => ({scope:select.scope,action:select.mode,offset:0,items:[row],
  sample:5,withEvidence:3,nextOffset:null,v2Active:false,inventoryRevision:'legacy',dictionaryVersion:'dictionary-v2',
  v2Revision:'current',...overrides});
const signal = () => new AbortController().signal;

async function setup(t,respond,{storage=new Storage(),subject=active.subject}={}) {
  const calls = [],host = new Browser('https://local.test/#skills');
  const runtime = createRuntime({host,events:host,storage,request:async (url,options) => {
    if (url === '/config') return reply({feedbackEnabled:true});
    if (url === '/session') return reply({...active,subject});
    if (url === '/logout') return reply({ok:true});
    const target = new URL(url,'https://fixture.invalid');
    calls.push({target,options});
    return respond(target,options);
  }});
  t.after(runtime.mount());await runtime.session.ensure();
  return {runtime,host,storage,calls};
}

test('scope selection follows concrete assessment intent and accepted legacy query with DE fallback', () => {
  assert.deepEqual(initialSelection(''),inventory);
  assert.deepEqual(initialSelection('?skillProfile=bad'),inventory);
  for (const scope of ['alex-de','alex-at','ALL']) {
    assert.deepEqual(initialSelection('?skillProfile='+scope),{scope,mode:'inventory'});
  }
  assert.deepEqual(initialSelection('?skillProfile=ALL',{profile:'alex-at'}),{scope:'alex-at',mode:'inventory'});
});

test('inventory and demand GET use exact independent scope and return distinct sample metadata',async t => {
  const env = await setup(t,url=>{
    const params = url.searchParams;
    return reply(response({scope:params.get('profile'), mode:params.get('action')},{offset:Number(params.get('offset'))}));
  });
  const targets = [inventory,{scope:'alex-at',mode:'inventory'},demand];
  for (const selected of targets) {
    const data = await readSkillsPage(env.runtime.api,selected,2,signal());
    assert.equal(data.sample,5);
    assert.equal(data.withEvidence,3);
  }
  assert.deepEqual(env.calls.map(({target})=>Object.fromEntries(target.searchParams)),targets.map(target=>({
    view:'skills',profile:target.scope,action:target.mode,offset:'2',limit:'20',
  })));
  assert.equal(env.runtime.navigation.getSnapshot().profile,'alex-de');
  assert.ok(env.calls.every(call=>call.options.method == null || call.options.method === 'GET'));
});

test('decoder preserves ordering, inactive rows, optional metadata and frequency uncertainty', () => {
  const page = decodeSkillsPage(response(demand,{items:[
    {...row,name:'Zulu',frequencyObserved:3,frequencyComplete:false,classification:'SOFT'},
    {...row,skillId:secondId,name:'Alpha',frequencyObserved:null,frequencyComplete:true,classification:null},
    {...row,skillId:thirdId,active:false,lineageAvailable:true,frequencyObserved:0,frequencyComplete:false},
  ]}),demand,0);
  assert.deepEqual(page.rows.map(r=>r.name),['Zulu','Alpha','Java']);
  assert.deepEqual(page.rows.map(frequencyLabel),['≥3 (partial)','Unknown','Unknown']);
  assert.deepEqual(page.rows.map(r=>r.classification),['SOFT','UNCLASSIFIED','HARD']);
  assert.equal(page.rows[2].active,false);
  assert.equal(page.rows[2].lineageAvailable,true);
  assert.equal(page.v2Active,false);
  assert.equal(page.v2Revision,'current');
  assert.equal(frequencyLabel({frequency:0,frequencyComplete:true}),'0');
  assert.equal(frequencyLabel({frequency:4,frequencyComplete:true}),'4');
  const malformed = decodeSkillsPage(response(inventory,{items:[{...row,frequencyObserved:'0'}],sample:'0'}),inventory,0);
  assert.equal(frequencyLabel(malformed.rows[0]),'Unknown');
  assert.equal(malformed.sample,null);
  assert.deepEqual(decodeSkillsPage(response(demand,{items:[],sample:0}),demand,0).rows,[]);
});

test('variable continuation advances and returns to actually visited offsets', () => {
  const first = decodeSkillsPage(response(inventory,{nextOffset:1}),inventory,0);
  const position = changePage(firstPage,'next',first.nextOffset);
  const second = decodeSkillsPage(response(inventory,{offset:1,items:[row,{...row,skillId:secondId}],nextOffset:3}),inventory,1);
  const next = changePage(position,'next',second.nextOffset);
  assert.deepEqual(next,{offset:3,visited:[0,1]});
  assert.deepEqual(changePage(next,'previous',null),position);
  assert.deepEqual(changePage(position,'previous',null),firstPage);
  assert.equal(changePage(next,'next',null),next);
  const last = decodeSkillsPage(response(inventory,{offset:1000,nextOffset:1001}),inventory,1000);
  assert.equal(last.rows.length,1);
  assert.equal(last.nextOffset,null);
  assert.equal(last.offsetLimitReached,true);
  for (const override of [{scope:'ALL'},{action:'demand'},{offset:4},{items:[row,row]},
    {items:[{...row,skillId:'invalid'}]},{items:[{...row,kind:'OTHER'}]},{nextOffset:20},
    {nextOffset:0},{nextOffset:'1'},{items:[],nextOffset:1},{items:null}]) {
    assert.throws(()=>decodeSkillsPage(response(inventory,override),inventory,0),/Invalid Skills/);
  }
});

test('assessment formats preserve v2 numeric zero, typed facts, original scales and malformed values', () => {
  const v2 = (level,fact=null) => ({scale:'v2.0',level,fact});
  const label = (kind,v2,legacy=null) => assessmentLabel({kind,v2,legacy});
  const rows = [
    ['TECHNOLOGY',v2(0),{level:'EXCELLENT'},'0 — None'],
    ['COMPETENCY',v2(4),null,'4 — Expert'],
    ['TECHNOLOGY',v2(null),{level:'GOOD'},'Not assessed'],
    ['LANGUAGE',v2(null,'B2'),null,'CEFR: B2'],
    ['LANGUAGE',null,{languageLevel:'C1'},'CEFR: C1'],
    ['LANGUAGE',v2(null),null,'Not assessed'],
    ['CERTIFICATION',v2(null,{held:true,expiry:'2027-01-31'}),null,'Held until 2027-01-31'],
    ['CERTIFICATION',v2(null,{held:false,expiry:null}),null,'Not held'],
    ['CERTIFICATION',v2(null,{held:null,expiry:null}),null,'Not assessed'],
    ['CERTIFICATION',null,{qualificationConfirmed:true},'Qualification confirmed'],
    ['CERTIFICATION',null,{qualificationConfirmed:false},'Qualification not held'],
    ['EDUCATION',v2(null,{type:'ACADEMIC',level:'MASTER',field:'IT'}),null,'ACADEMIC · MASTER · IT'],
    ['EDUCATION',v2(null,{type:'VOCATIONAL',level:null,field:null}),null,'VOCATIONAL'],
    ['EDUCATION',v2(null,{}),null,'Assessment unavailable'],
    ['TECHNOLOGY',{classification:'HARD'},null,'Classification changed: Hard'],
    ['TECHNOLOGY',null,{scale:'THEORY_PRACTICE_V1',score:0},'0 — No knowledge (original theory/practice scale)'],
    ['TECHNOLOGY',null,{level:'GOOD'},'Legacy proficiency — GOOD'],
    ['TECHNOLOGY',null,null,'Not assessed'],
    ['TECHNOLOGY',v2('0'),null,'Assessment unavailable'],
    ['TECHNOLOGY',v2(5),null,'Assessment unavailable'],
    ['LANGUAGE',v2(null,{}),null,'Assessment unavailable'],
    ['CERTIFICATION',v2(null,{held:'false'}),null,'Assessment unavailable'],
    ['CERTIFICATION',v2(null,{held:true,expiry:'2027-02-31'}),null,'Assessment unavailable'],
    ['TECHNOLOGY',[],null,'Assessment unavailable'],
  ];
  for (const [kind,current,legacy,expected] of rows) assert.equal(label(kind,current,legacy),expected);
});

test('list recovery supersedes active inventory across scopes and modes, with explicit retry', {timeout:5000}, async t => {
  const waking = deferred(),first = deferred(),second = deferred();
  let requests = 0;
  const env = await setup(t,(url)=>{
    if (++requests === 1) return reply({code:'DATABASE_RESUMING'},503);
    return reply(response({scope:url.searchParams.get('profile'), mode:url.searchParams.get('action')}));
  });
  t.after(env.runtime.subscribe(()=>{ if (env.runtime.getSnapshot().waking) waking.resolve(); }));
  t.after(loadSkillsPage(env.runtime.api,inventory,0,first.resolve));
  await waking.promise;
  t.after(loadSkillsPage(env.runtime.api,demand,0,second.resolve));
  assert.match((await first.promise).error,/interrupted/);
  assert.equal((await second.promise).data.rows.length,1);
  await readSkillsPage(env.runtime.api,inventory,0,signal());
  assert.equal(requests,3);
  assert.deepEqual(env.calls.map(call=>call.target.searchParams.get('profile')),['alex-de','ALL','alex-de']);
});

test('local cleanup suppresses obsolete success and failure after selection replacement',async () => {
  for (const lateFailure of [true,false]) {
    const delayed = deferred(), states = [];
    const api = {read:(_url,decode) => delayed.promise.then(decode)};
    loadSkillsPage(api,inventory,0,state=>states.push(state))();
    const latest = loadSkillsPage({read:async (_url,decode)=>decode(response(demand,{sample:3}))},demand,0,state=>states.push(state));
    if (lateFailure) delayed.reject(Error('Old failure'));
    else delayed.resolve(response(inventory,{sample:99}));
    await tick();
    latest();
    assert.equal(states.length,1);
    assert.equal(states[0].data.sample,3);
  }
});

test('failed page reload retries the same scope, view and offset without implicit navigation',async t => {
  let tries = 0;
  const env = await setup(t,()=> ++tries === 1 ? reply({code:'READ_FAILED'},503) : reply(response(demand,{offset:3})));
  const attempt = async () => {
    const result = deferred();
    t.after(loadSkillsPage(env.runtime.api,demand,3,result.resolve));
    return result.promise;
  };
  assert.match((await attempt()).error,/Retry this read/);
  assert.equal((await attempt()).data.rows.length,1);
  assert.deepEqual(env.calls.map(call=>call.target.searchParams.get('offset')),['3','3']);
});

test('real session and route fences reject a delayed read after logout or navigation', {timeout:5000}, async t => {
  for (const action of ['logout','route']) await t.test(action,async inner => {
    const requested = deferred(), result = deferred();
    const env = await setup(inner,()=>{requested.resolve(); return result.promise;});
    const pending = readSkillsPage(env.runtime.api,inventory,0,signal());
    const rejected = assert.rejects(pending);
    await requested.promise;
    if (action === 'logout') await env.runtime.session.logout();
    else env.runtime.navigation.navigate('vacancies');
    result.resolve(reply(response()));
    await rejected;
  });
});

test('owner-bound pending notice preserves an off-page override and separate decision bytes', async t => {
  const env = await setup(t,()=>reply(response()));
  const retained = env.runtime.pending.reserveSkills(override);
  const vacancyDecision = env.runtime.pending.reserveDecision(decision);
  assert.deepEqual(pendingNotice(env.runtime.pending),{kind:'saved',label:'Vacancy requirement correction',
    profile:override.profile,skillId:undefined,vacancyId:override.payload.vacancyId});
  await readSkillsPage(env.runtime.api,inventory,0,signal());
  const isolated = await setup(t,()=>reply(response()),{subject:'other-owner',storage:env.storage});
  assert.equal(pendingNotice(isolated.runtime.pending),null);
  assert.equal(env.storage.getItem(slot),retained.serialized);
  assert.equal(env.storage.getItem(vacancyDecision.key),vacancyDecision.serialized);
  assert.equal(env.calls.filter(c=>c.options.method === 'POST').length,0);
  env.storage.setItem(slot,'{malformed');
  assert.deepEqual(pendingNotice(env.runtime.pending),{kind:'unavailable'});
  assert.equal(env.storage.getItem(slot),'{malformed');
  assert.deepEqual(pendingNotice({skills(){throw new DOMException('Unavailable','SecurityError');}}),{kind:'unavailable'});
});

test('assessment intent can reach Skills and return without reserving or submitting a write',async t => {
  const env = await setup(t,()=>reply(response()));
  env.runtime.navigation.navigate('vacancies');
  env.runtime.navigation.setProfile('alex-at');
  const intent = {skillId,profile:'alex-at',vacancyId:7,sourceId:99,sourceRevision:'digest',calculationId:'123',draft:'zero'};
  env.runtime.assessment.open(intent);
  const target = env.runtime.assessment.current();
  assert.equal(target.draft,'zero');
  assert.equal(initialSelection('?skillProfile=ALL',target).scope,'alex-at');
  assert.equal(env.storage.getItem(slot),null);
  env.runtime.navigation.navigate(target.returnTo.route);
  assert.equal(env.runtime.navigation.getSnapshot().profile,'alex-at');
  env.runtime.navigation.navigate('skills');
  assert.equal(env.runtime.assessment.current(),undefined);
  assert.equal(env.calls.length,0);
});

test('actual React renders controls, table, retained notice, linked intent, safe content and error/empty states',async t => {
  const urls = ['Skills.tsx','Priorities.tsx','recovery/RecoveryPanel.tsx','editor/Editor.tsx']
    .map(name => new URL('../../src/features/skills/' + name,import.meta.url));
  const sources = new Map(await Promise.all(urls.map(async url => {
    const file = fileURLToPath(url);
    const {code} = await transformWithOxc(await readFile(file,'utf8'),file,{jsx:{runtime:'automatic'}});
    return [url.href,code];
  })));
  const hook = registerHooks({load(id,context,next) {
    return sources.has(id) ? {format:'module',source:sources.get(id),shortCircuit:true} : next(id,context);
  }});
  t.after(()=>hook.deregister());
  const {Skills,SkillsResults} = await import(urls[0]);
  const env = await setup(t,()=>{throw Error('No requests expected during static rendering');});
  env.runtime.pending.reserveSkills(assessment);
  const pending = pendingNotice(env.runtime.pending);
  const render = (state,mode='inventory',notice=pending) => renderToStaticMarkup(createElement(SkillsResults,
    {state,mode,position:firstPage,notice,reload(){},move(){}}));
  const result = decodeSkillsPage(response(inventory,{items:[{...row,name:'<script>Untrusted</script>',
    v2:{scale:'v2.0',level:0,fact:null}}]}),inventory,0);
  const html = render({data:result});
  for (const assertion of [/table/,/<caption>Skills and tasks/,/<th scope="row">/,/scope="col"/,
    /&lt;script&gt;Untrusted/,/0 — None/,/Save unconfirmed/,/5 distinct Interested/,/matching is inactive/]) assert.match(html,assertion);
  assert.doesNotMatch(html,/<script>|>Edit</);
  const empty = decodeSkillsPage(response(demand,{items:[]}),demand,0);
  assert.match(render({data:empty},'demand'),/No repeated requirement demand/);
  assert.match(render({data:empty},'demand'),/3 have processed evidence/);
  assert.match(render({data:{...result,rows:[]}}),/No inventory skills/);
  const states = [render({}), render({error:'Skills access is unavailable.'}), html, render({data:empty},'demand')];
  for (const [index,markup] of states.entries()) {
    assert.match(markup,/id="skills-read-status" role="status" aria-live="polite" aria-atomic="true" tabindex="-1"/);
    assert.match(markup,new RegExp('id="skills-results" aria-busy="' + (index === 0) + '"'));
    assert.match(markup,/aria-label="Skills pages"/);
  }
  assert.match(states[0],/Loading skills…/);
  assert.match(states[0],/Reload skills/);
  assert.match(states[1],/Skills access is unavailable/);
  assert.match(states[1],/Retry this read/);
  assert.match(states[2],/Showing skills 1–1/);
  assert.match(states[3],/No repeated requirement demand/);
  const pagination = renderToStaticMarkup(createElement(SkillsResults, {
    state:{data:{...result,nextOffset:6}},mode:'inventory',position:{offset:5,visited:[0]},
    notice:pending,reload(){},move(){},
  }));
  assert.match(pagination,/Showing skills 6–6/);
  assert.match(pagination,/>Previous</);
  assert.match(pagination,/>Next</);
  assert.match(renderToStaticMarkup(createElement(Skills,{query:'?skillProfile=ALL&assess='+skillId,
    target:{profile:'alex-at',skillId,draft:'zero'}, api:env.runtime.api,pending:env.runtime.pending,returnToVacancies(){}})),/Zero draft requested/);
  const shell = renderToStaticMarkup(createElement(Skills,{query:'?skillProfile=ALL',api:env.runtime.api,
    pending:env.runtime.pending,returnToVacancies(){}}));
  for (const assertion of [/Sample profile/,/View/,/value="ALL" selected=""/,/Loading skills/,/Unconfirmed skill save/]) assert.match(shell,assertion);
  const demandBookmark = createSkillsBookmark();
  demandBookmark.remember('?skillProfile=ALL',{selection:demand,position:firstPage});
  const demandShell = renderToStaticMarkup(createElement(Skills,{query:'?skillProfile=ALL',api:env.runtime.api,
    pending:env.runtime.pending,bookmark:demandBookmark,returnToVacancies(){}}));
  assert.match(demandShell,/value="demand" selected=""/);
  for (const markup of [shell,demandShell]) {
    assert.match(markup,/Copy assessments/);
    assert.match(markup,/Vacancy frequency is not included/);
    assert.doesNotMatch(markup,/Download complete TSV/);
    for (const guidance of [/distinct Interested vacancies in this sample/,/Standalone source mentions/,
      /negated requirements/,/display-only competencies/,/Missing or partial evidence can omit requirements/,
      /Historical text is not scanned/,/does not represent the whole job market/,
      /assessments are private/,/lower bound/,/Unknown is not zero/]) assert.match(markup,guidance);
  }
  assert.doesNotMatch(shell,/Retry saved|Discard|Save assessment/);
  assert.equal(env.calls.length,0);
});

test('same-authority return restores selection and visited offsets while scope, mode and linked intent reset the page', () => {
  const bookmark = createSkillsBookmark(), query = '?skillProfile=ALL';
  const position = {offset:13,visited:[0,5]};
  const selected = {selection:demand,position};
  bookmark.remember(query,selected);
  assert.deepEqual(bookmark.restore(query),selected);
  assert.equal(changeSelection(selected,demand),selected);
  assert.deepEqual(changeSelection(selected,{...demand,mode:'inventory'}).position,firstPage);
  assert.deepEqual(changeSelection(selected,{...demand,scope:'alex-at'}).position,firstPage);
  assert.deepEqual(bookmark.restore(query,{profile:'alex-at'}),{selection:{scope:'alex-at',mode:'inventory'},position:firstPage});
  assert.deepEqual(createSkillsBookmark().restore(query).position,firstPage);
});

test('the bookmark writer ignores linked assessment visits and preserves the ordinary demand page', async t => {
  const env = await setup(t,()=>{throw Error('Bookmark navigation must not cause a protected request');});
  const query = env.runtime.navigation.getSnapshot().query;
  const ordinary = {selection:demand,position:{offset:12,visited:[0,7]}};
  const bookmark = createSkillsBookmark(), fresh = createSkillsBookmark();
  bookmark.remember(query,ordinary);

  env.runtime.navigation.navigate('vacancies');
  env.runtime.navigation.setProfile('alex-at');
  env.runtime.assessment.open({skillId,profile:'alex-at',vacancyId:7,sourceId:99,sourceRevision:'digest',calculationId:'123',draft:'zero'});
  const target = env.runtime.assessment.current();
  assert.equal(target.draft,'zero');
  const linked = {selection:{scope:'alex-at',mode:'inventory'},position:firstPage};
  assert.deepEqual(bookmark.restore(query,target),linked);
  assert.deepEqual(fresh.restore(query,target),linked);
  // This is the remember call used by the Skills effect, also after linked paging.
  const afterPaging = {...linked,position:{offset:5,visited:[0]}};
  bookmark.remember(query,afterPaging,target);
  fresh.remember(query,afterPaging,target);
  env.runtime.navigation.navigate(target.returnTo.route);
  env.runtime.navigation.navigate('skills');
  assert.equal(env.runtime.assessment.current(),undefined);
  assert.deepEqual(bookmark.restore(query),ordinary);
  assert.deepEqual(fresh.restore(query),{selection:initialSelection(query),position:firstPage});
  const incompatible = '?skillProfile=alex-at';
  assert.deepEqual(bookmark.restore(incompatible),{selection:initialSelection(incompatible),position:firstPage});
  assert.deepEqual(createSkillsBookmark().restore(query),{selection:initialSelection(query),position:firstPage});
  assert.equal(env.storage.getItem(slot),null);
  assert.equal(env.calls.length,0);
});
