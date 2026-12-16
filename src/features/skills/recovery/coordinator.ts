import type {ApplicationRuntime} from '../../../app/runtime.ts';
import type {Overrides} from '../../vacancies/comparison/override.ts';
import {object} from '../api.ts';
import {inspectCurrent,permitsRetry,sameLease} from './contract.ts';
import type {SkillsLease} from './contract.ts';

type Operation = {kind:'ready';lease:SkillsLease} | {kind:'unavailable'} | {kind:'empty'};
type Outcome = {kind:'confirmed'|'unconfirmed'|'discarded'|'blocked';message:string};
const changed = 'The saved operation or active session changed. Review the current operation before continuing.';
const busy = 'This saved operation has a submission in progress.';
const unconfirmed = 'Save could not be confirmed. The original request remains available if it is still retained.';

function retryMessage(error:unknown) {
  const {status,body} = object(error) ?? {};
  const code = object(body)?.code;
  if (status === 409 || code === 'SKILLS_CONFLICT') {
    return 'The saved request conflicts with current Skills data. Review current state before deciding whether to discard the local retry record.';
  }
  if (status === 400 && code === 'SKILLS_REQUIRED_EVIDENCE') {
    return 'The requirement lacks evidence for mandatory importance. The request remains retained.';
  }
  if (status === 400) return 'The server rejected this request as invalid. Review current state or discard the local retry record.';
  if (status === 401 || status === 403) return 'Save access is unavailable. The request remains retained.';
  return unconfirmed;
}

export function createSkillsRecovery(runtime:ApplicationRuntime, overrides:Pick<Overrides,'trackRetainedRetry'|'reconcilePending'>) {
  const born = runtime.session.getSnapshot(), initial = runtime.navigation.getSnapshot();
  function current() {
    const auth = runtime.session.getSnapshot(), nav = runtime.navigation.getSnapshot();
    return Boolean(born.owner) && auth.state === 'active' && auth.owner === born.owner && auth.generation === born.generation &&
      nav.route === 'skills' && nav.generation === initial.generation;
  }
  function discover():Operation {
    if (!current()) return {kind:'empty'};
    try {
      const lease = runtime.pending.skills();
      return lease?.kind === 'skills' ? {kind:'ready',lease} : {kind:'empty'};
    } catch { return {kind:'unavailable'}; }
  }
  function check(lease:SkillsLease) {
    const saved = discover();
    if (saved.kind !== 'ready' || !sameLease(saved.lease,lease)) throw Error(changed);
    try { runtime.pending.assertCurrent(lease); }
    catch { throw Error(changed); }
  }
  const submitting = (lease:SkillsLease) => runtime.api.isSubmitting(lease);
  const canWrite = () => current() && runtime.getSnapshot().config?.feedbackEnabled === true;
  const blocked = (lease:SkillsLease) => submitting(lease) ? busy : changed;
  async function retry(lease:SkillsLease):Promise<Outcome> {
    if (!canWrite()) return {kind:'blocked',message:'Skills saving is unavailable in this session.'};
    try {
      check(lease);
      if (submitting(lease)) return {kind:'blocked',message:busy};
      if (!permitsRetry(lease)) return {kind:'blocked',message:'This saved request cannot be retried in its current form. Review it or discard the local retry record.'};
    } catch { return {kind:'blocked',message:blocked(lease)}; }
    const finish = overrides.trackRetainedRetry(lease);
    try {
      const receipt = await runtime.api.submit(lease);
      finish('saved');
      const message = object(receipt)?.replayed === true ? 'The server confirmed the earlier save.' : 'Save confirmed.';
      return {kind:'confirmed', message:lease.request.action === 'skills_v2_override'
        ? message + ' Comparison data may still be pending recalculation.' : message};
    } catch (error) {
      finish('unconfirmed');
      const saved = discover();
      const matching = saved.kind === 'ready' && sameLease(saved.lease,lease);
      return {kind:'unconfirmed',message:matching ? retryMessage(error) : unconfirmed};
    }
  }
  function discard(lease:SkillsLease):Outcome {
    try { check(lease); } catch { return {kind:'blocked',message:blocked(lease)}; }
    if (submitting(lease)) return {kind:'blocked',message:busy};
    try {
      runtime.pending.discardLocal(lease);
      if (discover().kind !== 'empty') return {kind:'blocked',message:'Local removal could not be verified. Review the saved operation.'};
      overrides.reconcilePending();
      return {kind:'discarded',message:'Local retry record removed. The server outcome remains unknown.'};
    } catch { return {kind:'blocked',message:'The browser could not remove the local retry record. Check storage before trying again.'}; }
  }
  async function readback(lease:SkillsLease,signal:AbortSignal) {
    check(lease);
    try {
      const result = await inspectCurrent(runtime.api,lease,signal);
      signal.throwIfAborted();
      check(lease);
      return result;
    } catch (error) {
      const {status,name} = object(error) ?? {};
      if (signal.aborted || name === 'AbortError') throw Error('This read was interrupted. Try reading current state again.');
      if (status === 404) {
        switch (lease.request.action) {
          case 'skills_v2_override': throw Error('The original vacancy or source context is unavailable.');
          case 'skills_v2_activate': throw Error('Skills activation status is unavailable.');
          default: throw Error('The original skill is missing or unavailable.');
        }
      }
      if (status === 401 || status === 403) throw Error('Current Skills state is unavailable for this account or profile.');
      throw Error('Current Skills state could not be verified. The read does not resolve a saved operation.');
    }
  }
  return {current,discover,canWrite,submitting,retry,discard,readback,
    writing:runtime.api.writing,subscribe:runtime.api.subscribeWrites,version:runtime.api.writeVersion};
}
export type SkillsRecovery = ReturnType<typeof createSkillsRecovery>;
