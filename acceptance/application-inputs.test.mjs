import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync,spawnSync} from 'node:child_process';
import {verifyApplicationInputs} from './application-inputs.mjs';

const paths=['src/main.tsx','infra/legacy.js','public/icon.svg','index.html','vite.config.mts','tsconfig.json','package-lock.json'];
const packageText=JSON.stringify({name:'fixture',scripts:{'test:reports':'node reports.mjs'},dependencies:{react:'pinned'}},null,2)+'\n';
const add=text=>text.replace('    "test:reports"', '    "acceptance": "node acceptance/run.mjs",\n    "test:reports"');
function repository(fn){
  const root=mkdtempSync(join(tmpdir(),'ui5-inputs-'));
  const git=(...args)=>execFileSync('git',args,{cwd:root,stdio:['ignore','pipe','pipe']}).toString().trim();
  const write=(name,text)=>{mkdirSync(dirname(join(root,name)),{recursive:true});writeFileSync(join(root,name),text);};
  try{
    git('init','-q');git('config','user.name','Synthetic fixture');git('config','user.email','fixture@example.invalid');
    for(const path of paths)write(path,'synthetic\n');
    write('package.json',packageText);git('add','.');git('commit','-qm','Synthetic baseline');
    const base=git('rev-parse','HEAD');
    fn({root,git,write,base,verify:()=>verifyApplicationInputs(root,base)});
  }finally{rmSync(root,{recursive:true,force:true});}
}

test('accept harness/documentation commits and the exact acceptance script addition in any layer',()=>{
  repository(({git,write,verify})=>{
    write('package.json',add(packageText));verify();
    git('add','package.json');verify();
    write('acceptance/runner.mjs','fixture');write('docs/HANDOFF.md','fixture');
    git('add','.');git('commit','-qm','Synthetic harness and docs');
    assert.equal(verify().head,git('rev-parse','HEAD'));
  });
});
test('accept identical application inputs on a head without baseline ancestry',()=>{
  repository(({git,base,root,verify})=>{
    git('checkout','--orphan','unrelated');git('commit','-qm','Synthetic independent history');
    assert.equal(spawnSync('git',['merge-base','--is-ancestor',base,'HEAD'],{cwd:root}).status,1);
    verify();
  });
});
test('reject committed, staged and unstaged application changes independently',()=>{
  for(const layer of ['committed','staged','unstaged'])repository(({write,git,verify})=>{
    write('src/main.tsx','changed');
    if(layer!=='unstaged')git('add','src/main.tsx');
    if(layer==='committed')git('commit','-qm','Synthetic application change');
    assert.throws(verify,/input differs/);
  });
  repository(({write,git,verify})=>{
    write('src/main.tsx','changed');git('add','.');git('commit','-qm','Synthetic app');
    write('src/main.tsx','synthetic\n');git('add','.');
    assert.throws(verify,/Committed/);
  });
  repository(({write,git,verify})=>{
    write('src/main.tsx','changed');git('add','.');write('src/main.tsx','synthetic\n');
    assert.throws(verify,/Staged/);
  });
});
test('reject untracked and ignored application inputs in each directory',()=>{
  for(const dir of ['src','infra','public'])repository(({write,verify})=>{
    write('.gitignore','*.extra\n');write(dir+'/untracked.extra','new');
    assert.throws(verify,/file set changed/);
  });
});
test('reject changes to every pinned input and all unrelated package changes',()=>{
  for(const path of paths)repository(({write,verify})=>{
    write(path,'changed');assert.throws(verify,/input differs/);
  });
  for(const text of [packageText.replace('pinned','different'),add(packageText).replace('node reports.mjs','other'),
    add(packageText).replace('node acceptance/run.mjs','other'),add(packageText).replace('"fixture"','"other"')]){
    repository(({write,verify})=>{write('package.json',text);assert.throws(verify);});
  }
});
test('fail clearly when the pinned baseline object is missing',()=>{
  repository(({root})=>{
    assert.throws(()=>verifyApplicationInputs(root,'1'.repeat(40)),/baseline commit is unavailable/);
  });
});
