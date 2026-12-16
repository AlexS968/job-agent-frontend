import {useMemo} from 'react';
import type {Profile} from '../../app/navigation.ts';
import {readable,safeLink} from '../vacancies/presentation.ts';
import type {Quality,Yield} from './contracts.ts';
import {qualityRead,yieldRead} from './reads.ts';
import type {Reader} from './reads.ts';
import {ReadStatus,useSection} from './shared.tsx';

const country = {'alex-de':'Germany','alex-at':'Austria'};
function codes(entries:Quality['stages']) {
  return entries.map(item=>readable(item.key)+': '+item.count).join('; ') || 'none recorded';
}
export function Explanation({data}:{data:Quality}) {
  const c=data.comparison;
  const decisions=data.feedback.map(row=>readable(row.decision)+(row.reason?' / '+readable(row.reason):'')+': '+row.count);
  return <details>
    <summary>See counts, evidence and examples</summary>
    <p>Where the {data.stored} stored vacancies stand: {codes(data.stages)}.
      These stages are mutually exclusive. A missing evaluation is not an owner rejection.</p>
    <p>Overlapping evidence (do not add these counts): exclusions — {codes(data.exclusions)};
      unknown conditions — {codes(data.unknowns)}.</p>
    <p>{data.decided} of {data.stored} distinct stored vacancies have an owner decision for {country[data.profile]}.
      Latest decision per vacancy: {decisions.join('; ') || 'none'}.
      Owner judgments are separate from agent evaluations. Applications are not tracked.
      {data.decided<10 && ' This small feedback sample supports no trend conclusion.'}</p>
    <p>All stored observations from currently active verified sources as of {data.asOf};
      current profile {data.version ?? 'not registered'}, {data.policy}, {data.countryPolicy}.
      {' '}{data.overlap} vacancies are linked to multiple active sources. Germany and Austria counts can refer
      to the same vacancy. This sample is not the whole job market.</p>
    <p>Version check: {c.summary} Latest {data.version ?? 'none'}: {c.currentCount} evaluated;
      prior {c.previous ?? 'none'}: {c.previousCount} evaluated; {c.matched} matched vacancies,
      {' '}{c.paired} with decisions on both versions. Source processing versions in the bounded sample: {codes(data.versions)}.</p>
    {data.examples.length>0 && <><h3>Examples from stored evaluations</h3>
      <ul>{data.examples.map((item,index)=>{
        const href=safeLink(item.url);
        return <li key={item.stage+index}>{readable(item.stage)}: {href ?
          <a href={href} target="_blank" rel="noopener noreferrer">{item.title}</a> : item.title}</li>;
      })}</ul></>}
  </details>;
}
type Props = {api:Reader;profile:Profile};
function QualitySection({api,profile}:Props) {
  const read=useMemo(()=>qualityRead(api,profile),[api,profile]);
  const {data,busy,error}=useSection(read);
  return <section id="quality-section" aria-labelledby="quality-heading">
    <h2 id="quality-heading">Verified board sample: why few recommendations?</h2>
    <ReadStatus busy={busy} error={error} loading={'Loading '+country[profile]+' explanation…'}
      retry="Retry explanation" onRetry={read.load}>
      {data && (data.stored===0 ? 'No vacancies are stored from active verified sources in this sample for '+country[profile]+'.' :
        <>Of {data.stored} distinct stored vacancies, {data.relevant} have a relevant role and {data.shortlisted} have
          a confirmed {country[profile]} location and reach the useful shortlist.</>)}
    </ReadStatus>
    {data && <Explanation data={data}/>}
  </section>;
}
export function YieldRows({data}:{data:Yield}) {
  return <>{data.rows.map(row=><article key={row.source}>
    <h3>{row.source} · {country[row.profile]} ({row.version ?? 'not registered'})</h3>
    <p>Observed listings: {row.observed}; distinct stored vacancies: {row.stored};
      current evaluations: {row.evaluated}; useful shortlist: {row.shortlisted}.</p>
    <p>Excluded: {row.excluded}; unmatched roles: {row.unmatched}; country evidence unknown: {row.countryUnknown};
      without a current evaluation: {row.stored-row.evaluated}.</p>
    <p>Exclusion reasons: {codes(row.exclusions)}</p><p>Unknown conditions: {codes(row.unknowns)}</p>
  </article>)}
  {data.limited && <p className="warning">Source pagination limit reached. Additional sources are not shown.</p>}</>;
}
function YieldSection({api,profile}:Props) {
  const read=useMemo(()=>yieldRead(api,profile),[api,profile]);
  const {data,busy,error}=useSection(read);
  const first=data?.rows[0];
  return <section id="yield-section" aria-labelledby="yield-heading">
    <h2 id="yield-heading">Source and profile diagnostic</h2>
    <p>Selected country only. All stored observations from currently active sources. Source counts can overlap.
      Unknown conditions are separate from exclusions.</p>
    <ReadStatus busy={busy} error={error} loading="Loading source counts…" retry="Retry source counts" onRetry={read.load}>
      {data && (first ? <>All stored observations as of {first.asOf}. Policy {data.policy};
        country evidence {data.countryPolicy}. Cross-source overlap: {first.overlap} vacancies.</> :
        'No active sources or registered country profiles in this view. Zero here does not describe all vacancies on a platform or in a country.')}
    </ReadStatus>
    {data && <YieldRows data={data}/>}
    {data?.next!=null && !error && <button type="button" disabled={busy} onClick={read.load}>More sources</button>}
  </section>;
}
export function Diagnostics(props:Props) {
  return <><QualitySection {...props}/><YieldSection {...props}/></>;
}
