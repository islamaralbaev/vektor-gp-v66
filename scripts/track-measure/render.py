from mbload import *
from PIL import Image, ImageDraw, ImageFont
import json, sys
meta=json.load(open('mb/meta.json'))
RES=float(sys.argv[1]) if len(sys.argv)>1 else 1.0
X0,Z0,X1,Z1=[float(v) for v in sys.argv[2:6]] if len(sys.argv)>5 else (-720,-320,850,660)
out=sys.argv[6] if len(sys.argv)>6 else 'class_top.png'
W=int((X1-X0)/RES); H=int((Z1-Z0)/RES)
im=Image.new('RGB',(W,H),'#0b0f1a'); d=ImageDraw.Draw(im)
CL={'Object_4':'#1d2a1d','Object_6':'#123a5c','Object_100':'#1d2a1d','Object_101':'#24361f',
    'Object_11':'#6a5acd','Object_86':'#6a5acd',
    'Object_20':'#b8b8b8','Object_19':'#3a3a3a','Object_98':'#000000',
    'Object_99':'#ff3030','Object_114':'#ffffff','Object_113':'#ffffff','Object_112':'#ffffff',
    'Object_81':'#ffd400','Object_82':'#ffd400','Object_76':'#ff8c00','Object_77':'#ff8c00','Object_78':'#ff8c00','Object_23':'#00e5ff',
    'Object_8':'#33ff66','Object_10':'#33ff66'}
order=['Object_6','Object_4','Object_100','Object_101']+[m['name'] for m in meta if m['name'] not in CL]+['Object_11','Object_86','Object_20','Object_19','Object_98','Object_114','Object_113','Object_112','Object_99','Object_8','Object_10','Object_76','Object_77','Object_78','Object_81','Object_82','Object_23']
walls={'Object_81','Object_82','Object_76','Object_77','Object_78','Object_23','Object_8','Object_10'}
for n in order:
    t=tris(n); px=(t[:,:,0]-X0)/RES; pz=(t[:,:,2]-Z0)/RES
    col=CL.get(n,'#4a4f5c')
    sel=(px.max(1)>=0)&(px.min(1)<W)&(pz.max(1)>=0)&(pz.min(1)<H)
    for k in np.nonzero(sel)[0]:
        pts=list(zip(px[k],pz[k]))
        if n in walls: d.line(pts+[pts[0]],fill=col,width=max(1,int(0.6/RES)))
        else: d.polygon(pts,fill=col)
# centre line + extras
extra=sys.argv[7:] 
for e in extra:
    p=np.load(e.split(':')[0]); col=e.split(':')[1]
    q=[((x-X0)/RES,(z-Z0)/RES) for x,z in p[:,:2]]
    closed = len(e.split(':'))<3
    d.line(q+([q[0]] if closed else []),fill=col,width=max(2,int(0.8/RES)))
im.save(out)
