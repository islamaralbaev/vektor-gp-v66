# Top view of the AI cars' paths over the first 400 m after lights out (from start-test.ts' JSON).
# python3 scripts/physics/start-chart.py out.png path1.json [path2.json ...]
import json, sys
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
out, files = sys.argv[1], sys.argv[2:]
fig, axes = plt.subplots(len(files), 1, figsize=(12, 3.2 * len(files)), squeeze=False)
for ax, f in zip(axes[:, 0], files):
    d = json.load(open(f))
    for p in d['paths']:
        xs = [q[0] for q in p['pts']]; ys = [q[1] for q in p['pts']]
        c = p['color'] if p['color'].startswith('#') and len(p['color']) == 7 else '#888888'
        ax.plot(xs, ys, color=c, lw=1.6)
        if xs: ax.text(xs[0] - 4, ys[0], p['name'], fontsize=6, ha='right', va='center')
    hw = d['hw']
    ax.axhline(hw, color='#333', lw=1); ax.axhline(-hw, color='#333', lw=1)
    ax.axvspan(0, 150, color='#e8f4ff', zorder=0)
    ax.text(75, hw - 0.6, "o'z yo'lagida", ha='center', fontsize=8, color='#357')
    ax.set_xlim(-10, 400); ax.set_ylim(-hw - 1, hw + 1)
    ax.set_title(f"{d['track']}: start, birinchi 400 m (yuqoridan, yo'l bo'ylab)", fontsize=10)
    ax.set_xlabel("startdan beri masofa, m"); ax.set_ylabel("yo'l o'qidan, m (+ chap)")
    ax.grid(alpha=0.25)
fig.tight_layout(); fig.savefig(out, dpi=110)
