import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRuntime} from '../../src/app/runtime.ts';
import {Browser,Storage,active,deferred,reply,tick} from '../ui1/fixtures.mjs';
import {sourceReport,sourceYield,quality,market,geographies,InvalidReport} from '../../src/features/reports/contracts.ts';
import {summaryRead,marketRead,qualityRead,yieldRead,defaults} from '../../src/features/reports/reads.ts';
import {report,months,diagnostic,page} from './fixtures.mjs';

function reader(...responses) {
  const calls=[];
  return {calls,async read(url,decode,signal) {
    calls.push({url,signal});
    const result=await responses.shift();
    if (result instanceof Error) throw result;
    return decode(result);
  }};
}
const failure=status=>Object.assign(Error('sensitive backend details'),{status});
async function load(section) {
  section.load();
  await tick();
  return section.snapshot();
}

test('every period and advertised geography uses only the requested source filters',async()=>{
  for (const days of ['7','30']) for (const geography of Object.keys(geographies)) {
    const api=reader(report);
    const state=await load(summaryRead(api,{days,geography}));
    assert.equal(api.calls[0].url,'/source-report?days='+days+'&geography='+geography);
    assert.equal(state.data.total,13);
    assert.equal(state.data.overlap,1);
    assert.deepEqual(state.data.channels.map(c=>c.id),['LINKEDIN','HIMALAYAS','CAREER_BOARDS']);
  }
});
test('source rejects missing evidence instead of manufacturing counts and accepts explicitly absent budget',()=>{
  assert.equal(sourceReport({...report,enrichment:{}}).enrichment,null);
  for (const bad of [{total:null},{overlap:14},{asOf:'bad'},{channels:[]},{employers:[report.channels[0]]},
    {channels:report.channels.map(row=>({...row,candidateUnknown:undefined}))}]) {
    assert.throws(()=>sourceReport({...report,...bad}),InvalidReport);
  }
});
test('market aligns reordered identities across year boundary and preserves zero',async()=>{
  const data=structuredClone(months);
  data.months[1].sources.reverse();
  data.months[1].geographies.reverse();
  const api=reader(data);
  const state=await load(marketRead(api));
  assert.equal(api.calls[0].url,'/market-analysis');
  assert.equal(state.data.sources[2].older,0);
  assert.equal(state.data.sources[2].newer,1);
  assert.equal(state.data.geography[4].newer,1);
});
test('market rejects missing months, nonconsecutive dates, duplicate or changed dimensions and missing evidence',()=>{
  for (const change of [m=>m.pop(),m=>m.reverse(),m=>m[1].month='2026-02',m=>m[1].month='2025-13',
    m=>m[1].sources[0]=m[1].sources[1],m=>m[1].geographies.pop(),m=>m[1].sources[0].label='Another',
    m=>m[1].sources[0].coverage='COMPLETE',m=>m[1].geographies[1].vacancies=null,m=>m[1].total=-1]) {
    const data=structuredClone(months);
    change(data.months);
    assert.throws(()=>market(data),InvalidReport);
  }
});
test('summary capacity failure and manual retry leave both independent diagnostics intact',async()=>{
  const api=reader(failure(422),diagnostic,{...page(null)},report);
  const summary=summaryRead(api,defaults), explanation=qualityRead(api,'alex-de'), sources=yieldRead(api,'alex-de');
  const [a,b,c]=await Promise.all([load(summary),load(explanation),load(sources)]);
  assert.match(a.error,/7-day/);
  assert.equal(b.data.stored,3);
  assert.deepEqual(c.data.rows,[]);
  assert.equal((await load(summary)).data.total,13);
  assert.equal(explanation.snapshot(),b);
  assert.equal(sources.snapshot(),c);
  assert.deepEqual(api.calls.map(call=>call.url),['/source-report?days=30&geography=ALL','/quality?profile=alex-de',
    '/yield?profile=alex-de&offset=0&limit=20','/source-report?days=30&geography=ALL']);
});
test('quality profile and version evidence validated, failed read can be retried',async()=>{
  const api=reader(diagnostic,{...diagnostic,profile:'alex-at',profileVersion:null});
  const section=qualityRead(api,'alex-at');
  assert.match((await load(section)).error,/inconsistent/);
  assert.equal((await load(section)).data.version,null);
  assert.equal(api.calls[1].url,'/quality?profile=alex-at');
  assert.throws(()=>quality({...diagnostic,comparison:null},'alex-de'),InvalidReport);
});
test('shortened yield pages append in order, coalesce clicks, retry same offset and indicate limit',async()=>{
  const api=reader(page('first',1),failure(503),{...page('second'),pageLimitReached:true});
  const section=yieldRead(api,'alex-at');
  section.load();section.load();
  await tick();
  assert.equal(api.calls.length,1);
  const failed=await load(section);
  assert.match(failed.error,/temporarily/);
  assert.equal(failed.data.rows[0].source,'first');
  const done=await load(section);
  assert.deepEqual(done.data.rows.map(row=>row.source),['first','second']);
  assert.ok(done.data.limited);
  assert.equal(done.data.next,null);
  assert.equal(api.calls[1].url,'/yield?profile=alex-at&offset=1&limit=20');
  assert.equal(api.calls[2].url,api.calls[1].url);
});
test('yield rejects invalid profile, repeated source, offsets, negative and missing counts',async()=>{
  for (const bad of [page('a',0),page('a',2),page(null,1),{rows:[]},page('a',1001)]) {
    assert.throws(()=>sourceYield(bad,'alex-at',0),InvalidReport);
  }
  for(const field of [{profile:'alex-de'},{evaluated:5},{observed:-1},{countryUnknown:null}]) {
    const data=page('a');
    Object.assign(data.rows[0],field);
    assert.throws(()=>sourceYield(data,'alex-at',0),InvalidReport);
  }
  const section=yieldRead(reader(page('a',1),page('a')),'alex-at');
  await load(section);
  assert.match((await load(section)).error,/inconsistent/);
});
test('duplicate continuation requires explicit restart and replaces the old source set',async()=>{
  const api=reader(page('old',1),page('shared',2),page('shared',3),page('fresh',1),page('shared'));
  const section=yieldRead(api,'alex-at');
  await load(section);
  assert.deepEqual((await load(section)).data.rows.map(row=>row.source),['old','shared']);
  const rejected=await load(section);
  assert.match(rejected.error,/restart from the first page/);
  assert.equal(rejected.data,undefined);
  assert.equal(api.calls.length,3);
  const retry=await load(section);
  assert.equal(retry.error,undefined);
  assert.deepEqual(retry.data.rows.map(row=>row.source),['fresh']);
  const done=await load(section);
  assert.deepEqual(done.data.rows.map(row=>row.source),['fresh','shared']);
  assert.equal(done.data.next,null);
  assert.deepEqual(api.calls.map(call=>new URL(call.url,'https://local.test').searchParams.get('offset')),
    ['0','1','2','0','1']);
});

test('denial removes previously loaded rows and capacity errors never expose raw bodies',async()=>{
  for(const status of [401,403]) {
    const section=yieldRead(reader(page('a',1),failure(status)),'alex-at');
    await load(section);
    const denied=await load(section);
    assert.equal(denied.data,undefined);
    assert.match(denied.error,/denied/);
  }
  const section=marketRead(reader(failure(413),failure(422),months));
  assert.match((await load(section)).error,/size limit/);
  assert.match((await load(section)).error,/completed months/);
  assert.equal((await load(section)).error,undefined);
});
test('filter cleanup aborts obsolete request and fences late success and failure',async()=>{
  for(const result of [report,failure(403)]) {
    const wait=deferred(),api=reader(wait.promise,report);
    const old=summaryRead(api,defaults);
    old.load();old.cancel();
    assert.ok(api.calls[0].signal.aborted);
    const selected=summaryRead(api,{days:'7',geography:'AUSTRIA'});
    assert.equal((await load(selected)).data.total,13);
    wait.resolve(result);await tick();
    assert.equal(old.snapshot().data,undefined);
    assert.equal(old.snapshot().error,undefined);
  }
});
test('UI-1 protected reads reject delayed responses after profile, route or session loss',async t=>{
  for(const change of ['profile','route','logout']) {
    const host=new Browser('https://local.test/#source-report'),wait=deferred(),started=deferred();
    const runtime=createRuntime({host,events:host,storage:new Storage(),request:async(url,options)=>{
      if(url==='/config') return reply({feedbackEnabled:true});
      if(url==='/session') return reply(active);
      if(url==='/logout') return reply({ok:true});
      started.resolve({url,options});
      return wait.promise;
    }});
    t.after(runtime.mount());await runtime.session.ensure();
    const section=qualityRead(runtime.api,'alex-de');
    section.load();
    const {url,options}=await started.promise;
    assert.equal(url,'/quality?profile=alex-de');
    assert.equal(options.cache,'no-store');
    assert.notEqual(options.method,'POST');
    if(change==='profile') runtime.navigation.setProfile('alex-at');
    if(change==='route') runtime.navigation.navigate('market-analysis');
    if(change==='logout') await runtime.session.logout();
    wait.resolve(reply(diagnostic));await tick();
    assert.ok(options.signal.aborted);
    assert.equal(section.snapshot().data,undefined);
    section.cancel();
  }
});
test('empty samples are valid, unlike missing data or absent dimensions',()=>{
  const empty={...report,total:0,overlap:0,employers:[],employersTruncated:false,
    channels:report.channels.map(row=>Object.fromEntries(Object.entries(row).map(([k,v])=>[k,typeof v==='number'?0:v])))};
  assert.equal(sourceReport(empty).total,0);
  const recent={...months.months[0],month:'2026-01'};
  assert.deepEqual(market({...months,months:[months.months[0],recent]}).months.map(m=>m.total),[0,0]);
  const sample=quality({...diagnostic,stored:0,shortlisted:0,roleRelevant:0,feedbackVacancies:0,feedback:[],
    exclusions:{},unknowns:{},examples:[],stages:{},sourceVersions:{},profileVersion:null,
    comparison:{...diagnostic.comparison,currentEvaluated:0,previousEvaluated:0,matchedVacancies:0}},'alex-de');
  assert.equal(sample.version,null);
  assert.deepEqual(sample.stages,[]);
});
