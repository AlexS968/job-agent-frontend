import {Fragment,useLayoutEffect,useRef,useState} from 'react';
import {InlineEditor} from './editor/Editor.tsx';
import type {Editor} from './editor/model.ts';
import {schedulePriorityRefresh,readPriorities} from './matching.ts';
import type {Priority} from './matching.ts';
import type {Scope} from './api.ts';

export function Priorities({editor,scope,locked,pending,selected,open,close,panel,restore=false}:{
  panel?:React.RefObject<HTMLDetailsElement|null>;restore?:boolean;
  editor:Editor;scope:Scope;locked:boolean;pending:boolean;selected?:string;
  open:(id:string)=>void;close:(message?:string,confirmed?:boolean)=>void;
}) {
  const [entries,setEntries] = useState<Priority[]>([]);
  const [offset,setOffset] = useState<number|null>(0);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState(false);
  const current = useRef<AbortController|null>(null);
  useLayoutEffect(()=>{
    const cancel = restore ? schedulePriorityRefresh(more) : undefined;
    return ()=>{
      cancel?.();
      current.current?.abort();
    };
  },[restore]);
  async function more() {
    if (locked || current.current || offset===null) return;
    const controller = new AbortController();
    current.current = controller;
    setBusy(true);
    setError(false);
    try {
      const page = await readPriorities(editor.api,scope,offset,controller.signal);
      if (controller.signal.aborted) return;
      const combined = [...entries,...page.entries];
      if (new Set(combined.map(row=>row.id)).size!==combined.length) throw Error('Priorities changed.');
      setEntries(combined);
      setOffset(page.next);
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      current.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return <details ref={panel} open={restore}>
    <summary>What to assess</summary>
    <p>Priorities use retained requirements from actionable observations. Their scores may still be pending.</p>
    <p role="status">
      {busy && 'Loading priorities…'}
      {error && 'Could not verify priorities. Retry or reload Skills.'}
      {!entries.length && offset===null && 'No priorities can be established from current retained requirements.'}
    </p>
    {entries.length>0 && <table className="skills-table"><caption>Assessment priorities</caption>
      <thead><tr><th>Skill</th><th>Required in</th><th>Preferred in</th><th>Assess</th></tr></thead>
      <tbody>{entries.map(row=><Fragment key={row.id}>
        <tr><th scope="row">{row.name}</th><td>{row.required}</td><td>{row.preferred}</td>
          <td><button type="button" disabled={locked} id={'priority-'+row.id}
            onClick={()=>open(row.id)} aria-label={'Assess '+row.name}>Assess</button></td></tr>
        {selected===row.id && <InlineEditor editor={editor} scope={scope} row={row} zero={false}
          pending={pending} close={close} columns={4}/>}
      </Fragment>)}</tbody>
    </table>}
    {offset!==null && (offset>1000?<p>Further priorities exceed the supported page range.</p>:
      <button type="button" disabled={locked || busy} onClick={()=>void more()}>
        {error?'Retry priorities':offset?'More priorities':'Show skills to assess'}
      </button>)}
  </details>;
}
