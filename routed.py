"""Acyclic surface spill routing on the DEM. Quasi-static screening, not 2D hydrodynamics."""
import heapq
import json
from pathlib import Path
import numpy as np
from scipy.ndimage import label
from data_pipeline import DATA, read_dem, sha

DIRS=((-1,-1),(-1,0),(-1,1),(0,-1),(0,1),(1,-1),(1,0),(1,1))

def topology(z,cell=30.,threshold=.1):
    z=np.asarray(z,float); valid=np.isfinite(z)
    if z.ndim!=2 or min(z.shape)<3 or not valid.any() or not np.isfinite(cell) or cell<=0 or not np.isfinite(threshold) or threshold<=0:raise ValueError('Invalid terrain')
    h,w=z.shape; n=z.size; seen=~valid.copy(); filled=z.copy(); parent=np.full(n,-1,np.int64); order=[]; heap=[]
    for r,c in np.argwhere(valid):
        if r==0 or c==0 or r==h-1 or c==w-1 or any(not valid[r+a,c+b] for a,b in DIRS):
            seen[r,c]=True;heapq.heappush(heap,(z[r,c],int(r)*w+int(c)))
    while heap:
        v,i=heapq.heappop(heap);order.append(i);r,c=divmod(i,w)
        for a,b in DIRS:
            y,x=r+a,c+b
            if 0<=y<h and 0<=x<w and not seen[y,x]:
                seen[y,x]=True;j=y*w+x;parent[j]=i;filled[y,x]=max(v,z[y,x]);heapq.heappush(heap,(filled[y,x],j))
    depth=np.where(valid,np.maximum(filled-z,0),0); groups,m=label(valid&(depth>=threshold),structure=np.ones((3,3)))
    # The first settled cell of a component has a parent outside it. Following the
    # forest reaches a component with strictly earlier entry rank or an open edge.
    first=np.full(m+1,-1,np.int64); catch=groups.ravel().copy(); gf=groups.ravel()
    for i in order:
        g=gf[i];p=parent[i]
        if g and first[g]<0:first[g]=i
        if not g and p>=0:catch[i]=catch[p]
    downstream=np.full(m+1,-1,np.int64); rank=np.full(m+1,-1,np.int64)
    for k,i in enumerate(order):
        g=gf[i]
        if g and i==first[g]:
            rank[g]=k;p=parent[i];downstream[g]=catch[p] if p>=0 else 0
            if downstream[g]==g:raise ValueError('Invalid self outlet')
    if any(downstream[g]>0 and rank[downstream[g]]>=rank[g] for g in range(1,m+1)):raise ValueError('Cyclic network')
    area=np.bincount(catch[valid.ravel()],minlength=m+1)*cell**2
    storage=np.bincount(gf,weights=depth.ravel()*cell**2,minlength=m+1);storage[0]=0
    return {'groups':groups,'catch':catch.reshape(z.shape),'filled':filled,'downstream':downstream,'order':np.argsort(rank[1:])[::-1]+1,'area':area,'storage':storage,'first':first}

def route(network,rain_mm,runoff=.65,drain_lps=0.,initial_fraction=0.,dt_s=1800):
    """Immediate spill transfer along a single-outlet forest; no travel time or backwater.
    Node 0 represents direct runoff leaving the domain without storage. All depths
    and outflows are scenario values; drains are external hypothetical receptors.
    """
    a=np.asarray(network['area'],float);cap=np.asarray(network['storage'],float);ds=np.asarray(network['downstream'],int);order=np.asarray(network['order'],int);n=len(a)
    if cap.shape!=(n,) or ds.shape!=(n,) or not np.array_equal(np.sort(order),np.arange(1,n)) or np.any(ds[1:]<0) or np.any(ds[1:]>=n):raise ValueError('Invalid network')
    rank=np.zeros(n,int);rank[order]=np.arange(n-1,0,-1)
    if np.any(rank[ds[1:]]>=rank[1:]):raise ValueError('Invalid route order')
    k,q,f=[np.broadcast_to(np.asarray(x,float),(n,)).copy() for x in (runoff,drain_lps,initial_fraction)];r=np.asarray(rain_mm,float)
    if r.ndim==1:r=np.broadcast_to(r[:,None],(len(r),n))
    if r.ndim!=2 or r.shape[1]!=n or not len(r) or not all(np.isfinite(x).all() for x in (a,cap,k,q,f,r)) or np.any(a<0) or np.any(cap<0) or cap[0]!=0 or np.any((k<0)|(k>1)) or np.any(q<0) or np.any((f<0)|(f>1)) or np.any(r<0) or not np.isfinite(dt_s) or dt_s<=0:raise ValueError('Invalid forcing')
    state=cap*f;initial=state.sum();peak=state.copy();spill=np.zeros(n);drained=np.zeros(n);local=np.zeros(n);edge=0.;trace=[]
    for p in r:
        incoming=p*a*k/1000;local+=incoming
        edge+=incoming[0]
        for g in order:
            available=state[g]+incoming[g];take=min(available,q[g]*dt_s/1000);drained[g]+=take;available-=take;extra=max(available-cap[g],0.);state[g]=available-extra;spill[g]+=extra
            d=ds[g]
            if d==0:edge+=extra
            else:incoming[d]+=extra
        peak=np.maximum(peak,state);trace.append(float(state.sum()))
    residual=float(initial+local.sum()-drained.sum()-edge-state.sum())
    return {'local_inflow_m3':local,'peak_storage_m3':peak,'end_storage_m3':state,'through_spill_m3':spill,'drained_m3':drained,'boundary_outflow_m3':float(edge),'mass_residual_m3':residual,'initial_m3':float(initial),'storage_trace_m3':trace}

def build(out=DATA):
    z,tr,m=read_dem();t=topology(z);n=len(t['area'])
    p=Path(out)/'routed_network.npz';np.savez_compressed(p,**{k:t[k] for k in ('groups','catch','downstream','order','area','storage','first')})
    meta={'dem_sha256':m['processed_sha256'],'network_sha256':sha(p),'nodes':n-1,'connected_nodes':int((t['downstream'][1:]>0).sum()),'direct_boundary_nodes':int((t['downstream'][1:]==0).sum()),'assigned_area_km2':float(t['area'][1:].sum()/1e6),'direct_area_km2':float(t['area'][0]/1e6),'storage_m3':float(t['storage'].sum()),'status':'quasi_static_surface_screening','warning':'Single spill route; filled-flat routing is deterministic, not measured. No travel time, backwater, sewer network or construction precision.'}
    (Path(out)/'routed_manifest.json').write_text(json.dumps(meta,indent=2),encoding='utf8');return meta

if __name__=='__main__':print(json.dumps(build(),indent=2))
