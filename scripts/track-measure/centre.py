from mbload import *
from collections import Counter, defaultdict
from scipy.spatial import cKDTree
def loops_of(name):
    t = tris(name); P=t.reshape(-1,3)
    key=np.round(P[:,[0,2]]*50).astype(np.int64)
    uniq, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    Y = P[first,1]
    F=inv.reshape(-1,3); E=Counter()
    for a,b,c in F:
        for u,v in ((a,b),(b,c),(c,a)): E[(min(u,v),max(u,v))]+=1
    adj=defaultdict(list)
    for (u,v),k in E.items():
        if k==1: adj[u].append(v); adj[v].append(u)
    seen=set(); out=[]
    for s in list(adj):
        if s in seen: continue
        order=[s]; seen.add(s); prev=None; cur=s
        while True:
            nx=[n for n in adj[cur] if n!=prev and n not in seen]
            if not nx: break
            prev,cur=cur,nx[0]; seen.add(cur); order.append(cur)
        out.append(np.c_[uniq[order]/50, Y[order]])
    return out
L = loops_of('Object_98')
a,b = L
def resample(p, step):
    q=np.vstack([p,p[:1]]); d=np.r_[0,np.cumsum(np.linalg.norm(np.diff(q[:,:2],axis=0),axis=1))]
    n=int(d[-1]/step); s=np.linspace(0,d[-1],n,endpoint=False)
    return np.c_[np.interp(s,d,q[:,0]),np.interp(s,d,q[:,1]),np.interp(s,d,q[:,2])], d[-1]
A,la=resample(a,0.5); B,lb=resample(b,0.5)
print('edge lengths', la, lb)
tb=cKDTree(B[:,:2]); dd,ii=tb.query(A[:,:2])
print('strip width', dd.min(), np.median(dd), dd.max())
C=(A+B[ii])/2
C,lc=resample(C,1.0)
# smooth (closed)
from scipy.ndimage import gaussian_filter1d
Cs=np.c_[gaussian_filter1d(C[:,0],3,mode='wrap'),gaussian_filter1d(C[:,1],3,mode='wrap'),gaussian_filter1d(C[:,2],5,mode='wrap')]
Cs,lc2=resample(Cs,1.0)
print('centre length', lc, 'smoothed', lc2, 'y', Cs[:,2].min(), Cs[:,2].max())
# signed area (x,z) for orientation
x,z=Cs[:,0],Cs[:,1]; print('signed area', 0.5*np.sum(x*np.roll(z,-1)-np.roll(x,-1)*z))
np.save('centre98.npy', Cs)
