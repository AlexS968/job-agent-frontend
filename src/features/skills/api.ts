import {skillUuid} from '../../api/released-write-validation.mjs';
import {runRead} from '../../api/read-lifecycle.ts';
import type {ReadState} from '../../api/read-lifecycle.ts';
import type {ProtectedTransport} from '../../api/transport.ts';
import type {AssessmentTarget} from '../../app/assessment-target.ts';

export const scopes = {'alex-de':'Germany','alex-at':'Austria',ALL:'All profiles — distinct vacancy union'};
export const modes = {inventory:'Inventory — A–Z',demand:'Repeated demand — at least two Interested vacancies'};
export type Scope = keyof typeof scopes;
export type Mode = keyof typeof modes;
export const kinds = ['TECHNOLOGY','COMPETENCY','LANGUAGE','CERTIFICATION','EDUCATION'] as const;
export type Kind = typeof kinds[number];

export const object = (value:unknown): Record<string,unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string,unknown> : null;
const safeCount = (value:unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const count = (value:unknown) => safeCount(value) ? value : null;
const string = (value:unknown) => typeof value === 'string' && value.length ? value : undefined;
const limit = 20;
const maxOffset = 1000;

export type Selection = {scope:Scope; mode:Mode};
export type Position = {offset:number; visited:number[]};
export const firstPage:Position = {offset:0,visited:[]};

export function initialSelection(query:string, target?:AssessmentTarget):Selection {
  const legacy = new URLSearchParams(query).get('skillProfile');
  const scope = target?.profile ?? (legacy !== null && Object.hasOwn(scopes,legacy) ? legacy as Scope : 'alex-de');
  return {scope,mode:'inventory'};
}

export type BrowsePosition = {selection:Selection;position:Position};
export function changeSelection(current:BrowsePosition,selection:Selection):BrowsePosition {
  if (current.selection.scope === selection.scope && current.selection.mode === selection.mode) return current;
  return {selection,position:firstPage};
}

export function createSkillsBookmark() {
  const consumed = new Set<string>();
  let last: {query:string;value:BrowsePosition} | undefined;
  return {
    consumed(query:string) { return consumed.has(query); },
    consume(query:string) { consumed.add(query); },
    restore(query:string,target?:AssessmentTarget):BrowsePosition {
      if (!target && last && (last.query === query || consumed.has(query))) return last.value;
      return {selection:initialSelection(query,target),position:firstPage};
    },
    remember(query:string,value:BrowsePosition,target?:AssessmentTarget) {
      if (target) return;
      last = {query,value};
    },
  };
}
export type SkillsBookmark = ReturnType<typeof createSkillsBookmark>;

export function changePage(position:Position, direction:'previous'|'next', next:number|null):Position {
  if (direction === 'previous') {
    const offset = position.visited.at(-1);
    return offset === undefined ? position : {offset,visited:position.visited.slice(0,-1)};
  }
  return next === null || next <= position.offset || next > maxOffset ? position :
    {offset:next,visited:[...position.visited,position.offset]};
}

export function locateSkill(page:SkillsPage,position:Position,id:string) {
  if (page.rows.some(row=>row.id===id)) return {kind:'found'} as const;
  const next = changePage(position,'next',page.nextOffset);
  if (next===position) return {kind:'missing'} as const;
  return {kind:'next',position:next} as const;
}

export type SkillRow = {
  id:string; name:string; kind:Kind; classification:'HARD'|'SOFT'|'UNCLASSIFIED'; active?:boolean; lineageAvailable?:boolean;
  frequency:number|null; frequencyComplete:boolean; legacy:unknown; v2:unknown;
};
export type SkillsPage = {
  rows:SkillRow[]; nextOffset:number|null; offsetLimitReached:boolean;
  sample:number|null; withEvidence:number|null;
  inventoryRevision?:string; dictionaryVersion?:string; v2Revision?:string; v2Active?:boolean;
};

export function decodeSkillsPage(body:unknown, selection:Selection, offset:number):SkillsPage {
  const data = object(body);
  const invalid = () => Error('Invalid Skills response. Retry this read.');
  if (!data || data.scope !== selection.scope || data.action !== selection.mode || data.offset !== offset ||
      !Array.isArray(data.items) || data.items.length > limit) throw invalid();
  const ids = new Set<string>();
  const rows = data.items.map((value:unknown):SkillRow => {
    const row = object(value);
    if (!row || !skillUuid(row.skillId) || ids.has(row.skillId) || typeof row.name !== 'string' ||
        !row.name.trim() || !kinds.includes(row.kind as Kind)) throw invalid();
    ids.add(row.skillId);
    const classification = row.classification === 'HARD' || row.classification === 'SOFT' ? row.classification : 'UNCLASSIFIED';
    return {id:row.skillId,name:row.name,kind:row.kind as Kind,classification,
      active:typeof row.active === 'boolean' ? row.active : undefined,
      lineageAvailable:typeof row.lineageAvailable === 'boolean' ? row.lineageAvailable : undefined,
      frequency:count(row.frequencyObserved),frequencyComplete:row.frequencyComplete === true,
      legacy:row.assessment,v2:row.v2};
  });
  const next = data.nextOffset;
  if (next !== null && (!safeCount(next) || rows.length === 0 || next !== offset+rows.length)) throw invalid();
  const offsetLimitReached = next !== null && next > maxOffset;
  const sample = count(data.sample), withEvidence = count(data.withEvidence);
  return {rows,nextOffset:offsetLimitReached ? null : next,offsetLimitReached,sample,
    withEvidence:sample !== null && withEvidence !== null && withEvidence > sample ? null : withEvidence,
    inventoryRevision:string(data.inventoryRevision),dictionaryVersion:string(data.dictionaryVersion),
    v2Revision:string(data.v2Revision),v2Active:typeof data.v2Active === 'boolean' ? data.v2Active : undefined};
}

type ReadApi = Pick<ProtectedTransport,'read'>;
export function readSkillsPage(api:ReadApi,selection:Selection,offset:number,signal:AbortSignal) {
  const query = new URLSearchParams({view:'skills',profile:selection.scope,action:selection.mode,offset:String(offset),limit:String(limit)});
  return api.read('/vacancies?' + query,body => decodeSkillsPage(body,selection,offset),signal);
}
function skillsReadError(error:unknown) {
  const {name,code,status} = object(error) ?? {};
  if (status === 401 || code === 'SESSION_ENDED') return 'Access expired. Sign in again.';
  if (status === 403) return 'Skills access is unavailable for this account or profile.';
  if (status === 400) return 'This Skills sample, view or page is unavailable. Try another selection.';
  if (status === 413) return 'This Skills page exceeds the response limit.';
  if (name === 'SyntaxError' || error instanceof Error && error.message === 'Invalid Skills response. Retry this read.') {
    return 'Invalid Skills response. Retry this read.';
  }
  if (name === 'AbortError') return 'The Skills read was interrupted. Retry this read.';
  return 'Skills could not be loaded. Retry this read.';
}

export function loadSkillsPage(api:ReadApi,selection:Selection,offset:number,publish:(state:ReadState<SkillsPage>) => void) {
  return runRead(signal => readSkillsPage(api,selection,offset,signal),publish,skillsReadError);
}
