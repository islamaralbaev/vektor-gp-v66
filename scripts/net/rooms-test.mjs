/** Real WS clients exercise the production server; device platforms are address simulations only. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import WS from 'ws';
const catalog = JSON.parse(readFileSync('server/tracks.json'));
const track = catalog.find(t => t.times.length > 1) ?? catalog[0];
const test = createServer();
await new Promise(r => test.listen(0, '127.0.0.1', r)); const port = test.address().port;
await new Promise(r => test.close(r));
const server = spawn(process.execPath, ['server/index.mjs'], {env:{...process.env,PORT:String(port)},stdio:['ignore','pipe','pipe']});
let output = '';server.stdout.on('data', d=>output+=d);server.stderr.on('data', d=>output+=d);
const pause = ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,why,limit=6000) { const end=Date.now()+limit;while(Date.now()<end){if(fn())return;await pause(15);}throw Error(why+'\n'+output); }
const clients=[];
async function client(name,protocol=2,token) {
 const ws=new WS(`ws://127.0.0.1:${port}/ws`), messages=[];
 const heartbeat=setInterval(()=>{if(ws.readyState===WS.OPEN)ws.send(JSON.stringify({type:'ping',t:0}));},2000);
 ws.on('close',()=>clearInterval(heartbeat));
 const c={ws,messages,room:null,id:null,token:null,send:m=>ws.send(JSON.stringify(m)),wait:async(fn,why)=>{await until(()=>messages.some(fn),why);return messages.find(fn);},clear:()=>{messages.length=0;}};
 ws.on('message',raw=>{const m=JSON.parse(raw);messages.push(m);if(m.type==='welcome'){c.id=m.id;c.token=m.token;}if(m.type==='room')c.room=m.room;});
 await new Promise((r,j)=>{ws.on('open',r);ws.on('error',j);});
 c.send({type:'hello',name,color:'#00ff00',protocol,token});clients.push(c);
 if(protocol===2)await c.wait(m=>m.type==='welcome','hello');
 return c;
}
async function error(c,msg,code) {c.clear();c.send(msg);await c.wait(m=>m.type==='error'&&m.code===code,'error '+code);}
async function sameRoom(c,fn,why) {await until(()=>c.room&&fn(c.room),why);return c.room;}
try {
 await until(()=>output.includes('server is running'),'server');
 const h=await client('PC host'),g=await client('Android-shaped client'),r=await client('Race creator');
 const old=await client('Old app',1);await old.wait(m=>m.type==='error'&&m.code==='version','version mismatch');
 for(const code of [undefined,'123','12345','ABCD',47,null,' 0047']) await error(h,{type:'create',code},'badcode');
 await error(g,{type:'join',code:'9999'},'notfound');
 const create={type:'create',code:'0047',trackId:track.data.id,timeOfDay:track.times[0],laps:7,aiFill:20};
 h.send(create);r.send(create);
 await until(()=>[h,r].filter(c=>c.room?.code==='0047').length===1&&[h,r].some(c=>c.messages.some(m=>m.type==='error'&&m.code==='codeused')),'atomic duplicate creation');
 const owner=[h,r].find(c=>c.room?.code==='0047');const loser=owner===h?r:h;
 assert.equal(owner.room.code,'0047');assert.equal(owner.room.settings.laps,7);
 assert.equal(owner.room.settings.aiFill,Math.min(19,track.gridSize-1));
 g.send({type:'join',code:'0047'});await sameRoom(g,r=>r.members.length===2,'leading-zero join');
 assert.equal(g.room.settings.aiFill,Math.min(18,track.gridSize-2));assert.equal(g.room.settings.aiRequested,20);
 const before={...g.room.settings};
 await error(owner,{type:'settings',laps:0},'badsettings');
 await error(owner,{type:'settings',timeOfDay:'imaginary'},'badsettings');
 assert.deepEqual(g.room.settings,before,'invalid settings remain atomic');
 g.send({type:'settings',laps:99,aiFill:0});await pause(80);assert.equal(g.room.settings.laps,7,'nonhost cannot change settings');
 const time=track.times.at(-1);
 owner.send({type:'settings',timeOfDay:time,laps:1,aiFill:0});await sameRoom(g,r=>r.settings.aiFill===0&&r.settings.timeOfDay===time,'settings broadcast');
 assert.equal(g.room.settings.laps,1);assert.equal(g.room.settings.trackHash,track.hash);
 assert.deepEqual(g.room.settings,owner.room.settings,'authoritative race settings identical');
 await error(owner,{type:'start'},'notready');
 g.send({type:'ready',ready:true});await sameRoom(owner,r=>r.members.find(m=>m.id===g.id)?.ready,'ready');
 owner.send({type:'start'});await sameRoom(g,r=>r.phase==='loading','loading');
 await error(loser,{type:'join',code:'0047'},'started');
 owner.send({type:'loaded',trackHash:track.hash});await sameRoom(owner,r=>r.members.find(m=>m.id===owner.id)?.loaded,'host scene loaded');
 // Regression for the former forced 25 s start. Keep the Android-shaped client loading for 26 s.
 await pause(26000);assert.equal(owner.room.phase,'loading','never force start a slow client');assert.equal(owner.room.lightsOut,0);
 const token=g.token,previousId=g.id;g.ws.terminate();
 await sameRoom(owner,r=>r.members.some(m=>m.id===g.id&&!m.connected),'loading disconnect');
 const rejoined=await client('Android resumed',2,token);await sameRoom(rejoined,r=>r.code==='0047','seat resume');assert.equal(rejoined.id,previousId);
 rejoined.send({type:'loaded',trackHash:'wrong'});await sameRoom(owner,r=>r.phase==='lobby','mismatched geometry cancels start');
 await owner.wait(m=>m.type==='error'&&m.code==='trackmismatch','track mismatch surfaced');
 rejoined.send({type:'ready',ready:true});await sameRoom(owner,r=>r.members.find(m=>m.id===rejoined.id)?.ready,'ready again');
 owner.send({type:'start'});await sameRoom(rejoined,r=>r.phase==='loading','load again');
 owner.send({type:'loaded',trackHash:track.hash});rejoined.send({type:'loaded',trackHash:track.hash});
 await sameRoom(rejoined,r=>r.phase==='racing','shared start');
 assert.equal(owner.room.lightsStart,rejoined.room.lightsStart);assert.equal(owner.room.lightsOut,rejoined.room.lightsOut);
 assert.deepEqual(owner.room.entries,rejoined.room.entries,'same grid on all clients');
 assert.equal(owner.room.entries.filter(e=>e.kind==='ai').length,0);
 owner.send({type:'abort'});await sameRoom(rejoined,r=>r.phase==='results','abort results');
 assert.deepEqual(owner.room.results,rejoined.room.results,'shared results');
 owner.send({type:'again'});await sameRoom(rejoined,r=>r.phase==='lobby','again');
 owner.send({type:'leave'});await sameRoom(rejoined,r=>r.hostId===rejoined.id,'host migration');
 rejoined.send({type:'leave'});await until(()=>rejoined.room===null,'leave clears room');
 loser.clear();loser.send({type:'create',code:'0047'});await sameRoom(loser,r=>r.code==='0047','code reuse');
 loser.send({type:'leave'});await until(()=>loser.room===null,'clear reuse');
 loser.send({type:'create',code:'0000',aiFill:0});await sameRoom(loser,r=>r.code==='0000','zero code');
 owner.send({type:'join',code:'0000'});await sameRoom(owner,r=>r.code==='0000','zero join');
 const extras=[];
 for(let i=0;i<6;i++){const c=await client('Driver '+i);c.send({type:'join',code:'0000'});await sameRoom(c,r=>r.members.length===3+i,'capacity member');extras.push(c);}
 const ninth=await client('Ninth driver');await error(ninth,{type:'join',code:'0000'},'full');
 loser.send({type:'settings',aiFill:20});await sameRoom(owner,r=>r.settings.aiRequested===20,'max AI');assert.equal(owner.room.settings.aiFill,owner.room.settings.gridSize-8);
 owner.send({type:'leave'});await sameRoom(loser,r=>r.members.length===7,'leave restores AI slot');assert.equal(loser.room.settings.aiFill,loser.room.settings.gridSize-7);
 console.log('PASS: 4-digit validation, 0047/0000, atomic duplicate requests, reuse, missing/full/started errors, server settings/time/grid capacity, AI 0/max/rebalance, host authority, 26s slow load, reconnect seat, hash mismatch, common start/grid/results, abort/replay/host migration.');
 // Pure platform URL tests; these are not physical PC/Android network tests.
 await build({entryPoints:['src/net/address.ts'],outfile:'scripts/net/.address.mjs',bundle:true,platform:'node',format:'esm',packages:'external'});
 const {socketAddress}=await import('./.address.mjs');
 assert.equal(socketAddress('192.168.1.10',true),'ws://192.168.1.10:3000/ws');
 assert.equal(socketAddress('http://192.168.1.10:4321',true),'ws://192.168.1.10:4321/ws');
 assert.equal(socketAddress('https://race.example/ws'),'wss://race.example/ws');
 for(const address of ['', 'localhost:3000','127.0.0.1:3000','[::1]:3000'])assert.throws(()=>socketAddress(address,true),/serverRequired/);
 for(const address of ['not a host','file:///tmp','http://user:pass@example.com','http://host/wrong'])assert.throws(()=>socketAddress(address),/badAddress/);
 console.log('PASS: Android LAN-IP requirement, default/custom ports, secure URL, invalid address rejection.');
} finally {for(const c of clients)c.ws.terminate();server.kill();}
