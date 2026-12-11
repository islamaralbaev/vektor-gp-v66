import numpy as np
from scipy.ndimage import gaussian_filter1d, median_filter, minimum_filter1d
from scipy.spatial import cKDTree
from measure import *
P=np.load('centre_final.npy'); Lm=np.load('limits.npz'); T,N=frame(P); n=len(P)
eL=gaussian_filter1d(median_filter(Lm['L'],15,mode='wrap'),2,mode='wrap'); eR=gaussian_filter1d(median_filter(Lm['R'],15,mode='wrap'),2,mode='wrap')
kd=cKDTree(P[:,:2])
res={}
for sign,key,e in ((1,'L',eL),(-1,'R',eR)):
    q=P[:,None,:2]+sign*N[:,None,:]*ST[None,:,None]
    wl=samp(walls,q[...,0],q[...,1]); dr=samp(drive,q[...,0],q[...,1]); ka=samp(kerbs,q[...,0],q[...,1])
    ap=samp(asp,q[...,0],q[...,1]); rn=samp(run,q[...,0],q[...,1])
    _,near=kd.query(q.reshape(-1,2)); near=near.reshape(q.shape[:2])
    lapd=np.abs(near-np.arange(n)[:,None]); lapd=np.minimum(lapd,n-lapd)
    wall=np.zeros(n); kind=np.zeros(n,int); kerb=np.zeros(n,bool); surf=np.zeros(n,int)
    for i in range(n):
        k0=int(max(0.5,e[i]-0.5)/0.125)
        # another part of the track closer than this one?
        other=np.nonzero((lapd[i,k0:]>40))[0]
        kOther=k0+other[0] if len(other) else len(ST)-1
        hits=np.nonzero(wl[i,k0:kOther])[0]
        kWall=k0+hits[0] if len(hits) else None
        # end of drivable surface (2 m of nothing)
        kd_=k0
        while kd_<len(ST)-16 and dr[i,kd_:kd_+16].any(): kd_+=1
        cands=[(ST[kOther]-1.0,3)]
        if kWall is not None: cands.append((ST[kWall]-0.15,1))
        cands.append((ST[kd_]+0.5,2))
        wall[i],kind[i]=min(cands)
        kb=int(e[i]/0.125); kerb[i]=ka[i,max(0,kb-4):kb+20].any()
        band=slice(kb+8,max(kb+9,min(int(wall[i]/0.125),kb+80)))
        a=ap[i,band].sum(); r=rn[i,band].sum()
        surf[i]=0 if a>=r else 5   # 0 asphalt, 5 paved
    res['wall'+key]=wall; res['kind'+key]=kind; res['kerb'+key]=kerb; res['surf'+key]=surf
    print(key,'wall src (1 barrier,2 surface end,3 other track):',[(k,(kind==k).mean().round(3)) for k in (1,2,3)],'wall pct',np.percentile(wall-e,[1,5,50,95,99]).round(1),'kerb',kerb.mean().round(2),'asph runoff',(surf==0).mean().round(2))
# heights: centre + crossfall fit
yc=np.zeros(n); bank=np.zeros(n); rms=np.zeros(n)
ds=np.arange(-8,8.01,0.25)
q=P[:,None,:2]+N[:,None,:]*ds[None,:,None]
hh=samp(hgt,q[...,0],q[...,1])
for i in range(n):
    m=np.isfinite(hh[i])&(ds<=eL[i]-0.3)&(ds>=-eR[i]+0.3)
    if m.sum()<6: yc[i]=np.nan; continue
    A=np.c_[np.ones(m.sum()),ds[m]]; c,*_=np.linalg.lstsq(A,hh[i,m],rcond=None)
    yc[i]=c[0]; bank[i]=np.arctan(c[1]); rms[i]=np.sqrt(np.mean((A@c-hh[i,m])**2))
bad=~np.isfinite(yc); print('no height', bad.sum())
idx=np.arange(n); yc[bad]=np.interp(idx[bad],idx[~bad],yc[~bad])
res.update(eL=eL,eR=eR,yc=yc,bank=bank,rms=rms)
print('y',yc.min(),yc.max(),'bank deg pct',np.degrees(np.percentile(bank,[1,50,99])).round(2),'fit rms pct',np.percentile(rms,[50,95,99,100]).round(3))
np.savez('measure2.npz',**res)
