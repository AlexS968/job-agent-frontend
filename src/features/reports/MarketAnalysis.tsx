import {useMemo} from 'react';
import type {Market} from './contracts.ts';
import {marketRead} from './reads.ts';
import type {Reader} from './reads.ts';
import {ReadStatus,ReportTable,useSection} from './shared.tsx';

const observed=(value:number)=>value===0 ? 'No stored observations' : value;
export function MarketTable({data}:{data:Market}) {
  return <>
    <p>Coverage is unknown. These counts describe the stored sample. Trend conclusions are withheld because
      comparable source collection could not be established.</p>
    <ReportTable label="Market analysis table" caption="Distinct observed vacancy IDs by month"
      columns={['Measure',...data.months.map(m=>m.label)]}>
      <tbody>
        <tr><th scope="row">Distinct vacancies observed</th>{data.months.map(m=><td key={m.index}>{m.total}</td>)}</tr>
        <tr><th scope="row">Confirmed cross-channel overlap</th>{data.months.map(m=><td key={m.index}>{m.overlap}</td>)}</tr>
        {data.sources.map(s=><tr key={s.id}><th scope="row">{s.label}</th>
          <td>{observed(s.older)}</td><td>{observed(s.newer)}</td></tr>)}
        {data.geography.map(g=><tr key={g.id}><th scope="row">Advertised: {g.label}</th>
          <td>{g.older}</td><td>{g.newer}</td></tr>)}
      </tbody>
    </ReportTable>
    <details><summary>Observed vacancies by verified career board</summary>
      {data.months.map(m=><section key={m.index}>
        <h2>{m.label}</h2>
        {m.boards.length ? <ul>{m.boards.map(b=><li key={b.id}>{b.employer} ({b.id}): {b.value}</li>)}</ul> :
          <p>No stored observations from verified boards. Coverage unknown.</p>}
        {m.truncated && <p>Showing up to 50 boards by observed vacancy count.</p>}
      </section>)}
    </details>
    <p>Confirmed overlap counts stored IDs linked to more than one channel in the same month. Incomplete links make
      overlap a lower bound. A vacancy can appear in both months if a second channel first stored it later.</p>
    <p>Advertised geography does not establish permission to work there. Skill trends are unavailable because
      skill evidence was not collected comparably across these months.</p>
  </>;
}

export function MarketAnalysis({api}:{api:Reader}) {
  const read=useMemo(()=>marketRead(api),[api]);
  const {data,busy,error}=useSection(read);
  return <>
    <p>First-stored vacancy observations in the two most recent completed Europe/Berlin calendar months.</p>
    <ReadStatus busy={busy} error={error} loading="Loading market analysis…" onRetry={read.load} retry="Retry market analysis">
      {data && (data.months.some(m=>m.total>0) ? 'Stored observations for two completed months.' :
        'There are no stored observations for these months.')}
    </ReadStatus>
    {data && <MarketTable data={data}/>}
  </>;
}
