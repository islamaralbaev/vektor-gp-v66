import numpy as np, json
from scipy.ndimage import gaussian_filter1d, median_filter, minimum_filter1d
from measure import frame, load, samp
from scipy.ndimage import uniform_filter1d
P=np.load('centre_final.npy'); M=dict(np.load('measure2.npz')); T,N=frame(P); n=len(P)
pr=np.load('pitraw.npz')
Y0=45.0
S0=3040                         # start/finish line index (pit straight)
roll=lambda a: np.roll(a,-S0,axis=0)
# --- arrays at 1 m, rotated so index 0 = start line
eL,eR=M['eL'],M['eR']
hw=(eL+eR)/2
y=gaussian_filter1d(M['yc'],4,mode='wrap')-Y0
bank=gaussian_filter1d(M['bank'],6,mode='wrap')
wallL=np.maximum(minimum_filter1d(M['wallL'],5,mode='wrap'),hw+0.35)
wallR=np.maximum(minimum_filter1d(M['wallR'],5,mode='wrap'),hw+0.35)
# ---- widening: +0.5 m road on each side; walls/fences move out 0.5 m unless a building/grandstand is in the way,
# in which case the extra width fades out over a 50 m transition
WIDEN=0.5
bld=load('bld')
def wall_shift(sign, wall):
    off=np.full(n,WIDEN)
    s=np.arange(-0.1, WIDEN+0.45, 0.125)
    for i in range(n):
        q=P[i,:2]+sign*N[i]*(wall[i]+s)[:,None]
        if samp(bld,q[:,0],q[:,1]).any(): off[i]=0
    z=minimum_filter1d(off,51,mode='wrap')
    return np.clip(uniform_filter1d(z,51,mode='wrap'),0,WIDEN), int((off==0).sum())
offL,blockedL=wall_shift(1,wallL); offR,blockedR=wall_shift(-1,wallR)
extra=np.minimum(offL,offR)            # the road (symmetric half-width) widens where both sides could move
hw=hw+extra
wallL=wallL+offL; wallR=wallR+offR
print('widening: walls blocked by buildings L %d m, R %d m; average road width %.2f m (was %.2f)'%(blockedL,blockedR,np.mean(2*hw),np.mean(2*(hw-extra))))
# measured walls are from the (asymmetric) line; the game measures from the centre: they already are centre distances
kerbL=median_filter(M['kerbL'].astype(int),5,mode='wrap'); kerbR=median_filter(M['kerbR'].astype(int),5,mode='wrap')
surfL=median_filter(M['surfL'],9,mode='wrap'); surfR=median_filter(M['surfR'],9,mode='wrap')
# --- pit lane (left side)
pin=np.full(n,np.nan); pout=np.full(n,np.nan); pwall=np.zeros(n)
pin[pr['idx']]=pr['inner']; pout[pr['idx']]=pr['outer']; pwall[pr['idx']]=pr['wall']
ENTRY,EXIT=2622,3324
seg=np.arange(ENTRY,EXIT+1)
a=pin[seg]; b=pout[seg]; ok=np.isfinite(a)
a=np.interp(seg,seg[ok],a[ok]); b=np.interp(seg,seg[ok],b[ok])
a=gaussian_filter1d(median_filter(a,9),3); b=gaussian_filter1d(median_filter(b,9),3)
b=np.minimum(b,a+5.5); b=np.maximum(b,a+3.2)
pw=median_filter(pwall[seg],15)>0.5
# ramps: lane blends to the track edge at both ends
pit=dict(entry=int(ENTRY),exit=int(EXIT),inner=a,outer=b,wall=pw)
def r1(v,k=1): return [round(float(x),k) for x in v]
pts=[]
STEP=5
for i in range(0,n,STEP):
    j=(S0+i)%n
    pts.append(dict(x=round(float(P[j,0]),2),z=round(float(P[j,1]),2),y=round(float(y[j]),2),w=round(float(2*hw[j]),2),bank=round(float(np.degrees(bank[j])),2)))
L=float(np.sum(np.linalg.norm(np.diff(np.vstack([P,P[:1]])[:,:2],axis=0),axis=1)))
def runs(flag):
    f=roll(flag).astype(bool); out=[]; i=0
    while i<n:
        if f[i]:
            j=i
            while j+1<n and f[j+1]: j+=1
            if j-i>=3: out.append([i,j])
            i=j+1
        else: i+=1
    return out
D=dict(length=round(L,1),points=pts,
  wallL=r1(roll(wallL)[::2]),wallR=r1(roll(wallR)[::2]),
  asphL=runs(surfL==0),asphR=runs(surfR==0),
  shiftL=[round(float(v),2) for v in roll(offL)[::2]],shiftR=[round(float(v),2) for v in roll(offR)[::2]],
  avgWidth=round(float(np.mean(2*hw)),2),avgWidthModel=round(float(np.mean(2*(hw-extra))),2),
  pit=dict(side='left',entry=(ENTRY-S0)%n,exit=(EXIT-S0)%n,
           inner=r1(pit['inner'][::2]),outer=r1(pit['outer'][::2]),
           wallRuns=[[int(r[0]),int(r[1])] for r in runs_local] if (runs_local:=[ (k0,k1) for k0,k1 in [] ]) else None))
# pit wall runs relative to the lane start (metres along the lane)
pwr=[]; i=0
while i<len(pw):
    if pw[i]:
        j=i
        while j+1<len(pw) and pw[j+1]: j+=1
        pwr.append([i,j]); i=j+1
    else: i+=1
D['pit']['wallRuns']=pwr
json.dump(D,open('marina_export.json','w'))
print('L',L,'points',len(pts),'pit entry',D['pit']['entry'],'exit',D['pit']['exit'],'wall runs',pwr)
# ---- widen the lane by the working lane where the boxes are, limit lines, boxes ----
outer=np.array(D['pit']['outer']); inner=np.array(D['pit']['inner']); u=np.arange(len(outer))*2.0
total=(D['pit']['exit']-D['pit']['entry'])%n
# pit boxes: the part of the lane in front of the garages (087_pit_garages_building)
gar=load('garage'); front=[]
for k in range(len(outer)):
    j=(ENTRY+2*k)%n
    s=np.arange(outer[k],outer[k]+35,0.25); q=P[j,:2]+N[j]*s[:,None]
    if samp(gar,q[:,0],q[:,1]).any(): front.append(k*2.0)
bf,bt=(min(front)+5,max(front)-5) if front else (170,500)
print('garages in front of lane metres %.0f..%.0f'%(bf,bt))
widen=np.clip((u-bf+30)/20,0,1)*np.clip((bt+30-u)/20,0,1)*5.0
D['pit'].update(outer=r1(outer+widen),step=2,limit=[60,total-60],boxes=12,boxFrom=round(bf),boxTo=round(bt))
json.dump(D,open('marina_export.json','w'))
