import {skillCanonical,skillUuid,validSkillRequest} from '../../../api/released-write-validation.mjs';
import type {SkillRequest} from '../../../api/released-write-validation.mjs';
import type {ApplicationRuntime} from '../../../app/runtime.ts';
import type {AssessmentTarget} from '../../../app/assessment-target.ts';
import {readSkillsCard,record,rows} from '../../vacancies/api.ts';
import {dictionaryVersion,language,validFact} from '../recovery/contract.ts';
import {kinds,object} from '../api.ts';
import {activationState} from '../matching.ts';
import {collectLineage,suggestedLevels} from './lineage.ts';
import type {Lineage} from './lineage.ts';
import type {Scope,SkillRow} from '../api.ts';

type LegacyContext = Pick<AssessmentTarget,'profile'|'skillId'|'vacancyId'|'sourceId'|'sourceRevision'>;
type Link = AssessmentTarget | LegacyContext;

function legacyContext(query:string,scope:Scope,id:string):LegacyContext|undefined {
  const params = new URLSearchParams(query);
  const vacancy = params.get('skillVacancy');
  const source = params.get('skillSource');
  const revision = params.get('skillContext');
  const keys = ['skillVacancy','skillSource','skillContext','skillProfile','assess'];
  if (!vacancy || !source || !revision) return;
  if (keys.some(key=>params.getAll(key).length>1)) throw Error('Ambiguous assessment link.');
  const profile = params.get('skillProfile') ?? 'alex-de';
  const validId = (value:string)=>/^[1-9][0-9]{0,15}$/.test(value) && Number.isSafeInteger(Number(value));
  if (scope==='ALL' || profile!==scope || params.get('assess')!==id || !skillUuid(id) ||
      !validId(vacancy) || !validId(source) || revision.length>256 || revision.trim()!==revision) {
    throw Error('Invalid vacancy context.');
  }
  return {profile:scope,skillId:id,vacancyId:Number(vacancy),sourceId:Number(source),sourceRevision:revision};
}

type Fields = Record<string,unknown>;
export type Draft = {classification:string;level:string;language:string;held:string;expiry:string;type:string;degree:string;field:string};
export type EditorRow = Pick<SkillRow,'id'|'name'|'active'> & {kind?:SkillRow['kind']};
export type Assessment = {row:EditorRow & {kind:SkillRow['kind']};lineage:Lineage;suggestions:number[];scope:Scope;revision:string;dictionary:string;original:Draft;legacy:Fields|null;
  active:boolean;remap:boolean;zero:boolean;legacyZeroBlocked:boolean;target?:Link};
export const numeric = (kind:string)=>kind === 'TECHNOLOGY' || kind === 'COMPETENCY';
const classes = ['','HARD','SOFT','UNCLASSIFIED'];
type Api = Pick<ApplicationRuntime['api'],'read'>;

function read(api:Api,scope:Scope,skillId:string,action:'assessment'|'history',offset:number,signal:AbortSignal) {
  if (!skillUuid(skillId) || !Number.isInteger(offset) || offset<0 || offset>1000) throw Error('Invalid Skills selection.');
  const query = new URLSearchParams({view:'skills',action,profile:scope,skillId,offset:String(offset),limit:'20'});
  return api.read('/vacancies?'+query,value=>{
    const body = object(value);
    if (!body || body.scope!==scope || body.action!==action || body.offset!==offset) throw Error('Unexpected Skills response.');
    return body;
  },signal);
}

export async function readHistory(api:Api,data:Assessment,offset:number,signal:AbortSignal) {
  const {items,nextOffset} = await read(api,data.scope,data.row.id,'history',offset,signal);
  if (!Array.isArray(items) || items.length>20 || (nextOffset!==null &&
      (typeof nextOffset!=='number' || !items.length || nextOffset!==offset+items.length))) throw Error('Invalid history page.');
  const entries = items.map(value=>{
    const entry = object(value);
    const payload = object(entry?.payload);
    if (!entry || !payload || typeof entry.createdAt!=='string' || !skillUuid(entry.revision) ||
        !Array.isArray(entry.remapFrom) || !entry.remapFrom.every(skillUuid)) throw Error('Invalid history entry.');
    return {payload,createdAt:entry.createdAt,revision:entry.revision,lineage:entry.remapFrom as string[]};
  });
  return {entries,nextOffset};
}

async function verifyTarget(api:Api,target:Link,data:Assessment,signal:AbortSignal) {
  const {profile,vacancyId,sourceId,sourceRevision,skillId} = target;
  if (profile!==data.scope || skillId!==data.row.id) throw Error('Assessment target changed.');
  if (!('calculationId' in target)) {
    const card = await readSkillsCard(api,profile,vacancyId,sourceId,0,signal);
    if (card.state==='CONTEXT_CHANGED' || card.sourceRevision!==sourceRevision ||
        (card.sourceId!=null && card.sourceId!==sourceId) ||
        (card.vacancyId!=null && card.vacancyId!==vacancyId)) {
      throw Error('The vacancy context changed. Reopen its current comparison.');
    }
    return;
  }
  const {calculationId} = target;
  let offset = 0;
  while (offset<=1024) {
    const page = await readSkillsCard(api,profile,vacancyId,sourceId,offset,signal,calculationId);
    if (page.state!=='CURRENT' || page.reasonContext!=='UNCHANGED' || page.identity!==calculationId ||
        page.sourceId!==sourceId || page.sourceRevision!==sourceRevision || page.formulaVersion!=='v2.0' ||
        page.dictionaryVersion!==data.dictionary || page.writeRevision!==data.revision ||
        (page.vacancyId!=null && page.vacancyId!==vacancyId)) break;
    if (rows(page.items).some(group=>!group.unresolved && record(group.assessed)[skillId]==null &&
        rows(group.alternatives).some(option=>option.id===skillId && option.kind===data.row.kind))) return;
    if (typeof page.nextOffset!=='number' || page.nextOffset<=offset) break;
    offset = page.nextOffset;
  }
  throw Error('Comparison changed. Reopen the vacancy.');
}

function initial(kind:string,value:unknown,classification:unknown):Draft {
  const current = object(value);
  const fact = object(current?.fact);
  if (classification!==null && (typeof classification!=='string' || !classes.includes(classification))) throw Error('Invalid classification.');
  if (value!==null) {
    if (!current || current.scale!=='v2.0' || !validFact(current.fact)) throw Error('Invalid current assessment.');
    const {level} = current;
    if (numeric(kind)) {
      if (current.fact!==null || (level!==null && (typeof level!=='number' || ![0,1,2,3,4].includes(level)))) {
        throw Error('Invalid current level.');
      }
    } else if (level!==null || (current.fact!==null && !matchesKind(kind,current.fact))) {
      throw Error('Invalid qualification.');
    }
  }
  return {classification:classification ?? '',level:String(current?.level ?? ''),
    language:typeof current?.fact==='string'? current.fact:'',
    held:fact?.held==null?'':String(fact.held),expiry:String(fact?.expiry ?? ''),
    type:String(fact?.type ?? ''),degree:String(fact?.level ?? ''),field:String(fact?.field ?? '')};
}

function matchesKind(kind:string,fact:unknown) {
  if (kind==='LANGUAGE') return typeof fact==='string' && language.includes(fact);
  return Object.hasOwn(object(fact) ?? {},kind==='EDUCATION'?'type':'held');
}

export async function loadAssessment(api:Api,row:EditorRow,scope:Scope,signal:AbortSignal,target?:AssessmentTarget,zero=false,query='') {
  const context = target ?? legacyContext(query,scope,row.id);
  const body = await read(api,scope,row.id,'assessment',0,signal);
  const skill = object(body.skill);
  if (!skill || skill.skillId!==row.id || !kinds.includes(skill.kind as SkillRow['kind']) || (row.kind!==undefined && skill.kind!==row.kind) || !skillUuid(body.v2Revision) ||
      !dictionaryVersion(body.dictionaryVersion) || !Array.isArray(body.remapFrom) ||
      !body.remapFrom.every(skillUuid)) throw Error('Invalid assessment identity.');
  const kind = skill.kind as SkillRow['kind'];
  const original = initial(kind,body.v2,body.classification);
  const lineage = await collectLineage(body,offset=>read(api,scope,row.id,'assessment',offset,signal));
  const suggestions = numeric(kind) && skill.active===true && row.active!==false
    ? suggestedLevels(object(body.assessment),body.v2) : [];
  const data:Assessment = {row:{...row,kind},lineage,suggestions,scope,original,target:context,revision:body.v2Revision,dictionary:String(body.dictionaryVersion),
    legacy:object(body.assessment),active:skill.active===true && row.active!==false,
    remap:body.remapFrom.length>0 || body.nextOffset!==null,zero:false,legacyZeroBlocked:zero && numeric(kind) && Boolean(body.assessment)};
  if (context) await verifyTarget(api,context,data,signal);
  if (target && (original.level!=='' || object(body.v2)?.fact!=null)) throw Error('Assessment has changed.');
  data.zero = zero && numeric(kind) && original.level==='' && !data.legacy && data.active && !data.remap;
  return data;
}

export function draftFor(data:Assessment) {
  return {...data.original,level:data.zero?'0':data.original.level};
}

function factFor(kind:string,draft:Draft) {
  const {held,expiry,type,degree,field} = draft;
  if (kind==='LANGUAGE') return draft.language || null;
  if (kind==='CERTIFICATION' && (held || expiry)) {
    if (!['','true','false'].includes(held) || expiry.startsWith('0000-')) throw Error('Check certificate and expiry.');
    return {held:held===''?null:held==='true',expiry:expiry || null};
  }
  if (kind==='EDUCATION') {
    if (!type && (degree || field.trim())) throw Error('Choose an education type first.');
    if (type) return {type,level:degree || null,field:field.trim() || null};
  }
  return null;
}

function values(kind:string,draft:Draft) {
  if (numeric(kind) && !/^[0-4]?$/.test(draft.level)) throw Error('Choose a valid level.');
  const fact = factFor(kind,draft);
  if (!validFact(fact) || (fact!==null && !matchesKind(kind,fact))) throw Error('Check the qualification, date and field (maximum 160 characters).');
  return {level:numeric(kind) && draft.level!==''?Number(draft.level):null,fact};
}

export function buildAssessment(data:Assessment,draft:Draft,requestId:string,confirmed=false):SkillRequest {
  if (!data.active || !data.lineage.complete || (data.remap && !confirmed) || !classes.includes(draft.classification)) throw Error('Assessment unavailable for this identity.');
  const {row,scope,revision,dictionary,original} = data;
  const assessment = values(row.kind,draft);
  const same = skillCanonical(values(row.kind,original))===skillCanonical(assessment);
  const classify = same && original.classification!==draft.classification;
  if (data.suggestions.length && assessment.level===null && !classify) {
    throw Error('Select a level explicitly to confirm your assessment.');
  }
  const migrated = assessment.level!==null && data.suggestions.includes(assessment.level);
  const common = {dictionaryVersion:dictionary,classification:draft.classification || null};
  const request:SkillRequest = {requestId,profile:scope,skillId:row.id,expectedRevision:revision,
    action:classify?'skills_v2_classify':'skills_v2_assess',
    payload:classify?common:{...common,...assessment,scale:'v2.0',source:migrated?'migration_confirmed':'self',from:data.lineage.ids}};
  if (!validSkillRequest(request)) throw Error('Check the assessment before saving.');
  return request;
}

export function createEditor(runtime:ApplicationRuntime,current:()=>boolean) {
  let saving = false;
  const enabled = ()=>current() && runtime.getSnapshot().config?.feedbackEnabled===true;
  async function submit(request:SkillRequest,signal:AbortSignal) {
    if (!enabled() || signal.aborted) throw Error('Editor changed. Reopen the assessment.');
    if (new TextEncoder().encode(skillCanonical(request)).length>16000) throw Error('This request exceeds the supported size.');
    let lease;
    try { lease = runtime.pending.reserveSkills(request); }
    catch { throw Error('Check saved Skills operations and session storage. No new request was sent.'); }
    await runtime.api.submit(lease);
  }
  async function activate(signal:AbortSignal) {
    if (saving || !enabled() || signal.aborted || runtime.pending.skills()) throw Error('Activation unavailable.');
    saving = true;
    try {
      const state = await activationState(runtime.api,signal);
      if (!enabled() || signal.aborted) throw Error('Activation interrupted.');
      if (state.active) return 'already-active';
      await submit({action:'skills_v2_activate',profile:'ALL',requestId:crypto.randomUUID(),
        expectedRevision:state.revision,payload:{confirm:true}},signal);
      return 'activated';
    } finally { saving = false; }
  }
  async function save(data:Assessment,draft:Draft,signal:AbortSignal,confirmed=false) {
    if (saving || !enabled() || signal.aborted) throw Error('Saving is unavailable.');
    saving = true;
    try {
      const request = buildAssessment(data,draft,crypto.randomUUID(),confirmed);
      if (data.target) await verifyTarget(runtime.api,data.target,data,signal);
      await submit(request,signal);
    } finally { saving = false; }
  }
  async function load(row:EditorRow,scope:Scope,signal:AbortSignal,target?:AssessmentTarget,zero=false,query='') {
    if (!current() || signal.aborted) throw Error('Editor changed.');
    const data = await loadAssessment(runtime.api,row,scope,signal,target,zero,query);
    if (!current() || signal.aborted) throw Error('Editor changed.');
    return data;
  }
  return {save,load,activate,enabled,api:runtime.api};
}
export type Editor = ReturnType<typeof createEditor>;
