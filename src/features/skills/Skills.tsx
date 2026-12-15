import {RecoveryPanel} from './recovery/RecoveryPanel.tsx';
import type {SkillsRecovery} from './recovery/coordinator.ts';
import {useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import {skillUuid} from '../../api/released-write-validation.mjs';
import type {PendingWrites} from '../../api/pending.ts';
import type {ProtectedTransport} from '../../api/transport.ts';
import type {ReadState} from '../../api/read-lifecycle.ts';
import type {AssessmentTarget} from '../../app/assessment-target.ts';
import {changePage, changeSelection, firstPage, initialSelection, loadSkillsPage, modes, scopes} from './api.ts';
import type {BrowsePosition,Mode,Position,Scope,Selection,SkillsBookmark,SkillsPage} from './api.ts';
import {assessmentLabel,classificationLabels,frequencyLabel} from './assessment.ts';
import {pendingLabel,pendingNotice} from './pending.ts';
import type {PendingNotice} from './pending.ts';

function PendingMessage({notice}: {notice:PendingNotice}) {
  if (!notice) return null;
  return <section id="skills-pending" aria-label="Saved Skills operation">
    <h2>Unconfirmed skill save</h2>
    <p role="status">{notice.kind === 'unavailable' ?
      'A local Skills save record needs attention. You can continue browsing.' :
      pendingLabel(notice) + ' · Save unconfirmed. Recovery will be available in a later update.'}</p>
  </section>;
}
function MatchingStatus({page}: {page:SkillsPage}) {
  if (page.v2Active === undefined) return null;
  return <p>{page.v2Active ?
    'Skills matching is enabled. Comparisons may be pending until recalculated after an assessment change.' :
    'Skills matching is inactive. Previous assessments retain their original scale.'}</p>;
}
function resultMessage(state:ReadState<SkillsPage>, mode:Mode, offset:number) {
  if (state.error) return state.error;
  const page = state.data;
  if (!page) return 'Loading skills…';
  const lines = [page.sample === null ? 'Unknown number of Interested vacancies.' : page.sample + ' distinct Interested vacancies.'];
  if (mode === 'demand') {
    lines.push(page.withEvidence === null ? 'Processed evidence count unavailable.' : page.withEvidence + ' have processed evidence envelopes.');
  }
  if (page.rows.length) lines.push('Showing skills ' + (offset+1) + '–' + (offset+page.rows.length) + '.');
  else lines.push(mode === 'demand' ? 'No repeated requirement demand in this Interested sample. Open Inventory to view canonical skills.' :
    'No inventory skills are available.');
  if (page.offsetLimitReached) lines.push('Skills pagination limit reached.');
  return lines.join(' ');
}

export function SkillsResults({state,mode,position,notice,reload,move}: {
  state:ReadState<SkillsPage>; mode:Mode; position:Position; notice:PendingNotice;
  reload:()=>void; move:(position:Position)=>void;
}) {
  const page = state.data;
  const loading = !page && !state.error;
  const status = useRef<HTMLParagraphElement>(null);
  function turnPage(next:Position) {
    if (next === position) return;
    status.current?.focus();
    move(next);
  }
  return <>
    <p id="skills-read-status" ref={status} role="status" aria-live="polite" aria-atomic="true" tabIndex={-1}>
      {resultMessage(state,mode,position.offset)}
    </p>
    <div id="skills-results" aria-busy={loading}>
    {page && <>
      <MatchingStatus page={page}/>
      {page.rows.length > 0 ? <div className="skills-table-wrap">
        <table className="skills-table">
          <caption>{mode === 'inventory' ? 'Skills and tasks — alphabetical order' : 'Repeated requirement demand'}</caption>
          <thead><tr>{['Skill / Task','H/S','Frequency','My assessment'].map(column =>
            <th key={column} scope="col">{column}</th>)}</tr></thead>
          <tbody>{page.rows.map(row => <tr key={row.id}>
            <th scope="row">{row.name}</th>
            <td>{classificationLabels[row.classification]}</td>
            <td>{frequencyLabel(row)}</td>
            <td>{assessmentLabel(row)}{notice?.kind === 'saved' && notice.skillId === row.id && ' · Save unconfirmed'}</td>
          </tr>)}</tbody>
        </table>
      </div> : null}
    </>}
    </div>
    <nav className="pagination" aria-label="Skills pages">
      {position.visited.length > 0 && <button type="button" disabled={loading}
        onClick={() => turnPage(changePage(position,'previous',null))}>Previous</button>}
      {page?.nextOffset != null && <button type="button" onClick={() => turnPage(changePage(position,'next',page.nextOffset))}>Next</button>}
      <button type="button" onClick={reload}>{state.error ? 'Retry this read' : 'Reload skills'}</button>
    </nav>
  </>;
}

function AssessmentLink({target,query,returnToVacancies}: {
  target?:AssessmentTarget;query:string;returnToVacancies:()=>void;
}) {
  const linkedSkill = new URLSearchParams(query).get('assess');
  if (!target && !skillUuid(linkedSkill)) return null;
  return <section aria-label="Assessment link">
    <p>{target?.draft === 'zero' ? 'Zero was selected as a draft.' : 'A skill assessment link is available.'}
      {' '}Assessment editing will be available in a later update. No assessment was saved.</p>
    <button type="button" onClick={returnToVacancies}>Return to Vacancies</button>
  </section>;
}
type BrowseState = BrowsePosition & {request:number};
const emptySubscribe = () => () => {};
const zero = () => 0;

export function Skills({query,target,api,pending,returnToVacancies,bookmark,recovery}: {
  query:string;target?:AssessmentTarget;api:Pick<ProtectedTransport,'read'>;pending:Pick<PendingWrites,'skills'>;
  returnToVacancies:()=>void;bookmark?:SkillsBookmark;recovery?:SkillsRecovery;
}) {
  const [browse,setBrowse] = useState<BrowseState>(() => ({
    ...(bookmark?.restore(query,target) ?? {selection:initialSelection(query,target),position:firstPage}),request:0,
  }));
  const {selection,position,request} = browse;
  useSyncExternalStore(recovery?.subscribe ?? emptySubscribe,recovery?.version ?? zero,zero);
  const notice = pendingNotice(pending);
  const [read,setRead] = useState<{request:number;api:typeof api;state:ReadState<SkillsPage>}>();
  useLayoutEffect(() => loadSkillsPage(api,selection,position.offset,state => {
    setRead({request,api,state});
  }),[api,selection,position.offset,request]);
  const state = read?.request === request && read.api === api ? read.state : {};
  useLayoutEffect(() => {bookmark?.remember(query,{selection,position},target);},[bookmark,query,selection,position,target]);
  function select(selection:Selection) {
    setBrowse(current => {
      const changed = changeSelection(current,selection);
      return changed === current ? current : {...changed,request:current.request+1};
    });
  }
  function move(next:Position) {
    setBrowse(current => current === browse && next !== position ? {...current,position:next,request:request+1} : current);
  }
  return <div id="skills-view">
    <AssessmentLink query={query} target={target} returnToVacancies={returnToVacancies}/>
    <div className="skills-controls">
      <label>Sample profile<select value={selection.scope} onChange={event => {
        if (Object.hasOwn(scopes,event.target.value)) select({...selection,scope:event.target.value as Scope});
      }}>
        {Object.entries(scopes).map(([scope,name]) => <option key={scope} value={scope}>{name}</option>)}
      </select></label>
      <label>View<select value={selection.mode} onChange={event => {
        if (Object.hasOwn(modes,event.target.value)) select({...selection,mode:event.target.value as Mode});
      }}>
        {Object.entries(modes).map(([mode,name]) => <option key={mode} value={mode}>{name}</option>)}
      </select></label>
    </div>
    {recovery ? <RecoveryPanel recovery={recovery} notice={notice} listLoading={!state.data && !state.error}
      onResolved={() => setBrowse(current => ({...current,request:current.request+1}))}/> : <PendingMessage notice={notice}/>}
    <p>Frequency counts distinct Interested vacancies in this sample that list the skill as an applicant requirement.
      Partial evidence shows a lower bound (≥). Unknown is not zero.</p>
    <p>Standalone source mentions, negated requirements and display-only competencies do not count as requirement demand.
      Missing or partial evidence can omit requirements. Historical text is not scanned to fill these gaps.</p>
    <p>The selected sample does not represent the whole job market. Your assessments are private and shared across your profiles.</p>
    <SkillsResults state={state} mode={selection.mode} position={position} notice={notice} move={move}
      reload={() => setBrowse(current => current === browse ? {...current,request:request+1} : current)}/>
  </div>;
}
