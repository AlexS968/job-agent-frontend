import {skillUuid} from '../../api/released-write-validation.mjs';
import type {ProtectedTransport} from '../../api/transport.ts';
import {decodeSkillsPage,object} from './api.ts';
import type {Scope,SkillRow,SkillsPage} from './api.ts';
import {assessmentLabel,classificationLabels} from './assessment.ts';

const columns = ['Skill / Task','Kind','Classification','Confirmed level','Confirmed fact','Confirmation status','Legacy value'];
const invalid = () => new ExportProblem('Incomplete or unsupported inventory. Reload Skills and retry.');
class ExportProblem extends Error {}

function legacyText(row:SkillRow) {
  if (row.legacy === null) return 'No legacy assessment';
  const value = object(row.legacy);
  if (!value || (value.scale != null && value.scale !== 'PROFICIENCY_V1' && value.scale !== 'THEORY_PRACTICE_V1') ||
      (value.years != null && !Number.isFinite(value.years)) ||
      (value.version != null && typeof value.version !== 'string') ||
      (value.evidence != null && typeof value.evidence !== 'string')) throw invalid();
  const field = row.kind === 'LANGUAGE' ? 'languageLevel' :
    ['CERTIFICATION','EDUCATION'].includes(row.kind) ? 'qualificationConfirmed' : 'level';
  if (!Object.hasOwn(value,field) && value.scale !== 'THEORY_PRACTICE_V1') throw invalid();
  const label = assessmentLabel({...row,v2:null});
  if (label === 'Assessment unavailable') throw invalid();
  return [label,value.years == null ? '' : 'Years: '+value.years,
    value.version && 'Exact version: '+value.version,value.evidence || 'No owner note.'].filter(Boolean).join(' · ');
}

function cells(row:SkillRow) {
  const value = object(row.v2);
  const specialist = row.kind !== 'TECHNOLOGY' && row.kind !== 'COMPETENCY';
  const label = assessmentLabel({...row,legacy:null});
  if (row.v2 !== null && (!value || value.scale !== 'v2.0' || value.level === undefined ||
      value.fact === undefined || label === 'Assessment unavailable')) throw invalid();
  let level = 'Not assessed';
  if (!specialist) level = label;
  else if (value?.fact != null) level = 'Not applicable — see confirmed fact';
  return [row.name,row.kind,classificationLabels[row.classification],level,
    specialist && value ? label : '',value ? 'Confirmed v2 assessment' : 'No v2 assessment confirmed',legacyText(row)];
}

function safe(cell:string) {
  const text = cell.replaceAll('\0','');
  return /^[\s\u200b-\u200f]*[=+@-]/u.test(text) || /^[\t\r\n]/.test(text) ? "'"+text : text;
}
function quote(text:string) {
  return /[\t\r\n"]/.test(text) ? '"'+text.replaceAll('"','""')+'"' : text;
}
function escapeHtml(text:string) {
  return text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
    .replaceAll('"','&quot;').replaceAll("'",'&#39;');
}
function documents(rows:string[][]) {
  const tsv:string[] = [], html:string[] = [];
  const encoder = new TextEncoder();
  let size = 0;
  function append(line:string, markup:string) {
    size += encoder.encode(line).length + encoder.encode(markup).length;
    if (size > 8*1024*1024) throw new ExportProblem('Assessment export exceeds the 8 MiB local safety limit.');
    tsv.push(line);
    html.push(markup);
  }
  append(columns.join('\t')+'\r\n','<!doctype html><html><body><p>Skills assessments. Vacancy frequency is not included.</p>'+
    '<table><thead><tr><th>'+columns.join('</th><th>')+'</th></tr></thead><tbody>');
  for (const row of rows) {
    const values = row.map(safe);
    append(values.map(quote).join('\t')+'\r\n','<tr><td>'+values.map(escapeHtml).join('</td><td>')+'</td></tr>');
  }
  append('','</tbody></table></body></html>');
  return {tsv:tsv.join(''),html:html.join(''),count:rows.length};
}

function revision(page:SkillsPage) {
  if (!skillUuid(page.inventoryRevision) || !skillUuid(page.v2Revision) ||
      !page.dictionaryVersion?.trim() || page.v2Active === undefined) throw invalid();
  return JSON.stringify([page.inventoryRevision,page.v2Revision,page.dictionaryVersion,page.v2Active]);
}

type Reader = Pick<ProtectedTransport,'read'>;
export async function snapshot(api:Reader,scope:Scope,signal:AbortSignal) {
  const ids = new Set<string>();
  const rows:string[][] = [];
  let stamp:string|undefined;
  async function read(offset:number,limit:number) {
    signal.throwIfAborted();
    const query = new URLSearchParams({view:'skills',action:'inventory',profile:scope,offset:String(offset),limit:String(limit)});
    const page = await api.read('/vacancies?'+query,body=>{
      const decoded = decodeSkillsPage(body,{scope,mode:'inventory'},offset);
      const items = object(body)?.items as Record<string,unknown>[];
      if (items.length > limit || items.some(item=>item.classification !== 'UNCLASSIFIED' &&
          item.classification !== 'SOFT' && item.classification !== 'HARD')) throw invalid();
      return decoded;
    },signal);
    signal.throwIfAborted();
    stamp ??= revision(page);
    if (revision(page) !== stamp) throw new ExportProblem('Assessments changed during export. Retry to read one revision.');
    return page;
  }
  let offset = 0;
  for (let pages=1; ; pages++) {
    const page = await read(offset,20);
    if (offset && !page.rows.length) throw invalid();
    for (const row of page.rows) {
      if (ids.has(row.id)) throw invalid();
      ids.add(row.id);
      rows.push(cells(row));
    }
    if (page.offsetLimitReached || (pages === 51 && page.nextOffset !== null)) {
      throw new ExportProblem('Inventory exceeds the supported pagination range. A backend continuation is required.');
    }
    if (page.nextOffset === null) break;
    offset = page.nextOffset;
  }
  const check = await read(0,1);
  if (check.rows[0]?.id !== ids.values().next().value || check.nextOffset !== (rows.length>1 ? 1 : null) ||
      (check.rows.length && JSON.stringify(cells(check.rows[0])) !== JSON.stringify(rows[0]))) throw invalid();
  return documents(rows);
}

type Documents = Awaited<ReturnType<typeof snapshot>>;
const browser = {
  download: (tsv:string) => URL.createObjectURL(new Blob([tsv],{type:'text/tab-separated-values;charset=utf-8'})),
  revoke: (url:string) => URL.revokeObjectURL(url),
  copy: ({html,tsv}:Documents) => navigator.clipboard.write([new ClipboardItem({
    'text/html':new Blob([html],{type:'text/html'}),
    'text/plain':new Blob([tsv],{type:'text/plain'}),
  })]),
};

type Status = {message:string;busy:boolean;url?:string};
const empty:Status = {message:'',busy:false};
export function createExport(api:Reader,scope:Scope,allowed:()=>boolean,output=browser) {
  let state = empty;
  let active:AbortController|undefined;
  const listeners = new Set<()=>void>();
  function publish(next:Status) {
    state = next;
    listeners.forEach(listener=>listener());
  }
  function reset(next:Status) {
    active?.abort();
    active = undefined;
    if (state.url) output.revoke(state.url);
    if (state !== next) publish(next);
  }
  function clear() {
    reset(empty);
  }
  function interruptForListRead() {
    if (!active) return;
    reset({busy:false,message:'Export interrupted by a Skills list update. Choose Copy assessments to retry.'});
  }
  async function start() {
    if (active || !allowed()) return;
    clear();
    const run = new AbortController();
    active = run;
    const current = () => active === run && allowed();
    publish({busy:true,message:'Reading all Skills assessments…'});
    try {
      const data = await snapshot(api,scope,run.signal);
      if (!current()) return;
      const url = output.download(data.tsv);
      publish({busy:true,url,message:'Complete TSV available. Copying assessments…'});
      let copied = false;
      try {
        await output.copy(data);
        copied = true;
      } catch { /* Clipboard support and permission are optional. */ }
      if (current()) publish({busy:false,url,message:(copied?'Copied ':'Prepared ')+data.count+
        ' assessment rows. '+(copied?'Complete TSV also available.':'Clipboard unavailable. Download the complete TSV instead.')});
    } catch (error) {
      if (current()) publish({busy:false,message:error instanceof ExportProblem ? error.message :
        'Could not export assessments. Check your access and retry.'});
    } finally {
      if (active === run) {
        if (!allowed()) clear();
        active = undefined;
      }
    }
  }
  return {start,clear,interruptForListRead,status:()=>state,subscribe(listener:()=>void) {
    listeners.add(listener);
    return ()=>{listeners.delete(listener);};
  }};
}
