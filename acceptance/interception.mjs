// A cancellation can arrive before or after the protocol error. Correlate
// within one target by networkId, never by URL, elapsed time or error text alone.
const paths=new Set(['/','/session','/auth/refresh','/logout','/config','/feedback','/vacancies',
  '/source-report','/quality','/yield','/market-analysis']);
export function interception(origin,send){
  const requests=new Map(),cancelled=new Set(),pending=new Set(),errors=[];
  function observe({method,params}){
    if(method==='Network.requestWillBeSent'){
      const {requestId,request}=params;
      // Redirects reuse network IDs. Never correlate ambiguous chains.
      requests.set(requestId,requests.has(requestId)?null:request.url);
    }
    if(method==='Network.loadingFailed' && params.canceled===true)cancelled.add(params.requestId);
    if(method!=='Fetch.requestPaused')return;
    const {requestId,networkId,request}=params;
    const url=new URL(request.url);
    const allowed=url.origin===origin;
    const action=allowed?'Fetch.continueRequest':'Fetch.failRequest';
    const path=allowed && paths.has(url.pathname)?url.pathname:
      allowed && /^\/assets\/index-[\w-]+\.(js|css)$/.test(url.pathname)?url.pathname:'[redacted]';
    const task=send(action,allowed?{requestId}:{requestId,errorReason:'BlockedByClient'}).catch(error=>{
      const reason=error.protocolMessage;
      const detail=['Invalid InterceptionId.','Invalid InterceptionId','Invalid interception id',
        'Invalid interception ID','Invalid requestId'].includes(reason)?reason:
        error.message==='Timeout '+action?'timeout':'other protocol error';
      errors.push({allowed,path,action,networkId,url:request.url,code:error.protocolCode??null,detail});
    });
    pending.add(task);
    void task.finally(()=>pending.delete(task));
  }
  async function finish(){
    while(pending.size)await Promise.all([...pending]);
    return errors.map(({url,...record})=>{
      const correlated=Boolean(record.networkId && cancelled.has(record.networkId) &&
        requests.get(record.networkId)===url);
      const tolerated=record.allowed && correlated && record.code===-32602 &&
        ['Invalid InterceptionId.','Invalid InterceptionId','Invalid interception id','Invalid interception ID'].includes(record.detail);
      return {...record,correlated,tolerated};
    });
  }
  return {observe,finish};
}
