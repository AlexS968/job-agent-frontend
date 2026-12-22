import {readSkillsPage} from '../../skills/api.ts';
import type {PendingLease} from '../../../api/pending.ts';
import {skillUuid, validSkillRequest} from '../../../api/released-write-validation.mjs';
import type {SkillRequest} from '../../../api/released-write-validation.mjs';
import type {ApplicationRuntime} from '../../../app/runtime.ts';
import type {AssessmentTarget} from '../../../app/assessment-target.ts';
import {readSkillsCard, record, rows, text} from '../api.ts';
import type {RecordValue, Vacancy} from '../api.ts';
import {calculationId, comparisonContext, evidencePosition, positiveId, sameSnapshot, snapshotOf} from './evidence.ts';
import type {EvidencePosition,Snapshot} from './evidence.ts';

export type Correction = {target:number|null; importance:string|null};

export function allowsRequired(group:RecordValue) {
  const alternatives = rows(group.alternatives);
  return alternatives.length > 0 && alternatives.every(alternative => alternative.mandatoryAllowed === true);
}
function checkDraft(snapshot:Snapshot, alternative:string, changes:Correction) {
  const {target,importance} = changes;
  if (snapshot.formulaVersion !== 'v2.0' || !calculationId(snapshot.identity) ||
      !positiveId(snapshot.vacancyId) || !positiveId(snapshot.sourceId) ||
      !snapshot.sourceRevision || snapshot.sourceRevision.length > 256 ||
      !skillUuid(alternative) ||
      (target === null && importance === null) ||
      (target !== null && (!Number.isInteger(target) || target < 1 || target > 4)) ||
      (importance !== null && !['REQUIRED','PREFERRED','MENTIONED'].includes(importance))) {
    throw Error('Choose a valid changed target or importance for the current requirement.');
  }
}
export function buildOverride(snapshot:Snapshot, alternative:string, changes:Correction, writeRevision:unknown, requestId:string):SkillRequest {
  checkDraft(snapshot,alternative,changes);
  if (!skillUuid(writeRevision)) throw Error('A current Skills write revision is unavailable.');
  const {target,importance} = changes;
  const request = {action:'skills_v2_override',profile:snapshot.profile,requestId,expectedRevision:writeRevision,
    payload:{vacancyId:snapshot.vacancyId,sourceId:snapshot.sourceId,identity:snapshot.identity,sourceRevision:snapshot.sourceRevision,
      alternative,target,importance}} as const;
  if (!validSkillRequest(request)) throw Error('Correction identity is invalid.');
  return request;
}
export function assessmentTarget(snapshot:Snapshot, group:RecordValue, option:RecordValue, zero:boolean):Omit<AssessmentTarget,'returnTo'> | null {
  if (snapshot.formulaVersion !== 'v2.0' || !snapshot.sourceRevision || !calculationId(snapshot.identity) ||
      !skillUuid(option.id) || record(group.assessed)[option.id] != null ||
      (zero && !['TECHNOLOGY','COMPETENCY'].includes(text(option.kind)))) return null;
  return {skillId:option.id,profile:snapshot.profile,vacancyId:snapshot.vacancyId,sourceId:snapshot.sourceId,
    sourceRevision:snapshot.sourceRevision,calculationId:snapshot.identity,...(zero ? {draft:'zero' as const} : {})};
}

type Mark = {snapshot:Pick<Snapshot,'identity'|'profile'>; writeRevision:string;
  status:'submitting'|'saved'|'unconfirmed'|'changed'|'resolved'|'retired'; stamp?:number; leaseBytes?:string; refreshed?:Set<Snapshot['profile']>; allowSame?:boolean};
const key = (vacancy:number,source:number) => vacancy + ':' + source;
const pendingMessage = 'A saved Skills operation already exists. It remains in the shared Skills slot for recovery.';
const nonCurrentStates = new Set(['PENDING','STALE','NO_EVIDENCE','NO_SOURCE_TEXT','OVERSIZE','FAILED','UNAVAILABLE']);
export function canAcceptRefresh(mark:Mark, candidate: Pick<Snapshot,'profile'|'identity'> | null, reason:RecordValue | null) {
  if (mark.status === 'submitting') return false;
  if (!candidate) return nonCurrentStates.has(text(reason?.state));
  if (mark.status === 'changed' || mark.status === 'resolved' || mark.allowSame) return true;
  if (mark.status === 'unconfirmed') return false;
  return candidate.profile !== mark.snapshot.profile || candidate.identity !== mark.snapshot.identity;
}

// A fresh list summary has no sourceRevision or writeRevision. Its calculation
// identity and state are authoritative after the server's scoped V58 check.
function projectedCandidate(item:Vacancy, profile:Snapshot['profile'], reason:RecordValue) {
  const identity = comparisonContext(item).identity;
  return reason.state === 'CURRENT' && calculationId(identity) ? {profile,identity} : null;
}

export function createOverrides(runtime:ApplicationRuntime, uuid = () => crypto.randomUUID()) {
  const born = runtime.session.getSnapshot();
  const marks = new Map<string,Mark>(), listeners = new Set<() => void>();
  const proofs = new WeakMap<Vacancy,{profile:Snapshot['profile'];stamp?:number}>();
  let version = 0, busy = false;
  function publish() {version++; listeners.forEach(fn => fn());}
  function install(marker:string, mark:Mark) {
    const next = {...mark,stamp:version+1};
    marks.set(marker,next);publish();
    return next;
  }
  function mark(vacancy:number,source:unknown) {
    return positiveId(source) ? marks.get(key(vacancy,source)) : undefined;
  }
  function reconcilePending() {
    const current = runtime.session.getSnapshot();
    if (current.state !== 'active' || current.owner !== born.owner || current.generation !== born.generation) return;
    try {
      const lease = runtime.pending.skills();
      for (const [marker,old] of marks) {
        if (old.status === 'unconfirmed' && old.leaseBytes !== lease?.serialized) install(marker,{...old,status:'resolved'});
      }
      if (lease?.kind !== 'skills' || lease.request.action !== 'skills_v2_override' || lease.request.profile === 'ALL') return;
      const bound = lease.request.payload;
      if (!positiveId(bound.vacancyId) || !positiveId(bound.sourceId) || !calculationId(bound.identity)) return;
      const marker = key(bound.vacancyId,bound.sourceId), old = marks.get(marker);
      if (old?.leaseBytes === lease.serialized) return;
      install(marker,{snapshot:{profile:lease.request.profile,identity:bound.identity},
        writeRevision:lease.request.expectedRevision,status:'unconfirmed',leaseBytes:lease.serialized});
    } catch { /* Corrupt or unavailable storage cannot authorize evidence. */ }
  }
  reconcilePending();
  function observe(item:Vacancy,profile:Snapshot['profile'],ticket:number) {
    const fence = mark(item.vacancyId,comparisonContext(item).sourceId);
    if (!fence) return true;
    if (ticket < (fence.stamp ?? 0)) return false;
    const comparison = record(item.comparison);
    if (!canAcceptRefresh(fence,projectedCandidate(item,profile,comparison),comparison)) return false;
    proofs.set(item,{profile,stamp:fence.stamp});
    if (fence.status === 'saved' || fence.status === 'resolved' || fence.status === 'changed') {
      const refreshed = fence.refreshed ?? new Set<Snapshot['profile']>();
      refreshed.add(profile);
      if (refreshed.size === 2 || fence.status === 'changed') {
        // Keep only the source fence. Earlier responses still carry
        // their original read ticket and cannot benefit from retirement.
        marks.set(key(item.vacancyId,Number(comparisonContext(item).sourceId)),
          {snapshot:fence.snapshot,writeRevision:'',stamp:fence.stamp,status:'retired',allowSame:fence.status === 'changed' || fence.status === 'resolved'});
      } else fence.refreshed = refreshed;
    }
    return true;
  }
  function covers(item:Vacancy,profile:Snapshot['profile']) {
    const fence = mark(item.vacancyId,comparisonContext(item).sourceId);
    const proof = proofs.get(item);
    return !fence || proof !== undefined && proof.stamp === fence.stamp && proof.profile === profile;
  }
  function authority(profile:Snapshot['profile'], generation?:number) {
    const session = runtime.session.getSnapshot(), nav = runtime.navigation.getSnapshot();
    return session.state === 'active' && Boolean(session.owner) && session.owner === born.owner && session.generation === born.generation &&
      nav.route === 'vacancies' && nav.profile === profile && (generation === undefined || nav.generation === generation);
  }
  const enabled = (profile:Snapshot['profile']) => authority(profile) && runtime.getSnapshot().config?.feedbackEnabled === true;
  function emptySlot() {
    try {
      if (!runtime.pending.skills()) return;
    } catch {throw Error('Saved Skills storage is unavailable or needs review. No correction was sent.');}
    throw Error(pendingMessage);
  }
  async function submit(item:Vacancy, snapshot:Snapshot, position:EvidencePosition, option:RecordValue, draft:Correction, signal:AbortSignal, cardOpen:() => boolean = () => true) {
    if (busy) throw Error('Another correction is already being checked or saved.');
    if (!cardOpen() || !enabled(snapshot.profile)) throw Error('Requirement correction is unavailable.');
    const {pageOffset,row,groupKey} = position;
    if (item.vacancyId !== snapshot.vacancyId || !skillUuid(option.id) ||
        !Number.isInteger(pageOffset) || pageOffset < 0 || pageOffset > 1024 ||
        !Number.isInteger(row) || row < 0 || row >= 20 || typeof groupKey !== 'string' ||
        (draft.target === null && draft.importance === null)) throw Error('Choose a valid requirement correction.');
    const generation = runtime.navigation.getSnapshot().generation, marker = key(item.vacancyId,snapshot.sourceId);
    // Validate the draft before touching the shared slot or making a read.
    checkDraft(snapshot,option.id,draft);
    if (marks.get(marker)?.status === 'submitting') throw Error('Reopen current comparison before correcting it.');
    busy = true;
    try {
      signal.throwIfAborted();
      emptySlot();
      const page = await readSkillsCard(runtime.api,snapshot.profile,item.vacancyId,snapshot.sourceId,pageOffset,signal,snapshot.identity);
      signal.throwIfAborted();
      if (!cardOpen() || !authority(snapshot.profile,generation) || !enabled(snapshot.profile)) throw Error('The active card or authority changed.');
      emptySlot();
      const confirmedSnapshot = snapshotOf(item,snapshot.profile,page);
      const group = rows(page.items)[row];
      const alternativeMatches = group && !group.unresolved &&
        evidencePosition(pageOffset,row,group).groupKey === groupKey &&
        rows(group.alternatives).some(a => a.id === option.id && a.kind === option.kind);
      if (page.reasonContext !== 'UNCHANGED' || !sameSnapshot(snapshot,confirmedSnapshot) ||
          !alternativeMatches) {
        const active = marks.get(marker);
        if (active && active.status !== 'changed' && !active.allowSame) {
          // A failed check is not evidence that an earlier mutation became safe.
          install(marker,{...active,refreshed:undefined});
        } else install(marker,{snapshot,writeRevision:'',status:'changed'});
        throw Error('The requirement context changed. Refresh comparison before correcting it.');
      }
      if (draft.importance === 'REQUIRED' && !allowsRequired(group)) {
        throw Error('This requirement has alternatives without evidence for mandatory importance.');
      }
      const request = buildOverride(snapshot,option.id,draft,page.writeRevision,uuid());
      let lease;
      try {lease = runtime.pending.reserveSkills(request);}
      catch {throw Error('Correction may not have been retained. Check saved Skills requests before retrying. No request was sent.');}
      const submitted = install(marker,{snapshot,writeRevision:request.expectedRevision,status:'submitting',leaseBytes:lease.serialized});
      let status:Mark['status'] = 'unconfirmed';
      try {
        await runtime.api.submit(lease);
        status = 'saved';
      } finally {
        if (marks.get(marker) === submitted) install(marker,{...submitted,status});
      }
    } finally {busy = false;}
  }
  function trackRetainedRetry(lease:PendingLease) {
    if (lease.kind !== 'skills' || lease.request.action !== 'skills_v2_override') return () => {};
    const {vacancyId,sourceId} = lease.request.payload;
    if (!positiveId(vacancyId) || !positiveId(sourceId)) return () => {};
    reconcilePending();
    const marker = key(vacancyId,sourceId), before = marks.get(marker);
    if (!before || before.leaseBytes !== lease.serialized || before.status === 'submitting') return () => {};
    const submitting = install(marker,{...before,status:'submitting',refreshed:undefined});
    return (outcome:'saved'|'unconfirmed') => {
      if (marks.get(marker) === submitting) install(marker,{...submitting,status:outcome});
      reconcilePending();
    };
  }
  return {
    enabled, submit, trackRetainedRetry,
    mark,covers,observe,reconcilePending,
    beginRead() {reconcilePending();return version;},
    openAssessment(target:Omit<AssessmentTarget,'returnTo'>) {
      if (authority(target.profile)) runtime.assessment.open(target);
    },
    async readAdvisory(profile:Snapshot['profile'],vacancyId:number,sourceId:number,offset:number,signal:AbortSignal) {
      if(!authority(profile))throw Error('Advisory context unavailable.');
      const query=new URLSearchParams({view:'skills',action:'llm_card',profile,vacancyId:String(vacancyId),sourceId:String(sourceId),offset:String(offset),limit:'20'});
      return runtime.api.read('/vacancies?'+query,value=>{
        const page=record(value);
        if(page.action!=='llm_card'||page.scope!==profile||page.offset!==offset||!Array.isArray(page.items)||
            (page.sourceId!=null&&page.sourceId!==sourceId)||
            (page.nextOffset!=null&&(typeof page.nextOffset!=='number'||page.nextOffset<=offset||page.nextOffset!==offset+page.items.length)))throw Error('Advisory response invalid.');
        if(page.state==='CURRENT'&&(!skillUuid(page.dictionaryRevision)||!calculationId(page.extractionId)))throw Error('Advisory evidence identity unavailable.');
        return page;
      },signal);
    },
    async advisoryChoices(profile:Snapshot['profile'],kind:string,signal:AbortSignal) {
      if(!authority(profile))throw Error('Skills inventory unavailable.');
      const result:{id:string;name:string}[]=[];
      let offset:number|null=0;
      while(offset!==null) {
        const page=await readSkillsPage(runtime.api,{scope:profile,mode:'inventory'},offset,signal);
        result.push(...page.rows.filter(row=>row.active!==false&&row.kind===kind).map(row=>({id:row.id,name:row.name})));
        offset=page.nextOffset;
      }
      return result;
    },
    async saveAdvisory(request:SkillRequest) {
      if(request.action!=='skills_llm_dictionary'||request.profile==='ALL'||!enabled(request.profile)||!validSkillRequest(request))throw Error('Dictionary decision unavailable.');
      const lease=runtime.pending.reserveSkills(request);
      try {
        const receipt=await runtime.api.submit(lease);
        reconcilePending();return record(receipt);
      } catch(error) {
        const detail=record(error);
        // Only a definitive server conflict resolves this exact retained request. Lost or malformed receipts stay replayable.
        if(detail.status===409&&record(detail.body).code==='SKILLS_CONFLICT') {
          runtime.pending.assertCurrent(lease);
          runtime.pending.discardLocal(lease);
          reconcilePending();
          throw Object.assign(Error('Dictionary changed. Reloaded current suggestions.'),{dictionaryConflict:true});
        }
        throw error;
      }
    },
    openAdvisorySkills(profile:Snapshot['profile'],skillId?:string) {
      if(!authority(profile))return;
      if(skillUuid(skillId))runtime.navigation.openSkill(profile,skillId);
      else runtime.navigation.navigate('skills');
    },
    getSnapshot:() => version,
    subscribe(fn:() => void) {listeners.add(fn);return () => {listeners.delete(fn);};},
  };
}
export type Overrides = ReturnType<typeof createOverrides>;
