import numpy as np, json
from scipy.ndimage import gaussian_filter1d, median_filter, minimum_filter1d
RES=0.25; X0,Z0=-720,-320; W,H=6280,3920
def load(g): return np.unpackbits(np.load(f'm_{g}.npy'))[:W*H].reshape(H,W).astype(bool)
asp=load('asphalt'); run=load('runoff'); lines=load('lines'); kerbs=load('kerbs'); walls=load('walls')
hgt=np.load('h_drive.npy'); drive=np.isfinite(hgt)
def samp(m,x,z,fill=False):
    i=np.floor((z-Z0)/RES).astype(int); j=np.floor((x-X0)/RES).astype(int)
    ok=(i>=0)&(i<H)&(j>=0)&(j<W)
    if m.dtype==bool: r=np.full(x.shape,fill,bool)
    else: r=np.full(x.shape,np.nan,np.float32)
    r[ok]=m[i[ok],j[ok]]; return r
def resample(p, step):
    q=np.vstack([p,p[:1]]); d=np.r_[0,np.cumsum(np.linalg.norm(np.diff(q[:,:2],axis=0),axis=1))]
    n=int(round(d[-1]/step)); s=np.linspace(0,d[-1],n,endpoint=False)
    return np.stack([np.interp(s,d,q[:,k]) for k in range(q.shape[1])],1), d[-1]
def frame(P):
    T=np.roll(P[:,:2],-2,0)-np.roll(P[:,:2],2,0); T/=np.linalg.norm(T,axis=1)[:,None]
    N=np.c_[T[:,1],-T[:,0]]   # game left normal (tz,-tx)
    return T,N
ST=np.arange(0,80,0.125)
def profile(P,N,sign,m):
    q=P[:,None,:2]+sign*N[:,None,:]*ST[None,:,None]
    return samp(m,q[...,0],q[...,1])
def limits(P,N):
    out={}
    for sign,key in ((1,'L'),(-1,'R')):
        ln=profile(P,N,sign,lines); dr=profile(P,N,sign,asp)|ln|profile(P,N,sign,kerbs)
        lim=np.zeros(len(P)); src=np.zeros(len(P),int)
        for i in range(len(P)):
            # end of contiguous drivable asphalt
            k0=int(1.0/0.125); end=k0
            while end<len(ST)-1 and (dr[i,end] or not dr[i,end:end+3].any()==False and False): end+=1
            # simpler: first index>=k0 where drivable is false for 2 consecutive samples
            e=k0
            while e<len(ST)-2 and (dr[i,e] or dr[i,e+1]): e+=1
            hits=np.nonzero(ln[i,k0:e+2])[0]
            if len(hits):
                a=hits[0]+k0; b=a
                while b+1<len(ST) and ln[i,b+1]: b+=1
                lim[i]=ST[b]+0.125; src[i]=1
            else: lim[i]=ST[e]; src[i]=0
        out[key]=lim; out['src'+key]=src
    return out
if __name__=="__main__":
    C=np.load('centre98.npy')   # x,z,y at 1 m
    P=C.copy()
    for it in range(3):
        T,N=frame(P); L=limits(P,N)
        eL,eR=L['L'],L['R']
        # robust smoothing of the limits
        eLs=gaussian_filter1d(median_filter(eL,15,mode='wrap'),3,mode='wrap'); eRs=gaussian_filter1d(median_filter(eR,15,mode='wrap'),3,mode='wrap')
        off=(eLs-eRs)/2
        print('iter',it,'line found L %.2f R %.2f'%(L['srcL'].mean(),L['srcR'].mean()),'offset pct',np.percentile(off,[1,50,99]).round(2),'width',np.percentile(eLs+eRs,[1,50,99]).round(1))
        newP=P.copy(); newP[:,:2]=P[:,:2]+N*off[:,None]
        newP[:,0]=gaussian_filter1d(newP[:,0],4,mode='wrap'); newP[:,1]=gaussian_filter1d(newP[:,1],4,mode='wrap')
        P,_=resample(newP,1.0)
    T,N=frame(P); L=limits(P,N)
    np.save('centre_final.npy',P); np.savez('limits.npz',**L)
    print('lap length', np.sum(np.linalg.norm(np.diff(np.vstack([P,P[:1]])[:,:2],axis=0),axis=1)))
