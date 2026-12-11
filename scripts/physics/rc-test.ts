/**
 * v58 race control test: yellow flag (a spin), VSC (a failure off the track), Safety car (a failure on the track).
 *   node scripts/physics/build-node.mjs scripts/physics/rc-test.ts scripts/physics/.work/rc-test.mjs
 *   node scripts/physics/.work/rc-test.mjs [tracks] [yellow,vsc,sc]
 */
import '../physics/shim-dom';
import { initPhysics } from '../../src/physics/world';
import { createSession, getSession } from '../../src/game/session';
import { useGame } from '../../src/game/store';
import { inPitLane } from '../../src/game/pit';
import { levelCalib } from '../../src/ai/levelCalib';

const ids = (process.argv[2] ?? 'lazurit,chimgan,greenwood,shamolgoh,neonbay,moonlit_2026,chorsu,chorsu_v2').split(',');
const kinds = (process.argv[3] ?? 'yellow,vsc,sc').split(',');
await initPhysics();
let fails = 0;
const ok = (c: boolean, m: string) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) fails++; };
for (const id of ids) for (const kind of kinds) {
  useGame.getState().updateSettings({ tyreAllocation: false, lang: 'uz', safetyCar: kind === 'yellow' ? 'off' : 'many', tyreWear: 'x3', damage: 'light' });
  createSession(id, 'race', { race: { aiCount: 9, laps: 8, difficulty: 'expert', aggression: 0.5, start: 'last' }, seed: 21, aiCalib: levelCalib(id, 'expert') ?? 1 });
  const s = getSession()!, rcl = s.rc!;
  const me = s.player; me.scripted = true; me.car.d = 60; s.world?.removeCar(me.car); s.controller = () => ({ throttle: 0, brake: 0, steer: 0, hybrid: false });
  (rcl as unknown as { failurePlan: null }).failurePlan = null;
  const L = s.track.length;
  let forced = false, victim = -1, spinFrames = 0;
  const preDamaged = new Set<number>();
  const seenStates = new Set<string>();
  let illegal = 0, maxQueueGap = 0, minAiDelta = 9, pitsNeutral = 0, scT0 = -1, queuedAt = -1, yellowSeen = 0, wasPit = new Map<number, boolean>();
  let prev: number[] = [];
  let greenAfter = -1;
  const capFrom = new Map<number, number>();
  let capState = '', capSince = 0, capChecks = 0, gearOver = 0, speedOver = 0, maxOver = 0, vscTop = 0, scTop = 0;
  for (let k = 0; k < 60 * 60 * 25 && s.race!.phase !== 'done'; k++) {
    s.step();
    const race = s.race!;
    if (!race.started) continue;
    const leader = race.order[0];
    // the incident: lap 2, an AI car in the midfield, on a straight-ish bit at speed
    if (!forced && leader.timer.lap >= (kind === 'yellow' ? 2 : 4)) {
      const cand = s.cars.filter((rc) => rc.ai && rc.position > 3 && rc.position < 8 && rc.car.u > 35 && !inPitLane(s.track, rc.car));
      if (cand.length) {
        const v = cand[0]; victim = v.id; forced = true;
        // (v61: a car already damaged in a green-flag fight before the incident is not the neutralisation's doing)
        for (const rc of s.cars) if (rc.damage.last) preDamaged.add(rc.id);
        if (kind === 'yellow') { v.car.v = 26; v.car.u = 12; v.car.r = 3.5; }
        else rcl.forceFailure(v, kind === 'sc');
      }
    }
    if (kind === 'yellow' && forced && victim >= 0 && spinFrames < 40) { const v = s.cars.find((r) => r.id === victim)!; v.car.r = 5; spinFrames++; }
    seenStates.add(rcl.state);
    // v59: the gear cap — VSC 3rd gear (after 4 s to change down), Safety car 7th until caught; never above it
    if (rcl.state !== capState) { capState = rcl.state; capSince = s.wallTime; }
    if (s.wallTime - capSince > 4) for (const rc of s.cars) {
      if (rc === me || rc.damage.retired || rc.cleared) continue;
      const cap = rcl.gearCap(rc.id);
      if (cap === undefined) { capFrom.delete(rc.id); continue; }
      // (a car newly under the cap — just off the unlapping run / out of the pit lane — gets 3 s to change down)
      if (!capFrom.has(rc.id)) capFrom.set(rc.id, s.wallTime);
      if (s.wallTime - capFrom.get(rc.id)! < 3) continue;
      capChecks++;
      const sp = rc.spec, vmax = sp.maxRpm * 2 * Math.PI / 60 * sp.wheelRadius / (sp.gearRatios[cap - 1] * sp.finalDrive);
      if (rc.car.gear > cap) gearOver++;
      if (rc.car.u > vmax * 1.03 + 0.5) { speedOver++; maxOver = Math.max(maxOver, (rc.car.u - vmax) * 3.6); }
      if (cap === 3) vscTop = Math.max(vscTop, rc.car.u * 3.6); else scTop = Math.max(scTop, rc.car.u * 3.6);
    }
    if (rcl.yellow.some((x) => x > 0)) yellowSeen++;
    if (k % 15 !== 0) continue;
    // overtakes where they are not allowed: two running cars (not in the pit lane, not the incident car, not passing
    // the queue) swap order while neutralised or while both are in a yellow sector
    const running = race.order.filter((rc) => !rc.finished && !rc.damage.retired && !rc.cleared && rc.id !== victim && rc !== me && !inPitLane(s.track, rc.car) && !rc.ai?.pit && !rcl.unlapping.has(rc.id));
    const ord = running.map((rc) => rc.id);
    if (prev.length) {
      for (let a = 0; a < ord.length; a++) for (let b = a + 1; b < ord.length; b++) {
        const pa = prev.indexOf(ord[a]), pb = prev.indexOf(ord[b]);
        if (pa < 0 || pb < 0 || pa < pb) continue;
        const ca = s.cars.find((r) => r.id === ord[a])!, cb = s.cars.find((r) => r.id === ord[b])!;
        // (passing a car in trouble — below 7 m/s — is allowed)
        // (v61: a nose 1 m ahead side by side is not a pass yet — the pass is done when it is clear ahead, > 2 m)
        const restricted = cb.car.u > 7 && ca.timer.progress - cb.timer.progress > 2 && (rcl.state !== 'green' || (rcl.yellowAt(ca.car.s) > 0 && rcl.yellowAt(cb.car.s) > 0));
        if (restricted && rcl.state !== 'scIn') { illegal++; if (process.env.DBG) console.log(`   ! ${s.wallTime.toFixed(1)} ${rcl.state} #${ca.id} (s ${ca.car.s.toFixed(0)} d ${ca.car.d.toFixed(1)} u ${ca.car.u.toFixed(1)} lap ${ca.timer.lap} prog ${ca.timer.progress.toFixed(0)}) passed #${cb.id} (s ${cb.car.s.toFixed(0)} d ${cb.car.d.toFixed(1)} u ${cb.car.u.toFixed(1)} lap ${cb.timer.lap} prog ${cb.timer.progress.toFixed(0)}) flagA ${JSON.stringify({ ...rcl.flagFor(ca.id), follow: rcl.flagFor(ca.id).follow?.s })} flagB ${JSON.stringify({ ...rcl.flagFor(cb.id), follow: rcl.flagFor(cb.id).follow?.s })} yA ${rcl.yellowAt(ca.car.s)} yB ${rcl.yellowAt(cb.car.s)}`); }
      }
    }
    prev = ord;
    for (const rc of s.cars) {
      const p = !!rc.ai?.pit; if (p && !wasPit.get(rc.id) && rcl.neutralised) pitsNeutral++; wasPit.set(rc.id, p);
    }
    if (rcl.state === 'vsc') for (const rc of running) minAiDelta = Math.min(minAiDelta, rcl.deltaOf(rc.id));
    if (rcl.state === 'sc' && rcl.sc && rcl.sc.phase === 'out') {
      if (scT0 < 0) scT0 = s.wallTime;
      // queue: gaps once formed
      const q = running.filter((rc) => ((rcl.sc!.car.s - rc.car.s) % L + L) % L < L * 0.6).sort((a, b) => ((rcl.sc!.car.s - a.car.s + L) % L) - ((rcl.sc!.car.s - b.car.s + L) % L));
      let prevC = rcl.sc.car, worst = 0;
      for (const rc of q) { const g = (prevC.s - rc.car.s + L) % L; worst = Math.max(worst, g); prevC = rc.car; }
      if (worst < 80 && queuedAt < 0) queuedAt = s.wallTime - scT0;
      if (process.env.DBG && Math.round(s.wallTime) % 10 === 0 && k % 60 === 0) console.log(`   q pit ${s.cars.filter((r) => r.ai?.pit).map((r) => r.id)} unlap ${[...rcl.unlapping.keys()]} out ${s.cars.filter((r) => !running.includes(r) && !q.includes(r)).map((r) => r.id + ':' + Math.round(((rcl.sc!.car.s - r.car.s) % L + L) % L))} ${s.wallTime.toFixed(0)} worst ${worst.toFixed(0)} sc v ${rcl.sc.v.toFixed(0)} gaps ${q.map((rc) => '#' + rc.id + ':' + Math.round(((rcl.sc!.car.s - rc.car.s) % L + L) % L) + '/' + rc.car.u.toFixed(0)).join(',')}`);
      if (queuedAt >= 0) maxQueueGap = Math.max(maxQueueGap, worst);
    }
    if (forced && rcl.state === 'green' && seenStates.size > 1 && greenAfter < 0) greenAfter = s.wallTime;
    if (process.env.DBG2 && k % 30 === 0) { const c9 = s.cars.find((r) => r.id === +process.env.DBG2!)!; if (process.env.NB && k % 600 === 0) { const c7 = s.cars.find((r) => r.id === 7)!; console.log(`   P7 ${s.wallTime.toFixed(0)} s ${c7.car.s.toFixed(0)} d ${c7.car.d.toFixed(1)} u ${c7.car.u.toFixed(1)} pit ${JSON.stringify(c7.ai?.pit)?.slice(0,200)} lane ${inPitLane(s.track, c7.car)}`); } if (s.wallTime > +(process.env.T0 ?? 0)) if (process.env.NB) console.log('   NB', s.cars.filter((o) => o !== c9 && Math.abs(o.car.s - c9.car.s) < 40).map((o) => `#${o.id} s${o.car.s.toFixed(0)} d${o.car.d.toFixed(1)} u${o.car.u.toFixed(1)} ret${o.damage.retired} cl${!!o.cleared} pit${!!o.ai?.pit} kind ${o.kind}`).join(' | ')); console.log(`   T ${s.wallTime.toFixed(1)} #${c9.id} s ${c9.car.s.toFixed(0)} d ${c9.car.d.toFixed(1)} u ${c9.car.u.toFixed(1)} off ${c9.car.offTrack} st ${rcl.state} fl ${JSON.stringify({ ...rcl.flagFor(c9.id), follow: rcl.flagFor(c9.id).follow?.s })} ai ${(c9.ai as any)?.mode}/${(c9.ai as any)?.pit?.phase}/${inPitLane(s.track, c9.car)}/${s.track.pit?.entryS?.toFixed(0)} vt ${((c9.ai as any)?.vTarget ?? 0).toFixed(1)} pk ${((c9.ai as any)?.paceK ?? 0).toFixed(2)} in ${c9.input.throttle.toFixed(2)}/${c9.input.brake.toFixed(2)} g ${c9.car.gear} vic ${s.cars.find((r) => r.id === victim)?.cleared} scD ${rcl.sc ? Math.hypot(rcl.sc.car.x - c9.car.x, rcl.sc.car.z - c9.car.z).toFixed(1) + ' ' + rcl.sc.phase + '/' + rcl.sc.park + ' s' + rcl.sc.car.s.toFixed(0) : '-'} dl ${JSON.stringify(c9.damage.last)?.slice(0, 60)}`); }
    if (process.env.HITS) for (const rc of s.cars) { const l = rc.damage.last; if (l && (rc as any)._hitAt !== l.at) { (rc as any)._hitAt = l.at; console.log(`   HIT ${s.wallTime.toFixed(1)} #${rc.id} g ${l.g.toFixed(1)} ${l.kind} s ${rc.car.s.toFixed(0)} d ${rc.car.d.toFixed(1)} u ${rc.car.u.toFixed(0)} lane ${inPitLane(s.track, rc.car)}`); } }
    if (process.env.VD && k % 300 === 0 && victim >= 0) { const v = s.cars.find((r) => r.id === victim)!; console.log(`   VD ${s.wallTime.toFixed(0)} cl ${!!v.cleared} scr ${v.scripted} s ${v.car.s.toFixed(0)} d ${v.car.d.toFixed(1)} x ${v.car.x.toFixed(0)} z ${v.car.z.toFixed(0)} u ${v.car.u.toFixed(1)}`); }
    if (process.env.DBG) for (const rc of s.cars) if (rc.damage.retired && !(rc as any)._dbgR) { (rc as any)._dbgR = 1; console.log(`   RET ${s.wallTime.toFixed(1)} #${rc.id} victim ${rc.id === victim} cleared ${!!rc.cleared} s ${rc.car.s.toFixed(0)} d ${rc.car.d.toFixed(1)} u ${rc.car.u.toFixed(1)} state ${rcl.state} dmg ${JSON.stringify(rc.damage).slice(0, 160)}`); }
  }
  const race = s.race!;
  const retired = s.cars.filter((rc) => rc.damage.retired && rc.id !== victim && rc !== me && !preDamaged.has(rc.id)).length;
  const dsq = s.cars.filter((rc) => rc.dsq).length;
  const tag = `${id} ${kind}:`;
  ok(forced, `${tag} hodisa yaratildi (#${victim})`);
  if (kind === 'yellow') ok(yellowSeen > 30, `${tag} sariq bayroq ko'rindi (${(yellowSeen / 60).toFixed(1)} s)`);
  if (kind === 'vsc') { ok(seenStates.has('vsc') && seenStates.has('vscEnd'), `${tag} VSC → VSC tugayapti → yashil (${[...seenStates].join('→')})`); ok(minAiDelta > -0.6, `${tag} AI delta VSC da ≥ −0.6 s (eng kami ${minAiDelta.toFixed(2)})`); }
  if (kind === 'sc') {
    ok(seenStates.has('sc') && seenStates.has('scIn'), `${tag} SC → SC bu aylana pitga → yashil (${[...seenStates].join('→')})`);
    ok(queuedAt >= 0, `${tag} peleton SC orqasida yig'ildi (${queuedAt.toFixed(0)} s da), keyin eng katta oraliq ${maxQueueGap.toFixed(0)} m`);
  }
  if (kind !== 'yellow') ok(greenAfter > 0, `${tag} restart / yashil bayroq`);
  ok(illegal === 0, `${tag} taqiqlangan quvib o'tishlar: ${illegal}`);
  if (kind !== 'yellow') ok(capChecks > 100 && gearOver === 0 && speedOver === 0, `${tag} uzatma cheklovi (${kind === 'vsc' ? '3' : '7'}-uzatma): ${capChecks} tekshiruv, uzatmadan oshgan ${gearOver}, tezlikdan oshgan ${speedOver}${maxOver ? ' (eng ko\'pi +' + maxOver.toFixed(1) + ' km/h)' : ''}; eng yuqori tezlik ${(kind === 'vsc' ? vscTop : scTop).toFixed(0)} km/h`);
  ok(retired === 0, `${tag} boshqa chiqib ketganlar: ${retired}${preDamaged.size ? ` (hodisadan oldin yashil bayroqda shikastlanganlar hisobga olinmaydi: ${[...preDamaged].map((i) => '#' + i).join(', ')})` : ''}`);
  ok(dsq === 0, `${tag} Safety car ga tekkan (DSQ): ${dsq}`);
  console.log(`   ${tag} neytral paytdagi pit-stoplar ${pitsNeutral}, poyga ${race.phase}, holatlar ${[...seenStates].join(',')}`);
}
console.log(fails ? `\n${fails} ta FAIL` : '\nHammasi OK');
process.exit(fails ? 1 : 0);
