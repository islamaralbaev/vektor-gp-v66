# Speed traces (ideal lap vs Expert AI) for 3 corners per track → PNG. Usage: python3 ai-chart.py out.png track1 track2 ...
import json, sys
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

out, tracks = sys.argv[1], sys.argv[2:]
rows = len(tracks)
fig, axes = plt.subplots(rows, 3, figsize=(15, 3.6 * rows), squeeze=False)
fig.patch.set_facecolor('#ffffff')
IDEAL, AI = '#1f6feb', '#e5534b'
for r, tid in enumerate(tracks):
    d = json.load(open(f'scripts/physics/.work/ai-trace-{tid}.json'))
    nm = d['name']; name = nm if isinstance(nm, str) else (nm.get('uz') or nm.get('en') or tid)
    for c, corner in enumerate(d['corners'][:3]):
        ax = axes[r][c]
        xs = [p['s'] for p in corner['pts'] if p['ideal'] > 0 and p['ai'] > 0]
        ideal = [p['ideal'] for p in corner['pts'] if p['ideal'] > 0 and p['ai'] > 0]
        ai = [p['ai'] for p in corner['pts'] if p['ideal'] > 0 and p['ai'] > 0]
        ax.plot(xs, ideal, color=IDEAL, lw=2, label='Ideal aylana (Claude)')
        ax.plot(xs, ai, color=AI, lw=2, label='Expert AI')
        ax.axvline(0, color='#888', lw=1, ls='--')
        ax.set_title(f"{name} — burilish @ {corner['s']:.0f} m", fontsize=11)
        ax.set_xlabel('tormoz nuqtasidan masofa, m', fontsize=9)
        ax.set_ylabel('km/soat', fontsize=9)
        ax.grid(alpha=0.25)
        mi, ma = min(ideal), min(ai)
        ax.text(0.98, 0.04, f'min: ideal {mi:.0f} · AI {ma:.0f} km/soat', transform=ax.transAxes, ha='right', fontsize=9)
        if r == 0 and c == 0:
            ax.legend(fontsize=9, loc='upper right')
fig.tight_layout()
fig.savefig(out, dpi=110)
print('saved', out)
