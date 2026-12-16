import './application-inputs.test.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {binary,verifyIdentity,verifyIsolation,sha} from './isolation.mjs';
import {interception} from './interception.mjs';
import {capture,comparePaths,seal} from './evidence.mjs';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('reject renamed vendor, symlink, shell wrapper and unpinned ELF',()=>{
  const digest='a'.repeat(64),lock={chromiumVersion:'123.0.1.2',chromiumSha256:digest};
  const check=(path,resolved,header='7f454c46',hash=digest)=>verifyIdentity(path,resolved,header,hash,lock);
  check(binary,binary);
  assert.throws(()=>check('/tmp/chromium',binary));
  assert.throws(()=>check(binary,'/opt/google/chrome/chrome'));
  assert.throws(()=>check(binary,binary,'23212f62'));
  assert.throws(()=>check(binary,binary,'7f454c46','b'.repeat(64)));
});

function isolatedProof(){
  const boot='b'.repeat(36);
  return {platform:'linux',boot,approvedBoot:boot,uid:1000,initNamespace:'net:[2]',namespace:'net:[2]',
    routes:[],routes6:[],capabilities:'0000000000000000',controls:['bonding_masters'],
    devices:[{name:'lo',type:772,flags:9,state:'unknown',carrier:'1'},
      {name:'arbitrary-tunnel',type:778,flags:128,state:'down',carrier:'unavailable'}],
    addresses:{lo:[{family:'IPv4',address:'127.0.0.1',internal:true},{family:'IPv6',address:'::1',internal:true}]}};
}
test('accept operational loopback and inactive unaddressed devices without a name allowlist',()=>{
  const proof=isolatedProof();
  verifyIsolation(proof);
  const routes=[
    '0'.repeat(32)+' 00 '+'0'.repeat(32)+' 00 '+'0'.repeat(32)+' ffffffff 00000001 00000000 00200200 lo',
    '0'.repeat(31)+'1 80 '+'0'.repeat(32)+' 00 '+'0'.repeat(32)+' 00000000 00000002 00000000 80200001 lo',
  ];
  verifyIsolation({...proof,routes6:routes});
  proof.devices[1].name='another-device';
  proof.devices[1].carrier='0';
  verifyIsolation(proof);
});
test('reject usable devices, external addresses/routes, absent loopback and weakened authority',()=>{
  const p=isolatedProof();
  for(const delta of [{boot:'c'.repeat(36)},{namespace:'net:[3]'},{uid:0},
    {capabilities:'0000000000001000'},{platform:'darwin'},
    {devices:[]},{devices:[p.devices[1]]},{routes:['eth1 001']},{routes6:['001 lo']},
    {addresses:{}},{addresses:{eth0:[{family:'IPv4',address:'10.0.0.1',internal:false}]}},
    {addresses:{lo:[{family:'IPv4',address:'10.0.0.1',internal:true}]}},
    {addresses:{lo:[...p.addresses.lo,{family:'IPv6',address:'fe80::1',internal:true}]}}]){
    assert.throws(()=>verifyIsolation({...p,...delta}));
  }
  for(const delta of [{flags:129},{flags:192},{state:'unknown'},{state:'up'},{carrier:'1'}]){
    assert.throws(()=>verifyIsolation({...p,devices:[p.devices[0],{...p.devices[1],...delta}]}));
  }
  for(const delta of [{flags:8},{carrier:'0'},{state:'down'}]){
    assert.throws(()=>verifyIsolation({...p,devices:[{...p.devices[0],...delta},p.devices[1]]}));
  }
});

async function protocol({id='1',cancel=true,message='Invalid InterceptionId.',code=-32602,
                         origin='http://127.0.0.1',before=false,redirect=false}={}){
  const c=interception('http://127.0.0.1',async()=>{
    throw Object.assign(Error('private'),{protocolCode:code,protocolMessage:message});
  });
  const request={url:origin+'/vacancies?token=private'};
  const start={method:'Network.requestWillBeSent',params:{requestId:'1',request}};
  c.observe(start);
  if(redirect)c.observe(start);
  const event={method:'Network.loadingFailed',params:{requestId:id,canceled:cancel}};
  if(before)c.observe(event);
  c.observe({method:'Fetch.requestPaused',params:{requestId:'fetch',networkId:'1',request}});
  await Promise.resolve();
  if(!before)c.observe(event);
  const [detail]=await c.finish();
  assert.ok(!JSON.stringify(detail).includes('private'));
  return detail;
}

test('correlate browser cancellations independently, in either event order',async()=>{
  for(const before of [true,false]){
    const record=await protocol({before});
    assert.equal(record.path,'/vacancies');
    assert.equal(record.tolerated,true);
  }
});
test('unrelated cancellation, denial, redirects, non-cancellation and other errors fail closed',async()=>{
  for(const delta of [{id:'2'},{cancel:false},{origin:'https://example.invalid'},{redirect:true},
    {message:'Invalid requestId'},{message:'private'},{code:-32000}]){
    assert.equal((await protocol(delta)).tolerated,false);
  }
});
test('manifest paths use code unit order even for non-ASCII names and repeated prefixes',()=>{
  const paths=['a/𐀀','a/ä','a/10','a/2','a/Ａ','a','A','a/10'];
  assert.deepEqual(paths.sort(comparePaths),['A','a','a/10','a/10','a/2','a/ä','a/𐀀','a/Ａ']);
});

test('intercepted requests require the exact fixture origin, including scheme and port',async()=>{
  const calls=[];
  const origin='http://127.0.0.1:8123';
  const monitor=interception(origin,async(method,params)=>calls.push([method,params.requestId]));
  for(const [requestId,url] of [origin+'/session','https://127.0.0.1:8123/','http://127.0.0.1:8124/',
    'https://example.invalid/','data:text/plain,example'].entries()){
    monitor.observe({method:'Fetch.requestPaused',params:{requestId,request:{url}}});
  }
  assert.deepEqual(await monitor.finish(),[]);
  assert.deepEqual(calls,[['Fetch.continueRequest',0],['Fetch.failRequest',1],['Fetch.failRequest',2],
    ['Fetch.failRequest',3],['Fetch.failRequest',4]]);
});

test('phase snapshot bytes match their manifest and cannot overwrite prior evidence',async()=>{
  const out=await mkdtemp(join(tmpdir(),'ui5-static-'));
  try{
    const manifest=await capture(out);
    for(const [name,digest] of Object.entries(manifest.files)){
      assert.equal(sha(await readFile(join(out,'snapshot',name))),digest);
    }
    await assert.rejects(capture(out),{code:'EEXIST'});
    await seal(out);
    const sealed=JSON.parse(await readFile(join(out,'SHA256.json')));
    assert.equal(sealed['snapshot/acceptance/run.mjs'],manifest.files['acceptance/run.mjs']);
  }finally{await rm(out,{recursive:true,force:true});}
});

import {inspectBrowser,profile} from './desktop.mjs';
import {relay} from './relay.mjs';

test('require Docker isolation independently of guest claims, before and after start',()=>{
  const config={NetworkMode:'none',Privileged:false,ReadonlyRootfs:true,PublishAllPorts:false,
    PidMode:'',IpcMode:'private',CapDrop:['ALL'],SecurityOpt:['no-new-privileges=true','seccomp='+JSON.stringify(profile())],Tmpfs:{'/tmp':'rw'}};
  const info={Id:'id',Image:'pin',State:{Running:true},Config:{User:'1000:1000'},
    Mounts:[],HostConfig:config,NetworkSettings:{Networks:{none:{}}}};
  const check=(delta={})=>inspectBrowser({...info,...delta},'id','pin',true);
  check();
  inspectBrowser({...info,State:{Running:false}},'id','pin',false);
  for(const delta of [{NetworkMode:'bridge'},{Privileged:true},{ReadonlyRootfs:false},{PublishAllPorts:true},
    {Binds:['/var/run/docker.sock:/docker.sock']},{CapAdd:['SYS_ADMIN']},{CapDrop:[]},
    {SecurityOpt:['seccomp=unconfined']},{PortBindings:{80:[]}}, {PidMode:'host'},{IpcMode:'host'}]){
    assert.throws(()=>check({HostConfig:{...config,...delta}}));
  }
  for(const delta of [{Image:'other'},{Config:{User:'0'}},{Mounts:[{Type:'bind',Destination:'/tmp'}]},
    {NetworkSettings:{Networks:{none:{},bridge:{}}}},{State:{Running:false}}])assert.throws(()=>check(delta));
});

test('reject invalid fixed relay ports before listening',async()=>{
  for(const port of [0,65536,'8080',1.5])await assert.rejects(relay(port));
});

import {verifySandbox} from './sandbox.mjs';
test('require each native sandbox field with no duplicate or negative values',async()=>{
  const text=await readFile(new URL('./sandbox-example.txt',import.meta.url),'utf8');
  assert.equal(verifySandbox(text)['Layer 1 Sandbox'],'Namespace');
  for(const field of ['Layer 1 Sandbox','PID namespaces','Network namespaces','Seccomp-BPF sandbox','Seccomp-BPF sandbox supports TSYNC']){
    const row=text.split('\n').find(line=>line.startsWith(field+'\t'));
    for(const broken of [text.replace(row,''),text+'\n'+row,text.replace(row,row+'\tYes'),text.replace(row,row.replace(/\t.*/, '\tNo'))]){
      assert.throws(()=>verifySandbox(broken));
    }
  }
  assert.throws(()=>verifySandbox('You are adequately sandboxed.'));
});

import {FaultQueue} from './faults.mjs';
test('faults require matching journey, document and request identity',()=>{
  const q=new FaultQueue();
  assert.throws(()=>q.push({}));
  q.begin('specialists');
  q.push({label:'language',document:'?specialists',match:e=>e.query?.action==='assessment'&&e.query.skillId==='language'});
  const request={owner:'specialists',document:'?specialists',query:{action:'assessment',skillId:'language'}};
  for(const delta of [{owner:'previous'},{document:'?obsolete'},{query:undefined},{query:{action:'assessment',skillId:'agile'}}]){
    assert.equal(q.take({...request,...delta}),null);
  }
  const fault=q.take(request);
  assert.equal(fault.label,'language');assert.equal(q.current(fault),true);
  assert.deepEqual(q.finish(),[]);
  q.begin('storage');
  assert.equal(q.current(fault),false);
  assert.equal(q.take(request),null);
  assert.deepEqual(q.finish(),[]);
});
test('failed or timed-out journey cleanup reports unused faults and cannot leak',()=>{
  const q=new FaultQueue();
  for(const owner of ['success','failure','timeout']){
    q.begin(owner);
    q.push({label:owner,match:()=>true});
    assert.deepEqual(q.finish(),[owner]);
    assert.deepEqual(q.queue,[]);
  }
  q.begin('next');
  assert.equal(q.take({owner:'next'}),null);
  assert.throws(()=>q.begin('overlap'));
  q.finish();
});

import {rawSkillId,rawSkillIds} from './faults.mjs';
test('raw API skillId is required, valid and distinct; normalized id is not a substitute',()=>{
  const a='00000000-0000-0000-0000-0000000003e9';
  const b='00000000-0000-4000-8000-000000000101';
  assert.equal(rawSkillId({skillId:a}),a);
  assert.deepEqual(rawSkillIds([{skillId:a},{skillId:b}]),[a,b]);
  for(const row of [undefined,null,{}, {id:a},{skillId:undefined},{skillId:null},{skillId:12},{skillId:'invalid'}]){
    assert.throws(()=>rawSkillId(row));
  }
  assert.throws(()=>rawSkillIds([{skillId:a},{skillId:a}]));
  assert.throws(()=>rawSkillIds([{},{}]));
});
