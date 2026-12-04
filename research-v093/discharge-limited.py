"""Conditional hindcast; fixed 2023-04-01 10:36 Peru, never fit to the target satellite polygons."""
import urllib.request,urllib.parse,io,csv,json,base64,hashlib,zlib,math,zipfile,time
from pathlib import Path
from datetime import datetime,timedelta,timezone
import numpy as np,rasterio,fiona
from rasterio.transform import Affine
from rasterio.warp import transform
from rasterio.features import rasterize
from shapely.geometry import shape,box,Point
from shapely.ops import transform as geo_transform,unary_union
from pyproj import Transformer
from numba import njit
from scipy.ndimage import label
out=Path('dist');out.mkdir(exist_ok=True);root=Path('/tmp/recovered');UTC=timezone.utc
start=datetime(2023,3,29,12,tzinfo=UTC);end=datetime(2023,4,1,15,36,tzinfo=UTC);total=(end-start).total_seconds()
rep={'method':'Discharge-limited conditional hindcast; April 1 is development regression, not independent test. Fixed historical curve and mapped alignment with assumed bed and slope. No fitting to target polygons. One upstream inlet, open downstream outlet, explicit mass budget. Final IMERG, daily 07h discharge held constant until next observation; not issued forecast.','start':start.isoformat(),'end':end.isoformat(),'models':[]}
def get(url,limit=15000000):
    with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'DRAINLAB research audit/0.92'}),timeout=35) as r:
        b=r.read(limit+1)
        if len(b)>limit:raise ValueError('size limit')
        return b
with rasterio.open('/tmp/runtime/data/piura_dem.tif') as ds:
    z30=ds.read(1).astype(float);origshape=z30.shape;origtr=ds.transform;crs=ds.crs;r,c=ds.height//3,ds.width//3;z=z30[:r*3,:c*3].reshape(r,3,c,3).mean((1,3));tr=origtr*Affine.scale(3,3);bounds=ds.bounds
    rr,cc=np.indices(z.shape);xx,yy=tr*(cc+.5,rr+.5);lon,lat=transform(crs,'EPSG:4326',xx.ravel().tolist(),yy.ravel().tolist());lon=np.array(lon);lat=np.array(lat)
assert np.isfinite(z).all()
points=np.array([(x,y) for x in [-80.75,-80.65,-80.55] for y in [-5.25,-5.15]])
grid=(((lon[:,None]-points[:,0])*np.cos(np.deg2rad(lat[:,None])))**2+(lat[:,None]-points[:,1])**2).argmin(1).reshape(z.shape)
j=json.loads((root/'overlay-v055/imerg_2023.json').read_text());b=zlib.decompress(base64.b64decode(j['data']));assert hashlib.sha256(b).hexdigest()==j['raw_sha256'];a=np.frombuffer(b,dtype='<u2').reshape(j['hours'],6);i=int((start-datetime.fromisoformat(j['start'])).total_seconds()/3600);nh=math.ceil(total/3600);rain=a[i:i+nh].astype(float)/200;assert rain.shape==(nh,6) and (a[i:i+nh]!=65535).all()
rep['rain']={'sha256':j['raw_sha256'],'native_points':points.tolist(),'total_mm_max':float((rain[:-1].sum(0)+rain[-1]*.6).max())}
river=np.zeros(z.shape,bool);stage=np.zeros(nh);qh=np.zeros(nh);inlet=-1;outlet=-1;gauge=-1;f=Transformer.from_crs('EPSG:4326',crs,always_xy=True);sx,sy=f.transform(-80.623,-5.194);offset=(yy-sy)*.00022
try:
    u='https://www.datosabiertos.gob.pe/sites/default/files/tb_medida_estaciones_act.csv';b=get(u,8000000);s=b.decode('utf-8-sig');rd=csv.DictReader(io.StringIO(s),dialect=csv.Sniffer().sniff(s[:3000],delimiters=',;|\t'));g={}
    for x in rd:
        if 'SANCHEZCERRO' not in x['ESTACION'].upper().replace(' ','') or x['FECHA_REGISTRO'] not in ('20230329','20230330','20230331','20230401'):continue
        q=float(x['CAUDAL07H']);assert x['UNIDAD_MEDIDA']=='m3/s' and 0<=q<=4787.83
        d=x['FECHA_REGISTRO'];assert d not in g or g[d]==q;g[d]=q
    assert len(g)==4
    Q=[0,352.43,1160,2357.90,3977.05,4787.83];H=[21.643,24.643,26.743,27.643,28.643,29.443]
    qh=np.array([g[(start+timedelta(hours=h)-timedelta(hours=12)).strftime('%Y%m%d')] for h in range(nh)]);stage=np.interp(qh,Q,H)
    rep['gauges']={'source':u,'sha256':hashlib.sha256(b).hexdigest(),'07h_m3s':g,'stage_estimated_m':{d:float(np.interp(q,Q,H)) for d,q in g.items()},'curve_source':'https://siar.regionpiura.gob.pe/documentos/normativa/164.pdf table 34'}
    u='https://waterwaymap.org/river/R%C3%ADo%20Piura%20001567054908/geometry.geojson';b=get(u,8000000);a=json.loads(b);features=a.get('features',[a]) if isinstance(a,dict) else a
    geoms=[shape(ft['geometry'] if ft.get('type')=='Feature' else ft) for ft in features];assert geoms
    line=unary_union([geo_transform(f.transform,geo) for geo in geoms]);dist=float(line.distance(Point(sx,sy)));assert dist<1000,('Gauge distance',dist)
    river=rasterize([line.buffer(55)],out_shape=z.shape,transform=tr,fill=0,default_value=1,dtype='uint8',all_touched=True).astype(bool);assert 10<river.sum()<2000
    labels,nlabels=label(river);gauge_near=int(np.flatnonzero(river)[np.argmin(((xx-sx)**2+(yy-sy)**2)[river])]);main=labels==labels.ravel()[gauge_near];rep['topology']={'all_touched':True,'components':int(nlabels),'total_cells':int(river.sum()),'gauge_component_cells':int(main.sum()),'other_components_excluded':int((river&~main).sum())};river=main
    boundary=(rr==0)|(cc==0)|(rr==r-1)|(cc==c-1);ends=np.flatnonzero(river&boundary);assert len(ends)>=2,'Gauge component lacks boundary contacts';assert np.ptp(yy.ravel()[ends])>3000,'Boundary contacts do not span channel'
    inlet=int(ends[np.argmax(yy.ravel()[ends])]);outlet=int(ends[np.argmin(yy.ravel()[ends])]);assert inlet!=outlet
    gauge=int(np.flatnonzero(river)[np.argmin(((xx-sx)**2+(yy-sy)**2)[river])]);assert gauge!=inlet and gauge!=outlet
    rep['boundary']={'upstream_cell':list(map(int,np.unravel_index(inlet,z.shape))),'downstream_cell':list(map(int,np.unravel_index(outlet,z.shape))),'gauge_cell':list(map(int,np.unravel_index(gauge,z.shape))),'rule':'northmost/southmost contacts of gauge-connected component, direction consistent with published general NE-SW reach description; not measured bathymetry','connected_cells':int(river.sum())}
    rep['river']={'source':u,'sha256':hashlib.sha256(b).hexdigest(),'license':'WaterwayMap CC BY-SA 4.0; OSM contributors ODbL','channel_cells':int(river.sum()),'station_distance_m':dist,'width_assumption_m':110,'warning':'Mapped alignment 2026; historical stage datum not reconciled with DSM; approximate bed 21.643m plus longitudinal slope, not measured bathymetry.'}
except Exception as e:rep['river_error']=type(e).__name__+': '+str(e);river[:]=False;inlet=-1;outlet=-1;gauge=-1
print('RIVER',json.dumps({k:rep.get(k) for k in ('gauges','river','river_error')}),flush=True)
@njit(cache=True)
def sim(z,grid,rain,river,stage,qh,offset,total,dt,coupled,inlet,outlet,gauge):
    nr,nc=z.shape;n=nr*nc;el=z.ravel().copy();rv=river.ravel();off=offset.ravel();g=grid.ravel();A=8100.;cap=.06*A;v=np.zeros(n);soil=np.full(n,.5*cap);v0=soil.sum();vin=0.;vo=0.;sin=0.;sout=0.;mass=0.;levels=np.zeros(len(qh));level_count=np.zeros(len(qh));riverout=0.
    for a in range(n):
        if coupled and rv[a]:el[a]=min(el[a],21.643+off[a])
    ea=np.empty(2*n,np.int64);eb=np.empty(2*n,np.int64);sill=np.empty(2*n);k=0
    for r in range(nr):
        for c in range(nc):
            a=r*nc+c
            if c<nc-1:ea[k]=a;eb[k]=a+1;sill[k]=max(el[a],el[a+1]);k+=1
            if r<nr-1:ea[k]=a;eb[k]=a+nc;sill[k]=max(el[a],el[a+nc]);k+=1
    st=np.empty(n);out=np.empty(n);flow=np.empty(k);delta=np.empty(n);drain=np.empty(n);inf=np.empty(n)
    for step in range(int(total/dt)):
        hour_idx=int(step*dt//3600);out[:]=0.;delta[:]=0.;drain[:]=0.
        if coupled:
            added=qh[hour_idx]*dt;v[inlet]+=added;sin+=added
        for a in range(n):
            q=rain[hour_idx,g[a]]/1000/3600*A*dt;v[a]+=q;vin+=q
            st[a]=el[a]+v[a]/A
        for i in range(k):
            a,b=ea[i],eb[i];ha=max(0.,st[a]-sill[i]);hb=max(0.,st[b]-sill[i]);fl=22.5*(ha*np.sqrt(ha)-hb*np.sqrt(hb))*dt
            if coupled and rv[a] and rv[b]:
                diff=st[a]-st[b];dep=ha if diff>=0 else hb;fl=np.sign(diff)*90/.032*dep**(5./3.)*np.sqrt(abs(diff)/90)*dt
            flow[i]=fl
            if fl>0:out[a]+=fl
            else:out[b]-=fl
        for a in range(n):
            h=max(0.,v[a]/A);r=a//nc;c=a%nc
            if coupled and rv[a]:
                if a==outlet:drain[a]=90/.032*h**(5./3.)*np.sqrt(.00022)*dt;out[a]+=drain[a]
            elif r==0 or r==nr-1 or c==0 or c==nc-1:drain[a]=22.5*h*np.sqrt(h)*dt;out[a]+=drain[a]
            inf[a]=min(v[a],max(0.,cap-soil[a]),4/1000/3600*A*(1.-soil[a]/cap)*dt);out[a]+=inf[a]
        for a in range(n):out[a]=min(1.,max(0.,v[a])/out[a]) if out[a]>0 else 1.
        for i in range(k):
            a,b=ea[i],eb[i];fl=flow[i]*(out[a] if flow[i]>=0 else out[b]);delta[a]-=fl;delta[b]+=fl
        for a in range(n):
            d=drain[a]*out[a];ff=inf[a]*out[a];vo+=d;soil[a]+=ff;v[a]+=delta[a]-d-ff
            if coupled and a==outlet:riverout+=d
            if not np.isfinite(v[a]) or v[a]<-1e-7:raise ValueError('Invalid volume')
            v[a]=max(0.,v[a])
        if coupled:levels[hour_idx]+=el[gauge]+v[gauge]/A;level_count[hour_idx]+=1
        if (step+1)*dt%3600==0 or step==int(total/dt)-1:mass=max(mass,abs(v0+vin+sin-vo-sout-v.sum()-soil.sum())/max(1.,v0+vin+sin))
    return v.reshape(z.shape)/A,mass,sin,riverout,levels/np.maximum(1,level_count)
results=[]
for name,cpl in [('pluvial',False),('discharge_limited',True)]:
    if cpl and (not river.any() or min(inlet,outlet,gauge)<0):rep['models'].append({'name':name,'status':'rejected','error':'No validated river input'});continue
    try:
        x=sim(z,grid,rain,river,stage,qh,offset,total,10.,cpl,inlet,outlet,gauge);y=sim(z,grid,rain,river,stage,qh,offset,total,20.,cpl,inlet,outlet,gauge);assert max(x[1],y[1])<1e-6
        expected=float(np.sum(qh[:-1])*3600+qh[-1]*(total%3600));assert not cpl or abs(x[2]-expected)<max(1e-4,expected*1e-10)
        rec={'name':name,'status':'computed','mass_error':float(x[1]),'convergence_rmse_m':float(np.sqrt(np.mean((x[0]-y[0])**2))),'river_in_m3':float(x[2]),'river_out_m3':float(x[3]),'expected_river_in_m3':expected if cpl else 0.,'river_budget_passed':bool(not cpl or abs(x[2]-expected)<max(1e-4,expected*1e-10)),'gauge_historical_curve_rmse_m':float(np.sqrt(np.mean((x[4]-stage)**2))) if cpl else None,'gauge_levels_m':x[4].tolist() if cpl else None,'max_depth_m':float(x[0].max())};results.append((rec,x[0]));print('MODEL',json.dumps(rec),flush=True)
    except Exception as e:rep['models'].append({'name':name,'status':'rejected','error':str(e)})
# Evaluation data loaded only after simulations complete. Read original verified GDB directly.
try:
    u='https://unosat.org/static/unosat_filesystem/3555/FL20230321PER_gdb.zip';b=get(u,15000000);assert hashlib.sha256(b).hexdigest()=='4c56f88627840e50bcbd66ae09462b6e244bb2d25fdb2cce8725e593347f11ec'
    rootg=Path('/tmp/gdb');rootg.mkdir(exist_ok=True)
    with zipfile.ZipFile(io.BytesIO(b)) as zz:
        for info in zz.infolist():
            assert (rootg/info.filename).resolve().is_relative_to(rootg.resolve()) and info.file_size<=100000000
        zz.extractall(rootg)
    gdb=next(rootg.rglob('*.gdb'))
    def mask(name):
        with fiona.open(gdb,layer=name) as ds:
            f=Transformer.from_crs(crs,ds.crs,always_xy=True);back=Transformer.from_crs(ds.crs,crs,always_xy=True);region=geo_transform(f.transform,box(*bounds));geoms=[]
            for ft in ds.filter(bbox=region.bounds):
                if not ft.geometry:continue
                a=shape(ft.geometry)
                if not a.is_valid:a=a.buffer(0)
                g=a.intersection(region)
                if not g.is_empty:geoms.append(geo_transform(back.transform,g))
        return rasterize(geoms,out_shape=origshape,transform=origtr,fill=0,default_value=1,dtype='uint8')[:r*3,:c*3].astype(bool)
    flood=mask('S2_20230401_FloodExtent_Lambayeque_Piura');analysis=mask('S2_20230401_AnalysisExtent_Lambayeque_Piura');cloud=mask('S2_20230401_CloudObstruction_Lambayeque_Piura');water=mask('S2_20230421_WaterExtent_Lambayeque_Piura');valid=analysis&~cloud&~(water&~flood)
    rep['observation']={'source':u,'hash':hashlib.sha256(b).hexdigest(),'acquisition_utc':end.isoformat(),'valid':int(valid.sum()),'positive':int((valid&flood).sum()),'excluded_cloud':int(cloud.sum()),'license':'CC BY-SA, preliminary satellite-derived, not field measurements'}
    assert (valid&flood).any() and (valid&~flood).any()
    def scores(p):
        a=p[valid]>=.05;t=flood[valid];tp=int((a&t).sum());fp=int((a&~t).sum());fn=int((~a&t).sum());tn=int((~a&~t).sum());d=lambda a,b:a/b if b else None
        return dict(tp=tp,fp=fp,fn=fn,tn=tn,precision=d(tp,tp+fp),recall=d(tp,tp+fn),f1=d(2*tp,2*tp+fp+fn),iou=d(tp,tp+fp+fn),accuracy=d(tp+tn,tp+fp+fn+tn))
    rep['dry_baseline']=scores(np.zeros_like(flood,float))
    for rec,h in results:
        rec['metrics']=scores(np.repeat(np.repeat(h,3,0),3,1));rec['diagnostic_gate_passed']=bool(rec['convergence_rmse_m']<=.02 and all((rec['metrics'][k] or 0)>=.6 for k in ('precision','recall','f1')));rep['models'].append(rec);print('EMPIRICAL_RESULT',json.dumps(rec),flush=True)
except Exception as e:
    rep['evaluation_error']=type(e).__name__+': '+str(e)
    for rec,h in results:rep['models'].append(rec)
rep['operational_empirical_passed']=False
rep['calibration_status']='development only; no contemporary measured stage or bathymetry; historical curve is proxy'
(out/'discharge-limited-audit.json').write_text(json.dumps(rep,indent=2));(out/'index.html').write_text('<h1>Conditional retrospective validation</h1>');print('AUDIT_END',json.dumps(rep),flush=True)
