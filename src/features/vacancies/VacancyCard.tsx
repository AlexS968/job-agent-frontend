import {useLayoutEffect, useState, useSyncExternalStore} from 'react';
import type {ReactNode} from 'react';
import {ComparisonEvidence} from './comparison/Comparison.tsx';
import {AdvisoryDetails} from './comparison/Advisory.tsx';
import {comparisonContext} from './comparison/evidence.ts';
import type {Evidence} from './comparison/evidence.ts';
import {detailsFailure,staleCard,transitionDetails} from './comparison/details.ts';
import type {DetailResult} from './comparison/details.ts';
import type {Overrides} from './comparison/override.ts';
import {choiceLabel, ownerReasons, reasonLabel} from './decisions/contract.ts';
import type {ProtectedTransport} from '../../api/transport.ts';
import type {Profile} from '../../app/navigation.ts';
import {readDetails, record, rows, startRead, strings, text} from './api.ts';
import type {ReadState, Vacancy} from './api.ts';
import {availability, cardDate, cleanEvidence, comparisonLines, dateDetails, exclusionText, pay, readable, safeLink, salaryNotes, sourceDate} from './presentation.ts';

const unknowns: Record<string, string> = {...salaryNotes, SALARY_UNKNOWN:'Salary', WORK_ELIGIBILITY_UNCONFIRMED:'Work country',
  SOURCE_COUNTRY_UNRESOLVED:'Work country', CONFLICTING_COUNTRY_ELIGIBILITY:'Conflicting work-country terms',
  REMOTE_POLICY_UNKNOWN:'Remote terms', ROLE_NOT_ESTABLISHED:'Role details', ROLE_CANDIDATE_UNCERTAIN:'Role details', CONTRACT_UNKNOWN:'Contract'};
const sources: Record<string, string> = {LINKEDIN: 'LinkedIn alert', HIMALAYAS: 'Himalayas', CAREER_BOARDS: 'Verified company career board'};
const directions: Record<string, string> = {GERMANY:'Germany', AUSTRIA:'Austria', REMOTE_EUROPE:'Remote Europe', REMOTE_WORLDWIDE:'Remote Worldwide'};
const arrangements: Record<string, string> = {REMOTE:'Remote', HYBRID:'Hybrid', ONSITE:'On-site'};
export const country = (profile: Profile) => profile === 'alex-de' ? 'Germany' : 'Austria';

function Lines({values}: {values: string[]}) {
  return <>{values.filter(Boolean).map((value, index) => <p key={index}>{value}</p>)}</>;
}
function EvidenceFacts({item}: {item: Vacancy}) {
  const facts = record(item.sourceFacts), groups = record(facts.skillGroups);
  const conditions = [...new Set(strings(facts.conditions))];
  const quotes = [
    ...rows(facts.skills).map(skill => ({quote: text(skill.evidence), label: text(skill.requirement)})),
    ...rows(facts.skillCandidates).map(skill => ({quote: text(skill.evidence), label: 'Unverified source name: ' + text(skill.name)})),
    ...rows(facts.unparsedRequirements).map(entry => ({quote: text(entry.text), label: 'Requirement text'})),
  ];
  const seen = new Set<string>();
  const distinct = quotes.flatMap(({quote, label}) => {
    const key = quote.replace(/\s+/g, ' ').trim().toLowerCase();
    if (!key || seen.has(key)) return [];
    seen.add(key);
    return [label + ': ' + quote];
  });
  return <Lines values={[
    facts.salaryEvidence ? 'Source pay evidence: ' + text(facts.salaryEvidence) : '',
    ...['REQUIRED', 'PREFERRED', 'MENTIONED'].flatMap(key => {
      const names = [...new Set(strings(groups[key]))];
      return names.length ? [readable(key) + ': ' + names.join(', ')] : [];
    }),
    facts.remoteEvidence ? 'Source remote terms: ' + text(facts.remoteEvidence) : '',
    strings(facts.locationRestrictions).length ? 'Countries reported by source: ' + strings(facts.locationRestrictions).join(', ') : '',
    ...conditions, ...distinct,
    facts.skillCandidatesTruncated || facts.unparsedRequirementsTruncated ? 'Additional source records remain in the stored observation.' : '',
    text(facts.description),
  ]}/>;
}

export function DetailContent({result, evidence, service, showEvidence = true}: {
  result:DetailResult; evidence?:Evidence; service?:Overrides; showEvidence?:boolean;
}) {
  const {item, updated, reason} = result;
  const explanation = record(item.explanation), dates = record(item.dateFacts);
  return <>
    {updated && <p role="status">Vacancy or Skills context updated. These details describe the current observation, not the earlier exclusion reason.</p>}
    <Lines values={[exclusionText(reason?.skillsExclusion ?? item.skillsExclusion), ...comparisonLines(reason ?? item.comparison)]}/>
    {showEvidence && reason && <ComparisonEvidence item={item} reason={reason} evidence={evidence} service={service}/>}
    <Lines values={[explanation.assessment, explanation.relevance, explanation.countryEvidence,
      ...strings(explanation.exclusions), ...strings(explanation.questions), explanation.nextAction].map(cleanEvidence)}/>
    <p>Facts are source claims and may be unverified. Advertised location and worldwide remote scope do not establish personal work authorization.</p>
    {text(item.descriptionExcerpt) && <><p>{text(item.descriptionExcerpt)}</p><p>{item.descriptionSource === 'SUMMARY_FALLBACK' ?
      'Source summary; full description unavailable.' : 'Stored excerpt; inspect the original posting for the full text.'}</p></>}
    <EvidenceFacts item={item}/>
    <Lines values={dateDetails(item)}/>
    <details><summary>Date and availability evidence</summary>
      <Lines values={rows(dates.publicationEvidence).map(evidence => [
        'Source ' + (text(evidence.namespace) || 'unknown'), 'field ' + (text(evidence.field) || 'unknown'),
        text(evidence.wording) || text(evidence.value) || 'unknown',
        'precision ' + (readable(evidence.precision) || 'unknown'), 'observed ' + sourceDate(evidence.observedAt),
        text(evidence.relativeWording), readable(evidence.comparisonStatus), text(evidence.reportedWording),
      ].filter(Boolean).join(' · '))}/>
      {record(dates.availability).namespace != null && <p>Availability source {text(record(dates.availability).namespace)} · {readable(record(dates.availability).basis)}</p>}
      {dates.publicationDisagreement === true && <p>Stored publication claims cannot be reconciled; no publication update is inferred.</p>}
    </details>
    {(item.summaryTruncated === true || item.descriptionTruncated === true) && <p>Some display text was shortened. The original posting remains the source of the full text.</p>}
  </>;
}

type Mark = ReturnType<Overrides['mark']>;
type DetailsState = {result:DetailResult; evidence?:Evidence; stamp?:number};
function DetailsRead({item, profile, api, onCurrent, service, mark}: {
  item: Vacancy; profile: Profile; api: Pick<ProtectedTransport, 'read'>;
  onCurrent: (item: Vacancy) => void; service?:Overrides; mark:Mark;
}) {
  const [request, setRequest] = useState({offset:0,attempt:0,base:undefined as Evidence|undefined,anchor:item});
  const [state,setState] = useState<ReadState<DetailResult>>({});
  const [result,setResult] = useState<DetailsState>();
  const [invalid,setInvalid] = useState(false);
  const [refreshFrom,setRefreshFrom] = useState(item);
  const {offset,attempt,base,anchor} = request;
  const source = comparisonContext(anchor).sourceId;

  useLayoutEffect(() => {
    const ticket = service?.beginRead() ?? 0;
    const captured = service?.mark(item.vacancyId,source)?.stamp;
    return startRead(async signal => {
      try { return {incoming:await readDetails(api,profile,anchor,signal,offset)}; }
      catch (error) { return {failure:detailsFailure(error)}; }
    }, next => {
      if (captured !== service?.mark(item.vacancyId,source)?.stamp) return;
      const response = next.data;
      if (!response) return;
      if (response.failure) {
        const {hide,reason,message} = response.failure;
        if (hide) {setResult(undefined);onCurrent(staleCard(anchor));}
        setInvalid(reason === 'malformed');
        setState({error:message});
        return;
      }
      const incoming = response.incoming;
      setState({data:incoming});
      const transition = transitionDetails(incoming,profile,offset,base);
      if (transition.kind === 'invalidated') {
        setInvalid(true);setResult(undefined);setRefreshFrom(transition.anchor);onCurrent(transition.card);return;
      }
      if (service && !service.observe(transition.card,profile,ticket)) {
        setInvalid(true);setResult(undefined);return;
      }
      const stamp = service?.mark(item.vacancyId,comparisonContext(transition.card).sourceId)?.stamp;
      setInvalid(false);setRefreshFrom(transition.anchor);
      setResult({result:incoming,evidence:transition.evidence,stamp});
      if (incoming.updated || captured !== undefined || incoming.reason) onCurrent(transition.card);
    },true);
  },[api,profile,item,onCurrent,service,source,offset,attempt,base,anchor]);

  function read(nextOffset:number, previous?:Evidence) {
    setState({});setRequest(current => ({offset:nextOffset,attempt:current.attempt+1,base:previous,anchor:refreshFrom}));
  }
  const visible = result && result.stamp === mark?.stamp && !invalid ? result : undefined;
  return <DetailsView visible={visible} loading={!state.error && !state.data}
    conflict={invalid || Boolean(mark && result?.stamp !== mark.stamp && !state.error)} error={state.error}
    locked={mark?.status === 'submitting'} service={service} profile={profile}
    refresh={() => read(0)} retry={() => visible ? read(offset,base) : read(0)} more={offset => read(offset,visible?.evidence)}/>;
}

export function DetailsView({visible,loading,conflict,error,locked,service,profile,refresh,retry,more}: {
  visible?:DetailsState;loading:boolean;conflict:boolean;error?:string;locked?:boolean;service?:Overrides;profile?:Profile;
  refresh:()=>void;retry:()=>void;more:(offset:number)=>void;
}) {
  const valid = conflict ? undefined : visible;
  const next = valid?.evidence?.next;
  return <>
    {valid && <DetailContent result={valid.result} evidence={valid.evidence} service={service}/>}
    {valid && service && profile && <AdvisoryDetails key={`${valid.result.item.vacancyId}:${comparisonContext(valid.result.item).sourceId}`} item={valid.result.item} profile={profile} service={service}/>}
    {conflict && <p role="status">Comparison context changed or is pending. Refresh comparison before using evidence.</p>}
    {error && <p role="status">{error}</p>}
    {loading && !conflict && <p role="status">{valid ? 'Loading more Skills evidence…' : 'Loading stored details…'}</p>}
    {conflict ? <button type="button" disabled={locked} onClick={refresh}>Refresh comparison</button> :
      error ? <button type="button" onClick={retry}>Retry details</button> :
      next != null ? <button type="button" disabled={loading} onClick={() => more(next)}>More Skills evidence</button> : null}
  </>;
}

export function CardSummary({item, profile}: {item: Vacancy; profile: Profile}) {
  const facts = record(item.sourceFacts), explanation = record(item.explanation);
  const storedReasons = ownerReasons(item);
  const decision = item.ownerDecision ? choiceLabel(item.ownerDecision) : 'No saved decision';
  const posting = safeLink(item.url);
  const location = cleanEvidence(item.advertisedLocation || item.location) || directions[text(item.advertisedDirection)] || 'Location not established';
  const arrangement = arrangements[text(item.workingArrangement)] || text(facts.arrangement) || 'Arrangement not established';
  const toCheck = [...new Set(strings(item.unknowns).map(code => unknowns[code] ?? 'Other condition'))];
  return <>
    <p className="decision-badge">{decision}{storedReasons.length ? ': ' + storedReasons.map(reasonLabel).join(' · ') : ''} · {country(profile)}
      {item.cohort === 'HISTORICAL' && ' · Historical observation'}{item.earlierDecisionContext === true && ' · Earlier version of this vacancy or profile'}</p>
    <h3>{posting ? <a href={posting} target="_blank" rel="noopener noreferrer">{item.title}</a> : item.title}</h3>
    <p className="employer">{text(item.employer) || 'Employer not established'} (source claim) · {sources[text(item.source)] ?? 'Stored source'}</p>
    <div className="card-facts"><Lines values={[location, [arrangement, text(facts.contract), text(facts.workload)].filter(Boolean).join(' · '), pay(item), cardDate(item)]}/></div>
    {item.skillsExclusion != null && <p className="skills-exclusion">{exclusionText(item.skillsExclusion)}</p>}
    <section className="skills-comparison" aria-label="Skills comparison"><Lines values={comparisonLines(item.comparison)}/></section>
    <p className="assessment">{item.decision === 'EXCLUDED' ? 'Outside criteria: ' + strings(explanation.exclusions).join(' ') :
      (text(explanation.decisionLabel) || 'No current assessment') + (toCheck.length ? ' · To check: ' + toCheck.join(' · ') : '')}</p>
    {item.countryEligibility != null && <p>Work country: {readable(item.countryEligibility)}</p>}
    <p>{availability(item)}</p>
    {['UNCERTAIN', 'REVIEW', 'EXHAUSTED', 'RETRYABLE_FAILURE'].includes(text(item.acquisitionStatus)) &&
      <p className="warning">Description acquisition needs attention. See Source report.</p>}
  </>;
}

export function VacancyCard({item, profile, api, suspended, decision, decorate = value => value, overrides}: {
  item: Vacancy; profile: Profile; api: Pick<ProtectedTransport, 'read'>; suspended: boolean;
  decision?: (item: Vacancy) => ReactNode; decorate?: (item: Vacancy) => Vacancy; overrides?:Overrides;
}) {
  const [refreshed,onCurrent] = useState<Vacancy>();
  useSyncExternalStore(overrides?.subscribe ?? noSubscribe,overrides?.getSnapshot ?? noVersion,overrides?.getSnapshot ?? noVersion);
  const raw = refreshed ?? item;
  const card = decorate(raw);
  const context = comparisonContext(card), mark = overrides?.mark(card.vacancyId,context.sourceId);
  const covered = overrides?.covers(raw,profile) ?? true;
  const summary = covered ? card : staleCard(card);
  const [decisionOpen, openDecision] = useState(false);
  const [opened, setOpened] = useState<Vacancy | null>(null);
  const application = safeLink(card.applicationUrl);
  const needsRead = Boolean(context.sourceId || card.skillsExclusion || card.detailsAvailable ||
    (record(card.sourceFacts).version && !record(card.sourceFacts).detail));
  return <article className="vacancy-card" data-vacancy-id={item.vacancyId} tabIndex={-1}>
    <CardSummary item={summary} profile={profile}/>
    {mark && mark.status !== 'retired' && (!covered || mark.status === 'unconfirmed') && <p role="status">{correctionStatus[mark.status]}</p>}
    <details onToggle={event => { if (event.target === event.currentTarget) setOpened(event.currentTarget.open ? card : null); }}>
      <summary>{opened ? 'Collapse' : 'Details'}</summary>
      {opened && !suspended && (needsRead ? <DetailsRead item={opened} profile={profile} api={api} onCurrent={onCurrent} service={overrides} mark={mark}/> :
        <DetailContent result={{item: opened, updated: false, reason: null}}/>)}
    </details>
    {decision && !suspended && <details onToggle={event => { if (event.target === event.currentTarget) openDecision(event.currentTarget.open); }}>
      <summary>Decide</summary>{decisionOpen && decision(card)}</details>}
    {application && <a href={application} target="_blank" rel="noopener noreferrer">Apply on the advertised application site</a>}
    {!safeLink(card.url) && <p>Posting link is unavailable in the saved evidence.</p>}
  </article>;
}

const noSubscribe = () => () => {};
const noVersion = () => 0;
const correctionStatus:Record<NonNullable<Mark>['status'],string> = {
  submitting:'Sending correction. Comparison needs refreshing.',
  saved:'Correction saved. Comparison may remain pending until recalculated.',
  unconfirmed:'Correction not confirmed. The original request remains in the shared Skills slot.',
  retired:'',
  resolved:'Saved local request was reconciled. Refresh comparison to confirm current evidence.',
  changed:'Requirement context changed. Refresh comparison before correcting it.',
};
