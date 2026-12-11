from raster import *
# collision = category wall (023, 076–081) + fence (008, 010): footprints of triangles that reach road level
im=Image.new('1',(W,H),0); d=ImageDraw.Draw(im)
for n in ['Object_23','Object_76','Object_77','Object_78','Object_79','Object_80','Object_81','Object_8','Object_10']:
    t=tris(n); keep=t[:,:,1].min(1)<50.5
    t=t[keep]; px=(t[:,:,0]-X0)/RES; pz=(t[:,:,2]-Z0)/RES
    for k in range(len(t)):
        pts=list(zip(px[k],pz[k])); d.line(pts+[pts[0]],fill=1,width=2)
m=np.array(im); np.save('m_walls.npy',np.packbits(m,axis=None)); print(m.sum()*RES*RES)
