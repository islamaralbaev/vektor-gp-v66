/**
 * In-race HUD. Values are written straight into the DOM from an animation-frame
 * loop (no React re-render per frame), which keeps phones fast.
 */
import { MINI } from '../game/raceControl';
import { TYRES } from '../data/tyres';
import { HudPitDamage } from './GarageMenu';
import { TyreHud } from './TyreUI';
import { useEffect, useMemo, useRef } from 'react';
import { Telemetry } from './Telemetry';
import { TyreDebug } from './TyreDebug';
import { zoneAt } from '../physics/activeAero';
import { LineDebug } from './LineDebug';
import { getSession, type Session } from '../game/session';
import { useGame, CAM_KEYS, isTouch } from '../game/store';
import { formatTime } from '../game/lapTimer';
import { useT, translate } from '../i18n/useT';
import { SURFACE_IDS, type BuiltTrack } from '../tracks/buildTrack';
const MODE_LABELS = ['LOW', 'MID', 'QUALY', 'O‘CHIQ'] as const;

export function trackPath(t: BuiltTrack, size: number, pad = 8) {
  const { minX, maxX, minZ, maxZ } = t.bounds;
  const sc = (size - pad * 2) / Math.max(maxX - minX, maxZ - minZ);
  const ox = pad + ((size - pad * 2) - (maxX - minX) * sc) / 2;
  const oy = pad + ((size - pad * 2) - (maxZ - minZ) * sc) / 2;
  // top-down view: +x to the right, +z downwards
  const map = (x: number, z: number): [number, number] => [ox + (x - minX) * sc, oy + (z - minZ) * sc];
  let d = '';
  for (let i = 0; i < t.n; i += 4) {
    const [x, y] = map(t.px[i], t.pz[i]);
    d += (i === 0 ? 'M' : 'L') + x.toFixed(1) + ' ' + y.toFixed(1);
  }
  const aero = t.data.landmarksModel ? t.wingZones.map(([a, b]) => {
    const first = Math.round(a / t.spacing);
    const last = Math.round(b / t.spacing) + (a > b ? t.n : 0);
    const samples: string[] = [];
    for (let j = first; ; j = Math.min(j + 4, last)) {
      const i = j % t.n;
      const [x, y] = map(t.px[i], t.pz[i]);
      samples.push(x.toFixed(1) + ' ' + y.toFixed(1));
      if (j === last) break;
    }
    return 'M' + samples.join('L');
  }) : [];
  return { d: d + 'Z', map, aero };
}

/** Names can come from other players (multiplayer): never inject raw HTML. */
const esc = (v: string) => v.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

const ZONE_NAMES = ['tunnel', 'echo', 'pigeons', 'trellis', 'ariq', 'lights', 'crowd'];
function debugText(s: Session) {
  const t = s.track, c = s.car, i = c.trackIdx;
  const k = t.curv[i];
  const z = t.racing.pedal[i];
  const bits = ZONE_NAMES.filter((_, b) => t.zoneBits[i] & (1 << b)).join(' ') || '-';
  const surf = c.surface.map((id) => SURFACE_IDS[id][0].toUpperCase()).join('');
  const corner = t.corners.reduce((best, cn) => (Math.abs(cn.s - c.s) < Math.abs(best.s - c.s) ? cn : best), t.corners[0] ?? { label: '-', s: 0 });
  return [
    `${t.data.name}  ${(t.length / 1000).toFixed(3)} km`,
    `s ${c.s.toFixed(1)} m  (${((c.s / t.length) * 100).toFixed(1)}%)  ctrl ${t.ctrlAt[i].toFixed(2)}`,
    `sector ${c.s < t.sectorS[0] ? 1 : c.s < t.sectorS[1] ? 2 : 3}  near ${corner?.label ?? '-'}`,
    `d ${c.d.toFixed(2)}  width ${(t.hw[i] * 2).toFixed(1)}  walls L${t.wallL[i].toFixed(1)} R${t.wallR[i].toFixed(1)}`,
    `radius ${Math.abs(k) < 1e-4 ? '∞' : (1 / Math.abs(k)).toFixed(0) + ' m ' + (k > 0 ? 'L' : 'R')}`,
    `speed ${(c.u * 3.6).toFixed(0)}  dry line ${(t.racing.speed[i] * 3.6).toFixed(0)} km/h  ${['FULL', 'PARTIAL', 'COAST', 'BRAKE'][z]}`,
    `y ${c.y.toFixed(2)} m  grade ${(t.grade[i] * 100).toFixed(1)}%`,
    `wheels ${surf}  gear ${c.gear}  rpm ${c.rpm.toFixed(0)}`,
    `slip F${(c.slipF * 57.3).toFixed(1)}° R${(c.slipR * 57.3).toFixed(1)}°  spin ${c.spin.toFixed(2)} lock ${c.lockF.toFixed(2)}`,
    `zones ${bits}`,
    `ideal lap ${formatTime(t.racing.idealLapTime)}`,
  ].join('\n');
}

const SVG = 'http://www.w3.org/2000/svg';
/** The HUD loop writes the DOM only where something changed (an unchanged write still costs style / layout work). */
function setText(el: Element, txt: string) { if (el.textContent !== txt) el.textContent = txt; }
function setClass(el: Element, cls: string) { if (el.className !== cls) el.className = cls; }
/** Race minimap dots: one <g> per car (created once), moved and renumbered in place; the player drawn last (on top). */
function drawDots(g: SVGGElement, s: Session, map: (x: number, z: number) => [number, number]) {
  const cars = s.cars;
  if (g.childNodes.length !== cars.length) {
    g.textContent = '';
    const order = [...cars].sort((a, b) => Number(a === s.player) - Number(b === s.player));
    for (const rc of order) {
      const me = rc === s.player, mate = !me && !!rc.teamId && rc.teamId === s.player.teamId;
      const el = document.createElementNS(SVG, 'g');
      el.dataset.id = String(rc.id);
      const c = document.createElementNS(SVG, 'circle');
      c.setAttribute('r', me ? '7.5' : '5.2');
      c.setAttribute('fill', /^#[0-9a-f]{6}$/i.test(rc.color) ? rc.color : '#888');
      c.setAttribute('stroke', me ? '#ffffff' : mate ? '#ffe14d' : 'rgba(0,0,0,0.75)');
      c.setAttribute('stroke-width', me ? '2.4' : mate ? '2.2' : '0.9');
      if (me) { const h = document.createElementNS(SVG, 'circle'); h.setAttribute('r', '10.5'); h.setAttribute('fill', 'none'); h.setAttribute('stroke', '#ff3b2f'); h.setAttribute('stroke-width', '2'); el.appendChild(h); }
      const t = document.createElementNS(SVG, 'text');
      t.setAttribute('text-anchor', 'middle'); t.setAttribute('dominant-baseline', 'central');
      t.setAttribute('font-size', me ? '8.5' : '6.4'); t.setAttribute('font-weight', '800');
      t.setAttribute('paint-order', 'stroke'); t.setAttribute('stroke', 'rgba(0,0,0,0.85)'); t.setAttribute('stroke-width', '1.6'); t.setAttribute('fill', '#ffffff');
      el.appendChild(c); el.appendChild(t);
      g.appendChild(el);
    }
  }
  for (const el of Array.from(g.children) as SVGGElement[]) {
    const rc = cars.find((c) => String(c.id) === el.dataset.id);
    if (!rc) continue;
    const pose = rc === s.player ? s.render : rc.render;
    const [x, y] = map(pose.x, pose.z);
    el.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
    const t = el.lastChild as SVGTextElement;
    const txt = String(rc.position);
    if (t.textContent !== txt) t.textContent = txt;
    el.style.opacity = rc.damage.retired ? '0.35' : '1';
    el.style.display = rc.cleared ? 'none' : '';
  }
}

export function HUD({ session }: { session: Session }) {
  const t = useT();
  const camera = useGame((s) => s.camera);
  const showFps = useGame((s) => s.settings.showFps);
  const hudMode = useGame((s) => s.settings.hudMode ?? (isTouch ? 'compact' : 'full'));
  const setPaused = useGame((s) => s.setPaused);
  const refs = {
    lapno: useRef<HTMLSpanElement>(null), laptime: useRef<HTMLDivElement>(null), best: useRef<HTMLElement>(null), last: useRef<HTMLElement>(null),
    sectors: useRef<HTMLDivElement>(null), delta: useRef<HTMLDivElement>(null), deltaNum: useRef<HTMLSpanElement>(null),
    speed: useRef<HTMLSpanElement>(null), gear: useRef<HTMLSpanElement>(null), leds: useRef<HTMLDivElement>(null),
    battery: useRef<HTMLDivElement>(null), batPct: useRef<HTMLElement>(null), batSec: useRef<HTMLElement>(null), batPlus: useRef<HTMLElement>(null), batMode: useRef<HTMLButtonElement>(null), otBtn: useRef<HTMLButtonElement>(null), wing: useRef<HTMLDivElement>(null), wingText: useRef<HTMLSpanElement>(null), overtake: useRef<HTMLDivElement>(null),
    tc: useRef<HTMLSpanElement>(null), abs: useRef<HTMLSpanElement>(null), car: useRef<SVGCircleElement>(null),
    ghost: useRef<SVGCircleElement>(null), dots: useRef<SVGGElement>(null), msgs: useRef<HTMLDivElement>(null), fps: useRef<HTMLDivElement>(null),
    proxL: useRef<HTMLDivElement>(null), proxR: useRef<HTMLDivElement>(null), root: useRef<HTMLDivElement>(null), gaps: useRef<HTMLDivElement>(null),
    debug: useRef<HTMLPreElement>(null), pos: useRef<HTMLDivElement>(null), tower: useRef<HTMLOListElement>(null), lights: useRef<HTMLDivElement>(null),
    rcBanner: useRef<HTMLDivElement>(null), rcTitle: useRef<HTMLElement>(null), rcSub: useRef<HTMLElement>(null), yellowG: useRef<SVGGElement>(null), scDot: useRef<SVGGElement>(null),
  };
  const debugOn = useGame((s) => s.settings.debug);
  const telemetryOn = useGame((s) => s.settings.telemetry);
  const tyreDbg = useGame((s) => !!s.settings.tyreDebug);
  const lineDbg = useGame((s) => !!s.settings.lineDebug);
  const mm = useMemo(() => trackPath(session.track, 200), [session.track]);
  const sf = useMemo(() => {
    const i = 0;
    return { a: mm.map(session.track.px[i] + session.track.nx[i] * 14, session.track.pz[i] + session.track.nz[i] * 14), b: mm.map(session.track.px[i] - session.track.nx[i] * 14, session.track.pz[i] - session.track.nz[i] * 14) };
  }, [mm, session.track]);

  useEffect(() => {
    let raf = 0;
    let lastMsgKey = '';
    let frames = 0, fpsT = performance.now();
    let towerT = 0, mapT = 0, towerHtml = '';
    let showAllUntil = 0;
    const lapSeen = new Map<number, number>();
    const ghostPose = { x: 0, y: 0, z: 0, yaw: 0 };
    // v55 compact HUD: secondary panels appear for a few seconds when their information changes
    const peek = { sec: 0, tyre: 0, ers: 0 };
    let lastSector = -1, lastLaps = -1, lastTyreKey = '', lastErsKey = '';
    // v58 race control: yellow mini-sectors on the minimap (one path per 200 m, built once)
    let yellowKey = '';
    const tr0 = session.track;
    const miniPaths: string[] = [];
    if (session.rc) for (let k = 0; k < session.rc.nMini; k++) {
      const a = Math.floor((k * MINI) / tr0.spacing), b = Math.min(tr0.n, Math.ceil(((k + 1) * MINI) / tr0.spacing) + 1);
      let d = '';
      for (let i = a; i <= b; i += 2) { const q = i % tr0.n; const [x, y] = mm.map(tr0.px[q], tr0.pz[q]); d += (d ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1); }
      miniPaths.push(d);
    }
    const sectorOfMini = (k: number) => { const s0 = k * MINI + MINI / 2; return s0 < tr0.sectorS[0] ? 0 : s0 < tr0.sectorS[1] ? 1 : 2; };
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const s = getSession();
      if (!s) return;
      const st = useGame.getState();
      const lang = st.settings.lang;
      const c = s.car, tm = s.timer;
      const r = refs;
      // v59: watching the race — the player's own instruments step aside for the watching panel
      r.root.current?.classList.toggle('watching', s.watching && !s.resultsNow);
      // timing
      const race = s.race;
      if (r.lapno.current) {
        r.lapno.current.textContent = race
          ? `${translate(lang, 'race.lap')} ${Math.max(1, Math.min(race.setup.laps, tm.completedLaps.length + 1))}/${race.setup.laps}`
          : tm.lap === 0 ? translate(lang, 'hud.outlap') : `${translate(lang, 'hud.lap')} ${tm.lap}`;
      }
      if (race && r.pos.current) {
        const txt = `P${s.player.position}/${s.cars.length}`;
        if (r.pos.current.textContent !== txt) setText(r.pos.current, txt);
      }
      if (race && r.lights.current) {
        const lit = race.phase === 'lights' ? race.litCount : 0;
        const kids = r.lights.current.children;
        for (let k = 0; k < 5; k++) (kids[k] as HTMLElement).className = k < lit ? 'on' : '';
        r.lights.current.classList.toggle('hidden', race.phase === 'racing' || race.phase === 'done' || race.phase === 'grid');
      }
      const nowT = performance.now();
      if (race && r.tower.current && nowT - towerT > 250) {
        towerT = nowT;
        const fast = race.fastest?.id;
        const watchingNow = s.watching && !s.resultsNow;
        const rows = race.order.map((rc) => {
          const me = watchingNow ? rc === s.focus && !s.watchSc : rc === s.player;
          const gap = race.gapText(rc);
          const ty = TYRES[rc.tyres.compound];
          return `<li data-id="${rc.id}" class="${me ? 'me' : ''}${rc.finished ? ' fin' : ''}${rc.damage.retired ? ' out' : ''}"><b>${rc.position}</b><i style="background:${/^#[0-9a-f]{6}$/i.test(rc.color) ? rc.color : '#888'}"></i><span>${esc(rc.short)}</span><s class="cmp" style="border-color:${ty.color}" title="${ty.nameUz}">${ty.short}</s><em>${rc.damage.retired ? (rc.dsq ? 'DSQ' : 'DNF') : rc.position === 1 ? translate(lang, 'race.leader') : gap}</em>${rc.id === fast ? '<u>⏱</u>' : ''}</li>`;
        });
        // v61: the compact tower — the leader, the two cars ahead of me, me and the car behind; the whole order for 3 s
        // each time any car crosses the start / finish line
        let crossed = false;
        for (const rc of race.order) {
          const n = rc.timer.completedLaps.length;
          const was = lapSeen.get(rc.id);
          if (was !== undefined && n > was) crossed = true;
          lapSeen.set(rc.id, n);
        }
        if (crossed) showAllUntil = nowT + 3000;
        const meCar = s.watching ? s.focus : s.player;
        const pi = race.order.indexOf(meCar);
        // (v62 watching: the whole order, Monoposto-like, with the race state on top; a tap on a row watches that car)
        const all = nowT < showAllUntil || pi < 0 || watchingNow;
        const want = new Set([0, pi - 2, pi - 1, pi, pi + 1]);
        const keep: string[] = [];
        let prev = -1;
        rows.forEach((row, i) => {
          if (!all && !want.has(i)) return;
          if (!all && prev >= 0 && i > prev + 1) keep.push('<li class="skip">⋯</li>');
          keep.push(row); prev = i;
        });
        if (watchingNow) {
          const st2 = s.rc?.state;
          const flag = st2 === 'sc' || st2 === 'scIn' ? 'SAFETY CAR' : st2 === 'vsc' || st2 === 'vscEnd' ? 'VSC' : '';
          const lapN = Math.max(1, Math.min(race.setup.laps, (race.order[0]?.timer.completedLaps.length ?? 0) + 1));
          keep.unshift(`<li class="hdr${flag ? ' flag' : ''}"><span>${flag || translate(lang, 'race.lap').toUpperCase()}</span><em>${flag ? `${lapN}/${race.setup.laps}` : `${lapN}/${race.setup.laps}`}</em></li>`);
        }
        r.tower.current.classList.toggle('all', all && !watchingNow);
        r.tower.current.classList.toggle('watch', watchingNow);
        const html = keep.join('');
        if (html !== towerHtml) { towerHtml = html; r.tower.current.innerHTML = html; }
      }
      if (r.laptime.current) {
        setText(r.laptime.current, tm.lap === 0 ? '-:--.---' : formatTime(tm.current(c.time)));
        r.laptime.current.classList.toggle('invalid', !tm.valid && tm.lap > 0);
      }
      if (r.best.current) setText(r.best.current, formatTime(tm.bestLap));
      if (r.last.current) setText(r.last.current, formatTime(tm.lastLap) + (tm.lastLap !== null && !tm.lastLapValid ? ' ✕' : ''));
      if (r.sectors.current) {
        const kids = r.sectors.current.children;
        for (let k = 0; k < 3; k++) {
          const el = kids[k] as HTMLElement;
          const col = tm.sectorColors[k];
          if (el.dataset.c !== col) el.dataset.c = col;
          let txt = k < tm.sector || (tm.sectorTimes[k] !== undefined && col !== 'none') ? formatTime(tm.sectorTimes[k]) : `S${k + 1}`;
          const gs = s.ghost?.data.sectors[k];
          if (gs && tm.sectorTimes[k] !== undefined && col !== 'none') {
            const d = tm.sectorTimes[k] - gs;
            txt = formatTime(d, true);
            const gc = col === 'purple' ? 'purple' : d < 0 ? 'green' : 'yellow';
            if (el.dataset.c !== gc) el.dataset.c = gc;
          }
          if (el.textContent !== txt) el.textContent = txt;
        }
      }
      const delta = s.liveDelta();
      if (r.delta.current && r.deltaNum.current) {
        setClass(r.delta.current, 'delta num ' + (delta === null ? 'hidden' : delta > 0 ? 'plus' : 'minus'));
        if (delta !== null) setText(r.deltaNum.current, formatTime(delta, true));
      }
      // cluster
      if (r.speed.current) setText(r.speed.current, String(Math.round(Math.hypot(c.u, c.v) * 3.6)));   // (v57: the real speed, also sliding / spinning)
      if (r.gear.current) setText(r.gear.current, c.gear === -1 ? 'R' : String(c.gear));
      if (r.leds.current) {
        const lo = 10200, hi = 12100;
        const f = Math.max(0, Math.min(1, (c.rpm - lo) / (hi - lo)));
        const on = Math.round(f * 15);
        const leds = r.leds.current.children;
        const flash = c.rpm > 12150 && Math.floor(performance.now() / 70) % 2 === 0;
        for (let k = 0; k < 15; k++) {
          const cls = flash ? 'on-b' : k < on ? (k < 5 ? 'on-g' : k < 10 ? 'on-r' : 'on-b') : '';
          const el = leds[k] as HTMLElement;
          if (el.className !== cls) el.className = cls;
        }
      }
      if (r.battery.current) {
        const bw = `${(c.battery * 100).toFixed(1)}%`, bs = (r.battery.current.firstChild as HTMLElement).style;
        if (bs.width !== bw) bs.width = bw;
        r.battery.current.classList.toggle('active', c.hybridActive);
        r.battery.current.classList.toggle('charging', c.harvestKw > 20 && c.battery < 1);
      }
      // battery %, recovery "+" and the seconds of full Hybrid Boost left
      if (r.batPct.current) setText(r.batPct.current, `${Math.round(c.battery * 100)}%`);
      // mode, OVERTAKE and the seconds of full deployment left in the current mode (OVERTAKE while it is on)
      if (r.batMode.current) {
        const m = MODE_LABELS[c.energyMode];
        if (r.batMode.current.textContent !== m) setText(r.batMode.current, m);
        r.batMode.current.dataset.mode = String(c.energyMode);
      }
      r.otBtn.current?.classList.toggle('on', c.overtakeOn);
      r.otBtn.current?.classList.toggle('boost', c.hybridActive);
      if (r.batSec.current) {
        const sp = s.focus.spec, share = sp.energy.modes[c.overtakeOn ? 3 : c.energyMode]?.share ?? 0.3;
        setText(r.batSec.current, `${Math.round((c.battery * sp.batteryMJ * 1e6) / (share * sp.hybridPower))} s`);
      }
      r.batPlus.current?.classList.toggle('on', c.harvestKw > 20 && c.battery < 1);
      if (r.wing.current && r.wingText.current) {
        const state = c.wingOpen ? 'open' : c.wingAvailable ? 'ready' : '';
        setClass(r.wing.current, 'wing ' + state);
        // open: the distance left to the zone's end line
        const z = c.wingOpen ? zoneAt(s.track, c.s) : null;
        const left = z ? (z[1] - c.s + s.track.length) % s.track.length : 0;
        setText(r.wingText.current, c.wingOpen ? translate(lang, 'hud.aeroStraight') + (z ? ` · ${Math.round(left)} m` : '') : translate(lang, 'hud.aeroCorner') + (c.wingAvailable ? ' · SPACE' : ''));
      }
      if (r.overtake.current) {
        const on = !!s.focus.mods.overtake;
        setClass(r.overtake.current, 'overtake' + (on ? ' on' : '') + (on && c.hybridActive ? ' boost' : ''));
      }
      r.tc.current?.classList.toggle('on', c.tcActive);
      r.abs.current?.classList.toggle('on', c.absActive);
      // minimap (20 Hz): races show every car (team colour, position number; the player larger, the teammate
      // outlined); ghosts only in Time Trial
      if (nowT - mapT > 50) {
        mapT = nowT;
        const [mx, my] = mm.map(s.render.x, s.render.z);
        r.car.current?.setAttribute('transform', `translate(${mx.toFixed(1)} ${my.toFixed(1)})`);
        if (race && r.dots.current) drawDots(r.dots.current, s, mm.map);
      }
      const gp = st.settings.ghost && s.mode === 'timetrial' ? s.ghostPose(ghostPose) : null;
      if (r.ghost.current) {
        r.ghost.current.style.display = gp ? '' : 'none';
        if (gp) { const [gx, gy] = mm.map(gp.x, gp.z); r.ghost.current.setAttribute('transform', `translate(${gx.toFixed(1)} ${gy.toFixed(1)})`); }
      }
      // messages
      const key = s.messages.map((m) => m.id).join(',');
      if (key !== lastMsgKey && r.msgs.current) {
        lastMsgKey = key;
        r.msgs.current.innerHTML = '';
        for (const m of s.messages) {
          const d = document.createElement('div');
          d.className = 'msg ' + m.tone;
          d.textContent = translate(lang, m.key) + (m.extra ? ' ' + m.extra : '');
          r.msgs.current.appendChild(d);
        }
      }
      // proximity: a car alongside (overlapping along the track, within 5 m across) → an arrow on that side
      if (race && r.proxL.current && r.proxR.current) {
        let left = 0, right = 0;
        const me = s.player.car, L = s.track.length;
        for (const o of s.cars) {
          if (o === s.player || o.damage.retired) continue;
          let ds = o.car.s - me.s; if (ds > L / 2) ds -= L; if (ds < -L / 2) ds += L;
          if (Math.abs(ds) > 7) continue;
          const dd = o.car.d - me.d;
          if (Math.abs(dd) < 1.2 || Math.abs(dd) > 5.5) continue;
          const k = 1 - Math.max(0, Math.abs(ds) - 3) / 4;
          if (dd > 0) left = Math.max(left, k); else right = Math.max(right, k);
        }
        r.proxL.current.style.opacity = left.toFixed(2);
        r.proxR.current.style.opacity = right.toFixed(2);
      }
      // peeks (compact HUD): sectors after a sector / lap, tyres on each 5 % of wear or a new set / temperature
      // window, ERS on a mode change, OVERTAKE, the wing or a low battery
      if (tm.sector !== lastSector || tm.completedLaps.length !== lastLaps) { if (lastSector >= 0) peek.sec = nowT + 4500; lastSector = tm.sector; lastLaps = tm.completedLaps.length; }
      const ty = s.player.tyres;
      const wmax = Math.max(...(ty.wearW ?? [ty.wear]));
      const tyKey = `${ty.compound}|${Math.floor(wmax * 20)}`;
      if (tyKey !== lastTyreKey) { if (lastTyreKey) peek.tyre = nowT + 4000; lastTyreKey = tyKey; }
      const ersKey = `${c.energyMode}|${c.overtakeOn}|${c.wingOpen}|${c.battery < 0.1 ? 0 : c.battery < 0.25 ? 1 : 2}`;
      if (ersKey !== lastErsKey) { if (lastErsKey) peek.ers = nowT + 3000; lastErsKey = ersKey; }
      if (r.root.current) {
        const all = (r.root.current as HTMLElement & { _peekAll?: number })._peekAll ?? 0;
        r.root.current.classList.toggle('peek-sec', nowT < Math.max(peek.sec, all));
        r.root.current.classList.toggle('peek-tyre', nowT < Math.max(peek.tyre, all));
        r.root.current.classList.toggle('peek-ers', nowT < Math.max(peek.ers, all));
      }
      // v58 race control: banner (yellow / VSC / SC / green), the VSC delta, the gap in the queue, give the place back
      const rcl = s.rc;
      // (the top speed in a gear: the rev limiter, km/h)
      const capKmh = (g: number) => (s.spec.maxRpm * 2 * Math.PI / 60) * s.spec.wheelRadius / (s.spec.gearRatios[g - 1] * s.spec.finalDrive) * 3.6;
      if (rcl && race && r.rcBanner.current) {
        // (v59: watching — the banner is about the watched car)
        const me = s.watching ? s.focus : s.player;
        const stt = rcl.state;
        const myY = Math.max(rcl.yellowAt(me.car.s), rcl.yellowAhead(me.car.s, 250));
        let cls = '', title = '', sub = '';
        if (stt === 'sc' || stt === 'scIn') {
          cls = 'sc'; title = translate(lang, stt === 'sc' ? 'rc.sc' : rcl.sc?.phase === 'gone' ? 'rc.scGone' : 'rc.scIn');
          const ahead = rcl.flagFor(me.id).follow;
          let gapM = Infinity;
          const L = s.track.length;
          if (ahead) gapM = ((ahead.s - me.car.s) % L + L) % L;
          else for (const o of s.cars) { if (o === me || o.damage.retired || o.cleared) continue; const g = ((o.car.s - me.car.s) % L + L) % L; if (g > 2 && g < gapM) gapM = g; }
          if (rcl.sc && rcl.sc.phase !== 'gone') { const g = ((rcl.sc.car.s - me.car.s) % L + L) % L; if (g > 2 && g < gapM) gapM = g; }
          if (gapM < 2000) sub = `${translate(lang, 'rc.ahead')} ${Math.round(gapM)} m`;
          // v59: before the queue 7th gear at most; caught → "behind the Safety car"
          const cap = rcl.gearCap(me.id);
          if (cap) sub = `<b class="gearcap">${translate(lang, 'rc.maxGear').replace('{g}', String(cap))} · ≤ ${Math.round(capKmh(cap))} ${translate(lang, 'hud.kmh')}</b>${sub ? ' · ' + sub : ''}`;
          else if (rcl.caughtSet.has(me.id)) sub = `<b class="gearcap ok">${translate(lang, 'rc.behindSc')}</b>${sub ? ' · ' + sub : ''}`;
        } else if (stt === 'vsc' || stt === 'vscEnd') {
          cls = 'vsc'; title = translate(lang, stt === 'vsc' ? 'rc.vsc' : 'rc.vscEnd');
          const dl = rcl.deltaOf(me.id), cap = rcl.gearCap(me.id) ?? 3;
          sub = `<b class="gearcap">${translate(lang, 'rc.maxGear').replace('{g}', String(cap))} · ≤ ${Math.round(capKmh(cap))} ${translate(lang, 'hud.kmh')}</b> · ${translate(lang, 'rc.delta')} <b class="${dl >= 0 ? 'pos' : 'neg'}">${dl >= 0 ? '+' : ''}${dl.toFixed(1)}</b>`;
        } else if (myY) { cls = myY === 2 ? 'y2' : 'y1'; title = translate(lang, myY === 2 ? 'rc.yellow2' : 'rc.yellow'); sub = translate(lang, 'rc.noOvertake'); }
        else if (s.wallTime - rcl.greenAt < 3) { cls = 'green'; title = translate(lang, 'rc.green'); }
        const gb = rcl.giveBack;
        if (gb) { sub = `${translate(lang, 'rc.giveBack')} ${esc(gb.name)} · ${Math.max(0, Math.ceil(gb.until - s.wallTime))} s`; cls = cls || 'y1'; title = title || translate(lang, 'rc.noOvertake'); }
        const pen = rcl.penaltyOf(me.id);
        if (pen > 0 && cls) sub += ` · ${translate(lang, 'rc.penalty')} +${pen} s`;
        setClass(r.rcBanner.current, 'rc-banner' + (cls ? ' on ' + cls : ''));
        if (r.rcTitle.current && r.rcTitle.current.textContent !== title) r.rcTitle.current.textContent = title;
        if (r.rcSub.current && r.rcSub.current.innerHTML !== sub) r.rcSub.current.innerHTML = sub;
        // yellow sectors: the S1–S3 boxes and the minimap
        const key = Array.from(rcl.yellow).join('') + stt;
        if (key !== yellowKey) {
          yellowKey = key;
          const neutral = stt !== 'green';
          if (r.yellowG.current) r.yellowG.current.innerHTML = miniPaths.map((d, k) => (rcl.yellow[k] || neutral) ? `<path d="${d}" fill="none" stroke="${rcl.yellow[k] === 2 ? '#ffb020' : '#ffd60a'}" stroke-width="${rcl.yellow[k] ? 6 : 3.5}" stroke-linecap="round" opacity="${rcl.yellow[k] ? 1 : 0.55}"/>` : '').join('');
          if (r.sectors.current) {
            const ys = [false, false, false];
            rcl.yellow.forEach((v, k) => { if (v) ys[sectorOfMini(k)] = true; });
            Array.from(r.sectors.current.children).forEach((el, k) => (el as HTMLElement).classList.toggle('yellow', ys[k] || neutral));
          }
        }
        if (r.scDot.current) {
          const on = !!rcl.sc && rcl.sc.phase !== 'gone';
          r.scDot.current.style.display = on ? '' : 'none';
          if (on) { const [x, y] = mm.map(rcl.sc!.car.x, rcl.sc!.car.z); r.scDot.current.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`); }
        }
      }
      if (r.debug.current && st.settings.debug) setText(r.debug.current, debugText(s));
      frames++;
      const now = performance.now();
      if (now - fpsT > 500) {
        if (r.fps.current) setText(r.fps.current, `${Math.round((frames * 1000) / (now - fpsT))} FPS`);
        frames = 0; fpsT = now;
      }
    };
    loop();
    return () => cancelAnimationFrame(raf);
    // refs are stable
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mm]);

  const camKey = CAM_KEYS[camera];
  return (
    <div ref={refs.root} className={(camera === 'cockpit' ? 'hud cockpit' : 'hud') + ` hud-m-${hudMode}`}>
      <div id="cam-fade" />
      <div className="hud-tl" onClick={() => { const el = refs.root.current as (HTMLDivElement & { _peekAll?: number }) | null; if (el) el._peekAll = performance.now() + 5000; }}>
        <div className="timing">
          <div className="lapno"><span ref={refs.lapno} /></div>
          <div className="laptime num" ref={refs.laptime} />
          <div className="rows">
            <span>{t('hud.best')}</span><b className="num" ref={refs.best} />
            <span>{t('hud.last')}</span><b className="num" ref={refs.last} />
          </div>
          {session.race && <div className="race-pos num" ref={refs.pos} />}
          <div className="sectors" ref={refs.sectors}>
            <div className="sector num" data-c="none">S1</div>
            <div className="sector num" data-c="none">S2</div>
            <div className="sector num" data-c="none">S3</div>
          </div>
        </div>
      </div>
      <div className="delta num hidden" ref={refs.delta}>{session.ghost && <small>{t('hud.ghostDelta')} </small>}<span ref={refs.deltaNum} /></div>
      {session.race && <ol className="tower" ref={refs.tower} onPointerDown={(e) => {
        // v62 watching: a tap on a driver in the order watches that car
        const s = session, li = (e.target as HTMLElement).closest('li[data-id]') as HTMLElement | null;
        if (!s.watching || !li) return;
        const rc = s.cars.find((c) => String(c.id) === li.dataset.id);
        if (rc && rc !== s.player && !rc.cleared) { s.focus = rc; s.watchSc = false; }
      }} />}
      {session.race && <div className="start-lights hidden" ref={refs.lights}>{Array.from({ length: 5 }, (_, k) => <i key={k} />)}</div>}
      <div className="hud-tr">
        <svg className="minimap" viewBox="0 0 200 200" aria-hidden="true">
          <path d={mm.d} fill="none" stroke="rgba(10,12,16,0.85)" strokeWidth="9" strokeLinejoin="round" />
          <path d={mm.d} fill="none" stroke="#e9edf2" strokeWidth="4" strokeLinejoin="round" />
          {mm.aero.map((d, i) => <path key={i} d={d} fill="none" stroke="#51e6a1" strokeWidth="3" />)}
          {session.rc && <g ref={refs.yellowG} />}
          <line x1={sf.a[0]} y1={sf.a[1]} x2={sf.b[0]} y2={sf.b[1]} stroke="#ff3b2f" strokeWidth="3" />
          <circle ref={refs.ghost} r="4" fill="#9fd8ff" opacity="0.7" />
          {session.race ? <g ref={refs.dots} /> : <circle ref={refs.car} r="5.5" fill="#ff3b2f" stroke="#fff" strokeWidth="2" />}
          {session.rc && <g ref={refs.scDot} style={{ display: 'none' }}><rect x="-9" y="-6" width="18" height="12" rx="3" fill="#ffd60a" stroke="#111" strokeWidth="1.2" /><text textAnchor="middle" dominantBaseline="central" fontSize="7.5" fontWeight="900" fill="#111">SC</text></g>}
        </svg>
        <div className="cam-label">{t(camKey)} · C</div>
      </div>
      <div className="messages" ref={refs.msgs} />
      {session.rc && <div className="rc-banner" ref={refs.rcBanner}><b ref={refs.rcTitle} /><span ref={refs.rcSub} /></div>}
      {session.race && <><div className="prox prox-l" ref={refs.proxL} aria-hidden="true" /><div className="prox prox-r" ref={refs.proxR} aria-hidden="true" /></>}
      <TyreHud session={session} />
      <HudPitDamage session={session} />
      <div className="cluster">
        <div className="leds" ref={refs.leds}>{Array.from({ length: 15 }, (_, k) => <i key={k} />)}</div>
        <div className="energy">
          <span className="energy-row">
            <b className="num" ref={refs.batPct}>100%</b>
            <button className="bat-mode" ref={refs.batMode} title={t('hud.energyModeTip')} onClick={() => session.cycleEnergyMode()}>MID</button>
            <i className="bat-plus" ref={refs.batPlus}>+</i>
            <em className="num" title={t('hud.boostLeft')} ref={refs.batSec} />
          </span>
          <div className="battery-line">
            <div className="battery" ref={refs.battery}><i /></div>
            <button className="ot-btn" ref={refs.otBtn} title={t('hud.overtakeTip')}
              onPointerDown={(e) => { e.preventDefault(); session.overtakeButton(true); }}
              onPointerUp={() => session.overtakeButton(false)} onPointerLeave={() => session.overtakeButton(false)}>OVERTAKE</button>
          </div>
          <div className="wing" ref={refs.wing}><span ref={refs.wingText}>{t('hud.wing')}</span></div>
          <div className="overtake" ref={refs.overtake}>{t('hud.overtake')} · E</div>
          <div className="aids"><span className="aid" ref={refs.tc}>TC</span><span className="aid" ref={refs.abs}>ABS</span></div>
        </div>
        <div className="gear"><span className="num" ref={refs.gear}>1</span></div>
        <div className="speed"><span className="num" ref={refs.speed}>0</span><small>{t('hud.kmh')}</small></div>
      </div>
      <div className="keys-hint">
        <kbd>↑↓←→</kbd> / <kbd>WASD</kbd> · <kbd>Space</kbd> {t('ctl.wing')} · <kbd>E</kbd> {t('ctl.hybrid')} · <kbd>Q</kbd> {t('ctl.energyMode')}<br />
        <kbd>R</kbd> {t('ctl.reset')} · <kbd>L</kbd> {t('ctl.line')} · <kbd>P</kbd> {t('ctl.pit')} · <kbd>Esc</kbd> {t('ctl.pause')}
      </div>
      {(showFps || debugOn) && <div className="fps num" ref={refs.fps} />}
      {debugOn && <pre className="debug-panel" ref={refs.debug} />}
      {telemetryOn && <Telemetry />}
      {tyreDbg && <TyreDebug />}
      {lineDbg && <LineDebug />}
      <button className="pause-btn" aria-label={t('ctl.pause')} onClick={() => setPaused(true)}>❚❚</button>
    </div>
  );
}
