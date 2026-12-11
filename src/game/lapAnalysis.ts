/**
 * Where did the player lose time to the ghost? Compares the two laps'
 * time-at-distance profiles and speed traces around every corner and names the
 * likely cause: braking too early, braking too late (overshooting), slow apex,
 * or a late exit.
 */
import type { BuiltTrack } from '../tracks/buildTrack';
import { PROFILE_STEP } from './lapTimer';

export type TipKind = 'early' | 'late' | 'apex' | 'exit' | 'straight';
export interface LapTip { kind: TipKind; corner: string; loss: number; s: number }

const at = (arr: number[], k: number) => arr[Math.max(0, Math.min(arr.length - 1, k))] ?? 0;

export function cornerName(label: string, name?: string) {
  const num = /(\d+)/.exec(label)?.[1];
  return { num: num ? +num : null, name: name ?? label };
}

/** Lap time lost (s) between two distances. */
function lossBetween(me: number[], gh: number[], a: number, b: number) {
  const ka = Math.max(0, Math.floor(a / PROFILE_STEP)), kb = Math.min(me.length - 1, gh.length - 1, Math.floor(b / PROFILE_STEP));
  if (kb <= ka) return 0;
  return (at(me, kb) - at(gh, kb)) - (at(me, ka) - at(gh, ka));
}

/** Last distance before `s` where the speed is still ≥ 97 % of the approach maximum (braking point). */
function brakePoint(speeds: number[], s: number) {
  const k1 = Math.floor(s / PROFILE_STEP), k0 = Math.max(0, k1 - 25);
  let maxK = k0;
  for (let k = k0; k <= k1; k++) if (at(speeds, k) > at(speeds, maxK)) maxK = k;
  const vmax = at(speeds, maxK);
  let k = maxK;
  while (k < k1 && at(speeds, k + 1) >= vmax * 0.97) k++;
  return k * PROFILE_STEP;
}

function minAround(speeds: number[], s: number) {
  let m = Infinity;
  const k1 = Math.floor(s / PROFILE_STEP);
  for (let k = k1 - 6; k <= k1 + 6; k++) m = Math.min(m, at(speeds, k));
  return m;
}

export function analyseLap(track: BuiltTrack, me: { profile: number[]; speeds: number[] }, gh: { profile: number[]; speeds: number[] }): LapTip[] {
  const L = track.length;
  const tips: LapTip[] = [];
  const corners = [...track.corners].sort((a, b) => a.s - b.s);
  corners.forEach((c, i) => {
    const prev = corners[(i - 1 + corners.length) % corners.length];
    const next = corners[(i + 1) % corners.length];
    const from = i === 0 ? Math.max(0, c.s - 160) : Math.max((prev.s + c.s) / 2, c.s - 220);
    const to = i === corners.length - 1 ? Math.min(L - 10, c.s + 160) : Math.min((c.s + next.s) / 2, c.s + 220);
    const entryLoss = lossBetween(me.profile, gh.profile, from, c.s);
    const exitLoss = lossBetween(me.profile, gh.profile, c.s, to);
    const loss = entryLoss + exitLoss;
    if (loss < 0.06) return;
    const bpMe = brakePoint(me.speeds, c.s), bpGh = brakePoint(gh.speeds, c.s);
    const vMinMe = minAround(me.speeds, c.s), vMinGh = minAround(gh.speeds, c.s);
    let kind: TipKind;
    if (exitLoss > entryLoss * 1.3) kind = 'exit';
    else if (bpMe < bpGh - 8) kind = 'early';
    else if (bpMe > bpGh + 6 && vMinMe < vMinGh * 0.97) kind = 'late';
    else if (vMinMe < vMinGh * 0.97) kind = 'apex';
    else kind = 'straight';
    tips.push({ kind, corner: c.label, loss, s: c.s });
  });
  return tips.sort((a, b) => b.loss - a.loss).slice(0, 3);
}
