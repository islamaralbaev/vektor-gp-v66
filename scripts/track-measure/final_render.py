import numpy as np, json, subprocess
from PIL import Image, ImageDraw, ImageFont
from measure import frame
RES=0.6; X0,Z0,X1,Z1=-720,-320,850,660
import os
HERE=os.path.dirname(os.path.abspath(__file__))
subprocess.run(['python3',os.path.join(HERE,'render.py'),str(RES),str(X0),str(Z0),str(X1),str(Z1),'base2.png'],check=True)
im=Image.open('base2.png').convert('RGB'); d=ImageDraw.Draw(im)
f=ImageFont.load_default(size=22); fb=ImageFont.load_default(size=28)
P=np.load('centre_final.npy'); T,N=frame(P); D=json.load(open('marina_export.json')); n=len(P)
px=lambda x,z:((x-X0)/RES,(z-Z0)/RES)
q=[px(*p[:2]) for p in P]; d.line(q+[q[0]],fill='#ff2bd6',width=4)
S0=3040
# pit lane centre
pit=D['pit']; e=pit['entry']; inner=np.array(pit['inner']); outer=np.array(pit['outer'])
pl=[]
for k in range(len(inner)):
    j=(S0+e+2*k)%n; c=(inner[k]+outer[k])/2; pl.append(px(*(P[j,:2]+N[j]*c)))
d.line(pl,fill='#00ffd0',width=4)
# start line
j=S0; a=P[j,:2]+N[j]*9; b=P[j,:2]-N[j]*9; d.line([px(*a),px(*b)],fill='#ffffff',width=7)
d.text((px(*a)[0]+12,px(*a)[1]-14),'START / FINISH',fill='#ffffff',font=fb)
# direction arrows
for k in range(150,n,330):
    j=(S0+k)%n; c=np.array(px(*P[j,:2])); t=T[j]/np.linalg.norm(T[j]); nn=np.array([t[1],-t[0]])
    tip=c+t*40; d.polygon([tuple(tip),tuple(c-t*10+nn*13),tuple(c-t*2),tuple(c-t*10-nn*13)],fill='#ffe600',outline='#000')
# pit entry/exit labels
for name,k in (('PIT IN',pit['entry']),('PIT OUT',pit['exit'])):
    j=(S0+k)%n; c=px(*(P[j,:2]+N[j]*14)); d.ellipse([c[0]-9,c[1]-9,c[0]+9,c[1]+9],fill='#00ffd0'); d.text((c[0]+12,c[1]-10),name,fill='#00ffd0',font=f)
leg=[('#3a3a3a','Object_19 asfalt (haydaladigan, pit-yo‘lak bilan)'),('#000000','Object_98 qora tasma (markaz chizig‘i manbasi)'),('#b8b8b8','Object_20 beton run-off'),
     ('#ffffff','Object_112/113/114 kerblar + oq chiziqlar'),('#ffd400','Object_81/82 to‘siq'),('#ff8c00','Object_76/77/78 to‘siq'),('#00e5ff','Object_23 po‘lat to‘siq'),
     ('#33ff66','Object_8/10 setka (faqat vizual)'),('#6a5acd','Object_11/86 avtomagistral'),('#123a5c','Object_6 suv'),('#4a4f5c','qolgan sahna'),
     ('#ff2bd6','markaz chizig‘i (oq chiziqlar o‘rtasi)'),('#00ffd0','pit-yo‘lak'),('#ffe600','harakat yo‘nalishi')]
x0,y0=30,30; d.rectangle([x0-12,y0-12,x0+640,y0+len(leg)*30+8],fill='#000000c0')
for k,(c,t) in enumerate(leg):
    d.rectangle([x0,y0+k*30,x0+26,y0+k*30+20],fill=c,outline='#888'); d.text((x0+38,y0+k*30-2),t,fill='#ffffff',font=f)
d.text((x0,im.height-50),f"Aylana uzunligi: {D['length']/1000:.3f} km  ·  kenglik 9-17 m (o‘rtacha 12.5)  ·  pit-yo‘lak {(pit['exit']-pit['entry'])%len(P)} m",fill='#ffffff',font=fb)
im.save('marina_topdown.png')
print(im.size)
