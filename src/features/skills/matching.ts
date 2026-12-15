import {skillUuid} from '../../api/released-write-validation.mjs';
import type {ProtectedTransport} from '../../api/transport.ts';
import {object} from './api.ts';
import type {Scope} from './api.ts';

// StrictMode may clean up the first mount before its initial read starts.
export function schedulePriorityRefresh(load:()=>void) {
  let cancelled = false;
  queueMicrotask(()=>{ if (!cancelled) load(); });
  return ()=>{ cancelled = true; };
}

export function activationCurrent(signal:AbortSignal,current:()=>boolean) {
  return !signal.aborted && current();
}

type Api = Pick<ProtectedTransport,'read'>;
export type Priority = {id:string;name:string;required:number;preferred:number};
const count = (value:unknown):value is number=>typeof value==='number' && Number.isSafeInteger(value) && value>=0;

function read(api:Api,scope:Scope,action:'priorities'|'inventory',offset:number,signal:AbortSignal) {
  if (!count(offset) || offset>1000) throw Error('Invalid page offset.');
  const limit = action==='inventory'?1:20;
  const query = new URLSearchParams({view:'skills',action,profile:scope,offset:String(offset),limit:String(limit)});
  return api.read('/vacancies?'+query,value=>{
    const body = object(value);
    if (!body || body.action!==action || body.scope!==scope || body.offset!==offset ||
        !Array.isArray(body.items) || body.items.length>limit) throw Error('Unexpected Skills response.');
    return {body,items:body.items as unknown[]};
  },signal);
}

export async function activationState(api:Api,signal:AbortSignal) {
  const {body} = await read(api,'ALL','inventory',0,signal);
  if (!skillUuid(body.v2Revision) || typeof body.v2Active!=='boolean') throw Error('Matching status is unavailable.');
  return {active:body.v2Active,revision:body.v2Revision};
}

export async function readPriorities(api:Api,scope:Scope,offset:number,signal:AbortSignal) {
  const {body,items} = await read(api,scope,'priorities',offset,signal);
  signal.throwIfAborted();
  const next = body.nextOffset;
  if (next!==null && (!count(next) || !items.length || next!==offset+items.length)) throw Error('Invalid priority page.');
  const entries = items.map(value=>{
    const item = object(value);
    if (!item || !skillUuid(item.skillId) || typeof item.name!=='string' || !item.name.trim() ||
        !count(item.requiredCount) || !count(item.preferredCount)) throw Error('Invalid priority.');
    return {id:item.skillId,name:item.name,required:item.requiredCount,preferred:item.preferredCount};
  });
  return {entries,next};
}
