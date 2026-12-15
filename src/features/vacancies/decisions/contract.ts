import {canonicalReasons, requestReasons, validPendingDecision} from '../../../api/released-write-validation.mjs';
import type {DecisionRequest} from '../../../api/released-write-validation.mjs';
import type {Profile} from '../../../app/navigation.ts';
import {record, strings, text} from '../api.ts';
import type {Selection} from '../selection.ts';
import type {Vacancy} from '../api.ts';
import type {ProtectedTransport} from '../../../api/transport.ts';

export type Choice = DecisionRequest['decision'];
export type Draft = {choice: Choice | ''; reasons: string[]};
export const newDraft = (choice: Draft['choice'] = ''): Draft => ({choice, reasons: []});
export const decisionLabels: Record<Choice, string> = {INTERESTED:'Interested', NOT_INTERESTED:'Not a fit', NEED_MORE_INFO:'Needs clarification'};
export const reasonLabels: Record<string, string> = {WORK_COUNTRY_UNCONFIRMED:'Work country', SALARY_UNKNOWN:'Salary',
  REMOTE_POLICY_UNKNOWN:'Remote terms', ROLE_DETAILS_UNKNOWN:'Role details', OTHER:'Other', ROLE_MISMATCH:'Role mismatch',
  SENIORITY:'Seniority', LOCATION_OR_WORK_COUNTRY:'Location or work country', REMOTE_POLICY:'Remote policy', SALARY:'Salary',
  TECH_STACK:'Tech stack', COMPANY_OR_BUSINESS_MODEL:'Company or business model'};
export const choiceLabel = (value: unknown) => Object.hasOwn(decisionLabels, text(value)) ? decisionLabels[text(value) as Choice] : 'No owner decision recorded';
export const reasonLabel = (value: string) => Object.hasOwn(reasonLabels, value) ? reasonLabels[value] : 'Other condition';
export const ownerReasons = (item: Vacancy) => Array.isArray(item.ownerReasons) ? strings(item.ownerReasons) : [text(item.ownerReason)].filter(Boolean);
export const reviewContext = (value: unknown): DecisionRequest['context'] | null => {
  const {version, hash} = record(value);
  return version === 'review-v1' && typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash) ? {version, hash} : null;
};
export function buildRequest(item: Vacancy, profile: Profile, draft: Draft, uuid: () => string): DecisionRequest {
  const context = reviewContext(item.reviewContext);
  if (!context) throw Error('The current vacancy context is unavailable. Reopen this card before saving.');
  if (!draft.choice) throw Error('Choose a decision and its reason.');
  const reasons = canonicalReasons(draft.choice, draft.reasons);
  const fields = draft.choice === 'NEED_MORE_INFO' ? {reasons} : {reason: reasons[0] ?? null};
  const request = {requestId: uuid(), profile, vacancyId:item.vacancyId, context, decision:draft.choice, ...fields};
  if (!validPendingDecision(request, profile, item.vacancyId)) throw Error('Decision context is invalid.');
  return request;
}
export async function readDecisionContext(api: Pick<ProtectedTransport,'read'>, profile: Profile, vacancyId: number, signal: AbortSignal) {
  const query = new URLSearchParams({profile, source:'ALL', status:'ALL', vacancyId:String(vacancyId), limit:'1'});
  return api.read('/vacancies?' + query, payload => {
    const body = record(payload);
    const item = Array.isArray(body.items) && body.items.length === 1 ? record(body.items[0]) : {};
    if (body.profile !== profile || item.vacancyId !== vacancyId || typeof item.title !== 'string' || !reviewContext(item.reviewContext)) {
      throw Error('The selected vacancy context is unavailable. The saved request is retained.');
    }
    return {...item, vacancyId, title:item.title};
  }, signal);
}
export function applyReceipt(item: Vacancy, request: DecisionRequest, receipt: unknown): Vacancy {
  return {...item, reviewed:true, ownerDecision:request.decision, ownerReason:requestReasons(request)[0] ?? null,
    ownerReasons:requestReasons(request), earlierDecisionContext:request.context.hash !== reviewContext(item.reviewContext)?.hash,
    feedbackId:record(receipt).feedbackId};
}

export type HistoryEntry = {feedbackId:number; label:string; reasons:string[]; recordedAt:string};
export type HistoryPage = {items:HistoryEntry[]; nextBefore:number | null};
export function readHistory(api: Pick<ProtectedTransport,'read'>, profile: Profile, id: number, before: number | null, signal: AbortSignal) {
  const query = new URLSearchParams({history:'decisions', profile, vacancyId:String(id)});
  if (before !== null) query.set('before', String(before));
  return api.read('/vacancies?' + query, value => decodeHistory(value, before), signal);
}
export function decodeHistory(value: unknown, before: number | null): HistoryPage {
  const body = record(value);
  const invalid = () => Error('Decision history response is invalid. Retry this read.');
  if (!Array.isArray(body.items) || body.items.length > 20) throw invalid();
  let ceiling = before ?? Infinity;
  const items = body.items.map(raw => {
    const row = record(raw), id = row.feedbackId, timestamp = text(row.recordedAt);
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0 || id >= ceiling ||
        !Object.hasOwn(decisionLabels, text(row.decision)) || !Number.isFinite(Date.parse(timestamp))) throw invalid();
    if (Array.isArray(row.reasons) && strings(row.reasons).length !== row.reasons.length) throw invalid();
    const reasons = row.reasons == null ? [text(row.reason)].filter(Boolean) : strings(row.reasons);
    if (row.reasons != null && !Array.isArray(row.reasons)) throw invalid();
    ceiling = id;
    return {feedbackId:id, recordedAt:timestamp, label:choiceLabel(row.decision), reasons};
  });
  const next = body.nextBefore;
  if (next !== null && (typeof next !== 'number' || items.length === 0 || next !== ceiling)) throw invalid();
  return {items, nextBefore:next};
}

export function decisionAffectsList(selection: Selection) {
  // Current DEFAULT and SKILL_MATCH use server ranking with owner-decision admission.
  return selection.cohort === 'DECISIONS' || selection.reviewed !== 'ALL' || selection.ownerDecision !== 'ALL' ||
    (selection.cohort === 'CURRENT' && ['DEFAULT','SKILL_MATCH'].includes(selection.sort));
}
