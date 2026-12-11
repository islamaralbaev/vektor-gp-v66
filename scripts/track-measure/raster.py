import os
from mbload import *
from PIL import Image, ImageDraw
RES=0.25; X0,Z0,X1,Z1=-720,-320,850,660
W=int((X1-X0)/RES); H=int((Z1-Z0)/RES)
def to_px(x,z): return (x-X0)/RES, (z-Z0)/RES
def mask(names, edges=False, width=1):
    im=Image.new('1',(W,H),0); d=ImageDraw.Draw(im)
    for n in names:
        t=tris(n)
        px=(t[:,:,0]-X0)/RES; pz=(t[:,:,2]-Z0)/RES
        for k in range(len(t)):
            pts=list(zip(px[k],pz[k]))
            if edges: d.line(pts+[pts[0]],fill=1,width=width)
            else: d.polygon(pts,fill=1)
    return np.array(im)
if __name__=='__main__':
    import sys
    groups={'asphalt':['Object_19'],'runoff':['Object_20'],'k99':['Object_99'],'k114':['Object_114'],'strip':['Object_98'],
            'walls':['Object_81','Object_82','Object_76','Object_77','Object_78','Object_23']}
    for g,ns in groups.items():
        m=mask(ns, edges=(g=='walls'), width=2)
        np.save(f'm_{g}.npy', np.packbits(m,axis=None)); print(g, m.sum()*RES*RES,'m2')
    print(W,H)
