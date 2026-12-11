/** body pitch / heave diagnosis: what moves the car's body on a flat straight */
import '../physics/shim-dom';
import { initPhysics } from '../../src/physics/world';
import { createSession, getSession } from '../../src/game/session';
import { AIDriver } from '../../src/ai/driver';
await initPhysics();
createSession(process.argv[2] ?? 'lazurit', 'race', { race: { aiCount: 0, laps: 2, difficulty: 'expert', aggression: 0, start: 'pole' }, seed: 1 });
const s = getSession()!;
const ai = new AIDriver({ id: 0, car: s.car, spec: s.player.spec, track: s.track, difficulty: 'expert', personality: { brake: 0, consistency: 1, aggression: 0 }, aggression: 0, calib: 1 });
ai.fixedEnergyMode = true;
const inp = { throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false };
let fr = 0;
s.controller = (ss) => { if (fr++ % 2 === 0) ai.plan({ others: [], time: ss.wallTime, started: !ss.race || ss.race.started, far: false }, 2 / 60); ai.control(1 / 60, inp as never); return { throttle: inp.throttle, brake: inp.brake, steer: inp.steer, hybrid: false }; };
let rot = 0, kicked = -1, mx = { pitch: 0, roll: 0, ax: 0, ay: 0 }; const rows: string[] = [];
let stats = { maxRateDeg: 0, swings: 0 }; let prevRot = 0, prevD = 0;
for (let k = 0; k < 60 * 70; k++) {
  s.step();
  const c = s.car;
  if (!s.race?.started) continue;
  if (process.env.SPIN && kicked < 0 && c.u > 75) { kicked = k; (c as unknown as { r: number }).r = 2.5; s.controller = () => ({ throttle: 0, brake: 1, steer: 0.35, hybrid: false }); }
  if (kicked > 0 && k - kicked < 300) { mx.pitch = Math.max(mx.pitch, Math.abs(c.pitchDeg)); mx.roll = Math.max(mx.roll, Math.abs(c.rollDeg)); mx.ax = Math.max(mx.ax, Math.abs(c.ax)); mx.ay = Math.max(mx.ay, Math.abs(c.ay));
    if ((k - kicked) % 6 === 0) console.log(`spin +${((k - kicked) / 60).toFixed(2)}s g${c.gear} kmh ${(Math.hypot(c.u, c.v) * 3.6).toFixed(0)} u ${(c.u * 3.6).toFixed(0)} v ${((c.v ?? 0) * 3.6).toFixed(0)} km/h  ax ${c.ax.toFixed(0)}  ay ${c.ay.toFixed(0)}  pitch° ${c.pitchDeg.toFixed(2)} roll° ${c.rollDeg.toFixed(2)}`); }
  if (kicked > 0 && k - kicked === 300) { console.log('MAX', JSON.stringify(mx), 'pitchGrad', s.player.spec.pitchGradDeg, 'rollGrad', s.player.spec.rollGradDeg); break; }
  const pitch = c.pitchDeg;
  rot += (pitch - rot) * Math.min(1, (1 / 60) * 8);
  const d = rot - prevRot; if (d * prevD < 0 && Math.abs(d) > 0.01) stats.swings++; prevD = d; prevRot = rot;
  if (k % 3 === 0 && c.u > 60) rows.push(`t ${c.time.toFixed(2)} v ${(c.u * 3.6).toFixed(0)} g${c.gear} rpm ${c.rpm.toFixed(0)} thr ${inp.throttle.toFixed(2)} ax ${c.ax.toFixed(1)} pitch° ${pitch.toFixed(3)} body° ${rot.toFixed(3)} bump ${c.bump.toFixed(4)} y ${c.y.toFixed(3)} ers ${c.harvestKw?.toFixed(0)} aero ${c.aeroOpen ? 1 : 0}`);
}
console.log(rows.slice(0, +(process.env.N ?? 120)).join('\n'));
console.log('pitch spec grad', s.player.spec.pitchGradDeg, 'swings', stats.swings);
