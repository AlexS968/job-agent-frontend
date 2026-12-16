import {verifySandbox} from './sandbox.mjs';
import {interception} from './interception.mjs';
import {writeFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';

// Same Chromium pipe and loopback isolation as the backend A9 probe.
export async function launch(origin,token,out,guest) {
  const monitor=interception(origin,send);
  const child=guest.launch(['--headless=new','--remote-debugging-pipe','--no-first-run','--disable-gpu',
    '--disable-background-networking','--disable-component-update','--disable-sync','--disable-default-apps',
    '--disable-extensions','--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
    '--proxy-server=http://127.0.0.1:9','--proxy-bypass-list=<-loopback>;'+new URL(origin).host,
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--user-data-dir=/tmp/profile','about:blank']);
  let id=0,buffer='',sessionId;
  const calls=new Map(),assets=new Set(),violations=[];
  const closed=new Promise(resolve=>{child.once('exit',resolve);child.once('error',resolve);});
  const stop=()=>child.kill('SIGKILL');
  process.once('exit',stop);
  async function close(){
    child.kill('SIGTERM');
    await Promise.race([closed,delay(2500,undefined,{ref:false})]);
    if(child.exitCode===null && !child.signalCode) stop();
    process.off('exit',stop);
  }
  child.stdout.setEncoding('utf8');
  child.stdout.on('data',chunk=>{
    buffer+=chunk;
    while(buffer.includes('\0')){
      const end=buffer.indexOf('\0');
      const message=JSON.parse(buffer.slice(0,end));
      buffer=buffer.slice(end+1);
      monitor.observe(message);
      if(message.method==='Fetch.requestPaused' && new URL(message.params.request.url).origin!==origin)
        violations.push('blocked external request');
      if(message.method==='Network.requestWillBeSent'){
        const url=new URL(message.params.request.url);
        if(['http:','https:'].includes(url.protocol) && url.origin!==origin) violations.push('external request');
      }
      if(message.method==='Network.responseReceived'){
        const {url,status}=message.params.response;
        if(status===200 && url.startsWith(origin+'/assets/')) assets.add(new URL(url).pathname);
      }
      if(message.method==='Runtime.exceptionThrown') violations.push('unhandled browser exception at line '+message.params.exceptionDetails.lineNumber);
      const cb=calls.get(message.id);
      if(cb) cb(message);
    }
  });
  child.stdin.on('error',()=>stop());
  function send(method,params={},session=sessionId){
    return new Promise((resolve,reject)=>{
      const key=++id;
      const timer=setTimeout(()=>{calls.delete(key);reject(Error('Timeout '+method));},15000);
      calls.set(key,msg=>{
        calls.delete(key);clearTimeout(timer);
        if(msg.error) reject(Object.assign(Error(method+' failed'),{
          protocolCode:msg.error.code,protocolMessage:msg.error.message,
        }));else resolve(msg.result);
      });
      child.stdin.write(JSON.stringify({id:key,method,params,sessionId:session??undefined})+'\0');
    });
  }
  async function evaluate(expression){
    const res=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(res.exceptionDetails) throw Error(res.exceptionDetails.exception?.description?.split('\n')[0] ?? 'Evaluation failed');
    return res.result.value;
  }
  async function wait(expression){
    for(let i=0;i<80;i++){
      if(await evaluate('Boolean('+expression+')')) return;
      await delay(100);
    }
    throw Error('Timed out: '+expression);
  }
  const q=JSON.stringify;
  const el=css=>'document.querySelector('+q(css)+')';
  async function click(css){
    await wait(el(css)+' && !'+el(css)+'.disabled');
    await evaluate(el(css)+'.click()');
  }
  async function button(label,scope='body'){
    const expr='[...document.querySelectorAll('+q(scope+' :is(button,summary)')+')].find(b=>b.textContent.trim()==='+q(label)+' && b.getClientRects().length && !b.disabled)';
    await wait(expr);
    await evaluate(expr+'.click()');
  }
  async function select(css,value){
    await wait(el(css)+' && !'+el(css)+'.disabled');
    await evaluate('(()=>{const e='+el(css)+';e.value='+q(value)+';if(e.value!=='+q(value)+')throw Error("Option missing");e.dispatchEvent(new Event("change",{bubbles:true}))})()');
  }
  async function shot(name){
    const {data}=await send('Page.captureScreenshot',{format:'png'});
    await writeFile(join(out,name+'.png'),Buffer.from(data,'base64'));
  }
  async function size(width){
    await send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
  }
  async function go(path){
    assert.ok(path.startsWith('/') && !path.startsWith('//'));
    const previous=await evaluate('performance.timeOrigin');
    const oldURL=await evaluate('location.href');
    const {frameId,errorText,loaderId}=await send('Page.navigate',{url:origin+path});
    if(loaderId && oldURL!=='about:blank') await wait('performance.timeOrigin!=='+previous);
    assert.ok(frameId && !errorText);
    await wait('location.origin==='+q(origin)+' && document.readyState==="complete"');
  }
  try{
    const versionInfo=await send('Browser.getVersion');
    await writeFile(join(out,'browser-version.json'),JSON.stringify(versionInfo,null,2)+'\n');
    const version=versionInfo.product;
    const {targetId}=await send('Target.createTarget',{url:'about:blank'});
    sessionId=(await send('Target.attachToTarget',{targetId,flatten:true})).sessionId;
    for(const domain of ['Page','Runtime','Network']) await send(domain+'.enable');
    await send('Page.navigate',{url:'chrome://sandbox/'});
    await wait('location.protocol==="chrome:" && document.readyState==="complete" && document.body');
    const sandbox=await evaluate('document.body.innerText');
    await writeFile(join(out,'sandbox.txt'),sandbox);
    await writeFile(join(out,'sandbox-status.json'),JSON.stringify(verifySandbox(sandbox),null,2)+'\n');
    await shot('sandbox');
    await send('Page.navigate',{url:'about:blank'});
    await wait('location.href==="about:blank" && document.readyState==="complete"');
    // Pause all requests. The interceptor admits only the exact fixture origin.
    await send('Fetch.enable');
    await size(1280);
    await send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:'/tmp'},null);
    await send('Page.addScriptToEvaluateOnNewDocument',{source:
      'Object.defineProperty(navigator,"clipboard",{configurable:true,value:{write:async()=>{throw new DOMException("Denied","NotAllowedError")}}})'});
    const cookie=await send('Network.setCookie',{url:origin,name:'__Host-job-agent-session',value:token,
      secure:true,httpOnly:true,path:'/'});
    assert.ok(cookie.success);
    return {download:guest.download,monitor,send,evaluate,wait,button,click,select,shot,size,go,close,assets,violations,version};
  }catch(error){await close();throw error;}
}
