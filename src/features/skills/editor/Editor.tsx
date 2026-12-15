import {useLayoutEffect,useRef,useState} from 'react';
import {runRead} from '../../../api/read-lifecycle.ts';
import type {ReadState} from '../../../api/read-lifecycle.ts';
import {assessmentLabel,classificationLabels} from '../assessment.ts';
import {language} from '../recovery/contract.ts';
import {draftFor,numeric,readHistory} from './model.ts';
import type {Assessment,Draft,Editor} from './model.ts';
import type {SkillRow,Scope} from '../api.ts';
import type {AssessmentTarget} from '../../../app/assessment-target.ts';

const scoreLevels = [["None", "I do not know it and have not worked with it. An explicit decision, not \"forgot to assess\"."], ["Familiar", "I understand what it is for; I read or saw it. I have not worked with it on real tasks myself."], ["Basic", "I have solved simple work or project tasks myself. Non-trivial cases need help or documentation."], ["Confident", "I solve typical tasks independently, know common pitfalls and can maintain it in production."], ["Expert", "I design solutions, handle complex and non-standard cases, can teach others and choose the approach."]];

type Entry = Awaited<ReturnType<typeof readHistory>>['entries'][number];
export function HistoryEntry({entry,kind}:{entry:Entry;kind:SkillRow['kind']}) {
  const {payload,createdAt,lineage} = entry;
  const date = new Date(createdAt);
  const classification = payload.classification;
  return <li>
    {Number.isFinite(date.getTime()) ? date.toUTCString() : 'Date unavailable'} · {assessmentLabel({kind,v2:null,legacy:payload})}
    {payload.scale==='v2.0' && <p>{payload.source==='migration_confirmed'?'Confirmed in migration':'Owner assessment'}
      {' · Classification: '}{typeof classification==='string'?classification:'Automatic'}</p>}
    {typeof payload.years==='number' && <p>Years: {payload.years}</p>}
    {typeof payload.version==='string' && <p>Exact version: {payload.version}</p>}
    {typeof payload.evidence==='string' && <p>{payload.evidence}</p>}
    {lineage.length>0 && <details><summary>Saved remap lineage</summary>{lineage.map(id=><p key={id}>{id}</p>)}</details>}
  </li>;
}

function History({editor,data}:{editor:Editor;data:Assessment}) {
  const [entries,setEntries] = useState<Entry[]>([]);
  const [offset,setOffset] = useState<number|null>(0);
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  const active = useRef<AbortController|null>(null);
  useLayoutEffect(()=>()=>active.current?.abort(),[]);
  async function load() {
    if (active.current || offset===null) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setMessage('Loading history…');
    try {
      const page = await readHistory(editor.api,data,offset,controller.signal);
      if (controller.signal.aborted) return;
      const combined = [...entries,...page.entries];
      if (new Set(combined.map(item=>item.revision)).size!==combined.length) throw Error('History changed.');
      setEntries(combined);
      setOffset(page.nextOffset);
      setMessage(combined.length?'':'No saved assessments for this identity.');
    } catch {
      if (!controller.signal.aborted) setMessage('Could not verify history. Retry or reopen this skill.');
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return <details><summary>History</summary>
    <ol>{entries.map(entry=><HistoryEntry key={entry.revision} entry={entry} kind={data.row.kind}/>)}</ol>
    <p role="status">{message}</p>
    {offset!==null && (offset>1000?<p>Earlier entries exceed the supported history range.</p>:
      <button type="button" disabled={busy} onClick={()=>void load()}>{offset?'More assessment history':'Load assessment history'}</button>)}
  </details>;
}

const suggestions:Record<string,string> = {NONE:'0',BASIC:'1 or 2',GOOD:'2 or 3',EXCELLENT:'3 or 4'};
export function Fields({data,draft,update,disabled}:{
  data:Assessment;draft:Draft;update:(draft:Draft)=>void;disabled:boolean;
}) {
  const {kind} = data.row;
  const legacy = data.legacy;
  const old = legacy?.level;
  function select(key:keyof Draft,label:string,values:string[],empty='Not assessed',labels=values) {
    return <label>{label}<select value={draft[key]} onChange={event=>{
      const value = event.target.value;
      const next = {...draft,[key]:value};
      if (key==='type' && value!=='ACADEMIC') next.degree='';
      update(next);
    }}>
      <option value="">{empty}</option>
      {values.map((value,i)=><option key={value} value={value}>{labels[i]}</option>)}
    </select></label>;
  }
  return <fieldset disabled={disabled}>
    <legend>Owner assessment</legend>
    {data.legacyZeroBlocked && <p>Zero was not prefilled because a previous assessment exists. Review it before choosing a level.</p>}
    {legacy && <p>Previous assessment: {assessmentLabel({kind,legacy,v2:null})}</p>}
    {numeric(kind) && !data.original.level && typeof old==='string' && Object.hasOwn(suggestions,old) &&
      (!legacy?.scale || legacy.scale==='PROFICIENCY_V1') && <p>Previous scale hint: {suggestions[old]}. Choose your own assessment.</p>}
    {select('classification','H/S classification',Object.keys(classificationLabels),'Automatic',Object.values(classificationLabels))}
    {numeric(kind) && <>
      {select('level','My assessment',['0','1','2','3','4'],'Not assessed',scoreLevels.map(([name],i)=>i+' — '+name))}
      <details><summary>Level definitions</summary>{scoreLevels.map(([name,definition],i)=><p key={name}>{i} — {name}. {definition}</p>)}</details>
    </>}
    {kind==='LANGUAGE' && select('language','Language level',language)}
    {kind==='CERTIFICATION' && <>
      {select('held','Certificate',['true','false'],'Not assessed',['Held','Not held'])}
      <label>Expiry (optional)<input type="date" value={draft.expiry} onChange={event=>update({...draft,expiry:event.target.value})}/></label>
    </>}
    {kind==='EDUCATION' && <>
      {select('type','Education type',['ACADEMIC','VOCATIONAL','OTHER'])}
      {draft.type==='ACADEMIC' && select('degree','Academic level',['BACHELOR','MASTER','DOCTORATE'],'Unspecified')}
      <label>Field of study (up to 160 characters)<input value={draft.field} onChange={event=>update({...draft,field:event.target.value})}/></label>
    </>}
  </fieldset>;
}

type Controls = {editor:Editor;pending:boolean;close:(message?:string,confirmed?:boolean)=>void};
function Form({editor,data,pending,close}:Controls & {data:Assessment}) {
  const [draft,setDraft] = useState(()=>draftFor(data));
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState(data.zero?'Confirm zero with Save, or Cancel.':'');
  const submission = useRef<AbortController|null>(null);
  useLayoutEffect(()=>()=>submission.current?.abort(),[]);
  const writable = data.active && !data.remap && editor.enabled() && !pending;
  async function save() {
    if (!writable || submission.current) return;
    const controller = new AbortController();
    submission.current = controller;
    setBusy(true);
    try {
      await editor.save(data,draft,controller.signal);
      if (!controller.signal.aborted) close('Assessment saved. Comparisons may remain pending or stale until the next successful evening batch.',true);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof Error && 'code' in error && error.code==='WRITE_UNCONFIRMED') {
        close('Save unconfirmed. Review the saved operation above.');
      } else setMessage(error instanceof Error && error.constructor===Error ? error.message : 'Unable to prepare save. Reopen this skill.');
    } finally {
      submission.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return <>
    <Fields data={data} draft={draft} update={setDraft} disabled={!writable || busy}/>
    {!data.active && <p>Inactive skill. Assessment is read-only.</p>}
    {data.remap && <p>Explicit lineage confirmation is required before editing.</p>}
    {pending && !busy && <p>Resolve the saved operation before another save.</p>}
    {!editor.enabled() && <p>Saving is unavailable.</p>}
    <p role="status">{busy?'Saving…':message}</p>
    <button type="button" disabled={!writable || busy} onClick={()=>void save()}>Save</button>
    <button type="button" disabled={busy} onClick={()=>close()}>Cancel</button>
    <History data={data} editor={editor}/>
  </>;
}

export function InlineEditor({row,scope,target,zero,query,...controls}:Controls & {
  row:SkillRow;scope:Scope;target?:AssessmentTarget;zero:boolean;query?:string;
}) {
  const [state,setState] = useState<ReadState<Assessment>>({});
  const [attempt,retry] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const load = controls.editor.load;
  useLayoutEffect(()=>{
    heading.current?.focus();
    return runRead(signal=>load(row,scope,signal,target,zero,query),setState,
      ()=>'Could not verify this assessment or link. Retry or reopen from the current vacancy.');
  },[load,row,scope,target,zero,query,attempt]);
  return <tr className="skill-editor-row"><td colSpan={5}>
    <h2 tabIndex={-1} ref={heading}>{row.name}</h2>
    {state.data?<Form data={state.data} {...controls}/>:<>
      <p role="status">{state.error ?? 'Reading assessment…'}</p>
      {state.error && <button type="button" onClick={()=>{
        setState({});
        retry(previous=>previous+1);
      }}>Retry assessment</button>}
      <button type="button" onClick={()=>controls.close()}>Cancel</button>
    </>}
  </td></tr>;
}
