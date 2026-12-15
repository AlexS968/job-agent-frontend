import type {Overrides} from '../comparison/override.ts';
import {useEffect,useState} from 'react';
import type {ReactNode} from 'react';
import {startRead} from '../api.ts';
import type {ReadState, Vacancy} from '../api.ts';
import type {DecisionLease,Decisions} from './coordinator.ts';

function RecoveryCard({service,lease,draw,overrides}: {service:Decisions; lease:DecisionLease;draw:(item:Vacancy)=>ReactNode;overrides?:Overrides}) {
  const [attempt,retry] = useState(0);
  const [state,setState] = useState<ReadState<Vacancy>>({});
  useEffect(() => {
    const ticket = overrides?.beginRead() ?? 0;
    return startRead(signal => service.recover(lease,signal), next => {
      if (next.data) overrides?.observe(next.data,service.profile,ticket);
      setState(next);
    },true);
  },[service,lease,attempt,overrides]);
  if (state.error) return <><p role="status">{state.error}</p>
    <button type="button" onClick={() => {setState({});retry(n => n + 1);}}>Retry recovery read</button></>;
  if (!state.data) return <p role="status">Loading the saved request’s current vacancy context…</p>;
  return <><p>Recovery card loaded independently of the active filters. Retry uses the original saved UUID and payload.</p>
    {draw(state.data)}</>;
}
export function RecoveryPanel({service,draw,overrides}: {service:Decisions;draw:(item:Vacancy)=>ReactNode;overrides?:Overrides}) {
  const [selected,select] = useState<DecisionLease>();
  const {leases,error} = service.list();
  const latest = selected && leases.find(lease => lease.key === selected.key && lease.serialized === selected.serialized);
  const view = selected && service.state(selected.request.vacancyId);
  const resolvedHere = selected && (view?.saved?.lease.serialized === selected.serialized ||
    view?.retired?.serialized === selected.serialized) && !leases.some(lease => lease.key === selected.key);
  const active = !error && (latest || resolvedHere) ? selected : undefined;
  if (!leases.length && !active && !error) return null;
  return <section aria-label="Saved request recovery">
    <h2>Saved request recovery</h2>
    <p>These requests belong to this evaluation profile. Recovery cards are outside the filtered list and its count.</p>
    {error && <p role="status">{error}</p>}
    {leases.map((lease,index) => <button key={lease.key} type="button" aria-pressed={active?.serialized === lease.serialized}
      onClick={() => select(lease)}>Review saved request {index + 1}</button>)}
    {active && <><button type="button" onClick={() => select(undefined)}>Close recovery card</button>
      <RecoveryCard key={active.serialized} service={service} lease={active} draw={draw} overrides={overrides}/></>}
  </section>;
}
