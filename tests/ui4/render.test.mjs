import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFile,readdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createElement as h} from 'react';
import {renderToStaticMarkup as render} from 'react-dom/server';
import {transformWithOxc} from 'vite';
import {sourceReport,sourceYield,quality,market} from '../../src/features/reports/contracts.ts';
import {createRuntime} from '../../src/app/runtime.ts';
import {Browser,Storage,reply,active} from '../ui1/fixtures.mjs';
import {report,months,diagnostic,page} from './fixtures.mjs';

// Static rendering has no mounted external-store subscriptions. Feed the shell
// snapshots from the real local runtime; effects and browser navigation are UI-5.
const root=new URL('../../src/',import.meta.url);
const modules=new Map();
for(const name of await readdir(root,{recursive:true})) {
  if(!name.endsWith('.tsx')) continue;
  const url=new URL(name,root);
  const {code}=await transformWithOxc(await readFile(url,'utf8'),fileURLToPath(url),{jsx:{runtime:'automatic'}});
  modules.set(url.href,code);
}
modules.set(new URL('app/context.tsx',root).href,
  'let state;export function provide(value){state=value} export function useApplication(){return state}');
const hook=registerHooks({load(id,context,next) {
  return modules.has(id)?{source:modules.get(id),format:'module',shortCircuit:true}:next(id,context);
}});
after(()=>hook.deregister());
const {App}=await import('../../src/app/App.tsx');
const {provide}=await import('../../src/app/context.tsx');
const {SourceTable}=await import('../../src/features/reports/SourceReport.tsx');
const {MarketTable}=await import('../../src/features/reports/MarketAnalysis.tsx');
const {Explanation,YieldRows}=await import('../../src/features/reports/Diagnostics.tsx');

test('shell renders reports only while signed in, keeps profile controls and follows history',async t=>{
  const host=new Browser('https://local.test/#source-report'),storage=new Storage();
  const runtime=createRuntime({host,events:host,storage,request:async url=>reply(url==='/session'?active:{feedbackEnabled:true})});
  function screen(){
    provide({runtime,session:runtime.session.getSnapshot(),navigation:runtime.navigation.getSnapshot(),loading:runtime.getSnapshot()});
    return render(h(App,{storage}));
  }
  const landing=screen();
  assert.match(landing, /<svg[^>]*viewBox="0 0 64 64"[^>]*aria-hidden="true"/);
  assert.doesNotMatch(landing,/report-days|Loading source counts|asset=brand-icon/);
  t.after(runtime.mount());await runtime.session.ensure();
  const source=screen();
  for(const item of ['Period','Last 7 days','Last 30 days','All geographies','Germany','Austria','Remote Europe',
    'Remote Worldwide','Unknown','Loading Germany explanation','Loading source counts','Compare completed months']) {
    assert.ok(source.includes(item),item);
  }
  assert.doesNotMatch(source,/placeholder/);
  runtime.navigation.setProfile('alex-at');
  assert.match(screen(),/Loading Austria explanation/);
  runtime.navigation.navigate('market-analysis');
  assert.match(screen(),/completed Europe\/Berlin calendar months/);
  assert.doesNotMatch(screen(),/placeholder|Loading source counts/);
  host.back();
  assert.match(screen(),/Loading Austria explanation/);
  host.forward();
  assert.match(screen(),/Loading market analysis/);
});
test('source table exposes policy splits, keyboard controls, truncated employers and accounting evidence',()=>{
  const html=render(h(SourceTable,{data:sourceReport(report)}));
  for (const fragment of ['tabindex="0"','<caption>','scope="row"','aria-controls="source-report-boards"',
    'aria-expanded="false"','&lt;b&gt;Example','Current-policy evidence: 1','historical compatible v2 evidence: 1',
    'Review: 1','non-candidates: 1','incompatible evidence: 1','first 50 employers','waiting: 3',
    'Oldest pending observation','free credits: 0','not a live balance','reservations: 4','exceeded a reservation',
    'separate from work eligibility']) assert.ok(html.includes(fragment),fragment);
  assert.doesNotMatch(html,/<b>Example/);
});
test('absent enrichment and absent checkpoint never imply a zero balance',()=>{
  for(const enrichment of [{},{pending:0,notices:[{reason:'CHECKPOINT_REQUIRED'},{reason:'CHECKPOINT_EXPIRED'},
    {reason:'UNACCOUNTED_USAGE'},{reason:'BUDGET_EXHAUSTED'}]}]) {
    const html=render(h(SourceTable,{data:sourceReport({...report,enrichment})}));
    assert.doesNotMatch(html,/free credits: 0/);
    if(!enrichment.notices) assert.match(html,/status is unavailable/);
    else for(const fragment of ['Record a confirmed','Refresh the expired','Reconcile other','reserved or exhausted'])
      assert.ok(html.includes(fragment));
  }
});
test('market distinguishes numeric zero from no observations and warns about coverage and skill trends',()=>{
  const data=structuredClone(months);
  data.months[1].boardsTruncated=true;
  const html=render(h(MarketTable,{data:market(data)}));
  for(const fragment of ['December 2025','January 2026','<td>0</td>','No stored observations','Coverage is unknown',
    'Advertised: UNKNOWN','Example (lever:eu:example): 1','Showing up to 50 boards','Trend conclusions are withheld',
    'lower bound','Skill trends are unavailable','permission to work']) assert.ok(html.includes(fragment),fragment);
});
test('quality separates exclusions, judgments and versions and renders only safe example links',()=>{
  const html=render(h(Explanation,{data:quality(diagnostic,'alex-de')}));
  for(const fragment of ['mutually exclusive','do not add','salary unknown: 2','small feedback sample',
    'Insufficient pairs','prior v2: 2','input-v2: 3','&lt;script&gt;','rel="noopener noreferrer"','Unsafe posting'])
    assert.ok(html.includes(fragment),fragment);
  assert.doesNotMatch(html,/javascript:|<script>/);
  assert.equal(html.match(/<a /g).length,1);
});
test('diagnostic preserves unregistered version and shows evaluation gap and pagination ceiling',()=>{
  const html=render(h(YieldRows,{data:sourceYield({...page('a'),pageLimitReached:true},'alex-at',0)}));
  for(const fragment of ['Austria (not registered)','Observed listings: 7','distinct stored vacancies: 4',
    'without a current evaluation: 2','role: 1','location: 2','pagination limit reached']) assert.ok(html.includes(fragment),fragment);
});
