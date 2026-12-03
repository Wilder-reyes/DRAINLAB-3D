"""Coordinate-driven, bounded experimental pluvial simulation; no live forecast."""
from functools import lru_cache
from threading import Lock
import math
import numpy as np
import rasterio
from affine import Affine
from rasterio.warp import transform, reproject, Resampling
from rasterio.windows import Window
from rasterio.transform import from_origin
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, ConfigDict, model_validator
from data_pipeline import DEM, read_dem
from boundary_swe import advance
from antecedent import bucket
from final_api import stages

router=APIRouter(prefix='/api/v5',tags=['Coordinate-driven research'])
lock=Lock(); N=24; DX=30; AREA=DX*DX
class Request(BaseModel):
    model_config=ConfigDict(extra='forbid',allow_inf_nan=False)
    lon:float=Field(ge=-82,le=-68); lat:float=Field(ge=-19,le=0)
    intensity_mmh:float=Field(ge=0,le=160)
    hours:int=Field(ge=1,le=24)
    @model_validator(mode='after')
    def limits(self):
        if self.hours not in (1,3,6,24) or self.intensity_mmh*self.hours>500:raise ValueError('Horizonte 1, 3, 6 o 24 h y máximo 500 mm acumulados')
        return self

@lru_cache(maxsize=16)
def terrain(lon,lat):
    if DEM.exists():
        with rasterio.open(DEM) as ds:
            x,y=transform('EPSG:4326',ds.crs,[lon],[lat]); r,c=ds.index(x[0],y[0]); r-=N//2;c-=N//2
            if 0<=r<=ds.height-N and 0<=c<=ds.width-N:
                z,tr,meta=read_dem(); z=z[r:r+N,c:c+N].astype(float)
                if np.isfinite(z).all():return z,tr*Affine.translation(c,r),ds.crs.to_string(),meta['source'], 'archived_dem'
    zone=max(1,min(60,int((lon+180)//6)+1)); crs=f'EPSG:{32700+zone if lat<0 else 32600+zone}'
    xx,yy=transform('EPSG:4326',crs,[lon],[lat]); tr=from_origin(xx[0]-N*DX/2,yy[0]+N*DX/2,DX,DX)
    x,y=transform(crs,'EPSG:4326',[tr.c,tr.c+N*DX,tr.c,tr.c+N*DX],[tr.f,tr.f,tr.f-N*DX,tr.f-N*DX])
    z=np.full((N,N),np.nan,dtype=np.float32); sources=[]
    try:
        with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR',GDAL_HTTP_TIMEOUT='12',GDAL_HTTP_CONNECTTIMEOUT='5',GDAL_HTTP_MAX_RETRY='0',CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif'):
            for a in range(math.floor(min(y)),math.floor(max(y))+1):
                for b in range(math.floor(min(x)),math.floor(max(x))+1):
                    tile=f'Copernicus_DSM_COG_10_{"N" if a>=0 else "S"}{abs(a):02d}_00_{"E" if b>=0 else "W"}{abs(b):03d}_00_DEM'
                    url=f'https://copernicus-dem-30m.s3.amazonaws.com/{tile}/{tile}.tif'
                    tmp=np.full_like(z,np.nan)
                    with rasterio.open('/vsicurl/'+url) as src:
                        reproject(rasterio.band(src,1),tmp,src_transform=src.transform,src_crs=src.crs,src_nodata=src.nodata,dst_transform=tr,dst_crs=crs,dst_nodata=np.nan,resampling=Resampling.bilinear)
                    z=np.where(np.isfinite(tmp),tmp,z);sources.append(url)
    except (rasterio.errors.RasterioError,OSError) as exc:
        raise HTTPException(503,'No se pudo obtener el DEM público de esta ubicación. No se generaron profundidades artificiales.') from exc
    if not np.isfinite(z).all():raise HTTPException(422,'El DEM no cubre por completo el recorte seleccionado')
    return z.astype(float),tr,crs,', '.join(sources),'public_copernicus_dem'

def rings(tr,crs):
    coords=[tr*(c,r) for r in range(N+1) for c in range(N+1)]
    xx,yy=transform(crs,'EPSG:4326',[p[0] for p in coords],[p[1] for p in coords]); v=list(zip(xx,yy)); n=N+1
    return [[v[r*n+c],v[r*n+c+1],v[(r+1)*n+c+1],v[(r+1)*n+c],v[r*n+c]] for r in range(N) for c in range(N)]

@router.post('/scenario')
def scenario(s:Request):
    if not lock.acquire(blocking=False):raise HTTPException(429,'Motor ocupado; intente de nuevo')
    try:
        z,tr,crs,source,origin=terrain(round(s.lon,6),round(s.lat,6))
        if not np.isfinite(z).all():raise HTTPException(422,'Terreno incompleto')
        rain=np.full(s.hours*2,s.intensity_mmh/2); soil=bucket(rain[:,None],initial_fraction=.5); effective=.5*rain+.5*soil['effective'][:,0]
        state=None; frames=[np.zeros_like(z).ravel().tolist()]; ledger=[]; stage=stages(z,'east',None)
        for mm in effective:
            state,_,l=advance(z,[[float(mm)]],state=state,stage=stage,interval=1800,step=30);frames.append(state.h.ravel().tolist());ledger.append(l)
        incoming=sum(l['effective_rain_m3']+l['boundary_in_m3'] for l in ledger); outgoing=sum(l['boundary_out_m3']+l['infiltration_m3']+l['drain_m3'] for l in ledger); final=ledger[-1]['final_m3']; residual=abs(incoming-outgoing-final)/max(1,incoming)
        if residual>1e-6:raise RuntimeError('Balance acumulado fuera de tolerancia')
        return {'status':'experimental','source':source,'dem_origin':origin,'crs':crs,'shape':[N,N],'cell_m':DX,'rings':rings(tr,crs),'frames':frames,'times_h':[i*.5 for i in range(len(frames))],'effective_rain_mm':effective.tolist(),'mass_relative_error':residual,'warning':'Lluvia impuesta, DSM 30 m, borde este hipotético, sin red de drenaje ni validación local. No operativo.'}
    except (ValueError,RuntimeError) as exc:raise HTTPException(422,str(exc)) from exc
    finally:lock.release()
