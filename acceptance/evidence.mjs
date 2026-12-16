import assert from 'node:assert/strict';
import {join,relative} from 'node:path';
import {mkdir,readFile,readdir,writeFile,lstat} from 'node:fs/promises';
import {sha} from './isolation.mjs';

// Preserve the original UTF-16 code unit order across host locales.
export function comparePaths(left,right){
  if(left===right)return 0;
  return left<right?-1:1;
}

export async function capture(folder){
  const files={};
  const names=['package.json','package-lock.json','vite.config.mts',
    ...(await readdir('acceptance',{recursive:true})).map(name=>join('acceptance',name))];
  for(const path of names.sort(comparePaths)){
    const info=await lstat(path);
    assert.ok(!info.isSymbolicLink());
    if(info.isDirectory() || path.includes('__pycache__/'))continue;
    assert.ok(info.isFile());
    const data=await readFile(path);
    files[path]=sha(data);
    if(folder){
      const target=join(folder,'snapshot',path);
      await mkdir(join(target,'..'),{recursive:true});
      await writeFile(target,data,{flag:'wx'});
    }
  }
  return {files,identity:sha(JSON.stringify(files))};
}

export async function seal(folder){
  const files={};
  for(const name of (await readdir(folder,{recursive:true})).sort(comparePaths)){
    const path=join(folder,name);
    if((await lstat(path)).isFile())files[relative(folder,path)]=sha(await readFile(path));
  }
  await writeFile(join(folder,'SHA256.json'),JSON.stringify(files,null,2)+'\n',{flag:'wx'});
}
