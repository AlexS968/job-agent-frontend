import {runRead} from '../../api/read-lifecycle.ts';
import type {ProtectedTransport} from '../../api/transport.ts';
import type {Profile} from '../../app/navigation.ts';
import {InvalidReport,market,quality,sourceReport,sourceYield} from './contracts.ts';
import type {Geography,Yield} from './contracts.ts';

export type Reader = Pick<ProtectedTransport,'read'>;
export type Filters = {days:'7'|'30';geography:Geography};
export const defaults:Filters = {days:'30',geography:'ALL'};
type State<T> = {data?:T; error?:string; busy:boolean};
class RepeatedSource extends InvalidReport {}
const access = 'Access expired or denied. Sign in again.';
function failure(error:unknown,capacity:string) {
  const {status,code}=(error ?? {}) as {status?:number;code?:string};
  if (status===401 || status===403 || code==='SESSION_ENDED') return access;
  if (status===422) return capacity;
  if (status===413) return 'This report exceeds the response size limit. No partial counts are shown for this request.';
  if (error instanceof RepeatedSource) return 'Source pages are inconsistent. Retry to restart from the first page.';
  if (error instanceof InvalidReport || error instanceof SyntaxError) return 'Report data is incomplete or inconsistent. Retry this read.';
  return 'This section is temporarily unavailable. Please retry.';
}

// Keep the confirmed cursor on transient errors. Access loss and inconsistent
// source pagination invalidate the accumulated rows and their cursor together.
function section<T>(request:(signal:AbortSignal,previous?:T)=>Promise<T>,capacity:string) {
  const listeners=new Set<()=>void>();
  let state:State<T>={busy:true};
  let stop:(()=>void)|undefined;
  function publish(next:State<T>) {
    state=next;
    listeners.forEach(listener=>listener());
  }
  function load() {
    if (stop) return;
    const previous=state.data;
    let discardPrevious=false;
    stop=runRead(signal=>request(signal,previous),result=>{
      stop=undefined;
      const data=discardPrevious ? undefined : result.data ?? previous;
      publish({busy:false,data,error:result.error});
    },error=>{
      const message=failure(error,capacity);
      discardPrevious=message===access || error instanceof RepeatedSource;
      return message;
    });
    publish({busy:true,data:previous});
  }
  function cancel() {
    stop?.();
    stop=undefined;
  }
  return {load,cancel,snapshot:()=>state,subscribe(listener:()=>void) {
    listeners.add(listener);
    return ()=>{listeners.delete(listener);};
  }};
}
export type Section<T> = ReturnType<typeof section<T>>;
export function summaryRead(api:Reader,filters:Filters) {
  const url='/source-report?'+new URLSearchParams(filters);
  return section(signal=>api.read(url,sourceReport,signal),
    'This period exceeds the report capacity.'+(filters.days==='30'?' Try the 7-day period.':''));
}
export function marketRead(api:Reader) {
  return section(signal=>api.read('/market-analysis',market,signal),'The two completed months exceed the analysis capacity.');
}
export function qualityRead(api:Reader,profile:Profile) {
  return section(signal=>api.read('/quality?profile='+profile,body=>quality(body,profile),signal),
    'The explanation exceeds the report capacity.');
}
export function yieldRead(api:Reader,profile:Profile) {
  return section<Yield>(async(signal,previous)=>{
    if (previous?.next===null) return previous;
    const offset=previous?.next ?? 0;
    const query=new URLSearchParams({profile,offset:String(offset),limit:'20'});
    const page=await api.read('/yield?'+query,body=>sourceYield(body,profile,offset),signal);
    const rows=[...(previous?.rows ?? []),...page.rows];
    if (new Set(rows.map(row=>row.source)).size!==rows.length) throw new RepeatedSource();
    return {...page,rows};
  },'The source counts exceed the report capacity.');
}
