import {useLayoutEffect,useRef,useState} from 'react';
import {runRead} from '../../../api/read-lifecycle.ts';
import type {ReadState} from '../../../api/read-lifecycle.ts';
import {pendingLabel} from '../pending.ts';
import type {PendingNotice} from '../pending.ts';
import {permitsRetry,retainedDetails,sameLease} from './contract.ts';
import type {SkillsLease} from './contract.ts';
import type {SkillsRecovery} from './coordinator.ts';

type Message = {lease:SkillsLease;text:string;done:boolean};

export function DiscardConfirmation({keep,discard}: {keep:()=>void; discard:()=>void}) {
  const first = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => { first.current?.focus(); },[]);
  return <fieldset>
    <legend>Confirm local discard</legend>
    <p id="discard-consequences">This removes the exact retry record from this browser session. Any request already received by the server can
      still finish. Server history remains, and the earlier outcome may still be unknown.</p>
    <button ref={first} type="button" aria-describedby="discard-consequences" onClick={keep}>Keep saved request</button>
    <button type="button" onClick={discard}>Confirm local discard</button>
  </fieldset>;
}

export function RecoveryPanel({recovery,notice,onResolved,listLoading,onActivationRead}: {
  onActivationRead?:(loading:boolean)=>void;
  recovery:SkillsRecovery; notice:PendingNotice; listLoading:boolean; onResolved:()=>void;
}) {
  const operation = recovery.discover();
  const lease = operation.kind === 'ready' ? operation.lease : undefined;
  const [message,setMessage] = useState<Message>();
  const [activeRetry,setActiveRetry] = useState<SkillsLease>();
  const localRetry = useRef<SkillsLease|undefined>(undefined);
  const [confirmation,setConfirmation] = useState<SkillsLease>();
  const [inspection,setInspection] = useState<{lease:SkillsLease;state:ReadState<string[]>}>();
  const stopRead = useRef<() => void>(()=>{});
  const section = useRef<HTMLElement>(null),status = useRef<HTMLParagraphElement>(null);
  const busy = Boolean(activeRetry) || lease !== undefined && recovery.submitting(lease);
  const discardButton = useRef<HTMLButtonElement>(null);
  const waiting = lease?.request.action === 'skills_v2_activate' && listLoading;
  const sameConfirmation = lease !== undefined && sameLease(lease,confirmation);
  const visibleInspection = lease && inspection && sameLease(lease,inspection.lease) ? inspection.state : undefined;
  const readingActivation = lease?.request.action === 'skills_v2_activate' && Boolean(visibleInspection &&
    !visibleInspection.data && !visibleInspection.error);
  useLayoutEffect(()=>{ onActivationRead?.(readingActivation); },[onActivationRead,readingActivation]);
  const visibleMessage = message && (sameLease(lease,message.lease) || message.done && operation.kind === 'empty') ? message.text : '';
  const leaseBytes = lease?.serialized;

  useLayoutEffect(() => {
    return () => stopRead.current();
  },[recovery,leaseBytes]);

  useLayoutEffect(() => {
    if (busy || !sameConfirmation) setConfirmation(undefined);
  },[busy,sameConfirmation]);

  useLayoutEffect(() => {
    if (waiting) {
      stopRead.current();
      setInspection(undefined);
    }
  },[waiting]);

  function cleared(value:SkillsLease,text:string) {
    const active = document.activeElement;
    if (active && section.current?.contains(active)) status.current?.focus();
    setMessage({lease:value,text,done:true});
    onResolved();
  }

  async function retry(value:SkillsLease) {
    if (localRetry.current) return;
    localRetry.current = value;
    setActiveRetry(value);
    if (section.current?.contains(document.activeElement)) status.current?.focus();
    setConfirmation(undefined);
    stopRead.current();
    setInspection(undefined);
    try {
      const outcome = await recovery.retry(value);
      if (!recovery.current()) return;
      if (outcome.kind === 'confirmed') cleared(value,outcome.message);
      else setMessage({lease:value,text:outcome.message,done:false});
    } finally {
      localRetry.current = undefined;
      setActiveRetry(undefined);
    }
  }

  function discard(value:SkillsLease) {
    if (!sameLease(value,confirmation)) return;
    setConfirmation(undefined);
    stopRead.current();
    setInspection(undefined);
    const outcome = recovery.discard(value);
    if (outcome.kind === 'discarded') cleared(value,outcome.message);
    else {
      setMessage({lease:value,text:outcome.message,done:false});
      status.current?.focus();
    }
  }

  function inspect(value:SkillsLease) {
    if (waiting) return;
    stopRead.current();
    setInspection({lease:value,state:{}});
    stopRead.current = runRead(signal => recovery.readback(value,signal),state => setInspection({lease:value,state}),
      error => error instanceof Error ? error.message : 'Current Skills state is unavailable.');
  }

  const unavailable = operation.kind === 'unavailable';
  return <section ref={section} aria-label="Saved Skills operation" hidden={!lease && !unavailable && !visibleMessage && !activeRetry}
    id="skills-pending">
    <h2>{lease || unavailable ? 'Unconfirmed skill save' : 'Skills recovery'}</h2>
    <p ref={status} role="status" aria-live="polite" tabIndex={-1}>{busy ? 'Retry or submission in progress…' : visibleMessage}</p>
    {unavailable && <p>A local Skills save record needs attention. You can continue browsing.</p>}
    {lease && <>
      {notice?.kind === 'saved' && <p>{pendingLabel(notice)} · Save unconfirmed</p>}
      <ul>{retainedDetails(lease).map(line => <li key={line}>{line}</li>)}</ul>
      <button type="button" disabled={waiting} onClick={()=>inspect(lease)}>Read current server state</button>
      {waiting && <p role="status">Wait for the Skills list to finish loading before checking activation status.</p>}
      {recovery.canWrite() && permitsRetry(lease) && <button type="button" disabled={busy} onClick={()=>void retry(lease)}>Retry saved request</button>}
      {!permitsRetry(lease) && <p>The retained request is not eligible for retry in its current form.</p>}
      {!recovery.canWrite() && <p>Server writes are unavailable.</p>}
      <button ref={discardButton} type="button" disabled={busy} onClick={()=>setConfirmation(lease)}>Discard local retry record…</button>
      {sameConfirmation && !busy && <DiscardConfirmation discard={()=>discard(lease)} keep={()=>{
        setConfirmation(undefined);
        if (recovery.current() && !recovery.submitting(lease)) discardButton.current?.focus();
      }}/> }
      {visibleInspection && <div role="status">
        <p>This read does not confirm the saved request or establish whether it ran.</p>
        {visibleInspection.error ? <p>{visibleInspection.error}</p> : visibleInspection.data
          ? <ul>{visibleInspection.data.map(line => <li key={line}>{line}</li>)}</ul> : <p>Reading current Skills state…</p>}
      </div>}
    </>}
  </section>;
}
