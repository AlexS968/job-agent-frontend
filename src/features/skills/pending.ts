import type {PendingWrites} from '../../api/pending.ts';
import {scopes} from './api.ts';
import type {Scope} from './api.ts';

const labels = {
  skills_v2_assess:'Assessment',
  skills_inventory:'Inventory change',
  skills_v2_classify:'Classification change',
  skills_v2_activate:'Activation',
  skills_v2_override:'Vacancy requirement correction',
  skills_llm_dictionary:'Discovered skill decision',
};
export type PendingNotice = {kind:'saved'; label:string; profile:Scope; skillId?:string; vacancyId?:number} |
  {kind:'unavailable'} | null;

export function pendingNotice(pending:Pick<PendingWrites,'skills'>):PendingNotice {
  try {
    const lease = pending.skills();
    if (lease?.kind !== 'skills') return null;
    const {action,profile,skillId,payload} = lease.request;
    const vacancy = payload.vacancyId;
    return {kind:'saved',label:labels[action],profile,skillId,
      vacancyId:action === 'skills_v2_override' && typeof vacancy === 'number' && Number.isSafeInteger(vacancy) && vacancy > 0 ?
        vacancy : undefined};
  } catch { return {kind:'unavailable'}; }
}
export function pendingLabel(notice:Extract<PendingNotice,{kind:'saved'}>) {
  return [notice.label,scopes[notice.profile],notice.vacancyId && 'Vacancy ' + notice.vacancyId].filter(Boolean).join(' · ');
}
