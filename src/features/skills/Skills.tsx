import {activationCurrent} from './matching.ts';
import {Priorities} from './Priorities.tsx';
import {createExport} from './export.ts';
import {Fragment,useMemo} from 'react';
import {InlineEditor} from './editor/Editor.tsx';
import type {Editor} from './editor/model.ts';
import {RecoveryPanel} from './recovery/RecoveryPanel.tsx';
import type {SkillsRecovery} from './recovery/coordinator.ts';
import {useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import {skillUuid} from '../../api/released-write-validation.mjs';
import type {PendingWrites} from '../../api/pending.ts';
import type {ProtectedTransport} from '../../api/transport.ts';
import type {ReadState} from '../../api/read-lifecycle.ts';
import type {AssessmentTarget} from '../../app/assessment-target.ts';
import {changePage, changeSelection, firstPage, initialSelection, loadSkillsPage, locateSkill, modes, scopes} from './api.ts';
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

type Open = {id:string;priority?:boolean;query?:string;target?:AssessmentTarget;zero:boolean};
type Editing = {service:Editor;scope:Scope;open?:Open;edit:(id:string)=>void;close:(message?:string)=>void;locating:boolean};

export function SkillsResults({state,mode,position,notice,reload,move,editing}: {
  editing?:Editing;
  state:ReadState<SkillsPage>; mode:Mode; position:Position; notice:PendingNotice;
  reload:()=>void; move:(position:Position)=>void;
}) {
  const page = state.data;
  const locked = Boolean(editing?.open || editing?.locating);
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
            <th key={column} scope="col">{column}</th>)}{editing && <th scope="col">Edit</th>}</tr></thead>
          <tbody>{page.rows.map(row => <Fragment key={row.id}><tr>
            <th scope="row">{row.name}</th>
            <td>{classificationLabels[row.classification]}</td>
            <td>{frequencyLabel(row)}</td>
            <td>{assessmentLabel(row)}{notice?.kind === 'saved' && notice.skillId === row.id && ' · Save unconfirmed'}</td>
            {editing && <td><button type="button" id={'edit-'+row.id} disabled={locked}
              aria-label={'Edit '+row.name} onClick={()=>editing.edit(row.id)}>Edit</button></td>}
          </tr>
          {editing?.open?.id===row.id && !editing.open.priority && <InlineEditor editor={editing.service} row={row} scope={editing.scope}
            query={editing.open.query} target={editing.open.target} zero={editing.open.zero} pending={Boolean(notice)} close={editing.close}/>}
          </Fragment>)}</tbody>
        </table>
      </div> : null}
    </>}
    </div>
    <nav className="pagination" aria-label="Skills pages">
      {position.visited.length > 0 && <button type="button" disabled={loading || locked}
        onClick={() => turnPage(changePage(position,'previous',null))}>Previous</button>}
      {page?.nextOffset != null && <button type="button" disabled={locked} onClick={() => turnPage(changePage(position,'next',page.nextOffset))}>Next</button>}
      <button type="button" disabled={locked} onClick={reload}>{state.error ? 'Retry this read' : 'Reload skills'}</button>
    </nav>
  </>;
}

function AssessmentLink({target,query,returnToVacancies}: {
  target?:AssessmentTarget;query:string;returnToVacancies:()=>void;
}) {
  const linkedSkill = new URLSearchParams(query).get('assess');
  if (!target && !skillUuid(linkedSkill)) return null;
  return <section aria-label="Assessment link">
    <p>{target?.draft === 'zero' ? 'Zero draft requested. Eligibility is checked against current data.' : 'A skill assessment link is available.'}
      {' '}Review the current assessment before saving.</p>
    <button type="button" onClick={returnToVacancies}>Return to Vacancies</button>
  </section>;
}
type BrowseState = BrowsePosition & {request:number};
const emptySubscribe = () => () => {};
const zero = () => 0;

export function Skills({query,target,api,pending,returnToVacancies,bookmark,recovery,editor}: {
  editor?:Editor;
  query:string;target?:AssessmentTarget;api:Pick<ProtectedTransport,'read'>;pending:Pick<PendingWrites,'skills'>;
  returnToVacancies:()=>void;bookmark?:SkillsBookmark;recovery?:SkillsRecovery;
}) {
  const params = new URLSearchParams(query);
  const [linked] = useState(()=>target?.skillId ?? (bookmark?.consumed(query)?null:params.get('assess')));
  useLayoutEffect(()=>{
    if (editor && !target && skillUuid(linked)) bookmark?.consume(query);
  },[bookmark,query,editor,target,linked]);
  const [locating,setLocating] = useState(Boolean(editor && skillUuid(linked)));
  const [open,setOpen] = useState<Open>();
  const [message,setMessage] = useState('');
  const focus = useRef('');
  const priorities = useRef<HTMLDetailsElement>(null);
  const [restoreRequest,setRestoreRequest] = useState<number>();
  const activationResult = useRef<AbortSignal|null>(null);
  const [activating,setActivating] = useState(false);
  const activation = useRef<AbortController|null>(null);
  useLayoutEffect(()=>()=>activation.current?.abort(),[editor]);
  useLayoutEffect(()=>{
    const signal = activationResult.current;
    if (activating || !signal) return;
    activationResult.current = null;
    if (recovery && activationCurrent(signal,recovery.current)) result.current?.focus();
  },[activating,recovery,message]);
  async function activate() {
    if (!editor || !recovery || activation.current || open || locating) return;
    const controller = new AbortController();
    activation.current = controller;
    setActivating(true);
    setMessage('Checking current account settings…');
    try {
      const outcome = await editor.activate(controller.signal);
      if (!activationCurrent(controller.signal,recovery.current)) return;
      activationResult.current = controller.signal;
      setMessage(outcome==='activated'?'Matching enabled. Comparisons may still be pending.':'Matching is already enabled.');
      refresh();
    } catch (error) {
      if (!activationCurrent(controller.signal,recovery.current)) return;
      activationResult.current = controller.signal;
      const uncertain = error instanceof Error && 'code' in error && error.code==='WRITE_UNCONFIRMED';
      setMessage(uncertain?'Activation unconfirmed. Review the saved operation.':'Could not prepare activation. Check access and saved operations, then retry.');
    } finally {
      activation.current = null;
      if (!controller.signal.aborted) setActivating(false);
    }
  }
  const result = useRef<HTMLParagraphElement>(null);
  const [browse,setBrowse] = useState<BrowseState>(() => ({
    ...((skillUuid(linked) ? undefined : bookmark?.restore(query,target)) ?? {selection:initialSelection(query,target),position:firstPage}),request:0,
  }));
  const {selection,position,request} = browse;
  useSyncExternalStore(recovery?.subscribe ?? emptySubscribe,recovery?.version ?? zero,zero);
  const notice = pendingNotice(pending);
  const [readingActivation,setReadingActivation] = useState(false);
  const exporter = useMemo(()=>createExport(api,selection.scope,
    ()=>Boolean(recovery?.current() && !recovery.writing())),[api,selection.scope,recovery]);
  const download = useSyncExternalStore(exporter.subscribe,exporter.status,exporter.status);
  // Writes take precedence. Invalidate synchronously at submission and settlement.
  useLayoutEffect(()=>recovery?.subscribe(exporter.clear),[exporter,recovery]);
  useLayoutEffect(()=>exporter.clear,[exporter]);
  const [read,setRead] = useState<{request:number;api:typeof api;state:ReadState<SkillsPage>}>();
  useLayoutEffect(() => {
    // Inventory and demand share one read slot. Completed downloads no longer use it.
    exporter.interruptForListRead();
    return loadSkillsPage(api,selection,position.offset,state => setRead({request,api,state}));
  },[api,selection,position.offset,request,exporter]);
  const state = read?.request === request && read.api === api ? read.state : {};
  useLayoutEffect(() => {
    if (!skillUuid(linked)) bookmark?.remember(query,{selection,position},target);
  },[bookmark,query,selection,position,target,linked]);
  useLayoutEffect(()=>{
    if (!editor || !locating || !linked || !state.data) return;
    const location = locateSkill(state.data,position,linked);
    if (location.kind==='found') {
      setLocating(false);
      setOpen({id:linked,target,query,zero:target ? target.draft==='zero' : params.get('draft')==='zero'});
    } else if (location.kind==='next') {
      move(location.position);
    } else {
      setLocating(false);
      setMessage('The linked skill was not found within the available inventory pages.');
    }
  },[editor,locating,linked,state.data,target,position,query]);
  useLayoutEffect(()=>{
    if (open || !focus.current || (!state.data && !state.error)) return;
    (document.getElementById(focus.current) ?? result.current)?.focus();
    focus.current='';
  },[open,state]);
  function refresh() {
    setRestoreRequest(priorities.current?.open ? request+1 : undefined);
    setOpen(undefined);
    setBrowse(current=>({...current,request:current.request+1}));
  }
  function close(outcome='',confirmed=false) {
    focus.current=open ? (open.priority?'priority-':'edit-')+open.id : '';
    setMessage(outcome);
    setOpen(undefined);
    if (confirmed) refresh();
  }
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
    {skillUuid(linked) && <AssessmentLink query={query} target={target} returnToVacancies={returnToVacancies}/> }
    <p ref={result} role="status" tabIndex={-1}>{locating && !state.error?'Locating linked skill…':message}</p>
    {locating && <button type="button" onClick={()=>setLocating(false)}>Stop locating skill</button>}
    <div className="skills-controls">
      <label>Sample profile<select disabled={Boolean(open) || locating || activating} value={selection.scope} onChange={event => {
        if (Object.hasOwn(scopes,event.target.value)) select({...selection,scope:event.target.value as Scope});
      }}>
        {Object.entries(scopes).map(([scope,name]) => <option key={scope} value={scope}>{name}</option>)}
      </select></label>
      <label>View<select disabled={Boolean(open) || locating || activating} value={selection.mode} onChange={event => {
        if (Object.hasOwn(modes,event.target.value)) select({...selection,mode:event.target.value as Mode});
      }}>
        {Object.entries(modes).map(([mode,name]) => <option key={mode} value={mode}>{name}</option>)}
      </select></label>
    </div>
    <section aria-label="Assessment export">
      <p id="export-note">Includes all inventory rows, including retained identities. Vacancy frequency is not included.
        Unconfirmed local saves are not exported as confirmed assessments.</p>
      <button type="button" aria-describedby="export-note" disabled={!recovery || recovery.writing() || download.busy ||
        activating || readingActivation || locating || (!state.data && !state.error)}
        onClick={()=>void exporter.start()}>Copy assessments</button>
      <p role="status" aria-live="polite">{download.message}</p>
      {download.url && <a href={download.url} download="skills-assessments.tsv">Download complete TSV</a>}
    </section>
    {recovery ? <RecoveryPanel recovery={recovery} notice={notice} onActivationRead={setReadingActivation}
      listLoading={download.busy || (!state.data && !state.error)}
      onResolved={()=>{setMessage('');refresh();}}/> : <PendingMessage notice={notice}/>}
    {editor && state.data?.v2Active===false && state.data.v2Revision && <section aria-label="Matching activation">
      <p>Review previous assessments in the table. You can enable new skill matching before every skill is assessed.</p>
      <button type="button" disabled={Boolean(open || notice || activating || locating || download.busy) || !editor.enabled()}
        onClick={()=>void activate()}>Enable new skill matching</button>
    </section>}
    {editor && (state.data?.v2Active || (restoreRequest===request && !state.data)) &&
      <Priorities key={request} panel={priorities} restore={restoreRequest===request} editor={editor} scope={selection.scope}
      locked={Boolean(open || locating)} pending={Boolean(notice)} selected={open?.priority?open.id:undefined}
      open={id=>{setMessage('');setOpen({id,zero:false,priority:true});}} close={close}/>}
    <p>Frequency counts distinct Interested vacancies in this sample that list the skill as an applicant requirement.
      Partial evidence shows a lower bound (≥). Unknown is not zero.</p>
    <p>Standalone source mentions, negated requirements and display-only competencies do not count as requirement demand.
      Missing or partial evidence can omit requirements. Historical text is not scanned to fill these gaps.</p>
    <p>The selected sample does not represent the whole job market. Your assessments are private and shared across your profiles.</p>
    <SkillsResults state={state} mode={selection.mode} position={position} notice={notice} move={move}
      editing={editor && {service:editor,scope:selection.scope,open,locating:activating || (locating && !state.error),close,
        edit:id=>{setMessage('');setOpen({id,zero:false});}}}
      reload={() => setBrowse(current => current === browse ? {...current,request:request+1} : current)}/>
  </div>;
}
