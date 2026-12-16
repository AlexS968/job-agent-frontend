import {useMemo,useState} from 'react';
import type {ReactNode} from 'react';
import type {Profile} from '../../app/navigation.ts';
import {geographies} from './contracts.ts';
import type {Geography,Source} from './contracts.ts';
import {Diagnostics} from './Diagnostics.tsx';
import {summaryRead} from './reads.ts';
import type {Filters,Reader} from './reads.ts';
import {ReadStatus,ReportTable,useSection} from './shared.tsx';

const notices = new Map([
  ['CHECKPOINT_REQUIRED','Description acquisition is paused. Record a confirmed provider budget checkpoint.'],
  ['CHECKPOINT_EXPIRED','Description acquisition is paused. Refresh the expired or nearly expired checkpoint.'],
  ['UNACCOUNTED_USAGE','Description acquisition is paused. Reconcile other account use before recording a new checkpoint.'],
  ['ACCOUNTING_MISMATCH','Description acquisition is paused. Provider accounting exceeded a reservation. Review the discrepancy.'],
  ['BUDGET_EXHAUSTED','The confirmed description budget is reserved or exhausted. This does not establish account exhaustion. Review provider usage, refresh the checkpoint or explicitly approve a bounded paid allowance.'],
]);
function Enrichment({status}:{status:Source['enrichment']}) {
  if (!status) return <p>LinkedIn description status is unavailable.</p>;
  const checkpoint=status.checkpoint;
  return <section id="enrichment-status" aria-label="LinkedIn descriptions" aria-live="polite">
    <p>LinkedIn descriptions waiting: {status.pending}.
      {status.oldest && ' Oldest pending observation: '+status.oldest+'.'}</p>
    {[...new Set(status.notices)].map(reason=><p className="warning" key={reason}>
      {notices.get(reason) ?? 'Description budget needs operator review.'}</p>)}
    {checkpoint ? <p>Provider-confirmed free credits: {checkpoint.credits}, as of {checkpoint.confirmed}.
      This is not a live balance. Unreconciled local record reservations: {status.held ?? 'unknown'}.
      Gmail and other sources continue.</p> : <p>No provider budget checkpoint is available.</p>}
  </section>;
}
type Breakdown = Source['channels'][number];
function Counts({row,children}:{row:Breakdown;children:ReactNode}) {
  return <tr>
    <th scope="row">{children}</th><td>{row.vacancies}</td>
    <td>{row.candidates}<details><summary>Evidence</summary>
      <p>Current-policy evidence: {row.current}; historical compatible v2 evidence: {row.legacy}.</p>
      <p>Review: {row.review}; explicit current-policy non-candidates: {row.excluded};
        unknown or incompatible evidence: {row.unknown}.</p>
    </details></td>
    <td>{row.de}</td><td>{row.at}</td><td>{row.only}</td>
  </tr>;
}
export function SourceTable({data}:{data:Source}) {
  const [expanded,setExpanded]=useState(false);
  return <>
    <Enrichment status={data.enrichment}/>
    <ReportTable label="Source report table" caption="Stored vacancies by source. Shortlist columns show current status and may overlap."
      columns={['Source','Unique vacancies','Java/backend candidate evidence','Current DE shortlist','Current AT shortlist','Only this channel']}>
      <tbody>{data.channels.map(row=><Counts key={row.id} row={row}>
        {row.id==='CAREER_BOARDS' && data.employers.length>0 ?
          <button type="button" aria-controls="source-report-boards" aria-expanded={expanded}
            onClick={()=>setExpanded(open=>!open)}>{row.label}</button> : row.label}
      </Counts>)}</tbody>
      <tbody id="source-report-boards" hidden={!expanded}>
        {data.employers.map((row,index)=><Counts key={row.label+index} row={row}>{row.label}</Counts>)}
      </tbody>
    </ReportTable>
    {data.truncated && <p>The employer breakdown shows the first 50 employers.</p>}
    <p>Measured overlap is a lower bound when postings have yet to be linked to a shared vacancy.
      Advertised geography is separate from work eligibility. Missing or conflicting geography is shown as Unknown.</p>
  </>;
}

export function SourceReport({api,profile,filters,change}:{
  api:Reader;profile:Profile;filters:Filters;change:(filters:Filters)=>void;
}) {
  const read=useMemo(()=>summaryRead(api,filters),[api,filters]);
  const {data,busy,error}=useSection(read);
  return <>
    <Diagnostics api={api} profile={profile}/>
    <p><a href="#market-analysis">Compare completed months in Market Analysis</a></p>
    <p>Vacancies enter the period on their first stored observation in each channel. A vacancy can appear in
      multiple rows. The overall total counts confirmed shared identities once.</p>
    <div id="source-report-filters">
      <label htmlFor="report-days">Period</label>
      <select id="report-days" value={filters.days} onChange={event=>{
        const days=event.target.value;
        if (days==='7'||days==='30') change({...filters,days});
      }}><option value="30">Last 30 days</option><option value="7">Last 7 days</option></select>
      <label htmlFor="report-geography">Advertised geography</label>
      <select id="report-geography" value={filters.geography} onChange={event=>{
        const geography=event.target.value;
        if (Object.hasOwn(geographies,geography)) change({...filters,geography:geography as Geography});
      }}>{Object.entries(geographies).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select>
    </div>
    <ReadStatus busy={busy} error={error} loading="Loading source report…" retry="Retry source report" onRetry={read.load}>
      {data && <>{data.total ? <> {data.total} unique vacancies. Confirmed cross-channel overlap: {data.overlap}.</> :
        'No stored vacancies match this period and advertised geography.'} Current shortlist as of {data.asOf}.
        Candidate evidence is versioned and may describe historical observations rather than today's recommendation.
        Historical v2 non-candidate decisions are unknown under the changed policy until compatible evidence exists.</>}
    </ReadStatus>
    {data && <SourceTable data={data}/>}
  </>;
}
