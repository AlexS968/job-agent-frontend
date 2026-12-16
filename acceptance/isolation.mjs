import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {lstat,readFile,readdir,realpath,readlink} from 'node:fs/promises';
import {networkInterfaces} from 'node:os';
import {dirname} from 'node:path';
import {execFileSync} from 'node:child_process';

export const binary='/usr/lib/chromium/chromium';

export const sha=data=>createHash('sha256').update(data).digest('hex');

export async function fileHash(path){
  const hash=createHash('sha256');
  for await(const bytes of createReadStream(path))hash.update(bytes);
  return hash.digest('hex');
}

// The runner administrator pins the distribution's ELF, not a launcher script.
// Reject writable ancestors too, to prevent replacement between check and exec.
async function trusted(path){
  assert.equal(await realpath(path),path);
  for(let part=path;;part=dirname(part)){
    const info=await lstat(part);
    assert.ok(info.uid===0 && !(info.mode & 0o022) &&
      (part===path?info.isFile() && info.nlink===1:info.isDirectory()),'Untrusted runner path');
    if(part==='/')return;
  }
}

export function verifyIdentity(path,resolved,header,digest,lock){
  assert.equal(path,binary);
  assert.equal(resolved,binary);
  assert.equal(header,'7f454c46','Expected the Chromium ELF');
  assert.match(lock.chromiumSha256,/^[a-f0-9]{64}$/);
  assert.equal(digest,lock.chromiumSha256);
  assert.match(lock.chromiumVersion,/^\d+\.\d+\.\d+\.\d+$/);
}

export function verifyIsolation(proof){
  assert.equal(proof.platform,'linux');
  assert.ok(proof.uid>0);
  assert.equal(proof.boot,proof.approvedBoot);
  assert.match(proof.boot,/^[0-9a-f-]{36}$/);
  assert.equal(proof.namespace,proof.initNamespace);
  assert.match(proof.namespace,/^net:\[\d+\]$/);
  assert.equal(proof.capabilities,'0000000000000000');
  assert.ok(Array.isArray(proof.devices)&&proof.devices.length>0);
  assert.equal(new Set(proof.devices.map(d=>d.name)).size,proof.devices.length);
  const loop=proof.devices.filter(d=>d.type===772);
  assert.equal(loop.length,1);
  const lo=loop[0];
  assert.ok((lo.flags & 1)!==0 && (lo.flags & 8)!==0 && lo.carrier==='1');
  assert.ok(['up','unknown'].includes(lo.state));
  for(const d of proof.devices){
    assert.ok(Number.isInteger(d.flags)&&d.flags>=0);
    if(d!==lo)assert.ok(!(d.flags & (1|64)) && d.state==='down' &&
      ['0','unavailable'].includes(d.carrier),'Non-loopback device is usable');
  }
  assert.ok(proof.addresses[lo.name]?.some(a=>a.family==='IPv4'&&a.address==='127.0.0.1'));
  for(const [name,addresses] of Object.entries(proof.addresses)){
    assert.equal(name,lo.name);
    for(const a of addresses)assert.ok(a.internal===true &&
      ((a.family==='IPv4'&&/^127\.\d+\.\d+\.\d+$/.test(a.address)) ||
       (a.family==='IPv6'&&a.address==='::1')),'External address');
  }
  assert.ok(proof.routes.every(line=>{
    const f=line.split(/\s+/);
    return f.length===11 && f[0]===lo.name && f[2]==='00000000' &&
      f[1].endsWith('7F') && f[7].endsWith('FF');
  }));
  assert.ok(proof.routes6.every(line=>{
    const f=line.split(/\s+/);
    return f.length===10 && f[9]===lo.name && f[4]==='0'.repeat(32) &&
      ((f[0]==='0'.repeat(31)+'1'&&f[1]==='80') ||
       (f[0]==='0'.repeat(32)&&f[1]==='00'&&(parseInt(f[8],16)&0x200)!==0));
  }));

}

const lines=async path=>(await readFile(path,'utf8')).split('\n').map(l=>l.trim()).filter(Boolean);
export async function collectNetwork(){
  const controls=[],devices=[];
  for(const name of (await readdir('/sys/class/net')).sort()){
    const path='/sys/class/net/'+name;
    if((await lstat(path)).isFile()){controls.push(name);continue;}
    const get=async f=>(await readFile(path+'/'+f,'utf8')).trim();
    let carrier;
    try{carrier=await get('carrier');}
    catch(error){if(error.code!=='EINVAL')throw error;carrier='unavailable';}
    devices.push({name,flags:parseInt(await get('flags'),16),type:Number(await get('type')),
      state:await get('operstate'),carrier});
  }
  return {controls,devices,addresses:networkInterfaces(),
    routes:(await lines('/proc/net/route')).slice(1),routes6:await lines('/proc/net/ipv6_route')};
}
export async function guestProof(lock){
  assert.equal(process.arch,'arm64');
  assert.equal(process.getuid(),1000);
  const status=await lines('/proc/self/status');
  for(const field of ['NoNewPrivs:','Seccomp:']){
    assert.equal(status.find(line=>line.startsWith(field))?.split(/\s+/)[1],field==='Seccomp:'?'2':'1');
  }
  const proof={
    platform:process.platform,uid:process.getuid(),
    boot:(await lines('/proc/sys/kernel/random/boot_id'))[0],
    approvedBoot:lock.bootId,
    namespace:await readlink('/proc/self/ns/net'),initNamespace:await readlink('/proc/1/ns/net'),
    capabilities:status.find(l=>l.startsWith('CapEff:'))?.split(/\s+/)[1],
    ...await collectNetwork(),
  };
  console.log(JSON.stringify({diagnostic:proof}));
  verifyIsolation(proof);
  const path=binary;
  await trusted(path);
  const digest=await fileHash(path);
  let header;
  for await(const bytes of createReadStream(path,{end:3}))header=bytes.toString('hex');
  verifyIdentity(path,await realpath(path),header,digest,lock);
  const env={PATH:'/usr/bin:/bin',LC_ALL:'C'};
  const version=execFileSync(path,['--version'],{env,encoding:'utf8',timeout:10000}).trim();
  assert.ok(version.startsWith('Chromium ') && version.split(/\s+/)[1]===lock.chromiumVersion);
  return {proof,browser:{path,sha256:digest,version,product:lock.chromiumVersion}};
}
