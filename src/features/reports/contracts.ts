import type {Profile} from '../../app/navigation.ts';
import {sourceDate} from '../vacancies/presentation.ts';

export const geographies = {
  ALL:'All geographies', GERMANY:'Germany', AUSTRIA:'Austria',
  REMOTE_EUROPE:'Remote Europe', REMOTE_WORLDWIDE:'Remote Worldwide', UNKNOWN:'Unknown',
};
export type Geography = keyof typeof geographies;
const channels = ['LINKEDIN','HIMALAYAS','CAREER_BOARDS'];
const areas = Object.keys(geographies).filter(key=>key!=='ALL');

type Row = Record<string,unknown>;
export class InvalidReport extends Error {}
function check(ok:unknown): asserts ok {
  if (!ok) throw new InvalidReport('Invalid report response.');
}
function record(value:unknown) {
  check(value && typeof value==='object' && !Array.isArray(value));
  return value as Row;
}
function list<T>(items:unknown, decode:(row:Row)=>T) {
  check(Array.isArray(items));
  return items.map(item=>decode(record(item)));
}
function text(value:unknown) {
  check(typeof value==='string' && value.trim());
  return value;
}
const optional = (value:unknown)=>value===null ? null : text(value);
function flag(value:unknown) {
  check(typeof value==='boolean');
  return value;
}
function count(value:unknown) {
  check(typeof value==='number' && Number.isSafeInteger(value) && value>=0);
  return value;
}
function date(value:unknown) {
  const formatted = sourceDate(text(value));
  check(formatted!=='unknown');
  return formatted;
}
function codes(value:unknown) {
  return Object.entries(record(value)).map(([key,n])=>({key:text(key),count:count(n)}));
}
function identities<T extends {id:string}>(rows:T[], expected:string[]) {
  const ids = new Set(rows.map(row=>row.id));
  check(rows.length===expected.length && expected.every(id=>ids.has(id)));
  return rows;
}
function totals(row:Row) {
  const total=count(row.total), overlap=count(row.overlap);
  check(overlap<=total);
  return {total,overlap};
}

function enrichment(value:unknown) {
  const row=record(value);
  if (!Object.keys(row).length) return null;
  const checkpoint=row.checkpoint==null ? null : record(row.checkpoint);
  return {
    pending:count(row.pending),oldest:row.oldestPendingAt==null ? null : date(row.oldestPendingAt),
    notices:list(row.notices,n=>text(n.reason)),
    held:row.heldRecords==null ? null : count(row.heldRecords),
    checkpoint:checkpoint && {credits:count(checkpoint.providerConfirmedLeft),confirmed:date(checkpoint.confirmedAt)},
  };
}
function breakdown(row:Row) {
  return {
    id:text(row.channel),label:text(row.label),vacancies:count(row.vacancies),candidates:count(row.candidates),
    de:count(row.shortlistDe),at:count(row.shortlistAt),only:count(row.channelOnly),
    current:count(row.candidateV3),legacy:count(row.candidateLegacyV2),review:count(row.candidateReview),
    excluded:count(row.notCandidate),unknown:count(row.candidateUnknown),
  };
}
export function sourceReport(value:unknown) {
  const row=record(value);
  const employers=list(row.employers,breakdown);
  check(employers.length<=50 && employers.every(e=>e.id==='CAREER_BOARDS'));
  return {...totals(row),asOf:date(row.asOf),channels:identities(list(row.channels,breakdown),channels),
    employers,truncated:flag(row.employersTruncated),enrichment:enrichment(row.enrichment)};
}
export type Source = ReturnType<typeof sourceReport>;

function policies(row:Row) {
  return {policy:text(row.policyVersion),countryPolicy:text(row.countryEvidencePolicy)};
}
export function quality(value:unknown,profile:Profile) {
  const row=record(value);
  check(row.profile===profile);
  const c=record(row.comparison);
  return {...policies(row),profile,version:optional(row.profileVersion),asOf:date(row.asOf),
    stored:count(row.stored),relevant:count(row.roleRelevant),shortlisted:count(row.shortlisted),
    overlap:count(row.crossSourceOverlap),stages:codes(row.stages),exclusions:codes(row.exclusions),
    unknowns:codes(row.unknowns),versions:codes(row.sourceVersions),
    decided:count(row.feedbackVacancies),feedback:list(row.feedback,f=>({
      decision:text(f.decision),reason:optional(f.reason),count:count(f.count),
    })),
    examples:list(row.examples,e=>({stage:text(e.stage),title:text(e.title),url:optional(e.url)})),
    comparison:{summary:text(c.summary),previous:optional(c.previousVersion),currentCount:count(c.currentEvaluated),
      previousCount:count(c.previousEvaluated),matched:count(c.matchedVacancies),paired:count(c.pairedFeedback)},
  };
}
export type Quality = ReturnType<typeof quality>;

export function sourceYield(value:unknown,profile:Profile,offset:number) {
  const data=record(value);
  const rows=list(data.rows,row=>{
    check(row.profile===profile);
    const stored=count(row.stored), evaluated=count(row.evaluated);
    check(evaluated<=stored);
    return {source:text(row.source),profile,version:optional(row.profileVersion),stored,evaluated,
      observed:count(row.observed),excluded:count(row.excluded),unmatched:count(row.roleUnmatched),
      countryUnknown:count(row.countryUnknown),shortlisted:count(row.shortlisted),asOf:date(row.asOf),
      overlap:count(row.crossSourceOverlap),exclusions:codes(row.exclusions),unknowns:codes(row.unknowns)};
  });
  const next=data.nextOffset===null ? null : count(data.nextOffset);
  const limited=data.pageLimitReached===undefined ? false : flag(data.pageLimitReached);
  check(rows.length<=20 && (next===null || (!limited && rows.length && next===offset+rows.length && next<=1000)));
  return {...policies(data),rows,next,limited};
}
export type Yield = ReturnType<typeof sourceYield>;

function month(row:Row) {
  const key=text(row.month);
  check(/^\d{4}-(0[1-9]|1[0-2])$/.test(key));
  const when=new Date(key+'-01T00:00:00Z');
  const label=new Intl.DateTimeFormat('en',{month:'long',year:'numeric',timeZone:'UTC'}).format(when);
  const sources=identities(list(row.sources,s=>{
    check(s.coverage==='UNKNOWN');
    return {id:text(s.channel),label:text(s.label),value:count(s.vacancies)};
  }),channels);
  const geography=identities(list(row.geographies,g=>({
    id:text(g.geography),label:text(g.label),value:count(g.vacancies),
  })),areas);
  const boards=list(row.boards,b=>({id:text(b.board),employer:text(b.employer),value:count(b.vacancies)}));
  check(boards.length<=50 && new Set(boards.map(b=>b.id)).size===boards.length);
  return {...totals(row),label,index:when.getUTCFullYear()*12+when.getUTCMonth(),sources,geography,boards,
    truncated:flag(row.boardsTruncated)};
}
type Measure = ReturnType<typeof month>['sources'][number];
function pairs(first:Measure[],second:Measure[]) {
  return first.map(item=>{
    const other=second.find(entry=>entry.id===item.id);
    check(other && other.label===item.label);
    return {id:item.id,label:item.label,older:item.value,newer:other.value};
  });
}
export function market(value:unknown) {
  const row=record(value);
  check(row.coverage==='UNKNOWN');
  const months=list(row.months,month);
  const [older,newer]=months;
  check(months.length===2 && newer.index===older.index+1);
  return {months,sources:pairs(older.sources,newer.sources),geography:pairs(older.geography,newer.geography)};
}
export type Market = ReturnType<typeof market>;
