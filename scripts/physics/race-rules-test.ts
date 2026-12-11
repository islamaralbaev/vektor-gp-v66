/**
 * Race rules test (npm run test:race [track]):
 *  1. Teams: 10 teams × 2 drivers, "Mening jamoam" = the player + an AI teammate, 19 AI drivers with Uzbek names.
 *  2. 3-lap race on Soft, "Real" wear: the player's tyres end at ≈ 15–20 %.
 *  3. 10-lap race with one pit stop for the player: the tyres are really changed (compound, wear back to 0 %,
 *     the tower's compound) — and the AI's own stops with "×3" wear.
 */
import './shim-dom';
import { initPhysics } from '../../src/physics/world';
import { createSession, getSession, DT, type Session } from '../../src/game/session';
import { useGame } from '../../src/game/store';
import { AIDriver } from '../../src/ai/driver';
import { TEAMS, MY_TEAM } from '../../src/data/teams';
import { teamBox } from '../../src/game/pit';
import type { CarInput } from '../../src/physics/carPhysics';
import type { Compound } from '../../src/data/tyres';

const trackId = process.argv[2] ?? 'chorsu';
await initPhysics();
const st = useGame.getState();
st.updateSettings({ damage: 'full', tyreAllocation: false, lang: 'uz', teamId: MY_TEAM, playerName: 'Islom', tyreWear: 'real' });

let fails = 0;
const check = (ok: boolean, msg: string) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const pct = (w: number) => `${(w * 100).toFixed(1)} %`;

/** Expert AI on the player's car (sees the other cars); `pit()` drives it into the own box and out again. */
function autopilot(s: Session) {
  const ai = new AIDriver({ id: 0, car: s.car, spec: s.player.spec, track: s.track, difficulty: 'expert', personality: { brake: 0, consistency: 0.8, aggression: 0.4 }, aggression: 0.4, calib: 1 });
  const inp: CarInput = { throttle: 0, brake: 0, steer: 0, shiftUp: false, shiftDown: false, wingBoost: false, hybrid: false };
  let frame = 0;
  s.controller = (ss) => {
    if (ai.pit?.phase === 'in' && ss.pitPhase === 'service') ai.pit.phase = 'stop';
    if (ai.pit?.phase === 'stop' && ss.pitPhase === 'track') ai.pit.phase = 'out';
    if (frame++ % 2 === 0) {
      const others = ss.cars.filter((o) => o !== ss.player).map((o) => ({ id: o.id, car: o.car, progress: o.timer.progress }));
      ai.plan({ others, time: ss.wallTime, started: !ss.race || ss.race.started, far: false }, DT * 2);
    }
    ai.control(DT, inp);
    return { throttle: inp.throttle, brake: inp.brake, steer: inp.steer, hybrid: inp.hybrid };
  };
  return { ai, pit: () => { ai.pit = { box: s.pitBox!, phase: 'in' }; } };
}
const run = (s: Session, until: () => boolean, maxSec: number) => { for (let k = 0; k < maxSec * 60 && !until(); k++) s.step(); };

/* ------------------------------------------------------------------ 1. teams and drivers */
{
  console.log('\n1. Jamoalar va haydovchilar');
  check(TEAMS.length === 10 && TEAMS.every((t) => t.drivers.length === 2), `10 jamoa × 2 haydovchi (${TEAMS.length})`);
  const mine = TEAMS.find((t) => t.id === MY_TEAM)!;
  check(mine.name === 'Mening jamoam' && mine.nameEn === 'My Team', `o‘yinchi jamoasi: ${mine.name} / ${mine.nameEn}`);
  createSession(trackId, 'race', { race: { aiCount: 19, laps: 3, difficulty: 'expert', aggression: 0.5, start: 'last' }, seed: 5 });
  const s = getSession()!;
  const ais = s.cars.filter((c) => c.kind === 'ai');
  check(s.cars.length === 20 && ais.length === 19, `poygada 20 bolid (19 AI)`);
  check(s.player.name === 'Islom' && s.player.teamId === MY_TEAM, `o‘yinchi: ${s.player.name}, jamoa ${s.player.team}`);
  const mate = ais.find((c) => c.teamId === MY_TEAM);
  check(!!mate && mate.name === 'Jasur Toshmatov', `jamoadosh: ${mate?.name} (${mate?.team})`);
  const names = ais.map((c) => c.name);
  check(new Set(names).size === 19, '19 xil ism');
  console.log('   ' + TEAMS.map((t) => `${t.name}: ${t.id === MY_TEAM ? 'Islom' : t.drivers[0]}, ${t.drivers[1]}`).join('\n   '));
}

/* ------------------------------------------------------------------ 2. 3 laps on Soft, real wear */
{
  console.log('\n2. 3 aylana, Yumshoq, "Real" yeyilish');
  useGame.getState().setTyreChoice('soft');
  createSession(trackId, 'race', { race: { aiCount: 19, laps: 3, difficulty: 'expert', aggression: 0.5, start: 'last' }, seed: 5 });
  const s = getSession()!;
  autopilot(s);
  run(s, () => s.race!.phase === 'done' || s.player.finished, 600);
  const w = s.player.tyres.wear;
  check(s.player.tyres.compound === 'soft' && w >= 0.13 && w <= 0.22, `o‘yinchi marrada: ${s.player.tyres.compound}, yeyilish ${pct(w)} (kutilgan ≈ 15–20 %), ${s.player.timer.completedLaps.length} aylana`);
  const softAi = s.cars.filter((c) => c.kind === 'ai' && c.tyres.compound === 'soft');
  if (softAi.length) console.log(`   AI Yumshoqda: ${softAi.map((c) => `${c.name} ${pct(c.tyres.wear)}`).join(', ')}`);
  const comp = s.cars.filter((c) => c.kind === 'ai').reduce((m, c) => { m[c.tyres.compound] = (m[c.tyres.compound] ?? 0) + 1; return m; }, {} as Record<string, number>);
  console.log(`   AI tanlovi (3 aylana, Real): ${JSON.stringify(comp)}`);
}

/* ------------------------------------------------------------------ 3. 10 laps, one stop */
function tenLaps(wear: 'real' | 'x3', playerStopLap: number, label: string, aiSoft = false) {
  console.log(`\n3${label}. 10 aylana, "${wear}" yeyilish, o‘yinchi ${playerStopLap}-aylanada pitga kiradi`);
  useGame.getState().updateSettings({ tyreWear: wear });
  useGame.getState().setTyreChoice('soft');
  createSession(trackId, 'race', { race: { aiCount: 19, laps: 10, difficulty: 'expert', aggression: 0.5, start: 'last' }, seed: 9 });
  const s = getSession()!;
  s.nextCompound = 'medium' as Compound;
  // ×3 test: the whole field starts on Soft (≈ 5 laps of life) — the AI has to stop
  if (aiSoft) for (const c of s.cars) if (c.kind === 'ai') c.tyres = { ...c.tyres, compound: 'soft' };
  const ap = autopilot(s);
  // (the request comes mid-lap: the short pit lane's entry is just before the line)
  run(s, () => s.player.timer.completedLaps.length >= playerStopLap - 1 && s.car.s > s.track.length * 0.5, 60 * 20);
  const before = { c: s.player.tyres.compound, w: s.player.tyres.wear };
  ap.pit();
  run(s, () => s.pitPhase === 'service', 200);
  check(s.pitPhase === 'service', `o‘yinchi o‘z boksida to‘xtadi (aylana ${s.player.timer.completedLaps.length + 1})`);
  if (s.pitPhase !== 'service') for (const e of s.pitLog) console.log(`     ${e.t.toFixed(2)} ${e.step} ${e.info ?? ''}`);
  if (s.pitPhase !== 'service') {
    const box = s.pitBox!;
    console.log(`     retire ${JSON.stringify(s.retire)} pitHold ${s.pitHold} phase ${s.pitPhase} inp ${JSON.stringify(s.input)} gear ${s.car.gear} rpm ${s.car.rpm?.toFixed(0)} served ${(s as any).boxServed} hit ${s.car.hitEvent} dmg ${JSON.stringify(s.player.damage)}`);
    console.log(`     player s ${s.car.s.toFixed(1)} d ${s.car.d.toFixed(2)} u ${s.car.u.toFixed(2)} box s ${box.s.toFixed(1)} d ${box.boxD.toFixed(2)} bay ${box.bay}`);
    for (const o of s.cars) if (o !== s.player && Math.abs(o.car.s - s.car.s) < 40) console.log(`     ${o.short} s ${o.car.s.toFixed(1)} d ${o.car.d.toFixed(2)} u ${o.car.u.toFixed(2)} pit ${JSON.stringify(o.ai?.pit ? { phase: o.ai.pit.phase, s: o.ai.pit.box.s, bay: o.ai.pit.box.bay } : null)} retired ${o.damage.retired}`);
  }
  // the new set goes on during the stop ("new wheels on"): checked when the car is released
  run(s, () => s.pitPhase === 'track', 10);
  const at = { c: s.player.tyres.compound, w: s.player.tyres.wear, t: s.pitService.total };
  check(before.c === 'soft' && at.c === 'medium' && at.w < 0.005, `shinalar almashdi: ${before.c} ${pct(before.w)} → ${at.c} ${pct(at.w)}, to‘xtash ${at.t.toFixed(1)} s`);
  run(s, () => s.player.finished || s.race!.phase === 'done', 60 * 20);
  const tower = s.race!.order.find((c) => c === s.player)!;
  check(tower.tyres.compound === 'medium', `jadvalda yangi tarkib: ${tower.tyres.compound}, marrada yeyilish ${pct(s.player.tyres.wear)}, ${s.player.timer.completedLaps.length} aylana, P${s.player.position}`);
  const stops = s.cars.filter((c) => c.kind === 'ai' && (c.pitStops ?? 0) > 0);
  console.log(`   AI pit-stoplari: ${stops.length} ta bolid${stops.length ? ' — ' + stops.slice(0, 6).map((c) => `${c.name} (${c.pitStops}×, endi ${c.tyres.compound} ${pct(c.tyres.wear)})`).join(', ') : ''}`);
  const worn = s.cars.filter((c) => c.kind === 'ai').map((c) => c.tyres.wear);
  console.log(`   AI marrada eng ko‘p yeyilish: ${pct(Math.max(...worn))}; chiqib ketganlar: ${s.cars.filter((c) => c.damage.retired).length}`);
  return stops.length;
}
tenLaps('real', 5, 'a');
const aiStops = tenLaps('x3', 3, 'b', true);
check(aiStops > 0, `"×3" yeyilishda AI ham pitga kiradi (${aiStops} bolid)`);

console.log(fails ? `\n${fails} FAIL` : '\nHammasi OK');
process.exitCode = fails ? 1 : 0;
void teamBox;
