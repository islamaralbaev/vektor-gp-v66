from raster import *
for g,ns in {'lines':['Object_114'],'kerbs':['Object_112','Object_113'],'fences':['Object_8','Object_10']}.items():
    m=mask(ns, edges=(g=='fences'), width=2); np.save(f'm_{g}.npy', np.packbits(m,axis=None)); print(g, m.sum()*RES*RES)
