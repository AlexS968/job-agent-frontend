import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {transformWithOxc} from 'vite';
import {createElement as h} from 'react';
import {renderToStaticMarkup as render} from 'react-dom/server';
import {Browser,Storage,active,reply,skillId,revision,requestId,override,deferred} from '../ui1/fixtures.mjs';
import {createRuntime} from '../../src/app/runtime.ts';
import {createSkillsRecovery} from '../../src/features/skills/recovery/coordinator.ts';
import {createOverrides} from '../../src/features/vacancies/comparison/override.ts';
import {buildAssessment,loadAssessment,draftFor,readHistory,createEditor} from '../../src/features/skills/editor/model.ts';
import {skillCanonical} from '../../src/api/released-write-validation.mjs';
import {createSkillsBookmark,locateSkill,firstPage} from '../../src/features/skills/api.ts';

const signal = ()=>new AbortController().signal;
const row = {id:skillId,name:'Java',kind:'TECHNOLOGY',active:true,classification:'HARD'};
const target = {skillId,profile:'alex-de',vacancyId:7,sourceId:9,sourceRevision:'original',calculationId:'123',draft:'zero'};
const card = {scope:'alex-de',action:'card',offset:0,state:'CURRENT',identity:'123',sourceId:9,sourceRevision:'original',
  expectedCalculationId:'123',reasonContext:'UNCHANGED',writeRevision:revision,dictionaryVersion:'dict-v1',formulaVersion:'v2.0',
  items:[{alternatives:[{id:skillId,kind:row.kind}]}],nextOffset:null};

async function setup(t,{kind=row.kind,changes={},post,enabled=true,linked=false,comparison=card,history}={}) {
  const host = new Browser('https://local.test/#'+(linked?'vacancies':'skills'));
  const storage = new Storage(), writes=[];
  const selected = {...row,kind};
  const runtime = createRuntime({host,events:host,storage,request:async(url,options)=>{
    if (url==='/session') return reply(active);
    if (url==='/config') return reply({feedbackEnabled:enabled});
    if (url==='/logout') return reply({});
    if (url==='/feedback') {
      writes.push(options.body);
      assert.equal(runtime.pending.skills().serialized,options.body);
      const request = JSON.parse(options.body);
      return post ? post(request) : reply({saved:true,revision,request});
    }
    const q = new URL(url,'https://local.test').searchParams;
    if (q.get('action')==='card') {
      assert.equal(q.get('expectedCalculationId'),linked?'123':null);
      assert.equal(q.get('vacancyId'),'7');
      assert.equal(q.get('sourceId'),'9');
      return typeof comparison==='function'?comparison(q):reply(comparison);
    }
    const envelope = {scope:q.get('profile'),offset:Number(q.get('offset')),action:q.get('action')};
    if (envelope.action==='history') return history(envelope);
    return reply({...envelope,skill:{...selected,skillId},assessment:null,v2:null,classification:null,
      v2Revision:revision,dictionaryVersion:'dict-v1',remapFrom:[],nextOffset:null,...changes});
  }});
  t.after(runtime.mount());
  await runtime.session.ensure();
  if (linked) runtime.assessment.open(target);
  const recovery = createSkillsRecovery(runtime,createOverrides(runtime));
  const editor = createEditor(runtime,recovery.current);
  const link = runtime.assessment.current();
  const load = (zero=linked)=>loadAssessment(runtime.api,selected,link?.profile ?? 'ALL',signal(),link,zero);
  return {runtime,editor,recovery,load,writes,link,storage};
}

for (const [kind,changes,level,fact] of [
  ['TECHNOLOGY',{level:'0'},0,null],['COMPETENCY',{level:'4'},4,null],
  ['LANGUAGE',{language:'none'},null,'none'],['LANGUAGE',{language:'native'},null,'native'],
  ['CERTIFICATION',{held:'false'},null,{held:false,expiry:null}],
  ['CERTIFICATION',{expiry:'2028-02-29'},null,{held:null,expiry:'2028-02-29'}],
  ['EDUCATION',{type:'ACADEMIC',degree:'MASTER',field:'🧪'.repeat(160)},null,{type:'ACADEMIC',level:'MASTER',field:'🧪'.repeat(160)}],
  ['EDUCATION',{type:'VOCATIONAL'},null,{type:'VOCATIONAL',level:null,field:null}]
]) test(kind+' stores '+JSON.stringify(changes).slice(0,40),async t=>{
  const env = await setup(t,{kind});
  const data = await env.load();
  await env.editor.save(data,{...draftFor(data),...changes},signal());
  const request = JSON.parse(env.writes[0]);
  assert.equal(env.writes.length,1);
  assert.equal(skillCanonical(request),env.writes[0]);
  assert.equal(request.action,'skills_v2_assess');
  assert.equal(request.profile,'ALL');
  assert.equal(request.expectedRevision,revision);
  assert.deepEqual(request.payload,{level,fact,classification:null,from:[],dictionaryVersion:'dict-v1',scale:'v2.0',source:'self'});
  assert.equal(env.runtime.pending.skills(),null);
});

test('classification-only preserves zero, automatic clears an explicit classification, null clears a level',async t=>{
  const env = await setup(t,{changes:{v2:{scale:'v2.0',level:0,fact:null,classification:'SOFT'},classification:'HARD'}});
  const data = await env.load();
  assert.equal(data.original.level,'0');
  assert.equal(data.original.classification,'HARD');
  for (const classification of ['','SOFT','UNCLASSIFIED']) {
    const req = buildAssessment(data,{...data.original,classification},requestId);
    assert.equal(req.action,'skills_v2_classify');
    assert.deepEqual(req.payload,{classification:classification||null,dictionaryVersion:'dict-v1'});
  }
  await env.editor.save(data,{...data.original,level:''},signal());
  assert.equal(JSON.parse(env.writes[0]).payload.level,null);
});

test('invalid fields, inactive identities, disabled writes and remaps do not reserve',async t=>{
  for (const [opts,change] of [
    [{kind:'LANGUAGE'},{language:'fluent'}],[{kind:'CERTIFICATION'},{expiry:'2027-02-29'}],
    [{kind:'EDUCATION'},{type:'ACADEMIC',field:'🧪'.repeat(161)}],
    [{kind:'EDUCATION'},{type:'OTHER',degree:'MASTER'}],[{},{level:'5'}],
    [{enabled:false},{}],[{changes:{remapFrom:[revision]}},{}],
    [{changes:{skill:{skillId,kind:row.kind,active:false}}},{}]
  ]) {
    const env = await setup(t,opts);
    const data = await env.load();
    await assert.rejects(env.editor.save(data,{...data.original,...change},signal()));
    assert.equal(env.runtime.pending.skills(),null);
    assert.equal(env.writes.length,0);
  }
});

test('duplicate Save is blocked, conflict stays sealed and recovery replays exact bytes',async t=>{
  const sent = deferred(),response = deferred();
  let first = true;
  const env = await setup(t,{post(request){
    if (first) {first=false;sent.resolve();return response.promise;}
    return reply({saved:true,request,revision,replayed:true});
  }});
  const data = await env.load();
  const save = ()=>env.editor.save(data,{...data.original,level:'3'},signal());
  const pending = save();
  await sent.promise;
  await assert.rejects(save());
  response.resolve(reply({code:'SKILLS_CONFLICT'},409));
  await assert.rejects(pending,{code:'WRITE_UNCONFIRMED',status:409});
  await assert.rejects(save());
  assert.equal(env.writes.length,1);
  const lease = env.runtime.pending.skills();
  assert.equal(lease.serialized,env.writes[0]);
  assert.equal((await env.recovery.retry(lease)).kind,'confirmed');
  assert.equal(env.writes[0],env.writes[1]);
});

test('D7, lost receipt, revoked session, closed editor and storage refusal',async t=>{
  for (const scenario of ['override','lost','logout','cancel','storage']) {
    const env = await setup(t,{post(){throw new TypeError('Connection lost');}});
    const data = await env.load();
    const controller = new AbortController();
    if (scenario==='override') env.runtime.pending.reserveSkills(override);
    if (scenario==='logout') await env.runtime.session.logout();
    if (scenario==='cancel') controller.abort();
    if (scenario==='storage') env.storage.setItem=()=>{throw Error('Storage disabled');};
    await assert.rejects(env.editor.save(data,data.original,controller.signal));
    assert.equal(env.writes.length,scenario==='lost'?1:0);
    if (scenario==='lost') assert.equal(env.runtime.pending.skills().serialized,env.writes[0]);
    if (scenario==='override') assert.equal(env.runtime.pending.skills().serialized,skillCanonical(override));
  }
});

test('linked zero requires the original vacancy context, current revision and unassessed numeric identity',async t=>{
  const env = await setup(t,{linked:true,comparison:{...card}});
  const data = await env.load();
  assert.equal(draftFor(data).level,'0');
  assert.equal(data.scope,'alex-de');
  assert.equal(env.runtime.pending.skills(),null);
  env.runtime.navigation.navigate(env.link.returnTo.route);
  assert.equal(env.runtime.navigation.getSnapshot().profile,env.link.returnTo.profile);
  await assert.rejects(env.editor.save(data,draftFor(data),signal()));
  assert.equal(env.writes.length,0);
  for (const changed of [{identity:'124'},{sourceRevision:'changed'},{sourceId:10},{writeRevision:requestId},
    {state:'CONTEXT_CHANGED'},{reasonContext:'UPDATED'},{items:[]}]) {
    const stale = await setup(t,{linked:true,comparison:{...card,...changed}});
    await assert.rejects(stale.load());
    assert.equal(stale.runtime.pending.skills(),null);
  }
  const assessed = await setup(t,{linked:true,changes:{v2:{scale:'v2.0',level:3,fact:null}}});
  await assert.rejects(assessed.load());
  for (const opts of [{kind:'LANGUAGE'},{changes:{assessment:{level:'GOOD'}}}]) {
    const legacy = await setup(t,opts);
    assert.equal(draftFor(await legacy.load(true)).level,'');
  }
});

test('history follows short pages and preserves evidence and original lineage',async t=>{
  const offsets = [];
  const env = await setup(t,{history:page=>{
    offsets.push(page.offset);
    const entry = {payload:{level:'GOOD',years:0,evidence:'Synthetic'},createdAt:'2026-01-02T00:00:00Z',revision,remapFrom:[requestId]};
    return reply({...page,items:page.offset?[ ]:[entry],nextOffset:page.offset===0?1:page.offset===1?null:5});
  }});
  const data = await env.load();
  const first = await readHistory(env.editor.api,data,0,signal());
  assert.deepEqual(first.entries[0].lineage,[requestId]);
  assert.equal(first.entries[0].payload.years,0);
  assert.deepEqual((await readHistory(env.editor.api,data,first.nextOffset,signal())).entries,[]);
  await assert.rejects(readHistory(env.editor.api,data,2,signal()));
  await assert.rejects(readHistory(env.editor.api,data,1001,signal()));
  assert.deepEqual(offsets,[0,1,2]);
});

test('actual React places the editor directly under the selected row and escapes typed history',async t=>{
  const urls = ['Skills.tsx','Priorities.tsx','editor/Editor.tsx','recovery/RecoveryPanel.tsx'].map(path=>new URL('../../src/features/skills/'+path,import.meta.url));
  const sources = new Map(await Promise.all(urls.map(async url=>{
    const file = fileURLToPath(url);
    const {code} = await transformWithOxc(await readFile(file,'utf8'),file,{jsx:{runtime:'automatic'}});
    return [url.href,code];
  })));
  const hook = registerHooks({load(id,context,next){
    return sources.has(id)?{format:'module',source:sources.get(id),shortCircuit:true}:next(id,context);
  }});
  t.after(()=>hook.deregister());
  const {SkillsResults,Skills} = await import(urls[0]);
  const {Fields,HistoryEntry} = await import(urls[2]);
  const env = await setup(t);
  const data = await env.load();
  const html = render(h(SkillsResults,{mode:'demand',position:firstPage,state:{data:{rows:[row],nextOffset:null}},
    editing:{service:env.editor,scope:'ALL',open:{id:skillId},zero:false}}));
  assert.match(html,/Edit Java">Edit<\/button><\/td><\/tr><tr class="skill-editor-row"/);
  assert.match(html,/Reading assessment/);
  const previous = await setup(t,{changes:{assessment:{level:'GOOD'}}});
  const guarded = await previous.load(true);
  assert.equal(draftFor(guarded).level,'');
  assert.match(render(h(Fields,{data:guarded,draft:draftFor(guarded)})),/Zero was not prefilled because a previous assessment exists/);
  const bookmark = createSkillsBookmark();
  const ordinary = {selection:{scope:'ALL',mode:'demand'},position:{offset:6,visited:[0]}};
  bookmark.remember('',ordinary);
  const show = query=>render(h(Skills,{query,editor:env.editor,api:env.runtime.api,pending:env.runtime.pending,bookmark}));
  assert.match(show(telegram),/Locating linked skill/);
  bookmark.consume(telegram);
  bookmark.consume(telegram);
  assert.doesNotMatch(show(telegram),/Locating linked skill|Assessment link/);
  assert.deepEqual(bookmark.restore(telegram),ordinary);
  assert.match(show(telegram.replace('original','new')),/Locating linked skill/);
  assert.equal(createSkillsBookmark().consumed(telegram),false);
  const fields = render(h(Fields,{data,draft:draftFor(data)}));
  assert.match(fields,/Level definitions/);
  assert.match(fields,/4 — Expert/);
  assert.match(render(h(HistoryEntry,{kind:'EDUCATION',entry:{payload:{scale:'v2.0',fact:{type:'ACADEMIC',level:'MASTER',field:'<test>'},level:null},
    createdAt:'2026-01-02',lineage:[revision]}})),/MASTER.*&lt;test&gt;.*Saved remap lineage/s);
});

const telegram = '?assess='+skillId+'&skillProfile=alex-at&skillVacancy=7&skillSource=9&skillContext=original&draft=zero';
const legacyCard = {action:'card',scope:'alex-at',offset:0,state:'CURRENT',sourceId:9,sourceRevision:'original',items:[],nextOffset:null};
const inspect = (env,query=telegram,scope='alex-at')=>env.editor.load(row,scope,signal(),undefined,true,query);

test('Telegram verifies CURRENT source revision twice without supplying a calculation ID',async t=>{
  let reads = 0;
  const env = await setup(t,{comparison:q=>{
    reads++;
    assert.equal(q.get('profile'),'alex-at');
    assert.equal(q.has('expectedCalculationId'),false);
    return reply(legacyCard);
  }});
  const data = await inspect(env);
  assert.equal(draftFor(data).level,'0');
  assert.equal(env.runtime.pending.skills(),null);
  await env.editor.save(data,draftFor(data),signal());
  assert.equal(reads,2);
  assert.equal(env.writes.length,1);
  assert.equal(JSON.parse(env.writes[0]).profile,'alex-at');
});

test('partial and plain links preserve ordinary draft behavior',async t=>{
  const env = await setup(t,{comparison:()=>assert.fail('unexpected card lookup')});
  for (const suffix of ['','&skillSource=9','&skillVacancy=7&skillSource=9']) {
    const data = await inspect(env,'?assess='+skillId+suffix,'ALL');
    assert.equal(data.target,undefined);
    assert.equal(draftFor(data).level,'0');
  }
  assert.equal(env.writes.length,0);
});

test('Telegram PENDING without a top-level source revision blocks the draft and write',async t=>{
  const pending = {action:'card',scope:'alex-at',offset:0,state:'PENDING',sourceId:9,
    skillsExclusion:{state:'PENDING',excluded:false,sourceId:9,sourceRevision:'original'}};
  const env = await setup(t,{comparison:pending});
  await assert.rejects(inspect(env),/vacancy context changed/);
  assert.equal(env.runtime.pending.skills(),null);
  assert.equal(env.writes.length,0);
});

test('invalid or ambiguous Telegram identities, ALL and changed contexts cannot create drafts',async t=>{
  const env = await setup(t,{comparison:legacyCard});
  await assert.rejects(inspect(env,telegram.replace('alex-at','ALL'),'ALL'));
  for (const query of [telegram.replace('=7','=0'),telegram.replace('=9','=9.5'),telegram.replace('=9','=9007199254740992'),
    telegram.replace('alex-at','invalid'),telegram+'&skillSource=9',telegram.replace('original','%20'),telegram.replace(skillId,revision)]) {
    await assert.rejects(inspect(env,query));
  }
  for (const patch of [{state:'CONTEXT_CHANGED'},{sourceRevision:'other'},{sourceId:10},{vacancyId:8},{scope:'alex-de'}]) {
    const rejected = await setup(t,{comparison:{...legacyCard,...patch}});
    await assert.rejects(inspect(rejected));
    assert.equal(rejected.runtime.pending.skills(),null);
    assert.equal(rejected.writes.length,0);
  }
  assert.equal(env.runtime.pending.skills(),null);
  assert.equal(env.writes.length,0);
});

test('retry keeps the original link and a changed source before reservation stops Save',async t=>{
  let count = 0;
  const env = await setup(t,{comparison:()=>{
    count++;
    if (count===1) return reply({},404);
    return reply({...legacyCard,sourceRevision:count===2?'original':'changed'});
  }});
  await assert.rejects(inspect(env));
  const data = await inspect(env);
  await assert.rejects(env.editor.save(data,draftFor(data),signal()),/context changed/);
  assert.equal(count,3);
  assert.equal(env.runtime.pending.skills(),null);
  assert.equal(env.writes.length,0);
  env.runtime.navigation.navigate('vacancies');
  await assert.rejects(inspect(env),/Editor changed/);
});

test('runtime link finds a later alternative and repeats the traversal before saving',async t=>{
  const offsets = [];
  const env = await setup(t,{linked:true,comparison:q=>{
    const offset = Number(q.get('offset'));
    offsets.push(offset);
    return reply(offset===0?{...card,items:[{alternatives:[]}],nextOffset:1}:{...card,offset});
  }});
  const data = await env.load();
  await env.editor.save(data,draftFor(data),signal());
  assert.deepEqual(offsets,[0,1,0,1]);
  assert.equal(env.writes.length,1);
});

test('location uses short server pages and stops at non-progress or the supported limit',()=>{
  let position = firstPage;
  for (const nextOffset of [2,5,6]) {
    const result = locateSkill({rows:[{id:revision}],nextOffset},position,skillId);
    assert.equal(result.kind,'next');
    position = result.position;
  }
  assert.deepEqual(position,{offset:6,visited:[0,2,5]});
  assert.equal(locateSkill({rows:[row],nextOffset:8},position,skillId).kind,'found');
  for (const nextOffset of [6,1001,null]) assert.equal(locateSkill({rows:[],nextOffset},position,skillId).kind,'missing');
});

test('superseded Telegram card read can be retried without losing context', {timeout:5000}, async t=>{
  const waking = deferred();
  let reads = 0;
  const env = await setup(t,{comparison:()=>++reads===1?reply({code:'DATABASE_RESUMING'},503):reply(legacyCard)});
  t.after(env.runtime.subscribe(()=>{ if (env.runtime.getSnapshot().waking) waking.resolve(); }));
  const interrupted = assert.rejects(inspect(env));
  await waking.promise;
  const data = await inspect(env);
  await interrupted;
  assert.equal(data.target.sourceRevision,'original');
  assert.equal(reads,2);
  assert.equal(env.writes.length,0);
  assert.equal(env.runtime.pending.skills(),null);
});
