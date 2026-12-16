import {skillUuid} from '../src/api/released-write-validation.mjs';
import assert from 'node:assert/strict';

// Every injection belongs to one check. Request ownership is captured at
// admission, before backend reads, delays and response mutations.
export class FaultQueue{
  owner=null;
  queue=[];
  begin(owner){
    assert.equal(this.owner,null);
    assert.equal(this.queue.length,0);
    this.owner=owner;
  }
  push(...faults){
    assert.ok(this.owner,'Injection outside a journey');
    for(const fault of faults)this.queue.push({...fault,owner:this.owner});
  }
  take(entry){
    const at=this.queue.findIndex(f=>f.owner===entry.owner &&
      (!f.document || f.document===entry.document) && f.match(entry));
    return at<0?null:this.queue.splice(at,1)[0];
  }
  current(fault){return fault.owner===this.owner;}
  finish(){
    const unused=this.queue.map(f=>f.label);
    this.queue=[];this.owner=null;
    return unused;
  }
}

// Raw protected API responses use skillId. The frontend maps it to id later.
export function rawSkillId(row){
  assert.ok(row && typeof row==='object' && skillUuid(row.skillId),'Missing or invalid raw skillId');
  return row.skillId;
}
export function rawSkillIds(rows){
  const ids=rows.map(rawSkillId);
  assert.equal(new Set(ids).size,ids.length,'Duplicate raw skillId');
  return ids;
}
