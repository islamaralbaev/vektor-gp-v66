/** Production protocol exercised with accelerated wall clock and synthetic car snapshots, not a driving benchmark. */
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { createServer } from 'node:net';
import { readFileSync } from 'node:fs';
import WS from 'ws';
const catalog = JSON.parse(readFileSync('server/tracks.json'));
const track = catalog[0], L=track.length;
const probe=createServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));
const server=fork('server/index.mjs',[],{env:{...process.env,PORT:String(port)},execArgv:['--import',new URL('./test-clock.mjs',import.meta.url).href],silent:true});
let log='';server.stdout.on('data',d=>log+=d);server.stderr.on('data',d=>log+=d);
const clients=[],sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,why){const end=Date.now()+6000;while(Date.now()<end){if(fn())return;await sleep(5);}throw Error(why+'\n'+log);}
async function client(name,token){const ws=new WS(`ws://127.0.0.1:${port}/ws`);const c={ws,messages:[],room:null,send:m=>ws.send(JSON.stringify(m))};clients.push(c);ws.on('message',b=>{const m=JSON.parse(b);c.messages.push(m);if(m.type==='welcome'){c.id=m.id;c.token=m.token;}if(m.type==='room')c.room=m.room;});await new Promise(r=>ws.on('open',r));c.send({type:'hello',protocol:2,token,name,color:'#00ff00'});await until(()=>c.id,'welcome');return c;}
let seq=0;
async function advance(ms){const id=++seq;await new Promise(r=>{const fn=m=>{if(m.type==='clock'&&m.id===id){server.off('message',fn);r();}};server.on('message',fn);server.send({type:'testAdvance',id,ms});});}
try {
 await until(()=>log.includes('server is running'),'startup');const h=await client('Host'),g=await client('Guest');
 h.send({type:'create',code:'8842',trackId:track.data.id,laps:1,aiFill:1});await until(()=>h.room,'create');g.send({type:'join',code:'8842'});await until(()=>g.room?.members.length===2,'join');
 g.send({type:'ready',ready:true});await until(()=>h.room.members.find(m=>m.id===g.id)?.ready,'ready');h.send({type:'start'});await until(()=>g.room.phase==='loading','load');
 for(const c of [h,g])c.send({type:'loaded',trackHash:track.hash});await until(()=>g.room.phase==='racing','start');
 const entries=g.room.entries,human=entries.find(e=>e.owner===h.id&&e.kind==='player'),guest=entries.find(e=>e.owner===g.id),ai=entries.find(e=>e.kind==='ai');assert.equal(ai.owner,h.id);
 const row=(id,s,t)=>{const a=(s%L)/L*Math.PI*2,R=L/(Math.PI*2);return[id,R*Math.sin(a),0,R*Math.cos(a),a,80,0,s%L,0,s,7,11000,0,0,t];};
 // A guest must not be able to inject the host's AI snapshots.
 g.send({type:'state',cars:[row(ai.netId,0,0)]});await sleep(70);assert(!h.messages.some(m=>m.type==='states'&&m.cars.some(r=>r[0]===ai.netId)),'one AI authority');
 await advance(Math.max(0,g.room.lightsOut-Date.now()+50));
 let t=0,s=0;
 while(s<=L+1){
  h.send({type:'state',cars:[row(human.netId,s,t),row(ai.netId,s,t)]});g.send({type:'state',cars:[row(guest.netId,s,t)]});
  // A ping is queued after the state, confirming the production handler consumed that snapshot.
  const marker=++seq;g.send({type:'ping',t:marker});await until(()=>g.messages.some(m=>m.type==='pong'&&m.t===marker),'state ack');
  if(s>=L)break;
  const ds=Math.min(80,L+1-s);await advance(ds/80*1000);t+=ds/80;s+=ds;
 }
 await until(()=>g.room.phase==='results','full lap results');assert.deepEqual(h.room.results,g.room.results);assert.equal(g.room.results.length,3);
 for(const result of g.room.results){assert.equal(result.laps,1);assert.equal(result.dnf,false);assert.equal(result.flags,0);assert(result.best>5);}
 assert.equal(new Set(g.room.results.map(r=>r.pos)).size,3);
 assert(g.messages.some(m=>m.type==='lap'&&m.finished),'authoritative checkpoint lap finish');
 // The WebView may keep control pongs working after JS/AI is backgrounded.
 // Expire that silent application session, retaining the active peer.
 const oldToken=h.token,oldId=h.id;
 await advance(21000);g.send({type:'ping',t:99001});
 await until(()=>g.messages.some(m=>m.type==='pong'&&m.t===99001),'active peer heartbeat');
 await until(()=>h.ws.readyState===WS.CLOSED,'stale JS connection terminated');
 await advance(11000);g.send({type:'ping',t:99002});
 await until(()=>g.room.hostId===g.id&&g.room.members.length===1,'expired host migrated/cleaned');
 const expired=await client('Expired session',oldToken);
 assert.notEqual(expired.id,oldId);
 await until(()=>expired.messages.some(m=>m.type==='room'&&m.room===null),'expired token gets explicit empty room');
 console.log('PASS: host-only AI snapshots, full checkpoint lap for two humans + AI, shared classified finish/results, no validation flags; background heartbeat expiry, stale session cleanup and explicit empty reconnect (accelerated server clock; synthetic movement).');
} finally {for(const c of clients)c.ws.terminate();server.kill();}
