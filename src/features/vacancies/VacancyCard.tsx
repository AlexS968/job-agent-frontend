import {useEffect, useState} from 'react';
import type {ProtectedTransport} from '../../api/transport.ts';
import type {Profile} from '../../app/navigation.ts';
import {number, readDetails, record, rows, startRead, strings, text} from './api.ts';
import type {ReadState, RecordValue, Vacancy} from './api.ts';
import {availability, cardDate, cleanEvidence, comparisonLines, dateDetails, exclusionText, pay, readable, safeLink, salaryNotes, sourceDate} from './presentation.ts';

const decisions: Record<string, string> = {INTERESTED: 'Interested', NOT_INTERESTED: 'Not a fit', NEED_MORE_INFO: 'Needs clarification'};
const reasons: Record<string, string> = {WORK_COUNTRY_UNCONFIRMED:'Work country', SALARY_UNKNOWN:'Salary', REMOTE_POLICY_UNKNOWN:'Remote terms',
  ROLE_DETAILS_UNKNOWN:'Role details', OTHER:'Other', ROLE_MISMATCH:'Role mismatch', SENIORITY:'Seniority',
  LOCATION_OR_WORK_COUNTRY:'Location or work country', REMOTE_POLICY:'Remote policy', SALARY:'Salary', TECH_STACK:'Tech stack',
  COMPANY_OR_BUSINESS_MODEL:'Company or business model'};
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

function ExclusionEvidence({reason}: {reason: RecordValue}) {
  if (reason.state !== 'CURRENT') return <Lines values={comparisonLines(reason)}/>;
  const blockers = rows(reason.items).filter(group => group.importance === 'REQUIRED' && group.eligibility === 'BLOCKER');
  return <section aria-label="Mandatory Skills evidence">
    {blockers.map((group, index) => <div className="comparison-entry" key={index}>
      <p>{rows(group.alternatives).map(option => text(option.name)).join(' or ')} · Required · Blocker</p>
      {rows(group.alternatives).map((option, i) => {
        const id = text(option.id);
        const fact = record(group.assessed)[id];
        const assessment = fact == null ? 'Not assessed' : typeof fact === 'object' ?
          Object.values(record(fact)).filter(value => value != null && typeof value !== 'object').map(String).join(' · ') :
          String(fact);
        return <Lines key={i} values={['Your assessment: ' + assessment +
          ' · Target ' + (number(option.target) ?? 'unknown') + ' · Eligibility floor ' + (number(option.floor) ?? 'unknown'),
          readable(record(group.qualificationReasons)[id]), ...rows(option.evidence).map(quote => text(quote.text)), ...strings(option.notes)]}/>;
      })}
    </div>)}
  </section>;
}

type DetailResult = Awaited<ReturnType<typeof readDetails>>;
export function DetailContent({result}: {result: DetailResult}) {
  const {item, updated, reason} = result;
  const explanation = record(item.explanation), dates = record(item.dateFacts);
  return <>
    {updated && <p role="status">Vacancy or Skills context updated. These details describe the current observation, not the earlier exclusion reason.</p>}
    <Lines values={[exclusionText(reason?.skillsExclusion ?? item.skillsExclusion), ...comparisonLines(item.comparison)]}/>
    {reason && (record(reason.skillsExclusion).excluded === true || record(item.skillsExclusion).excluded === true) &&
      <ExclusionEvidence reason={reason}/>}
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

function DetailsRead({item, profile, api, onCurrent}: {
  item: Vacancy; profile: Profile; api: Pick<ProtectedTransport, 'read'>; onCurrent: (item: Vacancy) => void;
}) {
  const [request, setRequest] = useState({offset: 0, attempt: 0});
  const [state, setState] = useState<ReadState<DetailResult>>({});
  const [result, setResult] = useState<DetailResult>();
  const {offset, attempt} = request;
  useEffect(() => startRead(signal => readDetails(api, profile, item, signal, offset), next => {
    setState(next);
    if (!next.data) return;
    const incoming = next.data;
    const reason = incoming.reason;
    setResult(previous => {
      if (!offset || incoming.updated || !reason || !previous?.reason ||
          previous.reason.identity !== reason.identity) return incoming;
      return {...incoming, reason: {...reason, items: [...rows(previous.reason.items), ...rows(reason.items)]}};
    });
    if (incoming.updated) onCurrent(incoming.item);
  }, true), [api, profile, item, onCurrent, offset, attempt]);
  function read(nextOffset: number) {
    setState({});
    setRequest(previous => ({offset: nextOffset, attempt: previous.attempt + 1}));
  }
  const next = number(result?.reason?.nextOffset);
  return <>
    {result && state.data && <DetailContent result={result}/>}
    {state.error && <><p role="status">{state.error}</p><button type="button" onClick={() => read(offset)}>Retry details</button></>}
    {!state.data && !state.error && <p role="status">Loading stored details…</p>}
    {state.data && next !== null && <button type="button" onClick={() => read(next)}>More Skills evidence</button>}
    {result?.updated && !result.reason && <p>Close and reopen Details to read evidence for the refreshed card.</p>}
  </>;
}

export function CardSummary({item, profile}: {item: Vacancy; profile: Profile}) {
  const facts = record(item.sourceFacts), explanation = record(item.explanation);
  const storedReasons = Array.isArray(item.ownerReasons) ? strings(item.ownerReasons) : [text(item.ownerReason)].filter(Boolean);
  const decision = decisions[text(item.ownerDecision)] ?? 'No saved decision';
  const posting = safeLink(item.url);
  const location = cleanEvidence(item.advertisedLocation || item.location) || directions[text(item.advertisedDirection)] || 'Location not established';
  const arrangement = arrangements[text(item.workingArrangement)] || text(facts.arrangement) || 'Arrangement not established';
  const toCheck = [...new Set(strings(item.unknowns).map(code => unknowns[code] ?? 'Other condition'))];
  return <>
    <p className="decision-badge">{decision}{storedReasons.length ? ': ' + storedReasons.map(code => reasons[code] ?? 'Other condition').join(' · ') : ''} · {country(profile)}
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

export function VacancyCard({item, profile, api, suspended}: {
  item: Vacancy; profile: Profile; api: Pick<ProtectedTransport, 'read'>; suspended: boolean;
}) {
  const [card, setCard] = useState(item);
  const [opened, setOpened] = useState<Vacancy | null>(null);
  const application = safeLink(card.applicationUrl);
  const needsRead = Boolean(card.skillsExclusion || card.detailsAvailable ||
    (record(card.sourceFacts).version && !record(card.sourceFacts).detail));
  return <article className="vacancy-card">
    <CardSummary item={card} profile={profile}/>
    <details onToggle={event => { if (event.target === event.currentTarget) setOpened(event.currentTarget.open ? card : null); }}>
      <summary>{opened ? 'Collapse' : 'Details'}</summary>
      {opened && !suspended && (needsRead ? <DetailsRead item={opened} profile={profile} api={api} onCurrent={setCard}/> :
        <DetailContent result={{item: opened, updated: false, reason: null}}/>)}
    </details>
    {application && <a href={application} target="_blank" rel="noopener noreferrer">Apply on the advertised application site</a>}
    {!safeLink(card.url) && <p>Posting link is unavailable in the saved evidence.</p>}
  </article>;
}
