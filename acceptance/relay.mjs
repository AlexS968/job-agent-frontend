// One Docker stdio stream, one fixed HTTP endpoint. Never accept a destination
// from a frame. Relay bytes unchanged, including cookies, redirects and aborts.
import {createServer,connect} from 'node:net';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import assert from 'node:assert/strict';

export async function relay(port,child){
  assert.ok(Number.isInteger(port)&&port>0&&port<=65535);
  const input=child?child.stdout:process.stdin;
  const output=child?child.stdin:process.stdout;
  const sockets=new Map();
  let next=0,stopped=false,ready=false;
  const frame=(id,data)=>output.write(JSON.stringify([id,data])+'\n');
  function track(id,socket){
    assert.ok(sockets.size<128);
    sockets.set(id,socket);
    socket.on('data',bytes=>{
      if(!frame(id,bytes.toString('base64'))){
        socket.pause();
        output.once('drain',()=>socket.resume());
      }
    });
    socket.on('error',()=>socket.destroy());
    socket.on('close',()=>{if(sockets.delete(id)&&!stopped)frame(id,null);});
  }
  const lines=createInterface({input});
  const stop=()=>{
    stopped=true;
    for(const socket of sockets.values())socket.destroy();
    if(child)child.kill();
    else process.exit(1);
  };
  output.on('error',stop);
  lines.on('close',stop);
  lines.on('line',line=>{
    try{
      const [id,data]=JSON.parse(line);
      if(child && !ready){
        assert.deepEqual([id,data],[0,'ready']);
        ready=true;
        return;
      }
      assert.ok(Number.isSafeInteger(id)&&id>0);
      if(child && data==='open!'){
        assert.equal(id,++next);
        track(id,connect(port,'127.0.0.1'));
      }else if(data===null){
        sockets.get(id)?.end();
        sockets.delete(id);
      }else{
        assert.ok(id<=next && typeof data==='string' && data.length<=1024*1024);
        sockets.get(id)?.write(Buffer.from(data,'base64'));
      }
    }catch{stop();}
  });
  if(child){
    try{
      await once(lines,'line',{signal:AbortSignal.timeout(10000)});
      assert.ok(ready&&!stopped);
    }catch(error){stop();throw error;}
    return {stop,verify:()=>assert.ok(!stopped,'Loopback relay interrupted')};
  }
  const server=createServer(socket=>{
    frame(++next,'open!');
    track(next,socket);
  });
  server.listen(port,'127.0.0.1');
  await once(server,'listening');
  frame(0,'ready');
}
