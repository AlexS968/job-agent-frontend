import {verifyApplicationInputs} from './application-inputs.mjs';
import {execFileSync,spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {randomBytes,createHash} from 'node:crypto';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {preflight,desktop,withDesktop} from './desktop.mjs';
import {fileHash} from './isolation.mjs';
import {capture,seal} from './evidence.mjs';
import {launch} from './browser.mjs';
import {FaultQueue,rawSkillId} from './faults.mjs';
import {journey} from './journeys.mjs';

const backend='dbeee47e7ca0d13724c55c132c6943fd27683a95';
const cases=['inventory','required','preferred','alternative','unknown','strict'];
const selected=process.argv.slice(2);
assert.ok(selected.length && selected.every(name=>cases.includes(name)),'Specify fixture names');
const {UI5_BACKEND,UI5_PYTHON,UI5_OUT}=process.env;
assert.ok(UI5_BACKEND && UI5_OUT && UI5_PYTHON);
const git=(...args)=>execFileSync('/usr/bin/git',args,{encoding:'utf8'}).trim();
const frontend=git('rev-parse','HEAD');
const out=resolve(UI5_OUT);
await mkdir(out,{mode:0o700});
const harness=await capture(out);
let temp,env;
const results=[];
const sha=data=>createHash('sha256').update(data).digest('hex');
const assets=new Map();
const receipt={frontend,backend,harness,selected,node:process.version,started:new Date().toISOString(),results};
const save=()=>writeFile(join(out,'browser.json'),JSON.stringify(receipt,null,2)+'\n');
async function artifact(){
  const manifest=JSON.parse(await readFile('dist/.vite/manifest.json','utf8'));
  const entry=manifest['index.html'];
  assert.equal(entry.css.length,1);
  for(const file of ['index.html',entry.file,...entry.css]){
    assert.ok(file==='index.html'||/^assets\/[\w.-]+\.(js|css)$/.test(file));
    assets.set('/'+file,await readFile('dist/'+file));
  }
  return {...Object.fromEntries([...assets].map(([key,data])=>[key,sha(data)])),
    '/.vite/manifest.json':await fileHash('dist/.vite/manifest.json')};
}
async function run(name,guest) {
  const folder=join(out,name);
  await mkdir(folder,{mode:0o700});
  const isolation=guest.isolation;
  assert.deepEqual(await capture(folder),harness);
  const phase={name,frontend,backend,archive:receipt.archive,isolation,dist:receipt.dist,harness:harness.identity};
  const record=()=>writeFile(join(folder,'phase.json'),JSON.stringify(phase,null,2)+'\n');
  await record();
  const token=randomBytes(32).toString('base64url');
  const log=[],posts=[],faults=new FaultQueue();
  let pending=0;
  const strict=name==='strict';
  let port,origin,browser,child;
  const files=strict?new Map():assets;
  const server=createServer(async(req,res)=>{
    pending++;
    const requestOwner=faults.owner;
    try{
      if(req.headers.host!==new URL(origin).host || (req.headers.origin && req.headers.origin!==origin)){
        res.writeHead(403).end();return;
      }
      const url=new URL(req.url,origin);
      const path=url.pathname;
      if(['/vacancies','/source-report','/quality','/yield','/market-analysis','/feedback','/session','/logout','/auth/refresh','/config'].includes(path) ||
          (path==='/' && url.searchParams.has('asset'))){
        const body=req.method==='POST'?await readBody(req):undefined;
        const entry={path,query:Object.fromEntries(url.searchParams),method:req.method,owner:requestOwner,document:new URL(req.headers.referer??origin,origin).search};
        log.push(entry);
        if(path==='/feedback') posts.push({hash:sha(body),action:JSON.parse(body).action,entry});
        const fault=faults.take(entry);
        if(fault?.limit) url.searchParams.set('limit',String(fault.limit));
        const headers={};
        for(const key of ['origin','cookie','x-csrf-token','x-job-agent-intent','content-type']){
          if(req.headers[key]) headers[key]=req.headers[key];
        }
        const response=fault?.instead ?? await fetch('http://127.0.0.1:'+port+path+url.search,
          {method:req.method,headers,body,redirect:'error',signal:AbortSignal.timeout(30000)});
        let bytes=Buffer.from(await response.arrayBuffer());
        entry.server=response.status;
        let status=response.status;
        if(fault){
          entry.synthetic=fault.label;
          if(fault.delay) await delay(fault.delay);
          assert.ok(faults.current(fault),'Injection completed after its journey');
          if(fault.mutate) bytes=Buffer.from(JSON.stringify(fault.mutate(JSON.parse(bytes),entry)));
          if(fault.lose && response.ok){status=503;bytes=Buffer.from('{}');}
        }
        entry.status=status;
        if(response.ok && path!=='/session' && path!=='/'){
          const data=JSON.parse(bytes);
          entry.total=data.total;
          if(entry.query.action==='card') entry.sourceRevision=data.sourceRevision;
          entry.next=data.nextOffset;
          entry.rows=(data.rows??data.items)?.length;
          if(fault?.label==='specialists')entry.syntheticSkills=data.items.map(row=>({id:rawSkillId(row),name:row.name,kind:row.kind}));
          entry.replay=data.replayed;
          entry.counts=data.skillsCounts;
          entry.cards=data.items?.filter(i=>i.vacancyId).map(i=>[i.vacancyId,i.skillsExclusion?.reason]);
        }
        res.writeHead(status,{'Content-Type':response.headers.get('content-type')||'application/json','Cache-Control':'no-store'}).end(bytes);
        return;
      }
      const asset=files.get(path==='/'?'/index.html':path);
      if(!asset){res.writeHead(404).end();return;}
      const mime=path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'text/html';
      res.writeHead(200,{'Content-Type':mime,'Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"}).end(asset);
    }catch(error){console.error('Local bridge',error.message);res.writeHead(500).end();}
    finally{pending--;}
  });
  async function readBody(req){
    const chunks=[];
    for await(const chunk of req) chunks.push(chunk);
    return Buffer.concat(chunks).toString();
  }
  async function settle(){
    // Require a quiet bridge and fence emitted CDP callbacks, within the
    // existing request budget. This does not retry application operations.
    for(let i=0;i<50;i++){
      if(browser)await browser.evaluate('document.readyState');
      if(pending===0){await delay(100);if(pending===0)return;}
      await delay(100);
    }
    throw Error('Previous HTTP operations did not settle');
  }
  async function check(id,fn){
    const row={name,id,status:'FAIL'};
    results.push(row);
    let begun=false;
    try{
      await settle();
      faults.begin(id);begun=true;
      await fn();
      await settle();
      row.status='PASS';
    }catch(error){
      row.error=error.message.slice(0,350);
    }finally{
      if(begun){
        row.unusedInjections=faults.finish();
        if(row.unusedInjections.length){
          if(!row.error)row.error='Unused injections: '+row.unusedInjections.join(', ');
          row.status='FAIL';
        }
      }
    }
    if(row.status==='FAIL'){
      console.error(name,id,row.error);process.exitCode=1;
      if(browser)await browser.shot('failure-'+id).catch(()=>{});
    }else console.log(name,id,'PASS');
    await save();
  }

  try{
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    origin='http://127.0.0.1:'+server.address().port;
    if(strict){
      // A development React bundle exercises StrictMode without an HMR socket.
      const result=await (await import('vite')).build({mode:'development',
        define:{'process.env.NODE_ENV':'"development"'},build:{write:false,minify:false}});
      for(const file of result.output){
        const bytes=Buffer.from(file.type==='chunk'?file.code:file.source);
        if(file.type==='chunk') assert.ok(bytes.includes('react-dom-client.development'));
        files.set('/'+file.fileName,bytes);
      }
      receipt.development=Object.fromEntries([...files].map(([key,data])=>[key,sha(data)]));
    }
    await guest.listen(server.address().port);
    browser=await launch(origin,token,folder,guest);
    phase.product=browser.version;
    assert.equal(browser.version.split('/')[1],isolation.browser.product);
    if(strict)phase.development=receipt.development;
    await record();
    guest.verify();
    child=spawn(UI5_PYTHON,['-u',resolve('acceptance/fixture.py'),strict?'inventory':name],
      {cwd:temp,env:{...env,UI5_COOKIE:token,UI5_ORIGIN:origin,SKILLS_BROWSER_EVIDENCE:folder},stdio:['ignore','pipe','inherit']});
    port=await new Promise((ok,fail)=>{
      const timer=setTimeout(()=>fail(Error('Fixture startup timeout')),120000);
      child.once('error',fail);
      child.once('exit',()=>{clearTimeout(timer);fail(Error('Fixture exited before readiness'));});
      createInterface({input:child.stdout}).on('line',line=>{
        if(/^UI5_PORT \d+$/.test(line)){clearTimeout(timer);ok(Number(line.split(' ')[1]));}
      });
    });
    phase.database=JSON.parse(await readFile(join(folder,'database.json'),'utf8'));
    await record();
    const direct=async path=>{
      assert.ok(['/__fixture_counts','/__fixture_skills?action=change_source','/__counts','/__filters'].includes(path));
      const response=await fetch('http://127.0.0.1:'+port+path,{headers:{Cookie:'__Host-job-agent-session='+token,'X-Scenario-Key':'local-skills-only'}});
      assert.ok(response.ok);
      const data=await response.json();
      log.push({path,synthetic:'fixture-control',data:path==='/__counts'?data:undefined});
      return data;
    };
    await check('access',async()=>{
      assert.equal((await fetch(origin+'/vacancies')).status,403);
      assert.equal((await fetch(origin+'/feedback',{method:'POST',headers:{Cookie:'__Host-job-agent-session='+token,Origin:origin},body:'{}'})).status,403);
      posts.length=0;
    });
    await journey({name,browser,log,posts,faults,direct,check,settle,folder});
    await check('network-assets',async()=>{
      // Fence already-emitted events before evaluating outstanding continuations.
      await browser.evaluate('document.readyState');
      phase.interceptions=await browser.monitor.finish();
      await record();
      assert.deepEqual(phase.interceptions.filter(e=>!e.tolerated),[]);
      assert.deepEqual(browser.violations,[]);
      if(!strict) assert.deepEqual(browser.assets,new Set([...assets.keys()].filter(p=>p.startsWith('/assets/'))));
    });
  }finally{
    try{
      if(browser){
        await browser.close();
        guest.verify();
        phase.interceptions=await browser.monitor.finish();
        phase.violations=browser.violations;
        await record();
        assert.deepEqual(phase.interceptions.filter(e=>!e.tolerated),[]);
        assert.deepEqual(phase.violations,[]);
      }
    }finally{
      server.close();server.closeAllConnections();
      if(child?.pid && child.exitCode===null && !child.signalCode){
        const ended=once(child,'exit');
        child.kill('SIGTERM');
        await Promise.race([ended,delay(30000,undefined,{ref:false}).then(()=>{throw Error('Check fixture cleanup');})]);
      }
      await writeFile(join(folder,'requests.json'),JSON.stringify({log,posts},null,2));
    }
  }
}

try{
  receipt.applicationInputs=verifyApplicationInputs();
  assert.equal(new Set(selected).size,selected.length);
  receipt.dist=await artifact();
  await save();
  receipt.preflight=await preflight();
  await save();
  temp=await mkdtemp(join(tmpdir(),'ui5-'));
  env={...desktop,HOME:temp,LANG:'C.UTF-8',TMPDIR:temp,
    UI5_POSTGRES:receipt.preflight.postgres,
    PYTHONDONTWRITEBYTECODE:'1',JOB_AGENT_TEST_NO_PULL:'1',AWS_EC2_METADATA_DISABLED:'true',
    AWS_CONFIG_FILE:'/dev/null',AWS_SHARED_CREDENTIALS_FILE:'/dev/null'};
  assert.equal(git('-C',UI5_BACKEND,'rev-parse',backend+'^{commit}'),backend);
  const archive=join(temp,'backend.tar');
  execFileSync('/usr/bin/git',['-C',UI5_BACKEND,'archive','-o',archive,backend,'infra','src/main/resources/db']);
  receipt.archive=await fileHash(archive);
  execFileSync('/usr/bin/tar',['-xf',archive,'-C',temp]);
  for(const name of selected){
    try{
      assert.deepEqual(preflight(),receipt.preflight);
      await withDesktop(receipt.preflight,guest=>run(name,guest));
    }
    catch(error){
      results.push({name,id:'fixture',status:'BLOCKED',error:error.message});
      console.error(error.message);process.exitCode=1;await save();break;
    }
  }
  assert.deepEqual(await preflight(),receipt.preflight);
  assert.deepEqual(await artifact(),receipt.dist);
  assert.equal(git('rev-parse','HEAD'),frontend);
  assert.deepEqual(verifyApplicationInputs(),receipt.applicationInputs);
  assert.deepEqual(await capture(),harness);
}catch(error){
  process.exitCode=1;
  receipt.blocked=error.message.slice(0,250);
  console.error(receipt.blocked);
}finally{
  if(temp)await rm(temp,{recursive:true,force:true});
  receipt.finished=new Date().toISOString();
  receipt.exitCode=process.exitCode??0;
  await save();
  await seal(out);
}
