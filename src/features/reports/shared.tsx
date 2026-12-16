import {useLayoutEffect,useSyncExternalStore} from 'react';
import type {ReactNode} from 'react';
import type {Section} from './reads.ts';

export function useSection<T>(section:Section<T>) {
  const state=useSyncExternalStore(section.subscribe,section.snapshot,section.snapshot);
  useLayoutEffect(()=>{
    section.load();
    return section.cancel;
  },[section]);
  return state;
}

export function ReadStatus({busy,error,loading,retry,onRetry,children}:{
  busy:boolean;error?:string;loading:string;retry:string;onRetry:()=>void;children:ReactNode;
}) {
  return <>
    <p role="status" aria-live="polite">{busy ? loading : error ?? children}</p>
    {error && <button type="button" onClick={onRetry}>{retry}</button>}
  </>;
}

export function ReportTable({label,caption,columns,children}:{
  label:string;caption:string;columns:string[];children:ReactNode;
}) {
  return <>
    <p className="scroll-hint">Scroll within wide tables to see every column.</p>
    <div className="report-table" role="region" aria-label={label} tabIndex={0}>
      <table>
        <caption>{caption}</caption>
        <thead><tr>{columns.map(column=><th key={column} scope="col">{column}</th>)}</tr></thead>
        {children}
      </table>
    </div>
  </>;
}
