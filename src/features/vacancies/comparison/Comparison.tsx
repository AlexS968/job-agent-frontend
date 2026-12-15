import {skillUuid} from '../../../api/released-write-validation.mjs';
import {correctionKey,evidencePosition} from './evidence.ts';
import {useLayoutEffect,useRef,useState} from 'react';
import {number,record,rows,strings,text} from '../api.ts';
import type {RecordValue,Vacancy} from '../api.ts';
import {readable,sourceDate} from '../presentation.ts';
import type {Evidence,EvidencePosition,Snapshot} from './evidence.ts';
import {allowsRequired,assessmentTarget} from './override.ts';
import type {Overrides} from './override.ts';

const effects:Record<string,string> = {
  BLOCKER_POSSIBLE:'Assess this required fact: a blocker or shortfall is possible.',
  GROUP_BLOCKER_RULED_OUT:'Assess this alternative: known alternatives rule out a group blocker.',
  PREFERRED_ONLY:'This assessment affects only the preferred contribution.',
};
const outcomes:Record<string,string> = {COVERED:'Covered', GAP:'Gap', NOT_ASSESSED:'Needs assessment', RELATED_ONLY:'Related evidence only'};
const importanceOrder:Record<string,number> = {REQUIRED:0,PREFERRED:1,MENTIONED:2};
const priority = (group:RecordValue) => importanceOrder[text(group.importance)] ?? 3;
const scores = ['1 — Familiar','2 — Basic','3 — Confident','4 — Expert'];
const importanceOptions = ['REQUIRED','PREFERRED','MENTIONED'];
const legacyReasons:Record<string,string> = {
  CURATED_RELATION_ONLY:'Related skill evidence does not establish direct coverage.',
  CONSTRAINT_UNMAPPED_OR_MISSING:'A condition is unsupported or lacks comparable evidence.',
  INVENTORY_REMAP_REQUIRED:'Your assessment requires explicit remapping.',
  PUBLIC_ALIAS_REMAP_REQUIRED:'This term requires dictionary remapping.',
  CONSTRAINT_FAILED:'An explicit condition is not met.',
  INCOMPLETE_GROUP:'The group is incomplete; no definite coverage.',
};

function CorrectionEditor({service,item,snapshot,option,position,requiredAllowed}: {
  service:Overrides; item:Vacancy; snapshot:Snapshot; option:RecordValue; position:EvidencePosition; requiredAllowed:boolean;
}) {
  const [target,setTarget] = useState('');
  const [importance,setImportance] = useState('');
  const [message,setMessage] = useState('');
  const disclosure = useRef<HTMLDetailsElement>(null);
  const controller = useRef<AbortController|null>(null);
  useLayoutEffect(() => () => {controller.current?.abort();controller.current = null;},[]);
  async function save() {
    if (controller.current) return;
    if (!target && !importance) {setMessage('Choose a changed target or importance.');return;}
    const current = new AbortController();
    controller.current = current;
    setMessage('Checking current requirement…');
    try {
      await service.submit(item,snapshot,position,option,{target:target ? Number(target) : null,importance:importance || null},current.signal,() => {
        const node = disclosure.current;
        return Boolean(node?.isConnected && !node.closest('details:not([open])'));
      });
    } catch (error) {
      if (!current.signal.aborted) setMessage(error instanceof Error && error.message ? error.message : 'Correction could not be confirmed.');
    } finally {if (controller.current === current) controller.current = null;}
  }
  return <details ref={disclosure} onToggle={event => {
    if (event.target === event.currentTarget && !event.currentTarget.open) {
      controller.current?.abort();controller.current = null;setMessage('');
    }
  }}>
    <summary>Correct this requirement</summary>
    <label>Score target (eligibility floor stays {number(option.floor) ?? 'unknown'})
      <select value={target} onChange={event => setTarget(event.target.value)} disabled={Boolean(controller.current)}>
        <option value="">Keep target</option>
        {scores.map((label,index) => <option key={label} value={index+1}>{label}</option>)}
      </select>
    </label>
    <label>Importance <select value={importance} onChange={event => setImportance(event.target.value)} disabled={Boolean(controller.current)}>
      <option value="">Keep importance</option>
      {importanceOptions.map(value => <option key={value} value={value} disabled={value === 'REQUIRED' && !requiredAllowed}>{readable(value)}</option>)}
    </select></label>
    <button type="button" disabled={Boolean(controller.current)} onClick={() => void save()}>Save correction</button>
    <p role="status">{message}</p>
  </details>;
}

function assessmentText(value:unknown) {
  if (value == null) return 'Not assessed';
  if (typeof value !== 'object') return String(value);
  const fact = record(value);
  if (fact.held === false) return 'Qualification not held';
  if (fact.held === true) return ['Qualification held',text(fact.expiry)].filter(Boolean).join(' · ');
  return Object.values(fact).flatMap(entry => entry == null || typeof entry === 'object' ? [] : [String(entry)]).join(' · ') || 'Assessment unavailable';
}
function Alternative({option,group,item,snapshot,position,service}: {
  option:RecordValue; group:RecordValue; item:Vacancy; snapshot?:Snapshot; position:EvidencePosition; service?:Overrides;
}) {
  const id = text(option.id);
  const target = snapshot && assessmentTarget(snapshot,group,option,false);
  const zero = snapshot && assessmentTarget(snapshot,group,option,true);
  const effect = effects[text(record(group.assessmentEffects)[id])];
  const qualification = readable(record(group.qualificationReasons)[id]);
  const provenance = text(option.targetSource);
  const validCorrection = skillUuid(id);
  return <div>
    {effect && <p>{effect}</p>}
    <p>Your assessment: {assessmentText(record(group.assessed)[id])} · Target {number(option.target) ?? 'unknown'}
      {provenance && ' (' + readable(provenance) + ')'} · Eligibility floor {number(option.floor) ?? 'unknown'}</p>
    {qualification && <p>{qualification}</p>}
    {rows(option.evidence).map((quote,index) => <p key={index}>{text(quote.text)}</p>)}
    {strings(option.notes).map((note,index) => <p key={index}>{note}</p>)}
    {service && target && <button type="button" onClick={() => service.openAssessment(target)}>Assess {text(option.name)}</button>}
    {service && zero && <button type="button" onClick={() => service.openAssessment(zero)}>I do not have this: {text(option.name)}</button>}
    {service && snapshot && validCorrection && service.enabled(snapshot.profile) &&
      <CorrectionEditor key={correctionKey(snapshot,position,id)} service={service} item={item}
        snapshot={snapshot} option={option} position={position}
        requiredAllowed={allowsRequired(group)}/>}
  </div>;
}

function LegacyGroup({group}: {group:RecordValue}) {
  const assessed = record(group.assessed);
  const index = number(group.index), parent = number(group.parent);
  const heading = group.operator === 'AND' ? 'ALL of the following (AND)' :
    group.operator === 'OR' ? 'ANY alternative (OR)' : text(group.name) || 'Stored requirement';
  const display = group.reason === 'NEGATED_REQUIREMENT' ? 'Negated requirement' : 'Source mention / display only';
  const role = group.displayOnly ? display + ' — excluded from requirement counts' :
    (readable(group.strength) || 'Strength unknown') + ' · ' + (outcomes[text(group.outcome)] || 'Needs assessment');
  const facts = [text(assessed.languageLevel),
    ['LANGUAGE','EDUCATION','CERTIFICATION'].includes(text(group.kind)) ? '' : text(assessed.level),
    typeof assessed.years === 'number' ? assessed.years + ' years' : '', text(assessed.version) && 'version ' + text(assessed.version),
    assessed.qualificationConfirmed === true ? 'qualification confirmed' : assessed.qualificationConfirmed === false ? 'qualification not held' : ''].filter(Boolean);
  return <>
    <p>{index !== null && (index+1) + '. '}{heading} · {role}</p>
    {parent !== null && <p>Within group {parent+1}; parent groups may be on an earlier detail page.</p>}
    {text(group.sourceExcerpt) && <p>Source: {text(group.sourceExcerpt)}{group.excerptTruncated === true && ' … [excerpt shortened]'}</p>}
    {rows(group.constraints).map((item,i) => <p key={i}>Condition ({text(item.kind)}): {text(item.sourceExcerpt)}
      {item.excerptTruncated === true && ' … [excerpt shortened]'}</p>)}
    {facts.length > 0 && <p>Your assessment: {facts.join(' · ')}</p>}
    {!facts.length && text(group.actualLevel) && <p>Assessed level: {text(group.actualLevel)}</p>}
    {legacyReasons[text(group.reason)] ? <p>{legacyReasons[text(group.reason)]}</p> :
      group.outcome === 'NOT_ASSESSED' ? <p>Assessment or comparable evidence is still needed.</p> : null}
  </>;
}

export function ComparisonEvidence({item, reason, evidence, service}: {
  item:Vacancy; reason:RecordValue; evidence?:Evidence; service?:Overrides;
}) {
  if (reason.state !== 'CURRENT') return null;
  const entries = evidence?.entries ?? rows(reason.items).map((group,offset) => ({group,offset,...evidencePosition(0,offset,group)}));
  const v2 = reason.formulaVersion === 'v2.0' || (reason.formulaVersion == null && entries.some(({group}) => Array.isArray(group.alternatives)));
  const ordered = v2 ? [...entries].sort((a,b) => priority(a.group)-priority(b.group)) : entries;
  return <section className="skills-comparison" aria-label="Skills requirement evidence">
    {ordered.map(({group,offset,...position}) => <div className="comparison-entry" key={offset}>
      {!v2 ? <LegacyGroup group={group}/> : <V2Group item={item} group={group} position={position} service={service} snapshot={evidence?.snapshot}/>}
    </div>)}
    {reason.detailsTruncated === true && <p>Stored comparison details were shortened; evidence may be incomplete.</p>}
    {reason.detailsUnavailable === true && <p>This detail item exceeds the display bound; use the original posting.</p>}
    {reason.pageTruncated === true && reason.nextOffset == null && <p>More detail exists; inspect the original posting.</p>}
  </section>;
}
function V2Group({group,position,item,service,snapshot}: {
  group:RecordValue;position:EvidencePosition;item:Vacancy;service?:Overrides;snapshot?:Snapshot;
}) {
  if (group.unresolved) return <p>Unresolved requirement wording: {text(record(group.unresolved).text)}</p>;
  const alternatives = rows(group.alternatives), points = number(group.points);
  return <>
    <p>{alternatives.map(option => text(option.name)).join(' or ')} · {readable(group.importance)} · {readable(group.eligibility) || 'Optional'}
      {' · '}{points === null ? 'Unassessed' : points.toFixed(2) + ' base points'}</p>
    {rows(group.overrides).map((edit,i) => <p key={i}>Owner correction recorded {sourceDate(edit.recordedAt)}</p>)}
    {group.importanceUncertain === true && <p>Importance unclear; treated as preferred.</p>}
    {group.importance !== 'REQUIRED' && <p>Missing an optional skill does not exclude this vacancy.</p>}
    {alternatives.map((option,i) => <Alternative key={i} option={option} group={group} item={item}
      snapshot={snapshot} position={position} service={service}/>)}
  </>;
}
