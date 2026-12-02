"""Scientific core. All depths/volumes from screening are scenario simulations, not observed."""
from __future__ import annotations
import heapq, math
import numpy as np
from scipy.ndimage import label, minimum_filter

FEATURES = ['elevation_m','slope','depression_m','log_upstream_m2','rain_mm_h','duration_h','antecedent_mm']

def terrain(z, cell):
    """Priority flood with open outer boundary; missing pixels are open unknown boundaries.
    D8 accumulation on strictly descending original terrain (no flat routing).
    """
    z=np.asarray(z,dtype=float); valid=np.isfinite(z)
    if z.ndim!=2 or min(z.shape)<3 or cell<=0 or not valid.any(): raise ValueError('DEM inválido')
    h,w=z.shape; filled=z.copy(); seen=~valid.copy(); heap=[]
    dirs=[(-1,-1),(-1,0),(-1,1),(0,-1),(0,1),(1,-1),(1,0),(1,1)]
    for r,c in np.argwhere(valid):
        if r==0 or c==0 or r==h-1 or c==w-1 or any(not valid[r+a,c+b] for a,b in dirs):
            seen[r,c]=True;heapq.heappush(heap,(z[r,c],int(r),int(c)))
    while heap:
        v,r,c=heapq.heappop(heap)
        for a,b in dirs:
            i,j=r+a,c+b
            if 0<=i<h and 0<=j<w and not seen[i,j]:
                seen[i,j]=True;filled[i,j]=max(v,z[i,j]);heapq.heappush(heap,(filled[i,j],i,j))
    dep=np.maximum(0,filled-z); slope=np.zeros(z.shape); target=np.full(z.shape,-1,dtype=int)
    acc=np.where(valid,cell**2,0.0)
    for r,c in np.argwhere(valid):
        best=0.
        for a,b in dirs:
            i,j=r+a,c+b
            if 0<=i<h and 0<=j<w and valid[i,j]:
                s=(z[r,c]-z[i,j])/(cell*math.hypot(a,b))
                if s>best: best=s;target[r,c]=i*w+j
        slope[r,c]=best
    for k in np.argsort(np.where(valid,z,-np.inf).ravel())[::-1]:
        t=target.flat[k]
        if t>=0: acc.flat[t]+=acc.flat[k]
    return {'elevation_m':z,'slope':slope,'depression_m':dep,'log_upstream_m2':np.log1p(acc),'upstream_m2':acc,'valid':valid}

def features(t,rain,duration,antecedent):
    return np.stack([t[k] for k in FEATURES[:4]]+[np.full(t['valid'].shape,v) for v in (rain,duration,antecedent)],axis=-1)

def depressions(t,cell,min_depth=.10):
    groups,n=label(t['valid'] & (t['depression_m']>=min_depth),structure=np.ones((3,3)))
    out=[]
    for i in range(1,n+1):
        rr,cc=np.where(groups==i); d=t['depression_m'][rr,cc]; j=int(np.argmax(d)); r,c=int(rr[j]),int(cc[j])
        out.append({'id':i,'row':r,'col':c,'cells':len(rr),'area_m2':float(len(rr)*cell**2),'storage_to_spill_m3':float(d.sum()*cell**2),'max_depression_m':float(d.max()),'upstream_m2':float(t['upstream_m2'][r,c])})
    return sorted(out,key=lambda x:x['storage_to_spill_m3'],reverse=True)

# Screening catalogue: assumed geometry and Cd, not certified inlet ratings.
CATALOG=[{'type':'rejilla','area_m2':.16,'cd':.60,'relative_cost':1.0}, {'type':'lateral','area_m2':.20,'cd':.60,'relative_cost':1.3}, {'type':'mixto','area_m2':.30,'cd':.60,'relative_cost':1.7}, {'type':'transversal','area_m2':.40,'cd':.60,'relative_cost':2.2}]

def inlet_capacity(item,head_m,loss):
    if not 0<=loss<=1 or head_m<0: raise ValueError('Parámetros hidráulicos inválidos')
    return item['cd']*item['area_m2']*math.sqrt(2*9.81*head_m)*(1-loss)

def simulate(area_m2,rain_mm_h,duration_h,runoff_fraction,outlet_lps,existing_lps,new_lps,loss,dt_s=30):
    """Single storage control volume. No transfer to an unknown receiver, no 2D physics.
    Constant rainfall, runoff fraction and capacity; depth is mean over declared storage area.
    """
    vals=[area_m2,rain_mm_h,duration_h,runoff_fraction,outlet_lps,existing_lps,new_lps,loss,dt_s]
    if not all(math.isfinite(v) for v in vals) or area_m2<=0 or not 0<duration_h<=24 or not 0<=rain_mm_h<=300 or not 0<=runoff_fraction<=1 or not 0<=loss<=1 or min(outlet_lps,existing_lps,new_lps)<0 or dt_s<=0: raise ValueError('Escenario inválido')
    inflow=area_m2*rain_mm_h/1000/3600*runoff_fraction; cap=min(outlet_lps,(existing_lps+new_lps)*(1-loss))/1000
    storage=peak=total_in=total_out=0.; elapsed=0.; end=duration_h*3600
    trace=[{'hour':0.,'storage_m3':0.}]
    while elapsed<end:
        step=min(dt_s,end-elapsed); v=inflow*step; out=min(storage+v,cap*step);storage+=v-out;total_in+=v;total_out+=out;elapsed+=step;peak=max(peak,storage)
        if len(trace)<2 or elapsed/3600-trace[-1]['hour']>=duration_h/48 or elapsed>=end:trace.append({'hour':elapsed/3600,'storage_m3':storage})
    return {'peak_storage_m3':peak,'end_storage_m3':storage,'mean_depth_proxy_m':peak/area_m2,'inflow_m3':total_in,'outflow_m3':total_out,'mass_residual_m3':total_in-total_out-storage,'drain_time_h':storage/cap/3600 if cap>0 else (0 if storage==0 else None),'trace':trace,'effective_capture_lps':cap*1000}

def alternatives(area,rain,duration,runoff,outlet,existing,loss,head,max_count=6):
    base=simulate(area,rain,duration,runoff,outlet,existing,0,loss); rows=[]
    for item in CATALOG:
        for count in range(1,max_count+1):
            capacity=count*inlet_capacity(item,head,0)*1000
            adverse=simulate(area,rain,duration,runoff,outlet,existing,capacity,min(1,loss+.25))
            after=simulate(area,rain,duration,runoff,outlet,existing,capacity,loss)
            rows.append({'type':item['type'],'count':count,'assumed_open_area_m2_each':item['area_m2'],'nominal_lps':capacity,'relative_cost':item['relative_cost']*count,'after':after,'adverse_peak_m3':adverse['peak_storage_m3'],'avoided_m3':base['peak_storage_m3']-after['peak_storage_m3']})
    # Pareto on scenario storage, adverse storage and relative cost. Cost is dimensionless.
    def obj(a):return (a['after']['peak_storage_m3'],a['adverse_peak_m3'],a['relative_cost'])
    pareto=[a for a in rows if not any(all(x<=y for x,y in zip(obj(b),obj(a))) and any(x<y for x,y in zip(obj(b),obj(a))) for b in rows)]
    pareto.sort(key=lambda a:(a['after']['peak_storage_m3'],a['adverse_peak_m3'],a['relative_cost']))
    return {'baseline':base,'pareto':pareto,'evaluated':len(rows),'status':'conditional_screening','construction_ready':False,'warning':'Capacidades, escorrentía y carga asumidas; no representa red real, remanso, rutas de descarga ni propagación 2D.'}
