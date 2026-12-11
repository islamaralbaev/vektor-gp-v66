import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { build } from 'esbuild';
import WS from 'ws';
import { readFileSync } from 'node:fs';
const catalog = JSON.parse(readFileSync('server/tracks.json'));
const lazurit = catalog.find(t => t.data.id === 'lazurit');

const probe = createServer();
await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
const port = probe.address().port;
await new Promise(resolve => probe.close(resolve));
const origin = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ['server/index.mjs'], { env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
let output = '';
server.stdout.on('data', d => output += d);
server.stderr.on('data', d => output += d);
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, message, timeout = 8000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await fn()) return; await sleep(20); }
  throw Error(message + '\n' + output);
}
let host, guest;
try {
  await until(async () => { try { return (await fetch(origin + '/api/info')).ok; } catch { return false; } }, 'server startup');
  const info = await (await fetch(origin + '/api/info')).json();
  assert.equal(info.port, port);
  const html = await (await fetch(origin)).text();
  assert(html.includes('name="vgp-lan-server"'));
  assert(!html.includes('/@vite/client'), 'production HTML');
  assert.equal((await fetch(origin + '/missing.glb')).status, 404);
  assert.equal((await fetch(origin + '/%ZZ')).status, 400);
  const script = html.match(/src="([^"]+\.js)"/)[1];
  assert((await fetch(new URL(script, origin))).ok, 'production JS reachable');
  const memory = new Map([['vektor-gp:v1:net-server', JSON.stringify('192.0.2.1:3000')]]);
  globalThis.localStorage = { getItem: k => memory.get(k) ?? null, setItem: (k,v) => memory.set(k,v) };
  globalThis.location = new URL(origin);
  globalThis.document = { querySelector: () => ({}) };
  globalThis.window = globalThis;
  globalThis.WebSocket = WS;
  await build({entryPoints:['src/net/client.ts'],outfile:'scripts/net/.client.mjs',bundle:true,platform:'node',format:'esm',packages:'external'});
  host = await import('./.client.mjs?host');
  guest = await import('./.client.mjs?guest');
  assert.equal(host.useNet.getState().server, `127.0.0.1:${port}`, 'served origin beats stale stored address');
  const hMessages = [], gMessages = [];
  host.net.on(m => hMessages.push(m)); guest.net.on(m => gMessages.push(m));
  await host.net.connect({name:'Host',color:'#ff0000',build:null});
  await guest.net.connect({name:'Guest',color:'#00ff00',build:null});
  const hostId = host.useNet.getState().myId, guestId = guest.useNet.getState().myId;
  host.net.send({type:'create',code:'0047',timeOfDay:lazurit.times[0]});
  await until(() => host.useNet.getState().room, 'create');
  const code = host.useNet.getState().room.code;
  guest.net.send({type:'join',code});
  await until(() => guest.useNet.getState().room?.members.length === 2, 'join');
  host.net.send({type:'settings',trackId:'custom:test',trackName:'Test',trackData:{...lazurit.data,id:'custom:test'},trackLength:lazurit.length,trackHash:'test'});
  await until(() => guest.net.trackData?.id === 'custom:test', 'custom track transfer');
  host.net.send({type:'settings',trackId:'lazurit',trackName:'Lazurit',trackLength:5000,aiFill:1});
  await until(() => guest.useNet.getState().room?.settings.trackId === 'lazurit', 'track switch');
  assert.equal(guest.useNet.getState().room.settings.trackLength, lazurit.length, 'server catalog overrides forged length');
  assert.equal(guest.net.trackData, null, 'old custom track cleared');
  guest.net.send({type:'ready',ready:true});
  await until(() => host.useNet.getState().room.members.find(m=>m.id===guestId)?.ready, 'ready');
  host.net.send({type:'start'});
  await until(() => guest.useNet.getState().room?.phase === 'loading', 'loading');
  const trackHash = guest.useNet.getState().room.settings.trackHash;
  host.net.send({type:'loaded',trackHash});guest.net.send({type:'loaded',trackHash});
  await until(() => guest.useNet.getState().room?.phase === 'racing', 'synchronized start');
  assert.equal(host.useNet.getState().room.lightsOut, guest.useNet.getState().room.lightsOut);
  await until(() => Date.now() >= guest.useNet.getState().room.lightsOut, 'lights out', 10000);
  const room = guest.useNet.getState().room;
  const hostCar = room.entries.find(e => e.owner === hostId && e.kind === 'player').netId;
  const guestCar = room.entries.find(e => e.owner === guestId).netId;
  const row = (id,x) => [id,x,0,20,0,10,0,0,0,0,1,6000,0,0,0];
  host.net.send({type:'state',cars:[row(hostCar,11)]});
  guest.net.send({type:'state',cars:[row(guestCar,22)]});
  await until(() => gMessages.some(m=>m.type==='states' && m.cars.some(r=>r[0]===hostCar && r[1]===11)), 'host movement relay');
  await until(() => hMessages.some(m=>m.type==='states' && m.cars.some(r=>r[0]===guestCar && r[1]===22)), 'guest movement relay');
  // First reconnect handshake fails. The second must still restore the same seat.
  let failOnce = true;
  globalThis.WebSocket = class extends WS {
    constructor(url) { super(url); if(failOnce) { failOnce=false; this.on('open',()=>this.close()); } }
  };
  guest.net.ws.terminate();
  await until(() => guest.useNet.getState().status !== 'online', 'disconnect detected');
  await until(() => guest.useNet.getState().status === 'online', 'retry after failed first reconnect');
  assert.equal(guest.useNet.getState().myId, guestId);
  assert.equal(guest.useNet.getState().room.code, code);
  globalThis.WebSocket = WS;
  host.net.send({type:'leave'});
  await until(() => guest.useNet.getState().room.hostId === guestId, 'host migration');
  assert(gMessages.some(m=>m.type==='left' && m.netIds.includes('ai1')), 'retired AI removed from peers');
  guest.net.ws.terminate();
  await until(() => guest.useNet.getState().status === 'reconnecting', 'pending retry');
  guest.net.disconnect();
  await sleep(1200);
  assert.equal(guest.useNet.getState().status, 'idle', 'disconnect cancels retry');
  assert.equal(guest.net.connected, false);
  console.log('PASS: production HTTP/custom port, stale-address override, room create/join, custom track reset, ready/load/start clocks, bidirectional car relay, failed-first-retry recovery, host migration, disconnect cancellation.');
} finally {
  host?.net.disconnect(); guest?.net.disconnect(); server.kill();
}
