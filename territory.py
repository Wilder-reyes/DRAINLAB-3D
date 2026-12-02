"""Terrain-derived screening; no empirical flood labels or sewer network assumed."""
from functools import lru_cache
import math
import numpy as np
from scipy.ndimage import label, find_objects
from rasterio.features import shapes
from rasterio.transform import xy
from rasterio.warp import transform, transform_geom
from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field
from engine import CATALOG, inlet_capacity
from data_pipeline import CRS

ATTRIBUTION = 'produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved'


def index_basins(t, cell=30, threshold=.10):
    """Assign each cell to the first threshold-depression reached by strict D8 descent.
    Flat sinks and open edges remain unassigned. No flow on filled flats is inferred.
    """
    z,valid,dep=t['elevation_m'],t['valid'],t['depression_m']; h,w=z.shape
    groups,n=label(valid & (dep>=threshold),structure=np.ones((3,3)))
    target=np.full(z.shape,-1,dtype=np.int64); best=np.zeros(z.shape)
    for dr,dc in [(-1,-1),(-1,0),(-1,1),(0,-1),(0,1),(1,-1),(1,0),(1,1)]:
        r0,r1=max(0,-dr),min(h,h-dr); c0,c1=max(0,-dc),min(w,w-dc)
        p=np.s_[r0:r1,c0:c1]; q=np.s_[r0+dr:r1+dr,c0+dc:c1+dc]
        s=(z[p]-z[q])/(cell*math.hypot(dr,dc)); take=valid[p]&valid[q]&(s>best[p]);best[p][take]=s[take]
        rr,cc=np.indices(s.shape); target[p][take]=((rr+r0+dr)*w+cc+c0+dc)[take]
    catch=groups.ravel().copy(); flat=target.ravel()
    for k in np.argsort(np.where(valid,z,np.inf).ravel()):
        if catch[k]==0 and flat[k]>=0:catch[k]=catch[flat[k]]
    catch=catch.reshape(z.shape); counts=np.bincount(catch.ravel(),minlength=n+1)
    stats=[]
    for i,sl in enumerate(find_objects(groups),1):
        if sl is None:continue
        mask=groups[sl]==i; rr,cc=np.where(mask); ds=dep[sl][mask]; ix=int(np.argmax(ds)); r=int(rr[ix]+sl[0].start);c=int(cc[ix]+sl[1].start)
        stats.append({'id':i,'row':r,'col':c,'cells':int(mask.sum()),'area_m2':float(mask.sum()*cell**2),'storage_to_spill_m3':float(ds.sum()*cell**2),'max_depression_m':float(ds.max()),'contributing_area_proxy_m2':float(counts[i]*cell**2),'bounds_rc':[sl[0].start,sl[1].start,sl[0].stop,sl[1].stop]})
    return groups,catch,sorted(stats,key=lambda x:(-x['storage_to_spill_m3'],x['id']))


def storage_scenario(area,storage_cap,rain,duration,runoff,outlet,existing,added,loss,dt=30):
    vals=[area,storage_cap,rain,duration,runoff,outlet,existing,added,loss,dt]
    if not all(math.isfinite(x) for x in vals) or area<=0 or storage_cap<0 or not 0<=rain<=300 or not 0<duration<=24 or not 0<=runoff<=1 or not 0<=loss<=1 or min(outlet,existing,added)<0 or dt<=0:raise ValueError('Escenario inválido')
    inflow=area*rain/1000/3600*runoff; capacity=min(outlet,(existing+added)*(1-loss))/1000
    stored=spill=drained=total=peak=0.;elapsed=0.;end=duration*3600;trace=[{'hour':0.,'stored_m3':0.,'spill_m3':0.}]
    while elapsed<end:
        step=min(dt,end-elapsed); v=inflow*step; take=min(stored+v,capacity*step); rem=stored+v-take; excess=max(0,rem-storage_cap); stored=rem-excess; spill+=excess;drained+=take;total+=v;peak=max(peak,stored);elapsed+=step
        if elapsed>=end or elapsed/3600-trace[-1]['hour']>=duration/48:trace.append({'hour':elapsed/3600,'stored_m3':stored,'spill_m3':spill})
    return {'inflow_m3':total,'drained_m3':drained,'end_stored_m3':stored,'peak_stored_m3':peak,'spill_m3':spill,'unmanaged_m3':stored+spill,'mass_residual_m3':total-drained-stored-spill,'effective_capture_lps':capacity*1000,'trace':trace}


class Screen(BaseModel):
    model_config=ConfigDict(extra='forbid',allow_inf_nan=False)
    rain_mm_h:float=Field(ge=0,le=300)
    duration_h:float=Field(gt=0,le=24)
    runoff_fraction:float=Field(ge=0,le=1)
    outlet_lps:float=Field(ge=0,le=1e6)
    existing_lps:float=Field(ge=0,le=1e6)
    loss:float=Field(ge=0,le=1)
    head_m:float=Field(gt=0,le=1)
    max_count:int=Field(default=6,ge=1,le=12)


def compare_sector(b,s):
    def run(added,loss):return storage_scenario(b['contributing_area_proxy_m2'],b['storage_to_spill_m3'],s.rain_mm_h,s.duration_h,s.runoff_fraction,s.outlet_lps,s.existing_lps,added,loss)
    baseline=run(0,s.loss); all_rows=[]
    for item in CATALOG:
        for count in range(1,s.max_count+1):
            added=inlet_capacity(item,s.head_m,0)*1000*count; after=run(added,s.loss); adversarial=run(added,min(1,s.loss+.25))
            all_rows.append({'type':item['type'],'count':count,'relative_cost':item['relative_cost']*count,'nominal_lps':added,'after':after,'adverse_unmanaged_m3':adversarial['unmanaged_m3'],'avoided_m3':max(0,baseline['unmanaged_m3']-after['unmanaged_m3'])})
    def obj(x):return (x['after']['unmanaged_m3'],x['adverse_unmanaged_m3'],x['relative_cost'])
    pareto=[a for a in all_rows if not any(all(x<=y+1e-7 for x,y in zip(obj(b),obj(a))) and any(x<y-1e-7 for x,y in zip(obj(b),obj(a))) for b in all_rows)]
    pareto.sort(key=obj)
    return {'baseline':baseline,'alternatives':pareto,'evaluated':len(all_rows),'sector':b,'scenario':s.model_dump(),'construction_ready':False,'warning':'Escenario de cribado, no simulación 2D. El área aportante es una aproximación D8; el rebose sale del volumen de control sin destino validado. Capacidad receptora, escorrentía, carga y costos son supuestos.'}


def register(app,load):
    @lru_cache(maxsize=1)
    def cached(digest):
        t,tr,m=load(); groups,catch,rows=index_basins(t)
        for b in rows:
            x,y=xy(tr,b['row'],b['col']);lon,lat=transform(CRS,'EPSG:4326',[x],[y]);b.update(lon=lon[0],lat=lat[0])
        return groups,catch,rows,tr,m,t
    def get():
        t,tr,m=load();return cached(m['processed_sha256'])
    def sector(rows,i):
        b=next((x for x in rows if x['id']==i),None)
        if b is None:raise HTTPException(404,'Sector no encontrado')
        return b
    @app.get('/api/v1/territory')
    def territory():
        groups,catch,rows,tr,m,t=get();h,w=groups.shape
        return {'shape':[h,w],'affine':list(tr)[:6],'crs':CRS,'bbox':m['bbox_wgs84'],'groups':groups.tolist(),'elevation':np.where(t['valid'],np.round(t['elevation_m'],2),None).tolist(),'depression':np.where(t['valid'],np.round(t['depression_m'],2),None).tolist(),'candidates':rows[:150],'summary':{'cells':int(t['valid'].sum()),'area_km2':float(t['valid'].sum()*900/1e6),'components':len(rows),'depressed_cells':int((groups>0).sum()),'threshold_m':.1,'assigned_area_km2':float((catch>0).sum()*900/1e6)},'source':m,'attribution':ATTRIBUTION,'warning':'Depresiones geométricas del DSM, no cuencas ciegas verificadas ni áreas inundadas observadas.'}
    @app.get('/api/v1/territory/{sector_id}')
    def detail(sector_id:int):
        groups,catch,rows,tr,m,t=get();return sector(rows,sector_id)
    @app.get('/api/v1/territory/{sector_id}/geojson')
    def export(sector_id:int):
        groups,catch,rows,tr,m,t=get();b=sector(rows,sector_id);fs=[]
        for name,mask in [('depression',groups==sector_id),('contributing_area_proxy',catch==sector_id)]:
            for geom,value in shapes(mask.astype('uint8'),mask=mask,transform=tr,connectivity=4):
                fs.append({'type':'Feature','geometry':transform_geom(CRS,'EPSG:4326',geom),'properties':{'sector_id':sector_id,'kind':name,'source_sha256':m['processed_sha256'],'attribution':ATTRIBUTION,'status':'unverified_DSM_screening'}})
        return {'type':'FeatureCollection','features':fs}
    @app.post('/api/v1/territory/{sector_id}/compare')
    def compare(sector_id:int,s:Screen):
        groups,catch,rows,tr,m,t=get();return compare_sector(sector(rows,sector_id),s)
