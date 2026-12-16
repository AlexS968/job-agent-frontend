import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {execFileSync,spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {relay} from './relay.mjs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {binary} from './isolation.mjs';

const docker='/usr/local/bin/docker';
const node='/usr/local/bin/node';
export const profilePath=fileURLToPath(new URL('./browser-seccomp.json',import.meta.url));
export const profileDigest='864dd32cbf751b56e2678926a3a6a39339081dcdd364fa19dcd0894bb5598246';
export function profile(){
  const bytes=readFileSync(profilePath);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),profileDigest);
  return JSON.parse(bytes);
}
const postgres='sha256:25a89970a83255ae96484d709005bb35aa71f7455f941bc1634514f31c5d5c62';
export const desktop={PATH:'/usr/local/bin:/usr/bin:/bin',
  DOCKER_HOST:'unix://'+join(homedir(),'.docker/run/docker.sock')};
const call=(...args)=>execFileSync(docker,args,{env:{...desktop,HOME:'/var/empty'},
  encoding:'utf8',timeout:20000,maxBuffer:9*1024*1024});
const moduleText=path=>readFile(new URL(path,import.meta.url),'utf8');

export function preflight(){
  profile();
  const {UI5_IMAGE:image,UI5_CHROMIUM_SHA256:chromiumSha256,UI5_CHROMIUM_VERSION:chromiumVersion}=process.env;
  assert.match(image,/^sha256:[a-f0-9]{64}$/);
  assert.match(chromiumSha256,/^[a-f0-9]{64}$/);
  assert.match(chromiumVersion,/^\d+\.\d+\.\d+\.\d+$/);
  for(const [ref,id] of [[image,image],['postgres:17.11-alpine',postgres]]){
    assert.equal(call('image','inspect',ref,'--format','{{.Os}}/{{.Architecture}} {{.Id}}').trim(),'linux/arm64 '+id);
  }
  return {image,postgres,chromiumSha256,chromiumVersion,seccompSha256:profileDigest};
}

export function inspectBrowser(info,id,image,running){
  const {HostConfig:h,NetworkSettings:n,Config:c}=info;
  assert.equal(info.Id,id);
  assert.equal(info.Image,image);
  assert.equal(info.State.Running,running);
  assert.equal(c.User,'1000:1000');
  assert.equal(h.NetworkMode,'none');
  assert.equal(h.Privileged,false);
  assert.equal(h.ReadonlyRootfs,true);
  assert.equal(h.PublishAllPorts,false);
  assert.equal(h.PidMode,'');
  assert.equal(h.IpcMode,'private');
  assert.deepEqual(h.CapDrop,['ALL']);
  assert.equal(h.SecurityOpt.length,2);
  assert.deepEqual(h.SecurityOpt.filter(x=>!x.startsWith('seccomp=')).map(x=>x.replace(/=true$/,'')),['no-new-privileges']);
  const rule=h.SecurityOpt.find(x=>x.startsWith('seccomp='));
  assert.ok(rule,'Missing pinned seccomp profile');
  assert.deepEqual(JSON.parse(rule.slice(8)),profile());
  assert.deepEqual(Object.keys(h.Tmpfs),['/tmp']);
  for(const entries of [h.Binds,h.CapAdd,h.Devices,h.PortBindings,h.Mounts,n.Ports]){
    assert.equal(Object.keys(entries??{}).length,0);
  }
  assert.ok(info.Mounts.every(m=>m.Type==='tmpfs'&&m.Destination==='/tmp'));
  const networks=Object.keys(n.Networks??{});
  if(running)assert.deepEqual(networks,['none']);
  else assert.ok(networks.every(x=>x==='none'));
  return {id,image,running,networks,mode:h.NetworkMode,user:c.User,capDrop:h.CapDrop,
    security:h.SecurityOpt,readonly:h.ReadonlyRootfs,mounts:info.Mounts.map(m=>m.Destination)};
}

export async function withDesktop(lock,run){
  const id=call('create','--pull=never','--platform=linux/arm64','--network=none',
    '--read-only','--tmpfs=/tmp:rw,nosuid,nodev,size=512m','--user=1000:1000',
    '--cap-drop=ALL','--security-opt=seccomp='+profilePath,'--security-opt=no-new-privileges','--ipc=private','--pids-limit=256',
    '--cpus=2','--memory=1536m','--shm-size=256m','--entrypoint',node,lock.image,
    '-e','setInterval(()=>{},60000)').trim();
  assert.match(id,/^[a-f0-9]{64}$/);
  const evidence=join(process.env.UI5_OUT,'isolation-'+id);
  mkdirSync(evidence,{mode:0o700});
  let sample=0;
  const inspect=running=>{
    const raw=call('inspect',id);
    writeFileSync(join(evidence,'inspect-'+sample++ +'.json'),raw);
    return inspectBrowser(JSON.parse(raw)[0],id,lock.image,running);
  };
  const start=(...args)=>spawn(docker,['exec','-i',id,...args],{
    env:{...desktop,HOME:'/var/empty'},stdio:['pipe','pipe','inherit']});
  let bridge;
  try{
    const created=inspect(false);
    call('start',id);
    const bootId=call('exec',id,'cat','/proc/sys/kernel/random/boot_id').trim();
    const source=await moduleText('./isolation.mjs');
    const attest=()=>{
      const running=inspect(true);
      let raw;
      try{raw=call('exec',id,node,'--input-type=module','-e',
        source+'\nconsole.log(JSON.stringify(await guestProof(JSON.parse(process.argv[1]))))',
        JSON.stringify({...lock,bootId}));}
      catch(error){
        writeFileSync(join(evidence,'guest-failure.txt'),String(error.stdout??'')+String(error.stderr??''));
        throw error;
      }
      writeFileSync(join(evidence,'guest-'+sample++ +'.jsonl'),raw);
      const guest=JSON.parse(raw.trim().split('\n').at(-1));
      return {created,running,...guest};
    };
    const isolation=attest();
    const guest={
      isolation,
      async listen(port){
        const code=await moduleText('./relay.mjs');
        bridge=await relay(port,start(node,'--input-type=module','-e',code+'\nawait relay('+port+')'));
      },
      launch(args){
        // Chromium reserves fd 3 and fd 4 for CDP. Keep stdout out of the protocol.
        return start('/bin/sh','-c','exec "$@" 3<&0 4>&1 </dev/null >/dev/null','ui5',binary,...args);
      },
      download(){
        return call('exec',id,node,'-e',`
          const fs=require('node:fs'),path='/tmp/skills-assessments.tsv';
          if(fs.existsSync(path))process.stdout.write(fs.readFileSync(path));
        `);
      },
      verify(){
        bridge.verify();
        assert.deepEqual(attest(),isolation);
      },
    };
    await run(guest);
  }finally{
    bridge?.stop();
    call('rm','-f',id);
  }
}
