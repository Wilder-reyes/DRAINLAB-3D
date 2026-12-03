"""Metropolitan Piura: full archived DSM, continuous diffusive wave and distinct historical layers."""
from functools import lru_cache
from threading import Lock
from io import BytesIO
import base64,json
import numpy as np
import rasterio
from rasterio.warp import transform,reproject,Resampling
from rasterio.transform import from_origin
from affine import Affine
from PIL import Image
from fastapi import APIRouter,HTTPException,Response
from pydantic import BaseModel,Field,ConfigDict,model_validator
from data_pipeline import read_dem,DATA
from surface import simulate as route
router=APIRouter(prefix='/api/v6',tags=['Piura metropolitan laboratory'])
lock=Lock();DX=90.;AREA=DX**2
@lru_cache(maxsize=1)
def domain():
    z,tr,meta=read_dem()
    if not np.isfinite(z).all():raise RuntimeError('DSM incompleto')
    pad=(-z.shape[0])%3;pc=(-z.shape[1])%3
    a=np.pad(z,((0,pad),(0,pc)),mode='edge')
    a=a.reshape(a.shape[0]//3,3,a.shape[1]//3,3).mean((1,3)).astype(float)
    t=tr*Affine.scale(3,3)
    corners=[t*(0,0),t*(a.shape[1],0),t*(a.shape[1],a.shape[0]),t*(0,a.shape[0])]
    x,y=transform('EPSG:32717','EPSG:4326',[p[0] for p in corners],[p[1] for p in corners])
    return a,t,dict(shape=list(a.shape),cell_m=DX,corners=list(map(list,zip(x,y))),area_km2=a.size*AREA/1e6,original_area_km2=z.size*900/1e6,source=meta['source'],source_bbox=meta['bbox_wgs84'],padding_native_rows=pad,padding_native_cols=pc,encoding='uint16_le_mm',warning='Dominio metropolitano del DSM archivado, no departamento de Piura. Grilla 90 m, borde ampliado 60 m por replicación. No operativo.')
def encode(a):
    if not np.isfinite(a).all() or np.min(a)<0 or np.max(a)>65.535:raise RuntimeError('Profundidad fuera del formato de visualización')
    return base64.b64encode(np.rint(a*1000).astype('<u2').tobytes()).decode('ascii')
class Scenario(BaseModel):
    model_config=ConfigDict(extra='forbid',allow_inf_nan=False)
    intensity_mmh:float=Field(ge=0,le=160)
    hours:int=Field(ge=1,le=24)
    @model_validator(mode='after')
    def bounds(self):
        if self.hours not in (1,3,6,12,24) or self.hours*self.intensity_mmh>500:raise ValueError('Horizonte 1, 3, 6, 12, 24 h; máximo 500 mm')
        return self
def stats(h):
    return dict(wet_km2=float((h>=.05).sum()*AREA/1e6),critical_km2=float((h>=.3).sum()*AREA/1e6),maximum_m=float(h.max()),volume_m3=float(h.sum()*AREA))
@router.get('/metro')
def metadata():return domain()[2]
@router.post('/metro/scenario')
def simulate(s:Scenario):
    if not lock.acquire(blocking=False):raise HTTPException(429,'Motor metropolitano ocupado')
    try:return calculate(float(s.intensity_mmh),int(s.hours))
    except (ValueError,RuntimeError) as e:raise HTTPException(422,str(e)) from e
    finally:lock.release()

@lru_cache(maxsize=4)
def calculate(intensity,hours):
        z,tr,meta=domain();step_s=900 if hours<=6 else 1800;count=hours*3600//step_s
        rain=np.full(count,intensity*step_s/3600)
        h=np.zeros_like(z);frames=[encode(h)];metrics=[stats(h)];incoming=outgoing=0.
        for mm in rain:
            r=route(z,[[float(mm)]],initial_m=h,runoff=.65,roughness=.04,dx=DX,interval_s=step_s,step_s=60,open_edge=True)
            h=r['end_depth_m'];frames.append(encode(h));metrics.append(stats(h));incoming+=r['runoff_input_m3'];outgoing+=r['boundary_loss_m3']
        final=float(h.sum()*AREA);err=abs(incoming-outgoing-final)/max(1,incoming)
        if err>1e-6:raise RuntimeError('Balance fuera de tolerancia')
        from urban_api import mesh_payload
        return dict(meta,terrain_mesh=mesh_payload(z,tr,'EPSG:32717'),kind='scenario',frames=frames,times_h=[i*step_s/3600 for i in range(len(frames))],metrics=metrics,mass_relative_error=err,runoff_fraction=.65,metric_semantics='sampled instantaneous depths; not maximum extent over the complete event',model_validation='experimental_not_empirically_calibrated',solver='diffusive_wave_screening',warning=meta['warning']+' Onda difusiva aproximada, lluvia uniforme impuesta, descarga exterior hipotética, sin red de drenaje ni crecida fluvial medida. SWE local disponible.')
@router.get('/metro/history/{event}')
def historical(event:str):
    ids={'2017':'2017_14d','2023':'2023_14d','2026':'2026_4d'}
    if event not in ids:raise HTTPException(404,'Evento no disponible')
    z,tr,meta=domain();p=DATA/'final';key=ids[event]
    dem,dt,_=read_dem()
    with rasterio.open(p/(key+'.tif')) as ds:
        if ds.shape!=dem.shape or ds.crs.to_string()!='EPSG:32717' or not ds.transform.almost_equals(dt):raise HTTPException(422,'Georreferencia histórica incompatible')
        a=ds.read(1).astype(float)
    if not np.isfinite(a).all():raise HTTPException(422,'Raster histórico incompleto')
    pad=meta['padding_native_rows'];pc=meta['padding_native_cols'];a=np.pad(a,((0,pad),(0,pc)),mode='edge');a=a.reshape(a.shape[0]//3,3,a.shape[1]//3,3).mean((1,3))
    with np.load(p/'observations.npz',allow_pickle=False) as n:
        y=n['observed_'+event].astype(bool);valid=n['valid_'+event].astype(bool)
        if y.shape!=dem.shape or valid.shape!=dem.shape:raise HTTPException(422,'Máscara observada incompatible')
        pos=np.pad(y&valid,((0,pad),(0,pc)),constant_values=False);pos=pos.reshape(a.shape[0],3,a.shape[1],3).any((1,3))
    report=json.loads((p/'replay_report.json').read_text())['runs'][key]
    from urban_api import mesh_payload
    return dict(meta,terrain_mesh=mesh_payload(z,tr,'EPSG:32717'),kind='historical',frames=[encode(a)],times_h=[report['days']*24],metrics=[stats(a)],observed=base64.b64encode(pos.astype('uint8').tobytes()).decode('ascii'),event=event,cutoff_utc=report['cutoff_utc'],warning='Reconstrucción archivada, campo final; no animación histórica ni profundidad observada. Máscara satelital independiente: presencia detectada, no ausencia en el resto. Grilla agregada 90 m.')
@lru_cache(maxsize=1)
def terrain_source():return read_dem()
@lru_cache(maxsize=128)
def terrain_tile(z,x,y):
    a,tr,_=terrain_source();world=20037508.342789244;size=2*world/(2**z);left=-world+x*size;top=world-y*size
    from rasterio.warp import transform_bounds
    from rasterio.transform import array_bounds
    west,south,east,north=transform_bounds('EPSG:32717','EPSG:3857',*array_bounds(*a.shape,tr))
    if left>=east or left+size<=west or top<=south or top-size>=north:raise HTTPException(404,'Fuera de la cobertura DSM archivada')
    dest=np.full((256,256),np.nan,np.float32)
    reproject(a,dest,src_transform=tr,src_crs='EPSG:32717',dst_transform=from_origin(left,top,size/256,size/256),dst_crs='EPSG:3857',dst_nodata=np.nan,resampling=Resampling.bilinear)
    rgb=np.rint((np.where(np.isfinite(dest),dest,0)+10000)*10).astype(np.uint32)
    out=np.stack([(rgb>>16)&255,(rgb>>8)&255,rgb&255],axis=-1).astype('uint8');buf=BytesIO();Image.fromarray(out,'RGB').save(buf,format='PNG');return buf.getvalue()
@router.get('/terrain/{z}/{x}/{y}.png')
def tile(z:int,x:int,y:int):
    if not 8<=z<=14 or not 0<=x<2**z or not 0<=y<2**z:raise HTTPException(404,'Tile fuera de rango')
    return Response(terrain_tile(z,x,y),media_type='image/png',headers={'Cache-Control':'public, max-age=86400'})
