import numpy as np
from scipy.ndimage import gaussian_filter1d, median_filter
from measure import *
P=np.load('centre_final.npy'); T,N=frame(P); M=np.load('measure2.npz')
I0,I1=2600,3345
s=np.arange(0,45,0.125)
rows=[]
for i in range(I0,I1):
    q=P[i,:2]+N[i]*s[:,None]
    a=samp(asp,q[:,0],q[:,1])|samp(lines,q[:,0],q[:,1]); so=samp(walls,q[:,0],q[:,1])
    e=M['eL'][i]
    k=int((e+1.0)/0.125); found=None
    while k<len(s)-20:
        if a[k] and a[k:k+20].all():
            k2=k
            while k2<len(s)-1 and (a[k2+1] or a[k2+2:k2+4].any()): k2+=1
            found=(s[k],s[k2]); break
        k+=1
    contiguous=a[int(e/0.125):int((e+1.2)/0.125)].all()
    wall=so[int((e+0.3)/0.125):int(((found[0] if found else e+3)-0.2)/0.125)].any() if found else False
    rows.append((i, found[0] if found else np.nan, found[1] if found else np.nan, wall, contiguous))
R=np.array([(r[1],r[2],r[3],r[4]) for r in rows],float)
inner,outer,wl,cont=R.T
idx=np.arange(I0,I1)
ok=np.isfinite(inner)
print('lane found',ok.mean(), 'first/last found', idx[ok][0], idx[ok][-1])
for j in range(0,len(idx),15): print(idx[j], 'inner %.1f outer %.1f wall %d e %.1f'%(inner[j],outer[j],wl[j],M['eL'][idx[j]]))
np.savez('pitraw.npz',idx=idx,inner=inner,outer=outer,wall=wl)
