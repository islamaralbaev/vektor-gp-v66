// v61: allocation per simulation step (20 cars racing): sampled heap profile incl. collected objects, by function
import '../physics/shim-dom';
import { Session as InspSession } from 'node:inspector/promises';
import { initPhysics } from '../../src/physics/world';
import { createSession, getSession } from '../../src/game/session';
import { useGame } from '../../src/game/store';
import { AIDriver } from '../../src/ai/driver';
import { raceCalib } from '../../src/ai/racePace';

await initPhysics();
useGame.getState().updateSettings({ lang: 'uz', safetyCar: 'off' });
const id = process.argv[2] ?? 'lazurit';
createSession(id, 'race', { race: { aiCount: 19, laps: 10, difficulty: 'expert', aggression: 0.5, start: 'middle' }, seed: 5, aiCalib: raceCalib(id, 'expert') ?? 1 });
const s = getSession()!;
const ai0 = s.cars.find((r) => r.ai)!.ai!;
s.player.ai = new AIDriver({ id: s.player.id, car: s.player.car, spec: s.player.spec, track: s.track, difficulty: 'expert', personality: { brake: 0, consistency: 0.8, aggression: 0.6 }, aggression: 0.6, calib: (ai0 as any).calib, seed: 99 } as any);
s.controller = () => ({ ...s.player.input });
for (let k = 0; k < 60 * 25; k++) s.step();
const N = 60 * 20;
const ins = new InspSession(); ins.connect();
await ins.post('HeapProfiler.enable');
await ins.post('HeapProfiler.startSampling', { samplingInterval: 1024, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
const t0 = performance.now();
for (let k = 0; k < N; k++) s.step();
const ms = performance.now() - t0;
const { profile } = await ins.post('HeapProfiler.stopSampling') as any;
const self = new Map<string, number>();
let total = 0;
const walk = (n: any, stack: string[]) => {
  const cf = n.callFrame; const name = `${cf.functionName || '(anon)'} ${(cf.url.split('/').pop() || '')}:${cf.lineNumber}`;
  if (n.selfSize) { self.set(name, (self.get(name) ?? 0) + n.selfSize); total += n.selfSize; }
  for (const c of n.children) walk(c, stack);
};
walk(profile.head, []);
console.log(`${id}: ${N} steps, ${(ms / N).toFixed(2)} ms/step, allocated ${(total / 1048576).toFixed(1)} MB → ${(total / N / 1024).toFixed(1)} KB/step`);
for (const [k, v] of [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, +(process.env.TOP ?? 30))) console.log(`  ${(v / N).toFixed(0).padStart(7)} B/step  ${k}`);
process.exit(0);
