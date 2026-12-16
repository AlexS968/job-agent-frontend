import {rawSkillId,rawSkillIds} from './faults.mjs';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {diagnostic,page} from '../tests/ui4/fixtures.mjs';

export async function journey(ctx){
  const {name,browser,log,posts,faults,direct,check,settle,folder}=ctx;
  const {send,go,evaluate:run,wait,button,click,select,shot,size}=browser;
  const q=JSON.stringify;
  const text=s=>wait('document.body.innerText.includes('+q(s)+')');
  const has=s=>wait('!!document.querySelector('+q(s)+')');
  const visible=s=>wait('document.querySelector('+q(s)+')?.getClientRects().length');
  const noOverflow=async()=>assert.ok(await run('document.documentElement.scrollWidth<=innerWidth+1'));
  const ready=()=>wait('document.querySelector("#skills-results")?.getAttribute("aria-busy")==="false" && !!document.querySelector("#skills-results table")');
  const route=async(id)=>{
    await click('a[href="#'+id+'"]');
    await has('#'+id+'-outlet');
  };
  const editor='.skill-editor-row';
  const edit=async skill=>{await click('[aria-label="Edit '+skill+'"]');await has(editor+' select');};
  const level=val=>select(editor+' label:nth-of-type(2) select',val);
  const card=id=>'[data-vacancy-id="'+id+'"]';
  const retained='Object.keys(sessionStorage).some(k=>k.startsWith("job-agent-skills-pending-v1:"))';
  let visit=0;
  const inventory=()=>go('/?visit='+(++visit)+'#skills').then(ready);
  const injection=(path,f)=>faults.push({match:e=>e.path===path,...f});
  const response=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
  const until=async fn=>{
    for(let i=0;i<120;i++){if(fn())return;await delay(100);}
    throw Error('Expected request was not observed');
  };
  const title=label=>wait('document.title==='+q('Job Agent '+label));
  const openCorrection=async()=>{
    await button('Details',card(88001));
    await button('Correct this requirement',card(88001));
    await select(card(88001)+' details details[open] select','4');
    await button('Save correction',card(88001));
  };

  if(!['inventory','strict'].includes(name)){
    await check('exclusion-'+name,async()=>{
      await go('/#vacancies');await has(card(88002));
      const required=name==='required';
      const reasons={required:'MANDATORY_BLOCKER',preferred:'NO_MANDATORY_BLOCKER',alternative:'NO_MANDATORY_BLOCKER',unknown:'NO_MANDATORY_BLOCKER'};
      await text('Selected list total: '+(required?1:2));
      if(required) await select('#vacancy-skills','EXCLUDED');
      await has(card(88001));
      const last=log.findLast(e=>e.cards?.some(c=>c[0]===88001));
      assert.equal(last.cards.find(c=>c[0]===88001)[1],reasons[name]);
      assert.equal(last.counts.excluded,required?1:0);
      assert.equal(await run('document.querySelector("#vacancy-status").value'),'ALL');
      await shot(name);
      if(required){
        await direct('/__fixture_skills?action=change_source');
        await select('#vacancy-skills','NORMAL');
        await text('Selected list total: 2');
        await has(card(88001));
        assert.equal(log.findLast(e=>e.counts).counts.excluded,0);
      }
    });
    return;
  }
  await check('startup-routes',async()=>{
    await inventory();await title('Skills');
    await route('source-report');await title('Source Report');
    await route('market-analysis');await title('Market Analysis');
    await run('history.back()');await title('Source Report');
    await run('history.forward()');await title('Market Analysis');
    await route('vacancies');await title('Vacancies');await has(card(88001));
    await run('sessionStorage.setItem("sign-in-view","skills")');
    await go('/');await title('Skills');await ready();
    assert.equal(await run('sessionStorage.getItem("sign-in-view")'),null);
    const start=log.length;
    for(let i=0;i<3;i++){await route('vacancies');await has(card(88002));await route('skills');await ready();}
    assert.equal(log.slice(start).filter(e=>e.query?.action==='inventory').length,3);
  });
  await check('inventory-bookmark',async()=>{
    await inventory();
    await shot('skills');
    await button('Next');await has('[aria-label="Edit Kotlin"]');
    assert.equal(await run('document.activeElement.id'),'skills-read-status');
    await route('vacancies');await route('skills');await ready();
    await edit('Kotlin');await text('Suggested from GOOD');
    assert.equal(await run('document.querySelector(".skill-editor-row").previousElementSibling.querySelector("th").textContent'),'Kotlin');
    await level('3');
    assert.ok(await run('document.querySelector(".skills-controls select").disabled'));
    await button('Cancel',editor);
    await wait('document.activeElement.getAttribute("aria-label")==="Edit Kotlin"');
    await button('Previous');await ready();await text('Showing skills 1–20');
    await wait('document.activeElement.id==="skills-read-status"');
    const reload='.pagination[aria-label="Skills pages"] button:last-child';
    await run('document.querySelector('+q(reload)+').focus()');
    const active='document.activeElement===document.querySelector('+q(reload)+')';
    faults.push({label:'reload-error',match:e=>e.query?.action==='inventory',instead:response({},400)});
    await button('Reload skills');await text('Retry this read');await wait(active);
    await button('Retry this read');await ready();await wait(active);
    const start=log.length;
    await button('Reload skills');
    await until(()=>log.slice(start).some(e=>e.query?.action==='inventory' && e.status===200));
    await ready();await wait(active);
    await size(390);await noOverflow();await shot('skills-mobile');await size(1280);
  });
  if(name==='strict'){
    await check('strict-reports',async()=>{
      const start=log.length;
      await route('source-report');
      const completed=path=>log.slice(start).some(e=>e.path===path&&e.status===200);
      await until(()=>['/source-report','/quality','/yield'].every(completed));
      await has('#quality-section details');await has('#source-report-outlet .report-table');
      await wait('/All stored observations as of|No active sources/.test(document.querySelector("#yield-section").innerText)');
      await route('market-analysis');await until(()=>completed('/market-analysis'));
      await text('Europe/Berlin');await has('#market-analysis-outlet .report-table');
      await size(390);
      try{
        await run('document.querySelector(".report-table").focus()');
        await wait('document.activeElement.matches(".report-table") && document.activeElement.scrollWidth>document.activeElement.clientWidth');
        for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
        await wait('document.activeElement.matches(".report-table") && document.activeElement.scrollLeft>0');
      }finally{await size(1280);}
    });
    await check('strict-export',async()=>{
      await inventory();
      const start=log.length;
      await button('Copy assessments');await text('32 assessment rows');
      assert.deepEqual(log.slice(start).filter(e=>e.query?.action==='inventory').map(e=>e.query?.offset),['0','20','0']);
    });
    await check('activation-inspection',async()=>{
      await inventory();
      const before=await direct('/__counts');
      assert.equal(before.seeds,0);assert.equal(before.activation,0);
      assert.equal(posts.length,0);
      await button('Enable new skill matching');await text('Activation unconfirmed');
      assert.equal(posts.length,1);assert.equal(posts[0].action,'skills_v2_activate');
      assert.equal(posts[0].entry.server,503);
      const committed=await direct('/__counts');
      assert.deepEqual(committed,{activation:1,seeds:1,events:before.events+1,decisions:before.decisions,sources:[88001,88002]});
      await wait('!document.querySelector("a[download]")');
      const count=posts.length;
      const inspect='[...document.querySelectorAll("button")].find(b=>b.textContent==="Read current server state")';
      const copy='[...document.querySelectorAll("button")].find(b=>b.textContent==="Copy assessments")';
      faults.push({label:'during-export',match:e=>e.query?.action==='inventory',delay:700});
      await button('Copy assessments');await until(()=>log.some(e=>e.synthetic==='during-export'));
      await wait(inspect+'.disabled');await text('32 assessment rows');
      faults.push({label:'during-inspection',match:e=>e.query?.action==='inventory',delay:700});
      await button('Read current server state');await wait(copy+'.disabled');
      await until(()=>log.some(e=>e.synthetic==='during-inspection'&&e.status===200));
      await wait('document.querySelector("#skills-pending").innerText.includes("Skills matching is enabled.")');
      assert.equal(posts.length,count);assert.ok(await run(retained));
      await button('Retry saved request');await text('confirmed the earlier save');
      assert.equal(posts.length,2);
      assert.equal(posts[1].entry.server,200);assert.equal(posts[1].entry.replay,true);
      assert.equal(posts[0].hash,posts[1].hash);
      assert.equal(await run(retained),false);
      assert.deepEqual(await direct('/__counts'),committed);
      assert.equal(await run('!!document.querySelector("a[download]")'),false);
    });
    return;
  }
  await check('profile-demand',async()=>{
    await inventory();
    for(const scope of ['alex-at','ALL','alex-de']){
      await select('.skills-controls select',scope);await ready();
      for(const mode of ['demand','inventory']){
        await select('.skills-controls label:last-child select',mode);
        await until(()=>log.some(e=>e.query?.profile===scope && e.query?.action===mode && e.status===200));
        await wait('document.querySelector("#skills-results").getAttribute("aria-busy")==="false"');
      }
    }
  });
  await check('export-download',async()=>{
    await inventory();
    await button('Next');await edit('Kotlin');await level('3');
    await button('Copy assessments');await text('Clipboard unavailable');
    const url=await run('document.querySelector("a[download]").href');
    assert.equal(await run('document.querySelector(".skill-editor-row label:nth-of-type(2) select").value'),'3');
    await button('Cancel',editor);await button('Previous');await ready();
    await button('Reload skills');await ready();
    assert.equal(await run('document.querySelector("a[download]").href'),url);
    await click('a[download]');
    const path=join(folder,'skills-assessments.tsv');
    let tsv='';
    for(let i=0;i<40 && !tsv;i++){await delay(100);tsv=browser.download();}
    if(tsv)await writeFile(path,tsv,{flag:'wx'});
    assert.equal(tsv.trim().split('\r\n').length,33);
    assert.match(tsv,/Legacy proficiency — GOOD/);
    await route('vacancies');
    assert.equal(await run('fetch('+q(url)+').then(()=>true,()=>false)'),false);
  });
  await check('export-clipboard-double',async()=>{
    await inventory();
    await run('Object.defineProperty(navigator,"clipboard",{value:{write:async ([item])=>{window.formats=await Promise.all(item.types.map(async type=>[type,await (await item.getType(type)).text()]))}}})');
    const mutate=data=>{data.items[0].name='=SUM(1)\n<em>synthetic</em>';return data;};
    for(let i=0;i<2;i++)faults.push({label:'formula',match:e=>e.query?.action==='inventory'&&e.query?.offset==='0',mutate});
    await button('Copy assessments');await text('Copied 32');
    const formats=Object.fromEntries(await run('window.formats'));
    assert.equal(formats['text/html'].match(/<td>/g).length,224);
    assert.ok(formats['text/html'].includes('&#39;=SUM(1)'));
    assert.ok(formats['text/html'].includes('&lt;em&gt;'));
    assert.ok(formats['text/plain'].includes('"\'=SUM(1)\n<em>synthetic</em>"'));
  });
  await check('migration-replay',async()=>{
    await inventory();await button('Next');await edit('Kotlin');await level('3');
    const before=await direct('/__fixture_counts');
    await button('Save',editor);await text('Retry saved request');
    assert.ok(await run(retained));
    await until(()=>posts.at(-1)?.entry.status===503);
    const first=posts.at(-1);
    assert.equal(first.entry.server,503);
    await button('Discard local retry record…');await wait('document.activeElement.textContent==="Keep saved request"');
    await button('Keep saved request');
    await wait('document.activeElement.textContent.includes("Discard local")');
    await route('vacancies');await route('skills');await text('Retry saved request');
    await button('Retry saved request');await text('confirmed the earlier save');
    assert.equal(first.hash,posts.at(-1).hash);
    assert.equal((await direct('/__fixture_counts')).events,before.events+1);
    assert.equal(await run(retained),false);
    await ready();await edit('Kotlin');await button('History',editor);
    await button('Load assessment history',editor);await text('Confirmed in migration');
    assert.equal(await run('document.querySelector(".skill-editor-row").innerText.split("Confirmed in migration").length'),2);
    await shot('history');await button('Cancel',editor);
  });
  await check('activation',async()=>{
    await inventory();await button('Enable new skill matching');await text('Matching enabled.');
    await wait('document.activeElement.textContent.includes("Matching enabled.")');
    await button('What to assess');await button('Show skills to assess');
    await until(()=>log.some(e=>e.query?.action==='priorities'&&e.status===200));
  });
  await check('zero-link-return',async()=>{
    await go('/#vacancies');await button('Details',card(88002));
    await button('I do not have this: Java',card(88002));
    await has(editor+' select');
    assert.equal(await run('document.querySelector(".skill-editor-row label:nth-of-type(2) select").value'),'0');
    await button('Cancel',editor);await button('Return to Vacancies');
    await wait('document.activeElement.dataset.vacancyId==="88002"');
  });
  await check('telegram',async()=>{
    await inventory();
    const id=await run(`document.querySelector('[aria-label="Edit Java"]').id.slice(5)`);
    const revision=log.findLast(e=>e.query?.action==='card' && e.sourceRevision)?.sourceRevision;
    assert.ok(revision);
    const link='/?assess='+id+'&skillProfile=alex-de&skillVacancy=88002&skillSource=88002&skillContext=';
    await go(link+encodeURIComponent(revision)+'&draft=zero#skills');
    await has(editor+' select');await button('Cancel',editor);
    const start=log.length;
    await route('vacancies');await has(card(88002));await route('skills');await ready();
    assert.ok(!log.slice(start).some(e=>e.query?.action==='assessment'));
    const count=posts.length;
    await go(link+'obsolete#skills');await text('Retry assessment');
    assert.equal(await run('!!document.querySelector(".skill-editor-row select")'),false);
    assert.equal(posts.length,count);
  });
  await check('continuation-context',async()=>{
    await go('/?continuation#vacancies');
    const match=e=>e.query?.action==='card' && e.query?.vacancyId==='88002';
    faults.push({label:'continued',match,mutate:data=>({...data,nextOffset:1})});
    await button('Details',card(88002));
    faults.push({label:'changed-revision',match,mutate:data=>({...data,inventoryRevision:'another-revision'})});
    await button('More Skills evidence',card(88002));await text('Refresh comparison');
    assert.equal(log.findLast(match).query.offset,'1');
    await button('Refresh comparison',card(88002));await text('I do not have this: Java');
  });
  await check('D7-assessment',async()=>{
    await inventory();await edit('Agile');await level('2');
    const before=await direct('/__fixture_counts');
    await select(editor+' select','SOFT');
    injection('/feedback',{label:'lost-assessment',lose:true});
    await button('Save',editor);await text('Retry saved request');
    await until(()=>posts.at(-1)?.entry.synthetic==='lost-assessment' && posts.at(-1).entry.status===503);
    const count=posts.length;
    await route('vacancies');await openCorrection();await text('shared Skills slot');
    assert.equal(posts.length,count);
    await route('skills');await button('Retry saved request');await text('confirmed the earlier save');
    assert.equal(posts.at(-2).hash,posts.at(-1).hash);
    await ready();await text('2 — Basic');
    assert.equal((await direct('/__fixture_counts')).events,before.events+1);
  });
  await check('D7-override-N3',async()=>{
    await go('/#vacancies');
    const before=await direct('/__fixture_counts');
    injection('/feedback',{label:'lost-override',lose:true,delay:800});
    await openCorrection();
    await until(()=>posts.at(-1)?.action==='skills_v2_override');
    await route('skills');await text('Retry saved request');
    await edit('Agile');await text('Resolve the saved operation');
    assert.ok(await run('[...document.querySelectorAll(".skill-editor-row button")].find(b=>b.textContent==="Save").disabled'));
    await button('Cancel',editor);await button('Retry saved request');await text('confirmed the earlier save');
    assert.equal(posts.at(-2).hash,posts.at(-1).hash);
    assert.equal((await direct('/__fixture_counts')).events,before.events+1);
    await route('vacancies');await has(card(88001));await wait('/pending|recalculat/i.test(document.querySelector(\'[data-vacancy-id="88001"]\').innerText)');
  });
  await remaining({...ctx,has,visible,route,text,title,ready,inventory,edit,level,retained,until,card,injection,response,noOverflow});
}

async function remaining(ctx){
  const {browser,log,posts,faults,direct,check,has,route,text,ready,edit,level,until,card,injection,response,noOverflow}=ctx;
  const {send,go,evaluate:run,wait,button,click,select,shot,size}=browser;
  const request=async(path,action)=>{
    const start=log.length;
    await action();
    await until(()=>log.slice(start).some(e=>e.path===path && e.status===200));
    return log.slice(start).findLast(e=>e.path===path && e.status===200);
  };
  await check('short-vacancy-page',async()=>{
    for(let i=0;i<3;i++)faults.push({label:'limit-one',limit:1,match:e=>e.path==='/vacancies'&&!e.query?.view});
    const first=await request('/vacancies',()=>go('/?pagination#vacancies'));
    assert.equal(first.next,1);assert.equal(first.total,2);
    const second=await request('/vacancies',()=>button('Next'));
    assert.equal(second.query.offset,'1');assert.notEqual(first.cards[0][0],second.cards[0][0]);
    const back=await request('/vacancies',()=>button('Previous'));
    assert.deepEqual(back.cards,first.cards);
  });
  await check('decisions',async()=>{
    await go('/?decision#vacancies');
    const scope=card(88001);
    await button('Decide',scope);
    await select(scope+' fieldset select','NEED_MORE_INFO');
    await click(scope+' input[type=checkbox]');await click(scope+' label:nth-of-type(2) input[type=checkbox]');
    await button('Save decision',scope);await text('Decision saved.');
    await go('/?edit#vacancies');await button('Decide',scope);
    await button('Decision history',scope);await text('Reload decision history');
    await select(scope+' fieldset select','INTERESTED');
    const before=await direct('/__counts');
    injection('/feedback',{label:'decision-loss',lose:true});
    await button('Save decision',scope);await text('Retry saved request');
    await until(()=>posts.at(-1)?.entry.synthetic==='decision-loss' && posts.at(-1).entry.status===503);
    const lost=posts.at(-1);
    assert.equal(lost.entry.server,201);
    await select('#vacancy-source','LINKEDIN');
    await button('Review saved request 1');
    const recovery='[aria-label="Saved request recovery"]';
    await button('Decide',recovery);await button('Retry saved request',recovery);
    await until(()=>posts.at(-1)!==lost && posts.at(-1).entry.status===200);
    await text('Decision saved.');assert.equal(posts.at(-1).hash,lost.hash);
    assert.equal((await direct('/__counts')).decisions,before.decisions+1);
  });
  await check('cohorts-filters',async()=>{
    await direct('/__filters');
    await go('/?browse#vacancies');await has(card(88004));
    const rendered='[...document.querySelectorAll("#vacancies-outlet div[aria-busy=false] article[data-vacancy-id]")].map(e=>Number(e.dataset.vacancyId))';
    async function expect(action,ids,query){
      const row=await request('/vacancies',action);
      for(const [key,value] of Object.entries(query)) assert.equal(row.query[key],value,key);
      assert.equal(row.query.offset,'0');
      assert.equal(row.total,ids.length);
      assert.deepEqual(row.counts,{normal:ids.length,excluded:0});
      assert.deepEqual(row.cards.map(([id])=>id),ids);
      await text('Normal: '+ids.length+' · Excluded by Skills: 0 · Selected list total: '+ids.length);
      await wait('JSON.stringify('+rendered+')==='+JSON.stringify(JSON.stringify(ids)));
      if(!ids.length)await text('No matching observations.');
    }
    const newest=[88004,88002,88001];
    const filter=(key,value,ids)=>expect(async()=>{
      const css='#vacancy-'+key;
      if(!key.startsWith('published'))return select(css,value);
      await run(`(()=>{const e=document.querySelector('${css}');if(e.type!=='date')throw Error('date');
        e.value='${value}';e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))})()`);
    },ids,{[key]:value});
    await filter('sort','OLDEST',[88001,88002,88004]);
    await filter('sort','NEWEST',newest);
    for(const [label,cohort,ids] of [['Historical archive','HISTORICAL',[88005]],
      ['My decisions','DECISIONS',[88001]],['Current','CURRENT',newest]]){
      await expect(()=>button(label),ids,{cohort});
    }
    await run('document.querySelector(".secondary-filters").parentElement.open=true');
    for(const [key,value,ids] of [
      ['source','CAREER_BOARDS',[88004]],['source','LINKEDIN',[]],
      ['status','UNASSESSED',[88004]],['status','EXCLUDED',[]],
      ['ownerDecision','INTERESTED',[88001]],['reviewed','UNREVIEWED',[88004,88002]],
      ['availability','OPEN',[88004,88002]],['geography','AUSTRIA',[88002]],
      ['arrangement','REMOTE',[88004]],['publication','UNKNOWN',[]],
    ]){
      await filter(key,value,ids);
      await filter(key,'ALL',newest);
    }
    await filter('publishedFrom','2026-11-26',[88004,88002]);
    await filter('publishedTo','2026-11-26',[88002]);
    await filter('geography','GERMANY',[]);
    await click('#reset-vacancy-filters');await has(card(88001));
    await button('Details',card(88001));
    const links=await run('[...document.querySelectorAll("article a[href]")].map(a=>a.protocol==="https:"&&a.relList.contains("noopener")&&a.relList.contains("noreferrer"))');
    assert.ok(links.length && links.every(Boolean));
    await shot('vacancies');
  });
  const paths=['/source-report','/quality','/yield'];
  const allReports=start=>until(()=>paths.every(path=>log.slice(start).some(e=>e.path===path&&e.status===200)));
  await check('reports',async()=>{
    const start=log.length;
    await go('/?reports#source-report');await allReports(start);
    await has('#quality-section details');await shot('source');
    for(const days of ['7','30'])await request(paths[0],()=>select('#report-days',days));
    for(const geo of ['GERMANY','AUSTRIA','REMOTE_EUROPE','REMOTE_WORLDWIDE','UNKNOWN','ALL'])
      await request(paths[0],()=>select('#report-geography',geo));
    const at=log.length;
    await button('Austria','#profiles');await allReports(at);
    assert.equal(log.findLast(e=>e.path==='/quality').query.profile,'alex-at');
    await size(390);
    try{
      await noOverflow();await shot('report-mobile');
      await request('/market-analysis',()=>route('market-analysis'));await text('Europe/Berlin');
      await noOverflow();await shot('market-mobile');
    }finally{await size(1280);}
  });
  await check('wake',async()=>{
    for(const path of paths)injection(path,{label:'waking',instead:response({code:'DATABASE_RESUMING'},503)});
    const start=log.length;
    await go('/?wake#source-report');await text('database is waking');await allReports(start);
    assert.equal(log.slice(start).filter(e=>e.synthetic==='waking').length,3);
  });
  await check('yield-restart',async()=>{
    await go('/?duplicate#market-analysis');await has('#profiles');
    await button('Austria','#profiles');
    const start=log.length;
    for(const data of [page('first',1),page('first'),page('replacement')])
      injection('/yield',{label:'short-page',instead:response(data)});
    injection('/quality',{label:'access-denial',instead:response({},403)});
    await route('source-report');await text('Retry explanation');
    await button('More sources');await button('Retry source counts');await text('replacement');
    assert.deepEqual(log.slice(start).filter(e=>e.path==='/yield').map(e=>e.query?.offset),['0','1','0']);
    await button('Retry explanation');await has('#quality-section details');
  });
  await check('stale-report',async()=>{
    await go('/?cancel#skills');await ready();
    injection('/quality',{label:'late',instead:response(diagnostic),delay:750});
    await route('source-report');await until(()=>log.some(e=>e.synthetic==='late'));
    await route('skills');await ready();await delay(850);
    assert.equal(await run('!!document.querySelector("#quality-section")'),false);
  });
  await check('conflict',async()=>{
    await go('/?conflict#vacancies');
    await button('Decide',card(88002));await select(card(88002)+' fieldset select','INTERESTED');
    injection('/feedback',{label:'rejected',instead:response({},409)});
    await button('Save decision',card(88002));await text('stale or conflicting');
    const before=posts.length;
    await button('Refresh current context and saved decision',card(88002));
    await button('Retire this rejected request and enter a new decision',card(88002));
    assert.equal(posts.length,before);
  });
  await check('stale-assessment-discard',async()=>{
    await go('/?obsolete#skills');await ready();
    faults.push({label:'stale-revision',match:e=>e.query?.action==='assessment',
      mutate:data=>({...data,v2Revision:'00000000-0000-4000-8000-000000000001'})});
    await edit('Angular');await level('1');
    const before=await direct('/__fixture_counts');
    const count=posts.length;
    await button('Save','.skill-editor-row');await text('Save unconfirmed.');
    await until(()=>posts.length===count+1 && posts.at(-1).entry.status===409);
    assert.equal(posts.at(-1).entry.status,409);
    await button('Read current server state');await button('Discard local retry record…');
    await button('Confirm local discard');await text('server outcome remains unknown');
    assert.equal(posts.length,count+1);assert.equal(await run(ctx.retained),false);
    assert.deepEqual(await direct('/__fixture_counts'),before);
  });
  await check('specialists-and-lineage',async()=>{
    // These identities do not exist in the 32-row seed. Project test-only
    // metadata into GET responses and never send those values to PostgreSQL.
    await ctx.settle();
    const writes=posts.length;
    let specialists;
    const ids=['00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000102'];
    const kinds=['LANGUAGE','CERTIFICATION','EDUCATION'];
    faults.push({label:'specialists',document:'?specialists',match:e=>e.path==='/vacancies'&&e.query?.profile==='alex-de'&&e.query?.action==='inventory'&&e.query?.offset==='0',mutate:data=>{
      const rows=data.items.filter(row=>!row.v2&&!row.assessment);
      kinds.forEach((kind,i)=>Object.assign(rows[i],{kind,name:kind}));
      rawSkillIds(rows.slice(0,3));
      specialists=rows.slice(0,3).map(row=>({id:rawSkillId(row),name:row.name,kind:row.kind}));
      return data;
    }});
    await go('/?specialists#skills');await ready();
    const served=log.findLast(e=>e.synthetic==='specialists'&&e.document==='?specialists'&&e.status===200);
    assert.ok(served,'Intended specialist response was not served');
    assert.deepEqual(specialists.map(row=>row.kind),kinds);
    assert.ok(specialists.every(row=>served.syntheticSkills.some(actual=>actual.id===row.id&&actual.kind===row.kind)));

    for(const [index,kind] of kinds.entries()){
      faults.push({label:kind,document:'?specialists',match:e=>e.path==='/vacancies'&&e.query?.action==='assessment'&&e.query?.skillId===specialists[index].id,mutate:(data,entry)=>{
        assert.equal(rawSkillId({skillId:entry.query.skillId}),specialists[index].id);
        assert.equal(rawSkillId(data.skill),specialists[index].id);
        data.skill.kind=kind;data.skill.name=kind;return data;
      }});
      await edit(kind);await level(['B2','true','ACADEMIC'][index]);
      if(index===1)await has('.skill-editor-row input[type=date]');
      if(index===2)await select('.skill-editor-row label:nth-of-type(3) select','MASTER');
      await button('Cancel','.skill-editor-row');
    }
    await go('/?lineage#skills');await ready();
    for(const incomplete of [true,false]){
      for(let i=0;i<(incomplete?1:2);i++)faults.push({label:'lineage',document:'?lineage',match:e=>e.path==='/vacancies'&&e.query?.action==='assessment',mutate:data=>({
        ...data,remapFrom:ids,previousAssessments:[{skillId:ids[i],name:'Prior '+i,assessment:{level:i?'NONE':'GOOD'}}],
        nextOffset:incomplete||i===1?null:1,
      })});
      await edit('Angular');
      const disabled='[...document.querySelectorAll(".skill-editor-row button")].find(b=>b.textContent==="Save").disabled';
      await wait(disabled);
      if(incomplete)await text('Incomplete lineage');
      else{
        await text('Prior 1');await level('2');
        await click('.skill-editor-row input[type=checkbox]');await wait('!'+disabled);
      }
      await button('Cancel','.skill-editor-row');
    }
    assert.equal(posts.length,writes);
  });
  await check('storage-getter',async()=>{
    const {identifier}=await send('Page.addScriptToEvaluateOnNewDocument',{source:
      'Object.defineProperty(window,"sessionStorage",{get(){throw new DOMException("blocked","SecurityError")}})'});
    try{
      const n=posts.length;
      await go('/?storage#skills');await ready();await edit('Agile');
      await text('Agile');
      await text('Resolve the saved operation before another save.');
      await wait('[...document.querySelectorAll(".skill-editor-row button")].some(b=>b.textContent==="Save" && b.disabled)');
      assert.equal(posts.length,n);
    }finally{await send('Page.removeScriptToEvaluateOnNewDocument',{identifier});}
  });
  await check('storage',async()=>{
      await go('/?reservation#skills');await ready();await edit('Agile');
      await level('3');
      const n=posts.length;
      await run(`(()=>{
        const write=Storage.prototype.setItem;
        window.reservations=0;
        Storage.prototype.setItem=function(key,value){
          if(this===sessionStorage && key.startsWith('job-agent-skills-pending-v1:')){
            window.reservations++;
            throw new DOMException('blocked','SecurityError');
          }
          return write.call(this,key,value);
        };
      })()`);
      await wait('[...document.querySelectorAll(".skill-editor-row button")].some(b=>b.textContent==="Save" && b.matches(":enabled") && b.getClientRects().length)');
      await button('Save','.skill-editor-row');
      await wait('[...document.querySelectorAll(".skill-editor-row [role=status]")].some(e=>e.getClientRects().length && e.textContent==="Check saved Skills operations and session storage. No new request was sent.")');
      assert.equal(await run('window.reservations'),1);
      assert.equal(await run(ctx.retained),false);
      assert.equal(posts.length,n);
  });
  await check('refresh-contention',async()=>{
    const start=log.length;
    for(let i=0;i<2;i++)injection('/session',{label:'refresh',mutate:data=>({...data,state:'REFRESH_REQUIRED'})});
    injection('/auth/refresh',{label:'busy',instead:response({code:'REFRESH_IN_PROGRESS'},409)});
    await go('/?refresh#skills');await ready();
    assert.equal(log.slice(start).filter(e=>e.path==='/auth/refresh').length,1);
  });
  await check('keyboard-cancel-export',async()=>{
    await go('/?keys#skills');await ready();
    await run(`document.querySelector('[aria-label="Edit Agile"]').focus()`);
    async function enter(){
      for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:type==='keyDown'?'\r':''});
    }
    await enter();await has('.skill-editor-row select');
    await run('[...document.querySelectorAll(".skill-editor-row button")].find(b=>b.textContent==="Cancel").focus()');
    await enter();await wait('document.activeElement.getAttribute("aria-label")==="Edit Agile"');
    faults.push({label:'slow-export',match:e=>e.query?.action==='inventory',delay:650});
    await button('Copy assessments');await until(()=>log.some(e=>e.synthetic==='slow-export'));
    await button('Next');await text('Export interrupted');await delay(750);
    assert.equal(await run('!!document.querySelector("a[download]")'),false);
  });
  await check('authority',async()=>{
    await go('/?authority#skills');await ready();await edit('Agile');
    for(let i=0;i<2;i++)injection('/session',{label:'replacement',mutate:data=>({...data,subject:'second'})});
    injection('/vacancies',{label:'denied',instead:response({},403)});
    await run('window.dispatchEvent(new Event("focus"))');
    await until(()=>log.some(e=>e.synthetic==='denied'));
    await wait('!document.querySelector(".skill-editor-row")&&!document.querySelector(".skills-table")');
    injection('/session',{label:'expiration',instead:response({state:'ENDED'})});
    await run('window.dispatchEvent(new Event("focus"))');await has('#signin');
    assert.equal(await run('!!document.querySelector("#site-navigation")'),false);
  });
  await check('logout',async()=>{
    await go('/?logout#skills');await ready();
    await click('#signout');await has('#signin');
    assert.equal(await run('!!document.querySelector("#skills-results")'),false);
    await until(()=>log.some(e=>e.path==='/logout'&&e.status===200));
  });
}
