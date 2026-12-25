import {useEffect,useRef,useState} from 'react';
import type {Profile} from '../../../app/navigation.ts';
import {skillUuid} from '../../../api/released-write-validation.mjs';
import type {SkillRequest} from '../../../api/released-write-validation.mjs';
import {record,rows,text} from '../api.ts';
import type {RecordValue,Vacancy} from '../api.ts';
import type {Overrides} from './override.ts';
import {comparisonContext,positiveId} from './evidence.ts';

const states:Record<string,string> = {
  NO_EVIDENCE:'No advisory extraction has been scheduled for this source.', PENDING:'Awaiting extraction within the batch budget.',
  CLAIMED:'Extraction in progress.', FAILED:'Extraction failed.', UNCERTAIN:'The extraction outcome is uncertain; automatic retry is disabled.',
  PENDING_COMPARISON:'Awaiting comparison with current Skills assessments.', INELIGIBLE:'This source was not eligible for extraction.',
  PRE_ACTIVATION:'Source predates advisory activation.', EXPIRED:'Extraction window expired.', SUPERSEDED:'Source was superseded.',
  DUPLICATE:'Unchanged evidence has already been processed.', DISABLED:'Advisory extraction is disabled.',
  REJECTED:'The owner rejected this vacancy.', DEFERRED:'Awaiting eligible current source and profile.', SCREENING:'Awaiting free deterministic screening.',
  RETRY_WAIT:'Awaiting a bounded retry after a confirmed provider rejection.', VALIDATION_LIMIT:'Controlled validation attempt limit reached.',
  CONFIGURATION_PAUSED:'Paid extraction is paused for provider configuration review.', PRICE_REVIEW_REQUIRED:'Current provider pricing review is required.',
};
const labels:Record<string,string> = {PENDING_REFRESH:'Pending refresh',MET:'Meets target floor',MINOR:'Minor gap',SEVERE:'Serious gap',BLOCKER:'Skill absent',UNKNOWN:'Unknown'};

function importance(value:unknown,origin:unknown) {
  if(value==='REQUIRED')return 'Required';
  if(value==='PREFERRED')return origin==='DEFAULT'?'Preferred (inferred)':'Preferred';
  return 'Unknown';
}

function Suggestion({option,page,item,profile,source,service,onSaved}: {
  option:RecordValue;page:RecordValue;item:Vacancy;profile:Profile;source:number;service:Overrides;onSaved:(id?:string,conflict?:boolean)=>void;
}) {
  const [target,setTarget]=useState(''),[choices,setChoices]=useState<{id:string;name:string}[]>([]),[loading,setLoading]=useState(false);
  const [message,setMessage]=useState(''),[saved,setSaved]=useState(false);
  const controller=useRef<AbortController|null>(null);
  useEffect(()=>()=>controller.current?.abort(),[]);
  async function loadChoices() {
    if(controller.current)return;
    const request=new AbortController();controller.current=request;setLoading(true);
    try {setChoices(await service.advisoryChoices(profile,text(option.kind),request.signal));}
    catch {if(!request.signal.aborted)setMessage('Could not read the skill inventory.');}
    finally {if(controller.current===request){controller.current=null;setLoading(false);}}
  }
  async function submit(decision:'ACCEPT'|'LINK'|'REJECT') {
    if(loading || saved || controller.current)return;
    const request:SkillRequest={action:'skills_llm_dictionary',profile,requestId:crypto.randomUUID(),expectedRevision:text(page.dictionaryRevision),
      payload:{vacancyId:item.vacancyId,sourceId:source,extractionId:text(page.extractionId),nameKey:text(option.nameKey),decision,targetSkillId:decision==='LINK'?target:null}};
    setLoading(true);
    try {const receipt=await service.saveAdvisory(request);setSaved(true);setMessage('Saved. Comparisons are refreshed in the next scheduled batch.');onSaved(skillUuid(receipt.skillId)?receipt.skillId:undefined);}
    catch(error) {if(record(error).dictionaryConflict===true)onSaved(undefined,true);else setMessage('Decision not confirmed. Resolve the retained request in Skills before another save.');}
    finally {setLoading(false);}
  }
  const known=skillUuid(option.skillId),rejected=option.suggestionState==='REJECTED';
  return <div>
    <p>{text(option.name)} · {importance(option.strength,option.strengthOrigin)} · {labels[text(option.matchState)] ?? 'Unknown'}{option.negated===true?' · Negated':''}</p>
    <p>Source: {text(record(option.evidence).text)}</p>
    <p>{rejected?'You rejected this suggestion.':known?'Known skill.':'New skill discovery candidate.'}
      {option.assessment!=null && ' Assessment recorded.'}</p>
    {known && <button type="button" onClick={()=>service.openAdvisorySkills(profile,text(option.skillId))}>Assess in Skills</button>}
    {service.enabled(profile)&&(!known||rejected)&&!saved&&<div>
      {!known&&<button type="button" disabled={loading} onClick={()=>void submit('ACCEPT')}>Accept new skill</button>}
      {!known&&!rejected&&<button type="button" disabled={loading} onClick={()=>void submit('REJECT')}>Reject suggestion</button>}
      <button type="button" disabled={loading} onClick={()=>void loadChoices()}>Choose existing skill to link</button>
      {choices.length>0&&<><label>Existing skill <select value={target} onChange={event=>setTarget(event.target.value)}>
        <option value="">Choose skill</option>{choices.map(choice=><option key={choice.id} value={choice.id}>{choice.name}</option>)}
      </select></label><button type="button" disabled={loading||!skillUuid(target)} onClick={()=>void submit('LINK')}>Link skill</button></>}
    </div>}
    {message&&<p role="status">{message}</p>}
  </div>;
}

export function AdvisoryEvidence({item,page,profile,source,offset,service,onSaved}: {
  item:Vacancy;page:RecordValue;profile:Profile;source:number;offset:number;service:Overrides;onSaved:(id?:string,conflict?:boolean)=>void;
}) {
  const groups=rows(page.items);
  const inferred=groups.some(group=>group.importance==='PREFERRED'&&group.importanceOrigin==='DEFAULT'||
    rows(group.alternatives).some(option=>option.strength==='PREFERRED'&&option.strengthOrigin==='DEFAULT'));
  return <>
    {inferred&&<p>Preferred (inferred) means Job Agent treated the skill as desirable because the posting did not specify its importance.</p>}
    {page.extractionState==='PARTIAL'&&<p role="status">Partial extraction. Additional requirements may be missing.</p>}
    {page.comparisonStale===true&&<p role="status">Source evidence and suggestions are current. Match conclusions are pending refresh.</p>}
    {groups.map((group,index)=><div className="comparison-entry" key={`${offset}:${index}`}>
        <p>{group.operator==='OR'?'Any alternative (OR)':group.operator==='AND'?'All requirements (AND)':'Requirement'} · {importance(group.importance,group.importanceOrigin)} · {labels[text(group.matchState)] ?? 'Unknown'}</p>
        {rows(group.alternatives).map((option,i)=><Suggestion key={i} item={item} profile={profile} source={source} option={option} page={page} service={service} onSaved={onSaved}/>)}
      </div>)}
  </>;
}

export function AdvisoryDetails({item,profile,service}:{item:Vacancy;profile:Profile;service:Overrides}) {
  const sourceValue=comparisonContext(item).sourceId;
  const source=positiveId(sourceValue)?sourceValue:null;
  const [assessmentId,setAssessmentId]=useState<string>();
  const [page,setPage]=useState<RecordValue>(),[offset,setOffset]=useState(0),[revision,setRevision]=useState(0),[error,setError]=useState(false),[notice,setNotice]=useState('');
  useEffect(()=>{
    if(!source)return;
    const controller=new AbortController();setPage(undefined);setError(false);
    void service.readAdvisory(profile,item.vacancyId,source,offset,controller.signal).then(result=>{
      if(!controller.signal.aborted)setPage(result);
    }).catch(()=>{if(!controller.signal.aborted)setError(true);});
    return ()=>controller.abort();
  },[service,profile,item.vacancyId,source,offset,revision]);
  if(!source)return null;
  const refresh=()=>{setPage(undefined);setOffset(0);setRevision(n=>n+1);};
  return <section className="skills-comparison" aria-label="Advisory LLM skill requirements">
    <h4>AI-discovered requirements (advisory)</h4>
    <p>Validated source evidence and comparison with current Skills assessments. Advisory results do not affect vacancy visibility or ranking.</p>
    {error?<p role="status">Advisory data is unavailable.</p>:!page?<p role="status">Loading advisory requirements…</p>:
      page.state!=='CURRENT'?<p role="status">{states[text(page.state)] ?? 'Advisory comparison unavailable.'}</p>:<>
        <AdvisoryEvidence item={item} page={page} profile={profile} source={source} offset={offset} service={service}
          onSaved={(id,conflict)=>{setAssessmentId(id);setNotice(conflict?'Dictionary changed. Reloaded current suggestions.':'Dictionary decision saved.');setPage(undefined);setRevision(n=>n+1);}}/>
        {typeof page.nextOffset==='number'&&<button type="button" onClick={()=>setOffset(page.nextOffset as number)}>More advisory evidence</button>}
      </>}
    <button type="button" onClick={refresh}>Refresh advisory comparison</button>
    {notice&&<p role="status">{notice}</p>}
    {assessmentId&&<button type="button" onClick={()=>service.openAdvisorySkills(profile,assessmentId)}>Assess newly confirmed skill</button>}
  </section>;
}
