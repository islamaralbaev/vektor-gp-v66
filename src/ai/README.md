# AI

`lineFollower.ts` follows the pre-computed racing line (`tracks/buildTrack.ts → computeRacingLine`)
using pure-pursuit steering and the track speed profile. Phase 2 builds the full opponent driver
(overtaking, defending, slipstream, mistakes, difficulty and aggression) on top of it.
