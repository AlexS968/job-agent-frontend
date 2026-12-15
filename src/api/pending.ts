import { validPendingDecision, validSkillRequest, requestReasons, skillCanonical, skillUuid } from './released-write-validation.mjs';
import type { DecisionRequest, SkillRequest } from './released-write-validation.mjs';
import type { Profile } from '../app/navigation.ts';

const decisionPrefix = 'job-agent-pending-decision-v1:';
const skillPrefix = 'job-agent-skills-pending-v1:';
interface Identity { readonly owner: string; readonly key: string; readonly serialized: string }
export type PendingLease = Identity & (
  {kind: 'decision'; request: Readonly<DecisionRequest>} | {kind: 'skills'; request: Readonly<SkillRequest>});
function freeze(value: unknown): void {
  if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
}
export function createPendingWrites(storage: Storage, activeOwner: () => string | undefined) {
  function owner() {
    const value = activeOwner(); if (!value) throw Error('Sign in before resolving a retained request.'); return value;
  }
  function lease(key: string, kind: 'decision' | 'skills', serialized: string, profile?: Profile, vacancyId?: number): PendingLease {
    const request: unknown = JSON.parse(serialized);
    if (kind === 'decision') {
      if (serialized.length > 1024 || !validPendingDecision(request, profile ?? '', vacancyId ?? NaN)) throw Error('Saved pending decision is invalid. No write was attempted.');
      freeze(request); return Object.freeze({owner: owner(), key, kind, serialized, request});
    }
    if (!validSkillRequest(request)) throw Error('Retained assessment is invalid. No write was attempted.');
    freeze(request); return Object.freeze({owner: owner(), key, kind, serialized, request});
  }
  const retentionFailure = () => Error('Pending decision may not have been retained. Check session storage before retrying. No request was sent.');
  function decision(profile: Profile, vacancyId: number) {
    const key = decisionPrefix + encodeURIComponent(owner()) + ':' + profile + ':' + vacancyId;
    let raw: string | null;
    try { raw = storage.getItem(key); } catch { throw retentionFailure(); }
    return raw === null ? null : lease(key, 'decision', raw, profile, vacancyId);
  }
  function skills() {
    const key = skillPrefix + encodeURIComponent(owner());
    const raw = storage.getItem(key); return raw === null ? null : lease(key, 'skills', raw);
  }
  function assertCurrent(value: PendingLease) {
    if (value.owner !== owner() || storage.getItem(value.key) !== value.serialized) throw Error('The original retained request changed; no replacement was sent.');
    const current = value.kind === 'decision' ? decision(value.request.profile, value.request.vacancyId) : skills();
    if (!current || current.key !== value.key || current.serialized !== value.serialized || skillCanonical(current.request) !== skillCanonical(value.request)) throw Error('Retained request identity is invalid.');
  }
  return {
    decision, skills, assertCurrent,
    reserveDecision(request: DecisionRequest) {
      const existing = decision(request.profile, request.vacancyId); if (existing) return existing;
      if (!validPendingDecision(request, request.profile, request.vacancyId)) throw Error('Decision context is invalid.');
      let count = 0;
      try {
        for (let index = 0; index < storage.length; index++) if (storage.key(index)?.startsWith(decisionPrefix)) count++;
      } catch { throw retentionFailure(); }
      if (count >= 20) throw Error('Pending decision capacity reached.');
      const serialized = JSON.stringify(request);
      if (serialized.length > 1024) throw Error('Pending decision is too large; no request was sent.');
      const key = decisionPrefix + encodeURIComponent(owner()) + ':' + request.profile + ':' + request.vacancyId;
      try {
        storage.setItem(key, serialized);
        if (storage.getItem(key) !== serialized) throw retentionFailure();
      } catch { throw retentionFailure(); }
      return lease(key, 'decision', serialized, request.profile, request.vacancyId);
    },
    reserveSkills(request: SkillRequest) {
      if (skills()) throw Error('Resolve the retained assessment or requirement correction before another save.');
      if (!validSkillRequest(request)) throw Error('Assessment request is invalid.');
      const serialized = skillCanonical(request), key = skillPrefix + encodeURIComponent(owner());
      storage.setItem(key, serialized);
      if (storage.getItem(key) !== serialized) throw Error('Assessment could not be retained; no request was sent.');
      return lease(key, 'skills', serialized);
    },
    listDecisions(profile: Profile) {
      const prefix = decisionPrefix + encodeURIComponent(owner()) + ':' + profile + ':', found: PendingLease[] = [];
      for (let index = 0; index < storage.length; index++) {
        if (index >= 24) throw Error('Pending request storage needs review; no requests were discarded.');
        const key = storage.key(index);
        if (key?.startsWith(prefix)) {
          const suffix = key.slice(prefix.length), id = Number(suffix);
          if (!Number.isSafeInteger(id) || id <= 0 || String(id) !== suffix) throw Error('Pending request identity needs review; no request was discarded.');
          const value = decision(profile, id);
          if (!value) throw Error('Pending request needs review; no replacement was created.');
          found.push(value);
        }
      }
      return found;
    },
    confirm(value: PendingLease, receipt: unknown) {
      assertCurrent(value);
      if (!receipt || typeof receipt !== 'object') throw Error('Save receipt is unconfirmed.');
      const saved = receipt as Record<string, unknown>;
      if (value.kind === 'decision') {
        const record = saved as Partial<DecisionRequest> & {reviewed?: unknown; feedbackId?: unknown};
        if (record.reviewed !== true || record.decision !== value.request.decision || !record.feedbackId ||
            record.context?.hash !== value.request.context.hash || JSON.stringify(requestReasons(record)) !== JSON.stringify(requestReasons(value.request))) throw Error('Decision receipt is unconfirmed.');
      } else {
        const request = value.request;
        const exact = request.action === 'skills_inventory'
          ? saved.requestId === request.requestId && saved.skillId === request.skillId && skillCanonical(saved.payload) === skillCanonical(request.payload)
          : skillCanonical(saved.request) === skillCanonical(request);
        if (saved.saved !== true || !skillUuid(saved.revision) || !exact) throw Error('Assessment receipt is unconfirmed.');
      }
      assertCurrent(value); storage.removeItem(value.key);
    },
    discardLocal(value: PendingLease) { assertCurrent(value); storage.removeItem(value.key); },
    readSort: () => storage.getItem('job-agent-vacancy-sort'),
  };
}
export type PendingWrites = ReturnType<typeof createPendingWrites>;
