import { build } from 'esbuild';
import assert from 'node:assert/strict';
await build({entryPoints:['src/audio/engineAudio.ts'],outfile:'scripts/regression/.audio-test.mjs',bundle:true,platform:'node',format:'esm'});
const {CarAudio}=await import('./.audio-test.mjs');
class Param {value=0;setTargetAtTime(){}setValueAtTime(){}linearRampToValueAtTime(){}exponentialRampToValueAtTime(){}}
const nodes=[];
class Node {
 gain=new Param();frequency=new Param();Q=new Param();delayTime=new Param();connections=[];stopped=false;
 connect(n){this.connections.push(n);return n}disconnect(){this.connections=[]}start(){this.started=true}stop(t){if(t===undefined)this.stopped=true;else this.end=t}
}
const c={currentTime:0,sampleRate:100,destination:{},createBuffer:(ch,n)=>({getChannelData:()=>new Float32Array(n)})};
for(const k of ['Gain','Convolver','Delay','BiquadFilter','WaveShaper','Oscillator','BufferSource'])c['create'+k]=()=>{const n=new Node();nodes.push(n);return n};
const vol={master:1,engine:1,effects:1};
for(let run=0;run<3;run++){
 const a=new CarAudio(c);
 for(let i=0;i<36000;i++){
  c.currentTime+=1/60;
  a.update({rpm:9000,throttle:1,speed:60,slip:0.1,surfaceRumble:0,shiftEvent:0,hitEvent:i,hit:20,limiter:false},vol,true);
  for(const n of [...a.bursts])if(n.end<=c.currentTime){n.stopped=true;n.onended?.()}
  assert(a.bursts.size<=16,'bounded impact voices');
 }
 a.stop();a.stop();await new Promise(r=>setTimeout(r,320));
 assert(nodes.filter(n=>n.started).every(n=>n.stopped),'all looping sources and oscillators stopped');
 assert.equal(a.bursts.size,0);
}
console.log('PASS: three 10-minute simulated audio sessions with continuous hits; bounded voices and stopped sources. Mock audio graph, not a sound-quality test.');
