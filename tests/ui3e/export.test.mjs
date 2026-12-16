import {test} from 'node:test';
import assert from 'node:assert/strict';
import {snapshot,createExport} from '../../src/features/skills/export.ts';
import {loadSkillsPage} from '../../src/features/skills/api.ts';
import {createRuntime} from '../../src/app/runtime.ts';
import {createSkillsRecovery} from '../../src/features/skills/recovery/coordinator.ts';
import {Browser,Storage,active,assessment,deferred,reply,tick} from '../ui1/fixtures.mjs';

const id = n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const row = (n,extra={})=>({skillId:id(n),name:'Skill '+n,classification:'HARD',kind:'TECHNOLOGY',
  assessment:null,v2:null,...extra});
const many = n=>Array.from({length:n},(_,i)=>row(i));
function source(rows,change=()=>{}) {
  const calls=[];
  function page(url) {
    const q=new URL(url,'https://local.invalid').searchParams;
    assert.equal(q.get('view'),'skills');
    assert.equal(q.get('action'),'inventory');
    assert.equal(q.get('profile'),'ALL');
    const offset=Number(q.get('offset')),limit=Number(q.get('limit'));
    calls.push([offset,limit]);
    const body={scope:'ALL',action:'inventory',offset,items:rows.slice(offset,offset+limit),
      nextOffset:offset+limit<rows.length?offset+limit:null,
      inventoryRevision:id(90),v2Revision:id(91),dictionaryVersion:'dictionary-v1',v2Active:false};
    change(body,calls.length);
    return body;
  }
  return {calls,page,read:async(url,decode)=>decode(page(url))};
}
const read = api=>snapshot(api,'ALL',new AbortController().signal);
function output() {
  const files=[],copies=[],revoked=[];
  return {files,copies,revoked,download:text=>'blob:'+files.push(text),revoke:url=>revoked.push(url),
    copy:async data=>{copies.push(data);}};
}

test('retained identities, server order, zero and legacy evidence survive a shortened first page',async()=>{
  const rows=many(32);
  rows[0].v2={scale:'v2.0',level:0,fact:null};
  rows[1].assessment={level:'GOOD',years:0,version:'17',evidence:'Owner'};
  rows[31].active=false;
  const api=source(rows,(p,n)=>{if(n===1){p.items=p.items.slice(0,7);p.nextOffset=7;}});
  const {tsv,count}=await read(api);
  assert.deepEqual(api.calls,[[0,20],[7,20],[27,20],[0,1]]);
  assert.equal(count,32);
  const lines=tsv.split('\r\n');
  assert.equal(lines[0],'Skill / Task\tKind\tClassification\tConfirmed level\tConfirmed fact\tConfirmation status\tLegacy value');
  assert.match(lines[1],/Hard\t0 — None\t\tConfirmed v2 assessment/);
  assert.match(lines[2],/Not assessed\t\tNo v2 assessment confirmed\tLegacy proficiency — GOOD · Years: 0 · Exact version: 17 · Owner/);
  assert.deepEqual(lines.slice(1,-1).map(line=>line.split('\t')[0]),rows.map(item=>item.name));
  assert.equal(lines.at(-1),'');
});

test('explicit PROFICIENCY_V1 and its released default export identical TSV and HTML',async()=>{
  const rows=['NONE','BASIC','GOOD','EXCELLENT','NOT_ASSESSED'].map((level,i)=>
    row(i,{assessment:{level,years:0,version:'17',evidence:'Owner'}}));
  const explicit=rows.map(item=>({...item,assessment:{...item.assessment,scale:'PROFICIENCY_V1'}}));
  const result=await read(source(explicit));
  assert.deepEqual(result,await read(source(rows)));
  assert.match(result.tsv,/Legacy proficiency — GOOD · Years: 0 · Exact version: 17 · Owner/);
  for (const bad of [{level:'GOOD',scale:'UNKNOWN'},{level:'EXPERT'},{level:2},{},{level:'GOOD',years:'0'}]) {
    await assert.rejects(read(source([row(0,{assessment:{scale:'PROFICIENCY_V1',...bad}})])),/unsupported/);
  }
});

test('specialist facts, negative confirmation, soft and unclassified values remain distinct',async()=>{
  const fact=(kind,fact)=>({kind,v2:{scale:'v2.0',level:null,fact}});
  const {tsv}=await read(source([row(1,fact('LANGUAGE','B2')),row(2,fact('CERTIFICATION',{held:false})),
    row(3,fact('EDUCATION',{type:'ACADEMIC',level:'MASTER',field:'IT'})),row(4,fact('LANGUAGE',null)),
    row(5,{kind:'COMPETENCY',classification:'SOFT'}),row(6,{classification:'UNCLASSIFIED',
      assessment:{scale:'THEORY_PRACTICE_V1',score:2}})]));
  for (const label of ['CEFR: B2','Not held','ACADEMIC · MASTER · IT']) assert.ok(tsv.includes('Not applicable — see confirmed fact\t'+label));
  assert.match(tsv,/Not assessed\tNot assessed\tConfirmed v2 assessment/);
  assert.match(tsv,/Soft\tNot assessed/);
  assert.match(tsv,/Unclassified.*Practical experience \(original theory\/practice scale\)/);
});

test('both clipboard formats neutralize formulas and controls, quote TSV and escape HTML',async()=>{
  const names=['\0=1','\u200b +1',' -2','@SUM','\tbegin','\rline','\nline','<a href="x">&'];
  const {html,tsv}=await read(source(names.map((name,i)=>row(i,{name}))));
  assert.equal(html.match(/<td>&#39;/g).length,7);
  assert.equal(tsv.match(/\r\n"?'[/\s\u200b=@]/g).length,7);
  assert.ok(tsv.includes('"<a href=""x"">&"'));
  assert.ok(html.includes('&lt;a href=&quot;x&quot;&gt;&amp;'));
  assert.doesNotMatch(html+tsv,/\0|<a href="x"/);
  assert.ok(html.includes('<table>'));
});

test('8 MiB is combined UTF-8 bytes, including markup',async()=>{
  await assert.rejects(read(source([row(0,{name:'界'.repeat(1450000)})])),/8 MiB/);
});
test('51 pages through offset 1000 allowed, no extra offset or truncated success',async()=>{
  const api=source(many(1020));
  assert.equal((await read(api)).count,1020);
  assert.deepEqual(api.calls.slice(-2),[[1000,20],[0,1]]);
  const more=source(many(1021));
  await assert.rejects(read(more),/pagination range/);
  assert.equal(more.calls.length,51);
  const short=source(many(60),p=>{p.items.length=1;p.nextOffset=p.offset+1;});
  await assert.rejects(read(short),/pagination range/);
  assert.equal(short.calls.length,51);
});
test('terminal read is mandatory even for empty and single-page inventories',async()=>{
  for (const size of [0,1,20,21]) {
    const api=source(many(size));
    assert.equal((await read(api)).count,size);
    assert.deepEqual(api.calls.at(-1),[0,1]);
    for (const changed of [{inventoryRevision:id(6)},{v2Revision:id(7)},{dictionaryVersion:'new'},
      {v2Active:true},{items:[row(999)]},{scope:'alex-at'},{nextOffset:4}]) {
      await assert.rejects(read(source(many(size),(p,n)=>{if(n===api.calls.length) Object.assign(p,changed);})));
    }
  }
});
test('invalid rows and unsupported values fail closed',async()=>{
  for (const bad of [{skillId:'bad'},{name:''},{kind:'NEW'},{classification:'other'},{v2:undefined},
    {assessment:undefined},{assessment:{}},{assessment:{level:'GOOD',evidence:[]}},
    {v2:{scale:'v2.0',level:5,fact:null}},{v2:{scale:'other',level:1,fact:null}},
    {kind:'LANGUAGE',v2:{scale:'v2.0',level:null,fact:'XX'}}]) {
    await assert.rejects(read(source([row(0,bad)])));
  }
});
test('malformed, incomplete or mixed pages never publish any file or clipboard data',async()=>{
  for (const bad of [{items:[row(0)]},{items:[]},{items:many(21)},{offset:0},{nextOffset:20},
    {action:'demand'},{v2Active:null},{inventoryRevision:'missing'},{v2Revision:id(0)},
    {dictionaryVersion:''},{nextOffset:undefined},{nextOffset:22}]) {
    const out=output();
    const job=createExport(source(many(21),(p,n)=>{if(n===2) Object.assign(p,bad);}), 'ALL',()=>true,out);
    await job.start();
    assert.equal(out.files.length+out.copies.length,0);
    assert.equal(job.status().busy,false);
    assert.ok(job.status().message);
  }
});
test('clipboard denial leaves complete TSV, replacement and disposal revoke exactly once',async()=>{
  const out=output();
  out.copy=async()=>{throw Error('private text');};
  const job=createExport(source(many(23)),'ALL',()=>true,out);
  await job.start();
  assert.equal(job.status().url,'blob:1');
  assert.match(job.status().message,/Clipboard unavailable/);
  assert.ok(out.files[0].includes('Skill 22'));
  await job.start();
  job.clear();job.clear();
  assert.deepEqual(out.revoked,['blob:1','blob:2']);
  assert.equal(job.status().url,undefined);
});
test('list read interrupts an active export once, ignores late rows and permits explicit retry',async()=>{
  const api=source(many(23)),out=output(),wait=deferred();
  let signal;
  const job=createExport({read:async(url,decode,requestSignal)=>{
    signal=requestSignal;
    const value=await api.read(url,decode);
    await wait.promise;
    return value;
  }},'ALL',()=>true,out);
  const old=job.start();
  job.interruptForListRead();
  assert.ok(signal.aborted);
  assert.match(job.status().message,/interrupted.*retry/);
  assert.equal(job.status().busy,false);
  wait.resolve();await old;
  assert.equal(out.files.length,0);
  assert.deepEqual(api.calls,[[0,20]]);
  assert.match(job.status().message,/interrupted/);
  await job.start();
  assert.equal(job.status().url,'blob:1');
  job.clear();
});

test('list interruption during clipboard write revokes the URL and fences late success',async()=>{
  const out=output(),wait=deferred();
  out.copy=()=>wait.promise;
  const job=createExport(source(many(2)),'ALL',()=>true,out);
  const old=job.start();
  await tick();
  assert.equal(job.status().url,'blob:1');
  job.interruptForListRead();
  job.interruptForListRead();
  wait.resolve();await old;
  assert.deepEqual(out.revoked,['blob:1']);
  assert.equal(job.status().url,undefined);
  assert.match(job.status().message,/interrupted/);
});

test('double click and late clipboard completion cannot replace newer scope state',async()=>{
  const wait=deferred(),out=output();
  out.copy=()=>wait.promise;
  const job=createExport(source(many(2)),'ALL',()=>true,out);
  const old=job.start();
  await tick();await job.start();
  assert.equal(out.files.length,1);
  job.clear();
  out.copy=async()=>{};
  await job.start();
  wait.reject(Error('denied'));await old;
  assert.equal(job.status().url,'blob:2');
  assert.match(job.status().message,/Copied 2/);
  assert.deepEqual(out.revoked,['blob:1']);
});
test('late read after cancellation or authority loss never reaches clipboard',async()=>{
  for (const cancel of [true,false]) {
    const wait=deferred(),out=output(),api=source(many(1));
    let current=true;
    const job=createExport({read:async(...args)=>{await wait.promise;return api.read(...args);}},'ALL',()=>current,out);
    const task=job.start();
    if (cancel) job.clear(); else current=false;
    wait.resolve();await task;
    assert.equal(out.files.length,0);
    assert.equal(job.status().message,'');
  }
});
test('clipboard denial survives paging and reload until a real transport submission invalidates the download',async t=>{
  const host=new Browser('https://local.test/#skills'),api=source(many(23)),out=output(),wait=deferred();
  out.copy=async()=>{throw Error('denied');};
  const runtime=createRuntime({host,events:host,storage:new Storage(),request:async(url,options)=>{
    if(url==='/config') return reply({feedbackEnabled:true});
    if(url==='/session') return reply(active);
    if(url==='/feedback') return wait.promise;
    assert.notEqual(options.method,'POST');
    return reply(api.page(url));
  }});
  t.after(runtime.mount());await runtime.session.ensure();
  const recovery=createSkillsRecovery(runtime,{});
  const lease=runtime.pending.reserveSkills(assessment);
  const job=createExport(runtime.api,'ALL',()=>recovery.current()&&!recovery.writing(),out);
  t.after(recovery.subscribe(job.clear));
  await job.start();
  assert.equal(job.status().url,'blob:1');
  assert.equal(runtime.pending.skills().serialized,lease.serialized);
  const prepared=job.status();
  assert.match(prepared.message,/Clipboard unavailable/);
  for (const offset of [20,20,0]) {
    job.interruptForListRead();
    const page=deferred();
    const stop=loadSkillsPage(runtime.api,{scope:'ALL',mode:'inventory'},offset,page.resolve);
    const state=await page.promise;
    stop();
    assert.equal(state.data.rows[0].id,id(offset));
    assert.equal(job.status(),prepared);
    assert.deepEqual(out.revoked,[]);
  }
  assert.deepEqual(api.calls,[[0,20],[20,20],[0,1],[20,20],[20,20],[0,20]]);
  const post=runtime.api.submit(lease);
  assert.equal(job.status().url,undefined);
  assert.equal(job.status().message,'');
  assert.deepEqual(out.revoked,['blob:1']);
  await job.start();
  assert.equal(api.calls.length,6);
  wait.resolve(reply({},409));
  await assert.rejects(post);
  assert.equal(runtime.pending.skills().serialized,lease.serialized);
});
test('browser adapter publishes HTML and TSV blobs and still provides download without ClipboardItem',async t=>{
  const writes=[];
  const old=Object.getOwnPropertyDescriptor(globalThis,'ClipboardItem');
  t.after(()=>{if(old) Object.defineProperty(globalThis,'ClipboardItem',old);else delete globalThis.ClipboardItem;});
  globalThis.ClipboardItem=class{constructor(parts){this.parts=parts;}};
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{write:async items=>writes.push(...items)}});
  t.after(()=>{delete navigator.clipboard;});
  const job=createExport(source(many(3)),'ALL',()=>true);
  t.after(job.clear);
  await job.start();
  assert.match(await writes[0].parts['text/html'].text(),/<table>/);
  const text=await writes[0].parts['text/plain'].text();
  delete globalThis.ClipboardItem;
  await job.start();
  assert.match(job.status().message,/Clipboard unavailable/);
  const {resolveObjectURL}=await import('node:buffer');
  const file=resolveObjectURL(job.status().url);
  assert.equal(file.type,'text/tab-separated-values;charset=utf-8');
  assert.equal(await file.text(),text);
});
