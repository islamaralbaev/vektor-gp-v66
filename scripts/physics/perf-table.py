# Part 4 table: before / after per track and quality (from perf-race.cjs JSON) → text table + chart.
# python3 scripts/physics/perf-table.py outDir
import json, sys, os
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
W = 'scripts/physics/.work/'
out = sys.argv[1]
os.makedirs(out, exist_ok=True)
def load(f):
    try: return {(r['track'], r['quality']): r for r in json.load(open(W + f)) if 'calls' in r}
    except Exception: return {}
B, A = load('perf-before.json'), load('perf-after.json')
PB, PA = load('perf-phone-before.json'), load('perf-phone-after.json')
NAMES = {'lazurit': 'Port Lazurit', 'chimgan': 'Chimgan', 'neonbay': 'Neon Bay', 'marina_bay': "Oydin Ko'rfaz", 'greenwood': 'Greenwood', 'shamolgoh': 'Shamolgoh', 'chorsu': 'Chorsu'}
rows = []
L = []
L.append("Vektor GP — 4-qism: tezlik, OLDIN → KEYIN (20 bolid, poyga o'rtasida, 960×540)")
L.append("Draw call / uchburchak: kadrdagi haqiqiy chizish chaqiriqlari (soya + sahna + effekt). CPU: bitta 60 Hz kadrning")
L.append("asosiy oqimdagi vaqti = fizika+AI tiki + render yuborish + HUD. Bu konteynerda GPU yo'q (dasturiy render), shuning")
L.append("uchun FPS raqami real qurilmani ko'rsatmaydi; GPU yuki draw call / uchburchak bilan baholanadi.")
L.append("")
hdr = f"{'trassa':<14}{'sifat':<7}{'draw call':>17}{'uchburchak (mln)':>21}{'tik, ms':>15}{'AI, ms':>15}{'render CPU, ms':>19}{'xotira MB':>14}"
L.append(hdr); L.append('-' * len(hdr))
for q in ['high', 'low']:
    for t in NAMES:
        b, a = B.get((t, q)), A.get((t, q))
        if not b or not a: continue
        f = lambda k, d=1, s=1: f"{b[k]*s:.{d}f} → {a[k]*s:.{d}f}"
        L.append(f"{NAMES[t]:<14}{q:<7}{f('calls',0):>17}{f('tris',2,1e-6):>21}{f('tickMs',2):>15}{f('aiMs',3):>15}{f('renderMs',1):>19}{f('heapMB',0):>14}")
        rows.append((NAMES[t] + ' ' + q, b, a))
if PB or PA:
    L.append('')
    L.append("Telefon taqlidi (CPU 4× sekinlashtirilgan, Medium, piksel nisbati cheklovi):")
    for t in NAMES:
        b, a = PB.get((t, 'medium')), PA.get((t, 'medium'))
        if not b or not a: continue
        L.append(f"  {NAMES[t]:<14} draw call {b['calls']} → {a['calls']}, uchburchak {b['tris']/1e6:.2f} → {a['tris']/1e6:.2f} mln, CPU kadr {b['cpuFrameMs']:.1f} → {a['cpuFrameMs']:.1f} ms (eng yomoni {b['cpuFrameWorstMs']:.0f} → {a['cpuFrameWorstMs']:.0f} ms), tik {b['tickMs']:.2f} → {a['tickMs']:.2f} ms")
open(os.path.join(out, 'tezlik_jadvali.txt'), 'w').write('\n'.join(L) + '\n')
print('\n'.join(L))
if rows:
    fig, ax = plt.subplots(1, 2, figsize=(13, 5.5))
    y = range(len(rows))
    for k, (key, lab, sc) in enumerate([('calls', 'Draw call / kadr', 1), ('tris', 'Uchburchak / kadr, mln', 1e-6)]):
        ax[k].barh([i + 0.2 for i in y], [r[1][key] * sc for r in rows], height=0.4, color='#c9ced6', label='oldin')
        ax[k].barh([i - 0.2 for i in y], [r[2][key] * sc for r in rows], height=0.4, color='#2f7de1', label='keyin')
        ax[k].set_yticks(list(y)); ax[k].set_yticklabels([r[0] for r in rows], fontsize=8)
        ax[k].invert_yaxis(); ax[k].set_title(lab); ax[k].grid(axis='x', alpha=0.3); ax[k].legend()
    fig.suptitle('Vektor GP — 20 bolid, poyga o\'rtasida: oldin / keyin')
    fig.tight_layout(); fig.savefig(os.path.join(out, 'tezlik_grafik.png'), dpi=100)
