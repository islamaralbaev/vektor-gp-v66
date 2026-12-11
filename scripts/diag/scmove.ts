// v60 diag: how the Safety car moves — step lengths (judder), heading vs direction of travel (crabbing), acceleration jumps
import '../physics/shim-dom';
import { initPhysics } from '../../src/physics/world';
import { createSession, getSession } from '../../src/game/session';
import { useGame } from '../../src/game/store';
import { raceCalib } from '../../src/ai/racePace';
const id = process.argv[2] ?? 'lazurit';
await initPhysics();
useGame.getState().updateSettings({ tyreAllocation: false, lang: 'uz', safetyCar: 'many', tyreWear: 'x1', damage: 'light' });
createSession(id, 'race', { race: { aiCount: 9, laps: 8, difficulty: 'expert', aggression: 0.5, start: 'last' }, seed: 21, aiCalib: raceCalib(id, 'expert') ?? 1 });
const s = getSession()!;
(s.rc as unknown as { failurePlan: null }).failurePlan = null;
const me = s.player; me.scripted = true; me.car.d = 60; s.world?.removeCar(me.car); s.controller = () => ({ throttle: 0, brake: 0, steer: 0, hybrid: false });
let forced = false, prev: { x: number; z: number; yaw: number; v: number } | null = null, prevA = 0;
const steps: number[] = [], crab: number[] = [], jerk: number[] = [], yawJ: number[] = [], acc: number[] = [];
let zeroSteps = 0, n = 0;
for (let k = 0; k < 60 * 60 * 12; k++) {
  s.step();
  if (!forced && s.race!.order[0].timer.lap >= 3) { const v = s.race!.order.find((r) => r.ai && r.car.u > 30)!; s.rc!.forceFailure(v, true); forced = true; }
  const sc = s.rc!.sc;
  if (!sc || sc.phase === 'gone') { if (forced && prev && s.rc!.state === 'green') break; prev = null; continue; }
  const c = sc.car;
  if (prev && sc.phase !== 'wait') {
    const dx = c.x - prev.x, dz = c.z - prev.z, ds = Math.hypot(dx, dz);
    const expected = sc.v / 60;
    n++;
    if (expected > 0.05) { steps.push(ds / expected); if (ds < 1e-6) zeroSteps++; }
    if (ds > 0.02) { const dirYaw = Math.atan2(dx, dz); let e = dirYaw - c.yaw; while (e > Math.PI) e -= 2 * Math.PI; while (e < -Math.PI) e += 2 * Math.PI; crab.push(Math.abs(e) * 180 / Math.PI); if (process.env.WHERE && Math.abs(e) * 57.3 > 15 && k % 20 === 0) console.log('   crab', (Math.abs(e) * 57.3).toFixed(0), 's', c.s.toFixed(0), 'd', c.d.toFixed(1), 'v', sc.v.toFixed(1), sc.phase); }
    let dy = c.yaw - prev.yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI; yawJ.push(Math.abs(dy) * 60 * 180 / Math.PI);
    const a = (sc.v - prev.v) * 60; acc.push(a); jerk.push(Math.abs(a - prevA) * 60); prevA = a;
  }
  prev = { x: c.x, z: c.z, yaw: c.yaw, v: sc.v };
}
const pct = (a: number[], q: number) => { const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(b.length * q))]; };
console.log(`${id}: ${n} qadam`);
console.log(`  qadam uzunligi / kutilgan: p5 ${pct(steps, 0.05).toFixed(2)} p50 ${pct(steps, 0.5).toFixed(2)} p95 ${pct(steps, 0.95).toFixed(2)} max ${Math.max(...steps).toFixed(2)}; harakatsiz qadamlar ${zeroSteps}`);
console.log(`  burun ↔ harakat yo'nalishi (°): p50 ${pct(crab, 0.5).toFixed(1)} p95 ${pct(crab, 0.95).toFixed(1)} max ${Math.max(...crab).toFixed(1)}`);
console.log(`  burilish tezligi (°/s): p95 ${pct(yawJ, 0.95).toFixed(0)} max ${Math.max(...yawJ).toFixed(0)}`);
console.log(`  tezlanish (m/s²): min ${Math.min(...acc).toFixed(1)} max ${Math.max(...acc).toFixed(1)}; ryvok (m/s³) p95 ${pct(jerk, 0.95).toFixed(0)} max ${Math.max(...jerk).toFixed(0)}`);
