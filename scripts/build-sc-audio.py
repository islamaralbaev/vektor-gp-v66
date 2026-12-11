#!/usr/bin/env python3
"""
v61 — the Safety car's engine sound, cut from the real onboard recording
  scripts/src-audio/safety_car_onboard_zandvoort_2021.m4a  (Zandvoort 2021, V8, 2:13; used with the rights holder's
  permission — kept unchanged as the build input)

  python3 scripts/build-sc-audio.py          (needs ffmpeg + numpy)

The recording is the car's own sound, so the game plays THE RECORDING — not a synthesizer: clean, steady pieces are
cut out of it and made into seamless loops, which the game cross-fades and re-pitches by the SC's engine speed and
throttle (the way driving games use engine recordings):

  on-throttle at low / mid / high revs (3 loops), off-throttle / overrun (1 loop), idle (1 loop), an upshift (one-shot)

How a piece is found: per 50 ms frame the loudness (on / off throttle) and the frequency of the strongest band of the
V8's firing (120–650 Hz; firing frequency = rpm / 60 × 4 for a V8) — a window counts as "steady" when that frequency
moves less than ±6 % over it. Each loop's revs (from its frequency) go into public/audio/sc/sc_engine.json.

Output: public/audio/sc/sc_*.ogg (Vorbis, mono, 32 kHz) + sc_engine.json — together well under 1 MB.
"""
import json, os, subprocess, sys, wave
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'scripts', 'src-audio', 'safety_car_onboard_zandvoort_2021.m4a')
OUT = os.path.join(ROOT, 'public', 'audio', 'sc')
SR = 32000
TMP = '/tmp/sc_build'
os.makedirs(TMP, exist_ok=True); os.makedirs(OUT, exist_ok=True)

subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', SRC, '-ac', '1', '-ar', str(SR), f'{TMP}/src.wav'], check=True)
with wave.open(f'{TMP}/src.wav') as w:
    x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
# (the last seconds are silence)
HOP, WIN = int(0.05 * SR), int(0.1 * SR)
fr = np.fft.rfftfreq(8192, 1 / SR)
band = (fr > 120) & (fr < 650)
frames = []
for i in range(0, len(x) - WIN, HOP):
    f = x[i:i + WIN] * np.hanning(WIN)
    rms = float(np.sqrt(np.mean(f * f)))
    F = np.abs(np.fft.rfft(f, 8192))
    Fb = F[band]
    # the strongest band (smoothed) — the firing frequency's partial that dominates the cabin sound
    sm = np.convolve(Fb, np.ones(9) / 9, mode='same')
    fc = float(fr[band][np.argmax(sm)])
    frames.append((i, 20 * np.log10(rms + 1e-9), fc))
frames = np.array(frames)
db, fc = frames[:, 1], frames[:, 2]
valid = db > -60

def windows(cond, length_s, tol=0.06):
    n = int(length_s / 0.05)
    out = []
    for k in range(0, len(frames) - n):
        seg = slice(k, k + n)
        if not np.all(cond[seg]) or not np.all(valid[seg]):
            continue
        f = fc[seg]
        med = float(np.median(f))
        if np.max(np.abs(f - med)) / med > tol:
            continue
        out.append((k, med, float(np.mean(db[seg]))))
    return out

ON = db > -26.5
OFF = (db < -28.5) & (db > -45)
on_w = windows(ON, 1.5, 0.08)
# (off throttle the revs fall and the pieces are short: ~1 s, ±25 %)
off_w = windows(OFF, 1.05, 0.25)
print(f'steady windows: on-throttle {len(on_w)}, off-throttle {len(off_w)}')
if not on_w or not off_w:
    sys.exit('not enough steady pieces in the recording')

def pick(ws, q):
    # q: 0 = the lowest revs, 1 = the highest, 0.5 = halfway between them (geometric) — spread over the rev range
    lo, hi = min(w[1] for w in ws), max(w[1] for w in ws)
    target = lo * (hi / lo) ** q
    return min(ws, key=lambda w: abs(w[1] - target) - 0.001 * w[2])

def rpm_of(f):
    return round(f / 4 * 60)   # V8: 4 firing pulses per revolution

def loop_from(k, length_s=1.5, xf_s=0.18):
    a = int(frames[k][0])
    # (a whole number of 1024-sample blocks: the Vorbis decoder then gives back exactly this many samples — a
    # padded tail would click at the loop point)
    T, X = int(round(length_s * SR / 1024)) * 1024, int(xf_s * SR)
    seg = x[a:a + T + X].copy()
    out = seg[:T].copy()
    t = np.linspace(0, np.pi / 2, X)
    out[:X] = seg[:X] * np.sin(t) + seg[T:T + X] * np.cos(t)   # equal-power: the end runs into the start
    return out

def save(name, y):
    y = y / max(1e-6, np.max(np.abs(y))) * 0.89
    pcm = (y * 32767).astype(np.int16)
    p = f'{TMP}/{name}.wav'
    with wave.open(p, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
    subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', p, '-c:a', 'libvorbis', '-q:a', '4', os.path.join(OUT, f'{name}.ogg')], check=True)
    return os.path.getsize(os.path.join(OUT, f'{name}.ogg'))

manifest = {'source': 'safety_car_onboard_zandvoort_2021.m4a', 'sampleRate': SR, 'loops': [], 'shift': None}
for name, ws, q in [('sc_on_low', on_w, 0.0), ('sc_on_mid', on_w, 0.5), ('sc_on_high', on_w, 1.0), ('sc_off', off_w, 0.6), ('sc_idle', off_w, 0.0)]:
    k, f, d = pick(ws, q)
    off = not name.startswith('sc_on')
    size = save(name, loop_from(k, 0.85 if off else 1.5, 0.14 if off else 0.18))
    manifest['loops'].append({'file': f'{name}.ogg', 'kind': 'on' if name.startswith('sc_on') else name[3:], 'rpm': rpm_of(f), 'from_s': round(frames[k][0] / SR, 2), 'db': round(d, 1), 'bytes': size})
    print(f'{name}: {rpm_of(f)} rpm (band {f:.0f} Hz) at {frames[k][0] / SR:.2f} s, {size // 1024} KB')

# an upshift: loud, and the firing band drops > 18 % within 0.15 s
best = None
for k in range(3, len(frames) - 6):
    if not (ON[k - 3:k + 4].all()):
        continue
    drop = (fc[k - 3] - fc[k + 3]) / fc[k - 3]
    if drop > 0.18 and (best is None or drop > best[1]):
        best = (k, drop)
if best:
    k = best[0]
    a = int(frames[k - 4][0])
    y = x[a:a + int(0.5 * SR)].copy()
    env = np.ones_like(y); n = int(0.03 * SR); env[:n] = np.linspace(0, 1, n); env[-n * 3:] = np.linspace(1, 0, n * 3)
    size = save('sc_shift', y * env)
    manifest['shift'] = {'file': 'sc_shift.ogg', 'from_s': round(a / SR, 2), 'bytes': size}
    print(f'sc_shift at {a / SR:.2f} s, {size // 1024} KB')

total = sum(l['bytes'] for l in manifest['loops']) + (manifest['shift']['bytes'] if manifest['shift'] else 0)
manifest['totalBytes'] = total
json.dump(manifest, open(os.path.join(OUT, 'sc_engine.json'), 'w'), indent=1)
print(f'total {total // 1024} KB')
if total > 1024 * 1024:
    sys.exit('over 1 MB')
