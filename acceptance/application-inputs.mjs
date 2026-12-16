import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {lstatSync,readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {comparePaths} from './evidence.mjs';

export const baseline='0e071ab2038dae228d9afeedff14bc9d5d4a4384';
const roots=['src','infra','public'];
const files=['index.html','vite.config.mts','tsconfig.json','package-lock.json','package.json'];
const pinned=name=>files.includes(name)||roots.some(root=>name===root||name.startsWith(root+'/'));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');

export function verifyApplicationInputs(root=process.cwd(),base=baseline){
  const git=(...args)=>execFileSync('/usr/bin/git',args,{cwd:root,stdio:['ignore','pipe','pipe']});
  try{git('cat-file','-e',base+'^{commit}');}
  catch{throw Error('Application baseline commit is unavailable: '+base);}
  const blob=oid=>git('cat-file','blob',oid);
  function tree(ref){
    const map=new Map();
    for(const entry of git('ls-tree','-rz','--full-tree',ref).toString().split('\0').filter(Boolean)){
      const tab=entry.indexOf('\t'),meta=entry.slice(0,tab),name=entry.slice(tab+1);
      if(!pinned(name))continue;
      const [mode,type,oid]=meta.split(' ');
      assert.equal(type,'blob','Unsupported application entry '+name);
      map.set(name,{mode,bytes:blob(oid)});
    }
    return map;
  }
  const expected=tree(base);
  const committed=tree('HEAD');
  const index=new Map();
  for(const entry of git('ls-files','--stage','-z').toString().split('\0').filter(Boolean)){
    const tab=entry.indexOf('\t'),meta=entry.slice(0,tab),name=entry.slice(tab+1);
    if(!pinned(name))continue;
    const [mode,oid,stage]=meta.split(' ');
    assert.equal(stage,'0','Unmerged application input '+name);
    index.set(name,{mode,bytes:blob(oid)});
  }
  const working=new Map();
  function walk(name){
    let info;
    try{info=lstatSync(join(root,name));}catch(e){if(e.code==='ENOENT')return;throw e;}
    if(info.isDirectory()){
      for(const child of readdirSync(join(root,name)))walk(name+'/'+child);
    }else{
      assert.ok(info.isFile()&&!info.isSymbolicLink(),'Unsupported working application input '+name);
      working.set(name,{mode:info.mode&0o111?'100755':'100644',bytes:readFileSync(join(root,name))});
    }
  }
  for(const name of [...roots,...files])walk(name);
  const names=[...expected.keys()].sort(comparePaths);
  function verify(map,layer){
    assert.deepEqual([...map.keys()].sort(comparePaths),names,layer+' application file set changed');
    const manifest={};
    for(const name of names){
      const actual=map.get(name),original=expected.get(name);
      assert.equal(actual.mode,original.mode,layer+' application mode changed: '+name);
      let bytes=actual.bytes;
      if(name==='package.json'&&!bytes.equals(original.bytes)){
        // Permit exactly the existing acceptance script line, preserving every
        // other package byte, dependency, script and formatting decision.
        const text=bytes.toString();
        const addition='    "acceptance": "node acceptance/run.mjs",\n';
        assert.equal(text.split(addition).length,2,layer+' invalid acceptance script addition');
        bytes=Buffer.from(text.replace(addition,''));
      }
      assert.ok(bytes.equals(original.bytes),layer+' application input differs from baseline: '+name);
      manifest[name]={mode:actual.mode,sha256:hash(actual.bytes)};
    }
    return manifest;
  }
  return {baseline:base,head:git('rev-parse','HEAD').toString().trim(),
    committed:verify(committed,'Committed'),index:verify(index,'Staged'),working:verify(working,'Working')};
}
