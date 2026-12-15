import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createElement as h} from 'react';
import {renderToStaticMarkup as render} from 'react-dom/server';
import {transformWithOxc} from 'vite';
import {Browser,Storage,active,reply,skillId,revision,requestId,override,deferred} from '../ui1/fixtures.mjs';
import {createRuntime} from '../../src/app/runtime.ts';
import {createSkillsRecovery} from '../../src/features/skills/recovery/coordinator.ts';
import {createOverrides} from '../../src/features/vacancies/comparison/override.ts';
import {buildAssessment,draftFor,createEditor} from '../../src/features/skills/editor/model.ts';
import {activationCurrent,schedulePriorityRefresh,readPriorities} from '../../src/features/skills/matching.ts';
import {skillCanonical} from '../../src/api/released-write-validation.mjs';

const signal = ()=>new AbortController().signal;
const row = {id:skillId,name:'Java',kind:'TECHNOLOGY'};
const header = {skill:{skillId,name:'Java',kind:row.kind,active:true},classification:null,
  inventoryRevision:revision,v2Revision:requestId,dictionaryVersion:'dict-v1',assessment:null,
  v2:null,remapFrom:[],previousAssessments:[],nextOffset:null};
const prior = (id,level)=>({skillId:id,name:'Previous '+level,assessment:{level,evidence:'Synthetic '+level,from:[]}});
const lineage = {remapFrom:[revision,requestId],previousAssessments:[prior(revision,'GOOD')],nextOffset:1};
const second = {...lineage,previousAssessments:[prior(requestId,'NONE')],nextOffset:null};
const metadata = {items:[],v2Active:false,v2Revision:revision,nextOffset:null};
async function setup(t,read,post,enabled=true) {
  const host = new Browser('https://local.test/#skills');
  const storage = new Storage(),writes=[],reads=[];
  const runtime = createRuntime({host,events:host,storage,request:async(url,options)=>{
    if (url==='/session') return reply(active);
    if (url==='/config') return reply({feedbackEnabled:enabled});
    if (url==='/feedback') {
      writes.push(options.body);
      assert.equal(runtime.pending.skills().serialized,options.body);
      const request = JSON.parse(options.body);
      return post?post(request):reply({saved:true,revision,request});
    }
    const q = new URL(url,'https://local.test').searchParams;
    const envelope = {scope:q.get('profile'),offset:Number(q.get('offset')),action:q.get('action')};
    reads.push(q);
    const data = await read(envelope,q);
    if (data instanceof Response) return data;
    return reply({...envelope,...(envelope.action==='assessment'?header:{}),...data});
  }});
  t.after(runtime.mount());
  await runtime.session.ensure();
  const recovery = createSkillsRecovery(runtime,createOverrides(runtime));
  const editor = createEditor(runtime,recovery.current);
  return {runtime,editor,recovery,writes,reads,load:()=>editor.load(row,'alex-at',signal())};
}

for (const [level,choices] of [['NONE',[0]],['BASIC',[1,2]],['GOOD',[2,3]],['EXCELLENT',[3,4]]]) {
  test('explicit migration from '+level,async t=>{
    const env = await setup(t,()=>({assessment:{level}}));
    const data = await env.load();
    const draft = draftFor(data);
    assert.deepEqual(data.suggestions,choices);
    assert.equal(draft.level,'');
    assert.throws(()=>buildAssessment(data,draft,requestId));
    for (let n=0;n<=4;n++) {
      const request = buildAssessment(data,{...draft,level:String(n)},requestId);
      assert.equal(request.payload.source,choices.includes(n)?'migration_confirmed':'self');
    }
    assert.equal(buildAssessment(data,{...draft,classification:'HARD'},requestId).action,'skills_v2_classify');
    assert.equal(env.runtime.pending.skills(),null);
    assert.equal(env.writes.length,0);
    await env.editor.save(data,{...draft,level:String(choices[0])},signal());
    assert.equal(JSON.parse(env.writes[0]).payload.source,'migration_confirmed');
  });
}

test('existing v2 including explicit null, theory/practice and retired identities suppress migration',async t=>{
  for (const patch of [{v2:{scale:'v2.0',level:null,fact:null}},{v2:{scale:'v2.0',level:0,fact:null}},
    {assessment:{scale:'THEORY_PRACTICE_V1',level:'GOOD'}},{skill:{...header.skill,active:false}}]) {
    const env = await setup(t,()=>({assessment:{level:'GOOD'},...patch}));
    const data = await env.load();
    assert.deepEqual(data.suggestions,[]);
    const choose = ()=>buildAssessment(data,{...draftFor(data),level:'2'},requestId);
    if (data.active) assert.equal(choose().payload.source,'self');
    else assert.throws(choose);
  }
});

test('conflicting prior assessments require review and seal only the canonical source set',async t=>{
  const env = await setup(t,({offset})=>offset===0?lineage:second);
  const data = await env.load();
  assert.deepEqual(env.reads.map(q=>q.get('offset')),['0','1']);
  assert.deepEqual(data.lineage.entries.map(entry=>entry.assessment.level),['GOOD','NONE']);
  assert.equal(draftFor(data).level,'');
  const draft = {...draftFor(data),level:'3'};
  await assert.rejects(env.editor.save(data,draft,signal()));
  assert.equal(env.runtime.pending.skills(),null);
  assert.equal(env.writes.length,0);
  await env.editor.save(data,draft,signal(),true);
  assert.equal(env.writes.length,1);
  const request = JSON.parse(env.writes[0]);
  assert.equal(request.skillId,skillId);
  assert.deepEqual(request.payload.from,[revision,requestId]);
  assert.equal(request.payload.source,'self');
  assert.equal(request.expectedRevision,requestId);
  assert.equal(env.writes[0],skillCanonical(request));
});

test('incomplete lineage cannot reserve even with confirmation',async t=>{
  const env = await setup(t,()=>({...lineage,nextOffset:null}));
  const data = await env.load();
  assert.equal(data.lineage.complete,false);
  await assert.rejects(env.editor.save(data,draftFor(data),signal(),true));
  assert.equal(env.runtime.pending.skills(),null);
  assert.equal(env.writes.length,0);
});

test('lineage pages reject revision drift, changed target, duplicate source and bad continuation',async t=>{
  for (const change of [{v2Revision:revision},{inventoryRevision:requestId},{dictionaryVersion:'changed'},
    {skill:{...header.skill,skillId:revision}},{classification:'HARD'},{previousAssessments:lineage.previousAssessments},
    {remapFrom:[requestId]},{nextOffset:1},{offset:4},{scope:'ALL'}]) {
    const env = await setup(t,({offset})=>offset?{...second,...change}:lineage);
    await assert.rejects(env.load());
    assert.equal(env.runtime.pending.skills(),null);
    assert.equal(env.writes.length,0);
  }
});

test('activation reads ALL immediately before reserving, and already active is read only',async t=>{
  for (const v2Active of [true,false]) {
    const env = await setup(t,()=>({...metadata,v2Active}));
    assert.equal(env.reads.length,0);
    assert.equal(await env.editor.activate(signal()),v2Active?'already-active':'activated');
    const [q] = env.reads;
    assert.deepEqual(['profile','action','limit','offset'].map(key=>q.get(key)),['ALL','inventory','1','0']);
    assert.equal(env.writes.length,v2Active?0:1);
    if (!v2Active) {
      const request = JSON.parse(env.writes[0]);
      assert.deepEqual(request,{requestId:request.requestId,action:'skills_v2_activate',expectedRevision:revision,
        profile:'ALL',payload:{confirm:true}});
    }
    assert.equal(env.runtime.pending.skills(),null);
  }
});

test('racing activation, owner slot replacement, cancellation and navigation fence the metadata read',async t=>{
  for (const scenario of ['slot','navigation','cancel']) {
    const started = deferred(), release = deferred(),controller = new AbortController();
    const env = await setup(t,()=>{started.resolve();return release.promise;});
    const pending = env.editor.activate(controller.signal);
    await started.promise;
    await assert.rejects(env.editor.activate(signal()));
    if (scenario==='slot') env.runtime.pending.reserveSkills(override);
    if (scenario==='navigation') env.runtime.navigation.navigate('vacancies');
    if (scenario==='cancel') controller.abort();
    release.resolve(metadata);
    await assert.rejects(pending);
    assert.equal(env.writes.length,0);
    if (scenario==='slot') assert.equal(env.runtime.pending.skills().serialized,skillCanonical(override));
  }
});

test('uncertain activation remains sealed for explicit UI-3B replay only',async t=>{
  let first = true;
  const env = await setup(t,()=>metadata,request=>{
    if (first) {first=false;return reply({saved:true,revision,request:{...request,expectedRevision:requestId}});}
    return reply({saved:true,revision,request,replayed:true});
  });
  await assert.rejects(env.editor.activate(signal()),{code:'WRITE_UNCONFIRMED'});
  const lease = env.runtime.pending.skills();
  await assert.rejects(env.editor.activate(signal()));
  assert.equal(env.writes.length,1);
  assert.equal((await env.recovery.retry(lease)).kind,'confirmed');
  assert.deepEqual(env.writes,[lease.serialized,lease.serialized]);
});

const priority = (id,requiredCount,preferredCount)=>({skillId:id,name:'Skill '+id,requiredCount,preferredCount});
test('priorities keep server order and counts, follow short pages and open in the selected scope',async t=>{
  const env = await setup(t,({offset,action})=>{
    if (action==='assessment') return {};
    return offset?{items:[priority(revision,0,9)],nextOffset:null}:
      {items:[priority(skillId,3,0),priority(requestId,1,7)],nextOffset:2};
  });
  const first = await readPriorities(env.editor.api,'alex-at',0,signal());
  const last = await readPriorities(env.editor.api,'alex-at',first.next,signal());
  assert.deepEqual([...first.entries,...last.entries].map(x=>[x.id,x.required,x.preferred]),
    [[skillId,3,0],[requestId,1,7],[revision,0,9]]);
  assert.equal(last.next,null);
  const data = await env.editor.load(first.entries[0],'alex-at',signal());
  assert.equal(data.row.kind,'TECHNOLOGY');
  assert.ok(env.reads.every(q=>q.get('profile')==='alex-at'));
  assert.equal(env.writes.length,0);
});

test('priorities reject wrong scope, invalid counts, non-progress, errors and stale responses',async t=>{
  for (const bad of [{scope:'alex-at',items:[],nextOffset:null},{items:[priority(skillId,-1,0)],nextOffset:null},
    {items:[],nextOffset:0},reply({},403)]) {
    const env = await setup(t,()=>bad);
    await assert.rejects(readPriorities(env.editor.api,'ALL',0,signal()));
  }
  const started = deferred(),release = deferred(),controller = new AbortController();
  const env = await setup(t,()=>{started.resolve();return release.promise;});
  const read = readPriorities(env.editor.api,'ALL',0,controller.signal);
  await started.promise;
  controller.abort();
  release.resolve({items:[],nextOffset:null});
  await assert.rejects(read);
  assert.deepEqual((await readPriorities(env.editor.api,'ALL',0,signal())).entries,[]);
});

test('React displays migration suggestions, conflicting evidence, explicit confirmation and priorities',async t=>{
  const urls = ['editor/Editor.tsx','Priorities.tsx'].map(path=>new URL('../../src/features/skills/'+path,import.meta.url));
  const sources = new Map(await Promise.all(urls.map(async url=>{
    const file = fileURLToPath(url);
    const {code} = await transformWithOxc(await readFile(file,'utf8'),file,{jsx:{runtime:'automatic'}});
    return [url.href,code];
  })));
  const hook = registerHooks({load(id,context,next){
    return sources.has(id)?{format:'module',source:sources.get(id),shortCircuit:true}:next(id,context);
  }});
  t.after(()=>hook.deregister());
  const {Fields,LineageReview} = await import(urls[0]);
  const {Priorities} = await import(urls[1]);
  const env = await setup(t,({offset})=>({...offset?second:lineage,assessment:{level:'GOOD'}}));
  const data = await env.load();
  assert.match(render(h(Fields,{data,draft:draftFor(data)})),/Suggested from GOOD: 2 or 3/);
  const html = render(h(LineageReview,{data,confirmed:false}));
  for (const text of ['Synthetic NONE','Synthetic GOOD',requestId,revision,'type="checkbox"','Split siblings']) assert.ok(html.includes(text));
  assert.doesNotMatch(html,/checked=""/);
  const closed = render(h(Priorities,{editor:env.editor,scope:'alex-at'}));
  assert.match(closed,/What to assess.*Show skills to assess/s);
  assert.doesNotMatch(closed,/<details open/);
  const restored = render(h(Priorities,{editor:env.editor,scope:'alex-at',restore:true}));
  assert.match(restored,/<details open=""[^>]*><summary>What to assess/);
  assert.doesNotMatch(restored,/priority-|<tbody>/);
  assert.equal(env.writes.length,0);
});

test('activation focus eligibility expires on cancellation or authority change',async t=>{
  const env = await setup(t,()=>metadata);
  const controller = new AbortController();
  assert.equal(activationCurrent(controller.signal,env.recovery.current),true);
  controller.abort();
  assert.equal(activationCurrent(controller.signal,env.recovery.current),false);
  env.runtime.navigation.navigate('vacancies');
  assert.equal(activationCurrent(signal(),env.recovery.current),false);
});

test('one live priority refresh reads page zero after Save in fresh server order',async t=>{
  let saved = false;
  const env = await setup(t,({action})=>{
    if (action==='assessment') return {};
    return {items:saved?[priority(requestId,4,0),priority(revision,1,1)]:[priority(skillId,5,0)],nextOffset:null};
  },request=>{
    saved=true;
    return reply({saved:true,revision,request});
  });
  const read = ()=>readPriorities(env.editor.api,'alex-at',0,signal());
  const old = await read();
  const data = await env.editor.load(old.entries[0],'alex-at',signal());
  await env.editor.save(data,{...draftFor(data),level:'3'},signal());
  const ready = deferred();
  const reload = ()=>ready.resolve(read());
  const cancel = schedulePriorityRefresh(reload);
  cancel();
  schedulePriorityRefresh(reload);
  const fresh = await ready.promise;
  assert.deepEqual(fresh.entries.map(entry=>entry.id),[requestId,revision]);
  assert.deepEqual(env.reads.filter(q=>q.get('action')==='priorities').map(q=>[q.get('profile'),q.get('offset')]),
    [['alex-at','0'],['alex-at','0']]);
  assert.equal(env.writes.length,1);
});
