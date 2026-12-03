import base64,io,json,time
from datetime import date
import numpy as np
from auto_area import resolve,plan_grid
from urban_api import urban,UrbanRequest
from interventions import simulate
from evidence_api import count_exposure,pdf_bytes,project,wet_geometry
from agent_jobs import JobInput,submit,JOBS,LOCK
from request_guard import COMPUTE_GATE
for w,n in [(1500,50),(3000,100),(4500,150)]:
 a=resolve(-80.64123,-5.17858,False,width=w)
 assert a['shape']==[n,n] and a['area_km2']==(w/1000)**2
 b=resolve(-80.685,-4.89,False,width=w)
 assert b['shape']==[w//60,w//60] and b['area_km2']==a['area_km2']
print('PASS three widths in urban and regional grids',flush=True)
r=urban(UrbanRequest(lon=-80.64123,lat=-5.17858,width_m=1500,mode='imerg',day=date(2023,4,3),hours=6,compare=True,design=True))
assert r['shape']==[50,50] and r['area_km2']==2.25
assert r['comparison']['design']['storage_m3']>0
alts=r['comparison']['alternatives'];assert {x['id'] for x in alts}=={'runoff','pump','retention'}
t=next(x for x in alts if x['id']=='retention')
assert t['balance']['pumped_m3']<=t['storage_capacity_m3']+1e-8
assert all(x['balance']['relative_mass_error']<1e-6 and x['frames'][0]==r['frames'][0] for x in alts)
# A controlled feature at a real wet-cell center and one outside; no external network in regression test.
h=wet_geometry(r);assert not h.is_empty
p=h.representative_point();lon=p.x*360-180;lat=np.degrees(np.arctan(np.sinh(np.pi*(1-2*p.y))))
items=[{'type':'node','id':1,'lon':float(lon),'lat':float(lat),'tags':{'amenity':'school','name':'TEST'}},{'type':'node','id':2,'lon':-79.5,'lat':-4.1,'tags':{'amenity':'hospital'}},{'type':'node','id':1,'lon':float(lon),'lat':float(lat),'tags':{'amenity':'school','name':'TEST'}}]
counts,names=count_exposure(r,items);assert counts['educacion']=={'mapped':1,'exposed':1} and counts['salud']['mapped']==0 and len(names)==1
pdf=pdf_bytes(r);assert pdf[:5]==b'%PDF-' and b'%%EOF' in pdf[-30:]
# Reuse only identical completed requests within TTL. Controlled cache contract, not a timing claim.
s=JobInput(scope='auto',mode='history',lon=-80.64123,lat=-5.17858,hours=6,day=date(2023,4,3),width_m=1500,design=True)
key=s.model_dump_json()
with LOCK:JOBS['A'*32]={'state':'done','created':time.monotonic(),'updated':time.monotonic(),'key':key}
try:
 a=json.loads(submit(s).body);assert a['reused'] and a['job_id']=='A'*32
finally:
 with LOCK:JOBS.clear()
print('PASS extended historical calculation, bounded retention, OSM intersection fixture, PDF and identical-job cache',json.dumps({'base':r['metrics'][-1],'design':r['comparison']['design'],'alternatives':[{'id':x['id'],'final':x['metrics'][-1],'balance':x['balance']} for x in alts],'pdf_bytes':len(pdf)}),flush=True)

# Regression: a wet feature outside the actual ROI must not count as mapped or exposed.
from roi import attach_roi
from evidence_api import roi_mask,study_boundary
from shapely.geometry import Polygon
tr,n,dx,origin=plan_grid(-80.64123,-5.17858,1500)
from rasterio.warp import transform
# Small polygon in the NW quarter, then independent inside/outside centers.
coords=[tr*(1,1),tr*(20,1),tr*(20,20),tr*(1,20),tr*(1,1)]
xx,yy=transform('EPSG:32717','EPSG:4326',[x for x,y in coords],[y for x,y in coords])
g={'type':'Polygon','coordinates':[list(map(list,zip(xx,yy)))]}
rr=attach_roi(dict(r),g,tr,dx)
mask=roi_mask(rr);assert mask.shape==(50,50) and int(mask.sum())==rr['roi']['cells']
# Use a controlled fully wet raster, keeping the real georeferencing; this tests only masking.
rr['frames']=[base64.b64encode(np.full((50,50),100,dtype='<u2').tobytes()).decode()]
def node_at(col,row,id,amenity):
 x,y=tr*(col+.5,row+.5)
 lon,lat=transform('EPSG:32717','EPSG:4326',[x],[y])
 return {'type':'node','id':id,'lon':lon[0],'lat':lat[0],'tags':{'amenity':amenity}}
c,_=count_exposure(rr,[node_at(5,5,101,'school'),node_at(40,40,102,'hospital')])
assert c['educacion']=={'mapped':1,'exposed':1} and c['salud']=={'mapped':0,'exposed':0}
assert wet_geometry(rr).difference(study_boundary(rr)).area<1e-20
print('PASS v0.80 infrastructure inside actual ROI only',flush=True)

# Actual public-coordinate regression from the supplied v0.80 evidence.
from auto_area import auto_calculate
from roi import rasterize_roi
poly={'type':'Polygon','coordinates':[[[-80.6479537,-5.1974845],[-80.6482365,-5.1973573],[-80.6486326,-5.1971986],[-80.6483788,-5.1963892],[-80.6480759,-5.1964898],[-80.647557,-5.1966641],[-80.6476444,-5.1968637],[-80.6479537,-5.1974845]]]}
# Avoid live provider queries in build: urban uses the archived DEM and IMERG directly.
u=urban(UrbanRequest(lon=-80.64791,lat=-5.19710,width_m=1500,mode='imerg',day=date(2023,4,3),hours=6,compare=True,design=True,roi_geometry=poly))
tr,n,dx,_=plan_grid(-80.64791,-5.19710,1500);u=attach_roi(u,poly,tr,dx)
assert u['roi']['cells']==9 and max(m['maximum_m'] for m in u['roi']['metrics'])==.007
assert u['comparison']['design_scope']=='selected_polygon' and u['comparison']['design'] is None
assert [a['id'] for a in u['comparison']['alternatives']]==['runoff']
assert u['roi']['metrics'][-1]['maximum_m']==.003
from interventions import compare
# Target selection fixture: greater exterior depth must never select the exterior cell.
z=np.zeros((5,5));grid=np.zeros_like(z,dtype=int);initial=np.zeros_like(z);initial[1,1]=.4;initial[3,3]=.8
from interventions import encode,stats
bf=[encode(initial),encode(initial)];bm=[stats(initial,30),stats(initial,30)]
local=np.zeros_like(z,dtype=bool);local[1,1]=True
c=compare(z,30,grid,{'initial':initial,'effective':np.zeros((1,1))},bf,bm,design=True,roi_mask=local)
assert c['design']['critical_cell']==[1,1] and all(a['pump_cell'] in (None,[1,1]) for a in c['alternatives'])
print('PASS v0.81 actual dry ROI and targeted interior critical cell; no unrelated pump',flush=True)
