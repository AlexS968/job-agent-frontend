import {skillUuid} from '../../../api/released-write-validation.mjs';
import type {PendingLease} from '../../../api/pending.ts';
import type {ProtectedTransport} from '../../../api/transport.ts';
import {calculationId,positiveId} from '../../vacancies/comparison/evidence.ts';
import {readSkillsCard} from '../../vacancies/api.ts';
import {comparisonLines} from '../../vacancies/presentation.ts';
import {kinds,object} from '../api.ts';
import type {Kind,Scope} from '../api.ts';
import {assessmentLabel,classificationLabels} from '../assessment.ts';

export type SkillsLease = Extract<PendingLease,{kind:'skills'}>;
export const sameLease = (a:SkillsLease|undefined, b:SkillsLease|undefined) =>
  Boolean(a && b && a.owner === b.owner && a.key === b.key && a.serialized === b.serialized);
const known = (value:unknown):value is string => typeof value === 'string' && value.trim().length > 0;
export const dictionaryVersion = (value:unknown) => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(value);
export const language = ['none','A1','A2','B1','B2','C1','C2','native'];
const importance = ['REQUIRED','PREFERRED','MENTIONED'];
const exactKeys = (value:Record<string,unknown>, keys:string[]) =>
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value,key));
const classification = (value:unknown) => typeof value === 'string' && Object.hasOwn(classificationLabels,value)
  ? classificationLabels[value as keyof typeof classificationLabels] : 'Automatic';

export function validFact(value:unknown) {
  if (value === null) return true;
  if (typeof value === 'string') return language.includes(value);
  const fact = object(value);
  if (!fact) return false;
  if (exactKeys(fact,['held','expiry'])) {
    if (fact.held !== null && typeof fact.held !== 'boolean') return false;
    if (fact.expiry === null) return true;
    if (typeof fact.expiry !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(fact.expiry)) return false;
    const date = new Date(fact.expiry + 'T00:00:00Z');
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === fact.expiry;
  }
  return exactKeys(fact,['type','level','field']) &&
    (fact.type === 'ACADEMIC' || fact.type === 'VOCATIONAL' || fact.type === 'OTHER') &&
    (fact.level === null || fact.type === 'ACADEMIC' && ['BACHELOR','MASTER','DOCTORATE'].includes(String(fact.level)) && typeof fact.level === 'string') &&
    (fact.field === null || typeof fact.field === 'string' && [...fact.field].length <= 160);
}

export function overrideContext(lease:SkillsLease) {
  const {action,payload,profile} = lease.request;
  if (action !== 'skills_v2_override' || profile === 'ALL' || !positiveId(payload.vacancyId) ||
      !positiveId(payload.sourceId) || !calculationId(payload.identity) || !known(payload.sourceRevision) ||
      payload.sourceRevision.length > 256 || !skillUuid(payload.alternative)) return undefined;
  return {profile,vacancyId:payload.vacancyId,sourceId:payload.sourceId,identity:payload.identity,
    sourceRevision:payload.sourceRevision,alternative:payload.alternative};
}

// Add the backend's replay shape checks without changing the existing lease
// validator. Ineligible payloads that still have a valid lease can be discarded.
export function permitsRetry(lease:SkillsLease) {
  if (new TextEncoder().encode(lease.serialized).length > 16000) return false;
  const {action,payload} = lease.request;
  switch (action) {
    case 'skills_v2_override':
      return Boolean(overrideContext(lease)) &&
        exactKeys(payload,['vacancyId','sourceId','identity','sourceRevision','alternative','target','importance']) &&
        (payload.target !== null || payload.importance !== null) &&
        (payload.target === null || typeof payload.target === 'number' && Number.isInteger(payload.target) && payload.target >= 1 && payload.target <= 4) &&
        (payload.importance === null || typeof payload.importance === 'string' && importance.includes(payload.importance));
    case 'skills_v2_assess':
      return exactKeys(payload,['scale','level','classification','fact','source','from','dictionaryVersion']) &&
        (payload.fact === null || payload.level === null) && validFact(payload.fact) && dictionaryVersion(payload.dictionaryVersion);
    case 'skills_v2_classify':
      return dictionaryVersion(payload.dictionaryVersion);
    default:
      return true; // Legacy inventory and activation have complete shape checks in UI-1.
  }
}

function inferredKind(payload:Record<string,unknown>):Kind {
  const fact = object(payload.fact);
  if (typeof payload.fact === 'string' || typeof payload.languageLevel === 'string') return 'LANGUAGE';
  if (fact && Object.hasOwn(fact,'held') || typeof payload.qualificationConfirmed === 'boolean') return 'CERTIFICATION';
  if (fact && Object.hasOwn(fact,'type')) return 'EDUCATION';
  return 'TECHNOLOGY';
}
export function retainedDetails(lease:SkillsLease):string[] {
  const {requestId,expectedRevision} = lease.request;
  return [...operationSummary(lease),'Request ID: '+requestId,'Original expected revision: '+expectedRevision];
}

function operationSummary(lease:SkillsLease):string[] {
  const {action,skillId,payload} = lease.request;
  if (action === 'skills_v2_activate') return ['Intent: enable Skills matching.'];
  if (action === 'skills_llm_dictionary') return ['Discovered skill: '+String(payload.nameKey),'Decision: '+String(payload.decision),'Vacancy '+String(payload.vacancyId)+' · Source '+String(payload.sourceId)];
  if (action === 'skills_v2_override') {
    const context = overrideContext(lease);
    if (!context) return ['Original vacancy context is unavailable.'];
    const target = typeof payload.target === 'number' && Number.isInteger(payload.target) && payload.target >= 1 && payload.target <= 4
      ? String(payload.target) : payload.target === null ? 'unchanged' : 'unavailable';
    const priority = typeof payload.importance === 'string' && importance.includes(payload.importance)
      ? payload.importance.toLowerCase() : payload.importance === null ? 'unchanged' : 'unavailable';
    return ['Vacancy '+context.vacancyId+' · Source '+context.sourceId,
      'Alternative '+context.alternative+' · Original calculation '+context.identity,
      'Score target: '+target+' · Importance: '+priority];
  }
  const lines = skillId ? ['Skill '+skillId] : [];
  if (action === 'skills_v2_classify' || action === 'skills_v2_assess') lines.push('Classification: '+classification(payload.classification));
  if (action !== 'skills_v2_classify') lines.push('Retained assessment: '+assessmentLabel({
    kind:inferredKind(payload),v2:action === 'skills_v2_assess' ? payload : null,legacy:payload}));
  return lines;
}

function readBack(api:Pick<ProtectedTransport,'read'>, scope:Scope, action:'assessment'|'inventory', args:Record<string,string>, signal:AbortSignal) {
  const query = new URLSearchParams({view:'skills',profile:scope,action,offset:'0',limit:'1',...args});
  return api.read('/vacancies?' + query,value => {
    const page = object(value);
    if (!page || page.scope !== scope || page.action !== action || page.offset !== 0) throw Error('Current Skills state is unavailable.');
    return page;
  },signal);
}

export async function inspectCurrent(api:Pick<ProtectedTransport,'read'>,lease:SkillsLease,signal:AbortSignal):Promise<string[]> {
  const {profile,action,skillId} = lease.request;
  if (action === 'skills_v2_override') {
    const context = overrideContext(lease);
    if (!context) throw Error('The saved vacancy context is unavailable.');
    const current = await readSkillsCard(api,context.profile,context.vacancyId,context.sourceId,0,signal,context.identity);
    if (current.state === 'CONTEXT_CHANGED' || current.sourceId != null && current.sourceId !== context.sourceId) {
      return ['The original source is no longer current. Open the vacancy to see its current comparison.'];
    }
    const updated = current.reasonContext === 'UPDATED' ? ['Comparison context changed since the saved request.'] : [];
    return [...updated,...comparisonLines(current)];
  }
  if (action === 'skills_llm_dictionary') {
    if(profile==='ALL')throw Error('The saved profile is unavailable.');
    const p=lease.request.payload;
    const query=new URLSearchParams({view:'skills',action:'llm_card',profile,vacancyId:String(p.vacancyId),sourceId:String(p.sourceId),offset:'0',limit:'1'});
    const state=await api.read('/vacancies?'+query,value=>{
      const page=object(value);if(!page||page.action!=='llm_card'||page.scope!==profile)throw Error('Current advisory status unavailable.');return page;
    },signal);
    return ['Advisory state: '+String(state.state),'Current dictionary revision: '+String(state.dictionaryRevision??'unavailable')];
  }
  if (action === 'skills_v2_activate') {
    const state = await readBack(api,profile,'inventory',{},signal);
    return [state.v2Active === true ? 'Skills matching is enabled.' :
      state.v2Active === false ? 'Skills matching is inactive.' : 'Matching status is unavailable.'];
  }
  if (!skillId) throw Error('The original skill identity is unavailable.');
  const current = await readBack(api,profile,'assessment',{skillId},signal);
  const skill = object(current.skill),kind = skill?.kind as Kind;
  if (!skill || skill.skillId !== skillId || !known(skill.name) || !kinds.includes(kind)) {
    throw Error('The original skill is unavailable.');
  }
  return [skill.name,skill.active === false ? 'This skill is inactive.' : '',
    'Classification: '+classification(current.classification ?? skill.classification),
    'Assessment: '+assessmentLabel({kind,v2:current.v2,legacy:current.assessment})].filter(Boolean);
}
