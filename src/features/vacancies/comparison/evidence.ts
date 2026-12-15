import {skillCanonical} from '../../../api/released-write-validation.mjs';
import {record, rows, text} from '../api.ts';
import type {RecordValue, Vacancy} from '../api.ts';
import type {Profile} from '../../../app/navigation.ts';

export const positiveId = (id: unknown): id is number => typeof id === 'number' && Number.isSafeInteger(id) && id > 0;
export const calculationId = (id: unknown): id is string =>
  typeof id === 'string' && /^[1-9][0-9]{0,15}$/.test(id) && BigInt(id) <= BigInt(Number.MAX_SAFE_INTEGER);
const bounded = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 256;
export type Snapshot = {
  profile: Profile; vacancyId: number; sourceId: number; sourceRevision?: string;
  identity: string; inventoryRevision: string; dictionaryVersion: string; formulaVersion?: string;
};

function optionalText(value: unknown): string | undefined { return bounded(value) ? value : undefined; }

export function snapshotOf(item: Vacancy, profile: Profile, reason: RecordValue): Snapshot | null {
  const {identity, sourceId, sourceRevision, inventoryRevision, dictionaryVersion, formulaVersion} = reason;
  if (reason.state !== 'CURRENT' || !positiveId(sourceId) || !bounded(identity) ||
      !bounded(inventoryRevision) || !bounded(dictionaryVersion)) return null;
  if (reason.scope !== undefined && reason.scope !== profile) return null;
  if (formulaVersion === 'v2.0' && (!calculationId(identity) || !bounded(sourceRevision))) return null;
  return {profile, vacancyId:item.vacancyId, sourceId, sourceRevision:optionalText(sourceRevision), identity,
    inventoryRevision, dictionaryVersion, formulaVersion:optionalText(formulaVersion)};
}

export function sameSnapshot(a: Snapshot | null, b: Snapshot | null) {
  return a !== null && b !== null && a.vacancyId === b.vacancyId && a.profile === b.profile &&
    a.sourceId === b.sourceId && a.sourceRevision === b.sourceRevision && a.identity === b.identity &&
    a.inventoryRevision === b.inventoryRevision && a.dictionaryVersion === b.dictionaryVersion && a.formulaVersion === b.formulaVersion;
}

export type EvidencePosition = {pageOffset:number; row:number; groupKey:string};
export type EvidenceEntry = EvidencePosition & {offset:number; group:RecordValue};
export function evidencePosition(pageOffset:number,row:number,group:RecordValue):EvidencePosition {
  return {pageOffset,row,groupKey:skillCanonical([group.id ?? null,text(group.importance),rows(group.alternatives)])};
}
export function correctionKey(snapshot:Snapshot,position:EvidencePosition,alternative:string) {
  return JSON.stringify([snapshot.profile,snapshot.vacancyId,snapshot.sourceId,snapshot.sourceRevision,snapshot.identity,
    snapshot.inventoryRevision,snapshot.dictionaryVersion,snapshot.formulaVersion,position.pageOffset,position.row,alternative]);
}
export type Evidence = {snapshot:Snapshot; entries:EvidenceEntry[]; next:number|null};
export type PageOutcome = {kind:'ready'; evidence:Evidence} | {kind:'invalidated'} | {kind:'unavailable'};

export function acceptPage(item: Vacancy, profile: Profile, page: RecordValue | null, offset: number, previous?: Evidence): PageOutcome {
  const snapshot = page && snapshotOf(item, profile, page);
  if (offset > 0 && (!previous || previous.next !== offset || page?.reasonContext === 'UPDATED' ||
      !sameSnapshot(previous.snapshot, snapshot))) return {kind:'invalidated'};
  if (!snapshot || !page) return {kind:'unavailable'};
  const items = rows(page.items);
  const next = page.nextOffset ?? null;
  if ((page.offset !== undefined && page.offset !== offset) || !Array.isArray(page.items) ||
      items.length > 20 || items.some(group => !Object.keys(group).length) ||
      (next !== null && (!positiveId(next) || !items.length || next !== offset + items.length || next > 1024))) {
    return {kind:'invalidated'};
  }
  return {kind:'ready', evidence:{snapshot, next, entries:[
    ...(offset > 0 ? previous?.entries ?? [] : []), ...items.map((group,i) => ({offset:offset+i,group,...evidencePosition(offset,i,group)})),
  ]}};
}

export function comparisonContext(item:Vacancy) {
  const exclusion = record(item.skillsExclusion), comparison = record(item.comparison);
  const id = exclusion.calculationId ?? comparison.identity;
  return {
    sourceId:exclusion.sourceId ?? comparison.sourceId,
    sourceRevision:exclusion.sourceRevision ?? comparison.sourceRevision,
    identity:id,
    expected:calculationId(id) && (exclusion.calculationId != null || comparison.formulaVersion === 'v2.0') ? id : undefined,
  };
}
