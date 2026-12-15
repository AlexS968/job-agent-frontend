import type {PendingLease, PendingWrites} from '../../../api/pending.ts';
import type {ProtectedTransport} from '../../../api/transport.ts';
import type {Profile} from '../../../app/navigation.ts';
import type {Vacancy} from '../api.ts';
import {record} from '../api.ts';
import {applyReceipt, buildRequest, readDecisionContext} from './contract.ts';
import type {Draft} from './contract.ts';

export type DecisionLease = Extract<PendingLease, {kind:'decision'}>;
type Rejection = {lease:DecisionLease; refreshed?:Vacancy; previousContext?:unknown};
type Confirmation = {lease:DecisionLease; receipt:unknown};
type State = {busy?:boolean; message?:string; rejected?:Rejection; saved?:Confirmation; replacement?:Vacancy; replacementFrom?:unknown; retired?:DecisionLease; historyRevision?:number};
const empty: State = Object.freeze({});
const storageMessage = 'Saved decision storage is unavailable or needs review. No saved requests were discarded.';
const unconfirmed = 'Save is not confirmed. Retry only the original saved request.';
const rejectedMessage = 'The saved request has stale or conflicting context. Refresh the current vacancy and saved decision before retiring it.';
const changed = 'The saved request or current screen changed. Reopen the current card.';
const same = (left: DecisionLease | null, right: DecisionLease) =>
  left?.owner === right.owner && left.key === right.key && left.serialized === right.serialized;

type Options = {
  profile:Profile; api:Pick<ProtectedTransport,'read'|'submit'>; pending:PendingWrites;
  current:() => boolean; writable:() => boolean; uuid?:() => string;
};

export function createDecisions({profile, api, pending, current, writable, uuid = () => crypto.randomUUID()}: Options) {
  const states = new Map<number,State>(), listeners = new Set<() => void>();
  let version = 0, saveRevision = 0;
  const publish = () => { version++; listeners.forEach(listener => listener()); };
  const state = (id: number) => states.get(id) ?? empty;
  const set = (id: number, patch: Partial<State>) => { states.set(id, {...state(id), ...patch}); publish(); };
  const readLease = (id: number) => {
    const lease = pending.decision(profile,id);
    if (lease && lease.kind !== 'decision') throw Error(storageMessage);
    return lease;
  };
  function ensureWrite() {
    if (!current() || !writable()) throw Error('Decision saving is unavailable in this session or profile.');
  }
  function check(lease: DecisionLease) {
    if (!current() || lease.request.profile !== profile || !same(readLease(lease.request.vacancyId), lease)) throw Error(changed);
    pending.assertCurrent(lease);
  }
  function retained(id:number) {
    if (!current()) return {lease:null, error:''};
    try { return {lease:readLease(id), error:''}; }
    catch { return {lease:null, error:storageMessage}; }
  }
  async function submit(lease: DecisionLease) {
    const id = lease.request.vacancyId;
    ensureWrite();
    check(lease);
    set(id,{busy:true,message:'Saving decision…',rejected:undefined});
    try {
      const receipt = await api.submit(lease);
      if (!current()) return;
      saveRevision++;
      set(id,{saved:{lease,receipt}, historyRevision:saveRevision, message:'Decision saved. Earlier decisions remain in history.'});
    } catch (error) {
      if (!current()) return;
      const failure = record(error);
      if (failure.code === 'WRITE_UNCONFIRMED' && failure.status === 409 && same(retained(id).lease, lease)) {
        set(id,{rejected:{lease},message:rejectedMessage});
      } else set(id,{message:unconfirmed});
    } finally { set(id,{busy:false}); }
  }
  function actionError(id:number, error:unknown) {
    if (current()) set(id,{message:error instanceof Error && error.name !== 'SyntaxError' && error.name !== 'SecurityError' ?
      error.message : storageMessage});
  }
  function actionable(id:number) {
    if (state(id).busy) return false;
    ensureWrite();
    if (retained(id).error) throw Error(storageMessage);
    return true;
  }
  async function save(item: Vacancy, draft: Draft) {
    const id = item.vacancyId;
    try {
      if (!actionable(id)) return;
      if (readLease(id)) {
        set(id,{message:'An earlier saved request already exists. Review it, then choose Retry saved request.'});
        return;
      }
      const request = buildRequest(item, profile, draft, uuid);
      const lease = pending.reserveDecision(request);
      if (lease.kind !== 'decision' || lease.serialized !== JSON.stringify(request)) {
        set(id,{message:'An earlier saved request already exists. Review it, then choose Retry saved request.'});
        return;
      }
      await submit(lease);
    } catch (error) { actionError(id, error); }
  }
  async function retry(lease: DecisionLease) {
    const id = lease.request.vacancyId;
    try {
      if (!actionable(id)) return;
      if (same(state(id).rejected?.lease ?? null, lease)) throw Error(rejectedMessage);
      await submit(lease);
    } catch (error) { actionError(id, error); }
  }
  async function recover(lease: DecisionLease, signal: AbortSignal) {
    check(lease);
    const item = await readDecisionContext(api, profile, lease.request.vacancyId, signal);
    signal.throwIfAborted();
    check(lease);
    return item;
  }
  async function refresh(item:Vacancy, signal:AbortSignal) {
    const id = item.vacancyId;
    if (!actionable(id)) throw Error('A decision operation is already in progress.');
    const rejected = state(id).rejected;
    if (!rejected) throw Error(changed);
    const token = {lease:rejected.lease, previousContext:record(item.reviewContext).hash};
    set(id,{rejected:token,message:rejectedMessage});
    const refreshed = await recover(token.lease, signal);
    ensureWrite();
    if (state(id).rejected !== token) throw Error(changed);
    set(id,{rejected:{...token,refreshed},message:'Current context and latest saved decision refreshed.'});
    return refreshed;
  }
  function retire(id:number) {
    try {
      if (!actionable(id)) return;
      const rejection = state(id).rejected;
      if (!rejection?.refreshed) throw Error('Refresh the current decision before retiring the saved request.');
      check(rejection.lease);
      pending.discardLocal(rejection.lease);
      set(id,{rejected:undefined, replacement:rejection.refreshed, replacementFrom:rejection.previousContext, saved:undefined, retired:rejection.lease,message:'Rejected local request retired. Earlier server history remains available.'});
    } catch (error) { actionError(id, error); }
  }
  function card(item:Vacancy) {
    const {saved,replacement,replacementFrom} = state(item.vacancyId);
    // Keep an authoritative newer list projection if it already supersedes our receipt.
    if (saved && typeof item.feedbackId === 'number' && typeof record(saved.receipt).feedbackId === 'number' &&
        item.feedbackId > (record(saved.receipt).feedbackId as number)) return item;
    if (saved) return applyReceipt(item,saved.lease.request,saved.receipt);
    return replacement && replacementFrom === record(item.reviewContext).hash ? replacement : item;
  }
  return {
    profile,api,state,card,retained,save,retry,recover,refresh,retire,
    canWrite:() => current() && writable(),
    getSnapshot:() => version, saveRevision:() => saveRevision,
    subscribe(listener:() => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    list() {
      if (!current()) return {leases:[] as DecisionLease[], error:''};
      try {
        return {leases:pending.listDecisions(profile).filter((lease):lease is DecisionLease => lease.kind === 'decision'),error:''};
      } catch { return {leases:[] as DecisionLease[],error:storageMessage}; }
    },
  };
}
export type Decisions = ReturnType<typeof createDecisions>;
