import {useEffect, useRef, useState, useSyncExternalStore} from 'react';
import {decisionReasons, requestReasons} from '../../../api/released-write-validation.mjs';
import {startRead} from '../api.ts';
import type {ReadState, Vacancy} from '../api.ts';
import {sourceDate} from '../presentation.ts';
import {choiceLabel, decisionLabels, newDraft, ownerReasons, readHistory, reasonLabel, reviewContext} from './contract.ts';
import type {Choice, Draft, HistoryEntry, HistoryPage} from './contract.ts';
import type {Decisions} from './coordinator.ts';

const choices = Object.keys(decisionReasons) as Choice[];
export function SavedDecision({item}: {item:Vacancy}) {
  const reasons = ownerReasons(item);
  return <p>{choiceLabel(item.ownerDecision)}
    {reasons.length > 0 && ' — ' + reasons.map(reasonLabel).join(' · ')}
    {item.earlierDecisionContext === true && ' (recorded for an earlier or legacy context)'}</p>;
}
function DecisionFields({draft, update, disabled}: {draft:Draft; update:(draft:Draft)=>void; disabled:boolean}) {
  const {choice,reasons} = draft;
  return <fieldset disabled={disabled}>
    <legend>Decision and reasons</legend>
    <label>Decision <select value={choice} onChange={event => {
      const value = event.target.value as Choice;
      update(newDraft(choices.includes(value) ? value : ''));
    }}><option value="">Choose a decision</option>{choices.map(value => <option key={value} value={value}>{decisionLabels[value]}</option>)}</select></label>
    {choice === 'NOT_INTERESTED' && <label>Reason <select value={reasons[0] ?? ''}
      onChange={event => update({...draft,reasons:event.target.value ? [event.target.value] : []})}>
      <option value="">Choose a reason</option>{decisionReasons.NOT_INTERESTED.map(value => <option key={value} value={value}>{reasonLabel(value)}</option>)}
    </select></label>}
    {choice === 'NEED_MORE_INFO' && <fieldset><legend>Clarification reasons — select one or more</legend>
      {decisionReasons.NEED_MORE_INFO.map(value => <label key={value}>
        <input type="checkbox" checked={reasons.includes(value)} onChange={event => {
          update({...draft,reasons:event.target.checked ? [...reasons,value] : reasons.filter(reason => reason !== value)});
        }}/>{reasonLabel(value)}
      </label>)}
    </fieldset>}
  </fieldset>;
}

export function HistoryView({items, loaded, loading, error, next, read}: {
  items:HistoryEntry[]; loaded:boolean; loading:boolean; error:string; next:number|null; read:(before:number|null)=>void;
}) {
  return <section aria-label="Decision history">
    {loaded && !items.length && <p>No decision history recorded.</p>}
    {items.map(item => <p key={item.feedbackId}>{sourceDate(item.recordedAt)} — {item.label}
      {item.reasons.length > 0 && ' — ' + item.reasons.map(reasonLabel).join(' · ')}</p>)}
    {loading && <p role="status">Loading decision history…</p>}
    {error && <p role="status">{error}</p>}
    {next !== null && <button type="button" disabled={loading} onClick={() => read(next)}>More decision history</button>}
    <button type="button" disabled={loading} onClick={() => read(null)}>{loaded ? 'Reload decision history' : 'Decision history'}</button>
  </section>;
}
function DecisionHistory({service,id}: {service:Decisions;id:number}) {
  const [history,setHistory] = useState<HistoryPage>();
  const [error,setError] = useState('');
  const [attempt,setAttempt] = useState<{before:number|null}>();
  useEffect(() => {
    if (!attempt) return;
    return startRead(signal => readHistory(service.api,service.profile,id,attempt.before,signal), next => {
      const page = next.data;
      if (page) setHistory(previous => ({...page, items:attempt.before === null ? page.items : [...(previous?.items ?? []),...page.items]}));
      setError(next.error ?? '');
      setAttempt(undefined);
    });
  }, [attempt,id,service]);
  return <HistoryView items={history?.items ?? []} loaded={Boolean(history)} next={history?.nextBefore ?? null}
    loading={Boolean(attempt)} error={error} read={before => {setError('');setAttempt(current => current ?? {before});}}/>;
}

export function DecisionEditor({item,service}: {item:Vacancy;service:Decisions}) {
  const [draft,setDraft] = useState<Draft>(newDraft);
  const [local,setLocal] = useState('');
  const [refresh,setRefresh] = useState<ReadState<Vacancy>>({});
  const refreshCancel = useRef<(() => void) | null>(null);
  useEffect(() => () => refreshCancel.current?.(), []);
  useSyncExternalStore(service.subscribe,service.getSnapshot,service.getSnapshot);
  const id = item.vacancyId, view = service.state(id), {lease,error} = service.retained(id);
  const rejected = lease && view.rejected?.lease.serialized === lease.serialized ? view.rejected : undefined;
  const enabled = service.canWrite();
  const shown = lease ? {choice:lease.request.decision,reasons:requestReasons(lease.request)} : draft;
  const status = local || view.message || (lease ? 'An unconfirmed decision is retained in this tab.' : '');
  function refreshContext() {
    if (refreshCancel.current) return;
    setRefresh({}); setLocal('Reading the current vacancy and latest saved decision…');
    refreshCancel.current = startRead(signal => service.refresh(item,signal), next => {
      refreshCancel.current = null; setRefresh(next); setLocal('');
    },true);
  }
  async function save() {
    setLocal('');
    const previous = service.state(id).saved;
    await service.save(item,draft);
    if (service.state(id).saved !== previous && service.state(id).saved && !service.retained(id).lease) setDraft(newDraft());
  }
  return <section aria-label="Your decision">
    <h3>Your decision</h3><SavedDecision item={rejected?.refreshed ?? item}/>
    {!enabled && <p>Decision saving is unavailable.</p>}
    {error && <p role="status">{error}</p>}
    {enabled && !error && (lease || reviewContext(item.reviewContext)) &&
      <DecisionFields draft={shown} update={value => {setDraft(value);setLocal('');}} disabled={Boolean(lease) || Boolean(view.busy)}/>}
    {enabled && !error && !lease && !reviewContext(item.reviewContext) && <p>The current vacancy context is unavailable for saving.</p>}
    {enabled && !error && !lease && reviewContext(item.reviewContext) && draft.choice && <>
      <button type="button" disabled={view.busy} onClick={() => void save()}>Save decision</button>
      <button type="button" disabled={view.busy} onClick={() => {
        const current = service.retained(id);
        if (!current.lease && !current.error) {setDraft(newDraft());setLocal('Selection cancelled.');}
      }}>Cancel</button>
    </>}
    {enabled && lease && !rejected && <button type="button" disabled={view.busy} onClick={() => void service.retry(lease)}>Retry saved request</button>}
    {enabled && rejected && <>
      <button type="button" disabled={Boolean(refreshCancel.current) || view.busy} onClick={refreshContext}>Refresh current context and saved decision</button>
      {rejected.refreshed && <><p>Retirement removes this rejected local retry record. Earlier server decisions and history remain.</p>
        <button type="button" onClick={() => {service.retire(id);setDraft(newDraft());setLocal('');setRefresh({});}}>Retire this rejected request and enter a new decision</button></>}
    </>}
    {(status || refresh.error) && <p role="status">{refresh.error || (refreshCancel.current ? local : status)}</p>}
    <DecisionHistory key={view.historyRevision ?? 0} service={service} id={id}/>
  </section>;
}
