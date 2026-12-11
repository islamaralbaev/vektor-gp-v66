# height raster (max y) for drivable meshes + class rasters, 0.25 m
from mbload import *
def ftris(name):
    t=tris(name)
    if name in ('Object_90','Object_21','Object_102','Object_103'):
        u=t[:,1]-t[:,0]; v=t[:,2]-t[:,0]; nr=np.cross(u,v); k=np.abs(nr[:,1])>0.95*np.linalg.norm(nr,axis=1)
        t=t[k&(t[:,:,1].max(1)<50.5)]
    return t
from PIL import Image, ImageDraw
RES=0.25; X0,Z0,X1,Z1=-720,-320,850,660
W=int((X1-X0)/RES); H=int((Z1-Z0)/RES)
def height(names):
    hgt=np.full((H,W),np.nan,np.float32)
    for n in names:
        t=ftris(n).astype(np.float64)
        px=(t[:,:,0]-X0)/RES-0.5; pz=(t[:,:,2]-Z0)/RES-0.5; py=t[:,:,1]
        for k in range(len(t)):
            x0,x1=int(np.floor(px[k].min())),int(np.ceil(px[k].max())); z0,z1=int(np.floor(pz[k].min())),int(np.ceil(pz[k].max()))
            x0=max(x0,0); z0=max(z0,0); x1=min(x1,W-1); z1=min(z1,H-1)
            if x1<x0 or z1<z0: continue
            xs,zs=np.meshgrid(np.arange(x0,x1+1),np.arange(z0,z1+1))
            (ax,bx,cx),(az,bz,cz)=px[k],pz[k]
            den=(bz-cz)*(ax-cx)+(cx-bx)*(az-cz)
            if abs(den)<1e-9: continue
            l1=((bz-cz)*(xs-cx)+(cx-bx)*(zs-cz))/den
            l2=((cz-az)*(xs-cx)+(ax-cx)*(zs-cz))/den
            l3=1-l1-l2
            ins=(l1>=-1e-3)&(l2>=-1e-3)&(l3>=-1e-3)
            if not ins.any(): continue
            y=l1*py[k,0]+l2*py[k,1]+l3*py[k,2]
            sub=hgt[z0:z1+1,x0:x1+1]
            cur=np.where(np.isnan(sub),-1e9,sub)
            upd=ins&(y>cur)
            sub[upd]=y[upd]
    return hgt
if __name__=='__main__':
    h=height(['Object_102','Object_103','Object_21','Object_90','Object_20','Object_19','Object_112','Object_113'])
    np.save('h_drive.npy',h)
    print(np.isfinite(h).sum()*RES*RES)
