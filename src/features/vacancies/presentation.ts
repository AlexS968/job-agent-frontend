import {number, record, rows, strings, text} from './api.ts';
import type {RecordValue, Vacancy} from './api.ts';

export const readable = (value: unknown) => text(value).replaceAll('_', ' ').toLowerCase();
export const cleanEvidence = (value: unknown) => text(value)
  .replace(/\b(?:source|observation)\s+\d+\s*,?\s*/gi, '').replace(/^location:\s*(Role work location:\s*)?/i, '').trim();

export function safeLink(value: unknown) {
  if (typeof value !== 'string' || value.length > 2048 || [...value].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

export function sourceDate(value: unknown) {
  if (typeof value !== 'string') return 'unknown';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value.split('-').reverse().join('.');
  const date = new Date(value.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00'));
  if (!Number.isFinite(date.getTime())) return 'unknown';
  const iso = date.toISOString();
  return iso.slice(0, 10).split('-').reverse().join('.') + ' · ' + iso.slice(11, 16) + ' (UTC)';
}
const updateFields = ['updatedAt', 'updated_at', 'updatedDate', 'lastModified'];
const updated = (item: Vacancy, date: RecordValue) => updateFields.includes(text(date.field)) ||
  (date.field === 'pubDate' && (item.source === 'HIMALAYAS' || date.namespace === 'himalayas'));

export function cardDate(item: Vacancy) {
  const facts = record(item.dateFacts), date = record(facts.publication);
  if (['DATE_ONLY', 'TIMESTAMP'].includes(text(date.kind)) && date.value) {
    return (updated(item, date) ? 'Updated' : 'Published') + ': ' + sourceDate(date.value) +
      (date.precision === 'PROVIDER_APPROXIMATE' ? ' (approximate)' : '');
  }
  return facts.firstStoredAt ? 'First stored: ' + sourceDate(facts.firstStoredAt) : 'Publication date not established';
}
export const salaryNotes: Record<string, string> = {
  SALARY_NOT_COMPARABLE: 'Pay is stated but cannot be compared with the profile currency or period; no conversion is assumed.',
  SALARY_EVIDENCE_UNRESOLVED: 'Source pay evidence is incomplete or conflicting; inspect Details.',
  SALARY_FACTS_UNAVAILABLE: 'Stored pay facts are unavailable; this does not mean the source omitted pay.',
};
export function pay(item: Vacancy) {
  const facts = record(item.sourceFacts), salary = record(facts.salary);
  const format = new Intl.NumberFormat('en-GB', {maximumFractionDigits: 2});
  const amounts = [...new Set([number(salary.minSalary), number(salary.maxSalary)])].flatMap(n => n === null ? [] : [format.format(n)]);
  const stated = amounts.length ? (salary.qualifier === 'AT_LEAST' ? 'from ' : '') + amounts.join('–') +
    ' ' + (text(salary.currency) || 'currency unconfirmed') + ' / ' + (text(salary.period) || 'period unconfirmed') +
    (salary.basis === 'BASE' ? ' · base salary' : '') : '';
  let note = strings(item.unknowns).find(code => Object.hasOwn(salaryNotes, code));
  if (facts.salaryStatus === 'UNAVAILABLE') note = 'SALARY_FACTS_UNAVAILABLE';
  if (['AMBIGUOUS', 'CONFLICTING'].includes(text(facts.salaryStatus))) note = 'SALARY_EVIDENCE_UNRESOLVED';
  return [stated, note && salaryNotes[note]].filter(Boolean).join(' · ') || 'Pay not established';
}

export const sections: Record<string, string> = {
  FITS: 'Fits', INSUFFICIENT_DATA: 'Insufficient data', SERIOUS_SHORTFALL: 'Serious shortfall',
  BLOCKERS: 'Blockers', OTHER: 'Other observations',
};
export function grouped(items: Vacancy[], sort: string) {
  const applies = ['DEFAULT', 'SKILL_MATCH'].includes(sort) && items.some(item => record(item.comparison).formulaVersion === 'v2.0');
  if (!applies) return [{section: '', items}];
  const groups: {section: string; items: Vacancy[]}[] = [];
  for (const item of items) {
    const comparison = record(item.comparison);
    const excluded = item.decision === 'EXCLUDED' || item.countryEligibility === 'INCOMPATIBLE' || item.candidateDecision === 'NOT_CANDIDATE';
    const candidate = text(comparison.section);
    const section = comparison.population === 'ACTIONABLE' && !excluded ?
      (Object.hasOwn(sections, candidate) ? candidate : 'INSUFFICIENT_DATA') : 'OTHER';
    const last = groups.at(-1);
    if (last?.section === section) last.items.push(item);
    else groups.push({section, items: [item]});
  }
  return groups;
}
const comparisonStates: Record<string, string> = {
  PENDING: 'Pending comparison — awaits a successful batch.', STALE: 'Comparison is stale; no current result is shown.',
  NO_EVIDENCE: 'No stored requirement evidence.', NO_SOURCE_TEXT: 'Source text unavailable.',
  OVERSIZE: 'Source text exceeds the supported bound.', FAILED: 'Comparison processing failed; no current result is available.',
  UNAVAILABLE: 'Comparison could not be loaded.', CONTEXT_CHANGED: 'Source context changed; reload this vacancy.',
};
export function comparisonLines(value: unknown): string[] {
  const data = record(value);
  if (data.state === 'UNAVAILABLE' && data.reason === 'NOT_ACTIONABLE') return ['Other observation — outside actionable skill matching.'];
  if (data.state !== 'CURRENT') return [comparisonStates[text(data.state)] ?? 'Comparison unavailable.'];
  if (data.formulaVersion === 'v2.0') {
    const score = number(data.score), coverage = number(data.coverage), potential = number(data.potential);
    const lines = [data.population === 'OTHER' ? 'Other observation' : sections[text(data.section)] ?? sections.INSUFFICIENT_DATA];
    if (data.category) lines.push('Required eligibility: ' + text(data.category) + (data.worst ? ' · ' + readable(data.worst) : ''));
    lines.push('Match with your skills: ' + (score === null ? 'No score' : Math.round(score) + '/100') + (data.preliminary ? ' · Preliminary' : ''));
    lines.push('Required coverage: ' + (coverage === null ? 'No required items' : Math.round(coverage * 100) + '%') +
      (potential === null ? '' : ' · Up to ' + Math.round(potential)));
    const losses = rows(data.largestLosses).flatMap(loss => {
      const points = number(loss.points);
      return points === null ? [] : [strings(loss.names).join(' or ') + ' (' + points.toFixed(2) + ' points)'];
    });
    if (losses.length) lines.push('Largest base-score losses: ' + losses.join(', '));
    if (data.additionalRequirementsUnknown) lines.push('Some requirement wording could not be resolved.');
    return lines;
  }
  const lines = ['Current skills comparison'], summary = record(data.summary);
  for (const [key, label] of [['REQUIRED', 'Required'], ['PREFERRED', 'Preferred'], ['UNKNOWN', 'Strength unknown']]) {
    if (!summary[key]) continue;
    const values = record(summary[key]);
    const counts = [['COVERED', 'Covered'], ['GAP', 'Gap'], ['NOT_ASSESSED', 'Needs assessment'], ['RELATED_ONLY', 'Related evidence only']];
    lines.push(label + ': ' + counts.map(([code, name]) => name + ' ' + (number(values[code]) ?? 0)).join(' · '));
  }
  if (lines.length === 1) lines.push('No scorable requirement counts established.');
  lines.push(data.additionalRequirementsUnknown || data.sourceStatus !== 'COMPLETE' ?
    'Partial or incomplete evidence — this is not coverage of every vacancy requirement.' :
    'Counts describe stored requirement groups, not a suitability score.');
  return lines;
}

const exclusionReasons: Record<string, string> = {
  NOT_ACTIVATED: 'Skills matching is not enabled.', NO_EVIDENCE: 'No current Skills evidence; not excluded by Skills.',
  REQUIREMENTS_UNAVAILABLE: 'Skills evidence is unavailable; not excluded by Skills.',
  CALCULATION_REQUIRED: 'Skills calculation pending; not excluded by Skills.',
  STALE_EVIDENCE: 'Skills calculation needs refreshing; not excluded by Skills.', NO_MANDATORY_BLOCKER: 'Not excluded by Skills.',
};
export function exclusionText(value: unknown) {
  if (!value) return '';
  const decision = record(value);
  if (decision.excluded === true) {
    const count = number(decision.blockerCount);
    return 'Excluded by Skills · ' + (count === null ? 'Mandatory requirements not met.' : count + ' mandatory requirement group(s) not met.') +
      ' Open Details for current evidence.';
  }
  return exclusionReasons[text(decision.reason)] ?? 'Skills exclusion evidence is unavailable.';
}

export function availability(item: Vacancy) {
  const evidence = record(record(item.dateFacts).availability);
  const expiry = text(item.expiresAt);
  if (expiry && Date.parse(expiry.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00')) <= Date.now()) {
    return 'Listed expiry passed: ' + sourceDate(expiry) + '; current availability unverified.';
  }
  return evidence.checkedAt && ['OPEN', 'CLOSED'].includes(text(evidence.status)) ?
    'Source-supported ' + readable(evidence.status) + ' · checked ' + sourceDate(evidence.checkedAt) : 'Availability unverified';
}

export function dateDetails(item: Vacancy) {
  const facts = record(item.dateFacts), date = record(facts.publication), evidence = record(facts.availability);
  const meaning = updated(item, date) ? 'update' : 'publication';
  let publication = meaning === 'update' ? 'Source update time unknown' : 'Publication date unknown';
  if (date.kind === 'TIMESTAMP' && date.value) publication = 'Source-reported ' + meaning + ' time: ' + sourceDate(date.value) +
    (date.precision === 'PROVIDER_APPROXIMATE' ? ' (provider-derived, approximate)' : ' (source claim, not independently verified)');
  if (date.kind === 'DATE_ONLY' && date.value) publication = 'Source-reported ' + meaning + ' date: ' + sourceDate(date.value) + ' (date only; no exact time)' +
    (date.precision === 'PROVIDER_APPROXIMATE' ? ' (provider-derived, approximate)' : '');
  if (date.kind === 'RELATIVE' && date.wording) publication = 'Source publication wording: “' + text(date.wording) + '”' +
    (date.referenceTime ? ', as observed at ' + sourceDate(date.referenceTime) : ', reference time unavailable') +
    ". Exact publication date unknown; this is not today's age.";
  if (date.kind === 'UNKNOWN' && date.explanation) publication += '. ' + text(date.explanation);
  const stored = facts.firstStoredAt ? 'First stored in Job Agent: ' + sourceDate(facts.firstStoredAt) : 'First storage time unknown';
  const received = facts.firstAlertReceivedAt ? 'First alert received: ' + sourceDate(facts.firstAlertReceivedAt) +
    (facts.latestAlertReceivedAt && facts.latestAlertReceivedAt !== facts.firstAlertReceivedAt ? '; latest alert received: ' + sourceDate(facts.latestAlertReceivedAt) : '') +
    '. Alert receipt is not publication.' : '';
  const availability = evidence.checkedAt && ['OPEN', 'CLOSED'].includes(text(evidence.status)) ?
    'Source-supported ' + readable(evidence.status) + ' as of ' + sourceDate(evidence.checkedAt) + '; not a live guarantee.' :
    'Current availability unverified. Retrieval errors, expiry and provider flags do not establish closure.';
  return [publication, stored, received, availability].filter(Boolean);
}
