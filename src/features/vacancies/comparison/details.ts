import {EvidenceResponseError,readError,record} from '../api.ts';
import type {Vacancy,readDetails} from '../api.ts';
import type {Profile} from '../../../app/navigation.ts';
import {acceptPage,comparisonContext} from './evidence.ts';
import type {Evidence} from './evidence.ts';

export type DetailResult = Awaited<ReturnType<typeof readDetails>>;
export function staleCard(item:Vacancy):Vacancy {
  const {sourceId,sourceRevision} = comparisonContext(item);
  return {...item,skillsExclusion:null,comparison:{state:'PENDING',sourceId,sourceRevision}};
}
export function detailsFailure(error:unknown) {
  const detail = record(error);
  if (detail.status === 401 || detail.status === 403 || detail.code === 'SESSION_ENDED') {
    return {hide:true,reason:'access' as const,message:readError(error,true)};
  }
  if (error instanceof EvidenceResponseError || error instanceof SyntaxError) {
    return {hide:true,reason:'malformed' as const,message:'Skills evidence response is invalid. Refresh comparison.'};
  }
  return {hide:false,reason:'temporary' as const,message:readError(error,true)};
}
export function detailsProjection(result:DetailResult):Vacancy {
  if (!result.reason) return result.item;
  return {...result.item,comparison:result.reason,
    skillsExclusion:result.reason.skillsExclusion ?? result.item.skillsExclusion};
}
export function transitionDetails(result:DetailResult,profile:Profile,offset:number,prior?:Evidence) {
  const reason = result.reason;
  const accepted = acceptPage(result.item,profile,reason,offset,prior);
  const card = detailsProjection(result);
  if (accepted.kind === 'invalidated' ||
      (accepted.kind === 'unavailable' && (reason?.state === 'CURRENT' || result.updated && !reason))) {
    return {kind:'invalidated' as const,anchor:result.item,card:staleCard(result.item)};
  }
  return {kind:'display' as const,result,anchor:card,card,
    evidence:accepted.kind === 'ready' ? accepted.evidence : undefined};
}
