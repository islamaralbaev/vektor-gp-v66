import './shim-dom';
import { initPhysics } from '../../src/physics/world';
import { createSession, getSession } from '../../src/game/session';
import { useGame } from '../../src/game/store';
await initPhysics();
useGame.getState().updateSettings({ tyreAllocation: false });
const id = process.argv[2] ?? 'chorsu';
createSession(id, 'race', { race: { aiCount: 19, laps: 3, difficulty: (process.argv[3] ?? 'expert') as 'expert', aggression: 0.5, start: 'last' }, seed: +(process.env.SEED ?? 7), aiCalib: 1 });
const s = getSession()!;
import { AIDriver } from '../../src/ai/driver';
if (process.env.PLAYER) {
  const ai = new AIDriver({ id: 0, car: s.car, spec: s.player.spec, track: s.track, difficulty: 'expert', personality: { brake: 0, consistency: 0.7, aggression: 0.5 }, aggression: 0.5, calib: 1 });
  const inp = { throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false };
  let fr = 0;
  s.controller = (ss) => { if (fr++ % 2 === 0) ai.plan({ others: ss.cars.filter((o) => o !== ss.player).map((o) => ({ id: o.id, car: o.car, progress: 0 })), time: ss.wallTime, started: !!ss.race?.started, far: false }, 2 / 60); ai.control(1 / 60, inp); return inp; };
} else {
s.controller = () => ({ throttle: 0, brake: 1, steer: 0, hybrid: false });
s.world?.removeCar(s.car); s.player.scripted = true; s.car.d = 60;
}
if (process.env.SOLO) for (const o of [...s.cars]) { if (o === s.player || o.name.includes(process.env.SOLO)) continue; s.world?.removeCar(o.car); s.cars.splice(s.cars.indexOf(o), 1); }
const seen = new Map<number, number>();
let n = 0;
for (let k = 0; k < 60 * +(process.env.SECS ?? 200); k++) {
  s.step();
  for (const rc of s.cars) {
    if ((process.env.SOLO || (process.env.WATCH && rc.name.includes(process.env.WATCH))) && rc.ai) {
      const c = rc.car; const ring = ((rc as any)._ring ??= []);
      let best: any = null, bd = 1e9; for (const o of s.cars) { if (o === rc) continue; let ds = o.car.s - c.s; if (ds < -s.track.length/2) ds += s.track.length; if (ds > 0 && ds < bd) { bd = ds; best = o; } }
      const ah = best ? `AH ${best.name.split(' ')[0]} ds ${bd.toFixed(1)} d ${best.car.d.toFixed(1)} v ${(best.car.u*3.6).toFixed(0)} our ${(s.track.racing.offset[best.car.trackIdx]).toFixed(1)}` : '';
      ring.push(ah + ` | s ${c.s.toFixed(0)} v ${(c.u*3.6).toFixed(0)} prof ${(rc.ai['profile'].speed[c.trackIdx]*rc.ai.paceK*3.6).toFixed(0)} th ${rc.input.throttle.toFixed(2)} br ${rc.input.brake.toFixed(2)} st ${rc.input.steer.toFixed(2)} vy ${c.v.toFixed(1)} r ${c.r.toFixed(2)} slipR ${c.slipR.toFixed(2)} d ${c.d.toFixed(1)} line ${s.track.racing.offset[c.trackIdx].toFixed(1)} sc ${rc.mods.slideCond.toFixed(2)} cap ${((rc.ai as any).trafficLimit*3.6).toFixed(0)} lead ${(rc.ai as any).leadDecel.toFixed(0)} pk ${rc.ai.paceK.toFixed(2)} ex ${(rc.ai as any).extra.toFixed(1)} lane ${rc.ai.laneD?.toFixed(1)} m ${rc.ai.mode} fuel ${rc.fuel.toFixed(0)} gear ${c.gear} wing ${c.wingOpen} kerb ${(c as any).onKerb ?? ''}`);
      if (process.env.ATS && Math.abs(c.s - +process.env.ATS) < 1.2 && rc.timer.lap === 1) console.log('  @', ring[ring.length-1]);
      if (ring.length > +(process.env.RING ?? 90)) ring.shift();
      if (rc.ai.mode === 'recover' && (rc as any)._m !== 'recover' && rc.car.u > 5) { ring.filter((_: string, k: number) => k % 5 === 0).forEach((l: string) => console.log('   ', l)); }
    }
    if (rc.ai && rc.ai.mode === 'recover' && (rc as any)._m !== 'recover' && process.env.REC) console.log(`  REC t ${s.wallTime.toFixed(1)} ${rc.name} s ${rc.car.s.toFixed(0)} v ${(rc.car.u*3.6).toFixed(0)} off ${rc.car.offTrack} beached ${rc.car.beached} d ${rc.car.d.toFixed(1)} hw ${s.track.hw[rc.car.trackIdx].toFixed(1)} line ${s.track.racing.offset[rc.car.trackIdx].toFixed(1)} vy ${rc.car.v.toFixed(1)} r ${rc.car.r.toFixed(2)} grip ${rc.ai.tyreGrip.toFixed(3)} gripW ${rc.mods.gripW?.map((g: number) => g.toFixed(2))} `);
    (rc as any)._m = rc.ai?.mode;
    const im = rc.car.impact;
    if (!im || seen.get(rc.id) === im.seq) continue;
    seen.set(rc.id, im.seq);
    if (process.env.WATCH && rc.name.includes(process.env.WATCH) && !(rc as any)._dumped && im.dv > 3) { (rc as any)._dumped = 1; ((rc as any)._ring ?? []).filter((_: string, k: number) => k % 4 === 0).forEach((l: string) => console.log('   ', l)); }
    if ((im.dvn ?? im.dv) < +(process.env.MIN ?? 2.2) && im.dv < 6) continue;
    if (n++ < +(process.env.N ?? 40)) console.log(`t ${s.wallTime.toFixed(1)} ${rc.name.padEnd(16)} lap ${rc.timer.lap} s ${rc.car.s.toFixed(0)} ${im.wall ? 'WALL' : 'CAR '} dv ${im.dv.toFixed(1)} dvn ${im.dvn.toFixed(1)} ang ${im.angle.toFixed(0)} v ${(im.speed*3.6).toFixed(0)} mode ${rc.ai?.mode} ret ${rc.damage.retired}`);
  }
}
for (const rc of s.cars) if (rc.damage.retired) console.log('RET', rc.name, rc.damage.last?.kind, 'lap', rc.timer.lap);
console.log('retired', s.cars.filter((c) => c.damage.retired).length, 'impacts', n);
