"""Peruvian administrative polygons, adaptive terrain grid and area-screening simulations."""
import math,re,json,time
from functools import lru_cache
from threading import Lock
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from typing import Literal
import numpy as np
import requests
from PIL import Image
from rasterio.warp import transform,reproject,Resampling,transform_bounds
from rasterio.transform import from_origin
from rasterio.features import geometry_mask
from fastapi import APIRouter,HTTPException,Query
from pydantic import BaseModel,Field,ConfigDict,model_validator
from forecast_api import weather,next_hour,physical,point_grid,encode,stats,iso,local_start
from datetime import date,timedelta
from surface import simulate as route
router=APIRouter(prefix='/api/v8',tags=['Peru territory'])
BASE='https://geosinpad.indeci.gob.pe/indeci/rest/services/LimitesAdministrativos/limitesAdministrativos/MapServer'
TILES='https://s3.amazonaws.com/elevation-tiles-prod/terrarium'
LAYERS={2:('UBI_DEP','NOMBDEP'),4:('UBI_PROV','NOMBPROV'),6:('UBI_DIST','NOMBDIST')}
gate=Lock()
def get(url,params=None,maxbytes=16000000,timeout=16):
    try:
        with requests.get(url,params=params,timeout=(4,timeout),stream=True,headers={'User-Agent':'DRAINLAB-Research/0.56 https://drainlab-3d-preview.vercel.app'},allow_redirects=False) as r:
            r.raise_for_status();out=[];n=0
            for chunk in r.iter_content(65536):
                n+=len(chunk)
                if n>maxbytes:raise ValueError('Respuesta demasiado grande')
                out.append(chunk)
            return b''.join(out)
    except (requests.RequestException,ValueError) as e:raise HTTPException(503,'Fuente territorial temporalmente no disponible') from e
def check(code,empty=False):
    if empty and code=='':return
    if len(code) not in LAYERS or not re.fullmatch('[0-9]+',code):raise HTTPException(422,'UBIGEO inválido')
def layer(n):return {2:2,4:1,6:0}[n]
@lru_cache(maxsize=40)
def boundaries(n,parent='',detail=False):
    if n not in LAYERS:raise HTTPException(422,'Nivel inválido')
    check(parent,True)
    if (n==2 and parent) or (n==4 and len(parent)!=2) or (n==6 and len(parent) not in (2,4)):raise HTTPException(422,'Jerarquía inválida')
    k,name=LAYERS[n]
    where='1=1' if not parent else f"{LAYERS[len(parent)][0]}='{parent}'"
    # Province and district service fields contain parent UBIGEO; use prefix on own code for consistency.
    if parent:where=f"{k} LIKE '{parent}%'"
    params={'f':'geojson','where':where,'outFields':k+',NOMBDEP'+(',NOMBPROV' if n>=4 else '')+(',NOMBDIST' if n==6 else ''),'outSR':4326,'returnGeometry':'true','maxAllowableOffset':0.0003 if detail else (0.012 if n==2 else 0.003 if n==4 else 0.0007),'geometryPrecision':5,'resultRecordCount':2000}
    try:j=json.loads(get(BASE+'/'+str(layer(n))+'/query',params))
    except (ValueError,TypeError) as e:raise HTTPException(503,'Servicio de límites devolvió datos inválidos') from e
    fs=j.get('features',[])
    if not fs or j.get('exceededTransferLimit') or j.get('properties',{}).get('exceededTransferLimit'):raise HTTPException(503,'Límites no disponibles o respuesta incompleta')
    out=[];seen=set()
    for f in fs:
        p=f.get('properties',{});code=str(p.get(k,'')).strip();g=f.get('geometry')
        if len(code)!=n or not code.isdigit() or (parent and not code.startswith(parent)) or not g or g.get('type') not in ('Polygon','MultiPolygon'):continue
        if code in seen:raise HTTPException(503,'UBIGEO duplicado en fuente')
        seen.add(code);out.append({'type':'Feature','geometry':g,'properties':{'code':code,'name':str(p.get(name,'')).strip(),'department':p.get('NOMBDEP'),'province':p.get('NOMBPROV'),'district':p.get('NOMBDIST')}})
    if not out or len(out)!=len(fs):raise HTTPException(503,'Geometrías administrativas incompletas')
    return {'type':'FeatureCollection','features':out,'source':'INDECI GeoSINPAD, límites referenciales','source_url':BASE,'level':n,'parent':parent}
@router.get('/admin')
def admin(level:int=Query(2),parent:str=Query('',max_length=4)):return boundaries(level,parent)
@lru_cache(maxsize=24)
def feature(code):
    check(code)
    n=len(code)
    # Get exact requested geometry directly, not client-supplied geometry.
    k,name=LAYERS[n];p={'f':'geojson','where':f"{k}='{code}'",'outFields':k+',NOMBDEP'+(',NOMBPROV' if n>=4 else '')+(',NOMBDIST' if n==6 else ''),'outSR':4326,'returnGeometry':'true','geometryPrecision':6}
    try:j=json.loads(get(BASE+'/'+str(layer(n))+'/query',p));fs=j['features']
    except (ValueError,KeyError,TypeError) as e:raise HTTPException(503,'Geometría seleccionada no disponible') from e
    if len(fs)!=1 or str(fs[0]['properties'][k]).strip()!=code:raise HTTPException(404,'UBIGEO no encontrado')
    g=fs[0]['geometry']
    if g['type'] not in ('Polygon','MultiPolygon'):raise HTTPException(422,'Geometría no poligonal')
    return g,str(fs[0]['properties'][name])
def coords(g):
    polys=[g['coordinates']] if g['type']=='Polygon' else g['coordinates']
    return np.array([p[:2] for poly in polys for ring in poly for p in ring],float)
WORLD=20037508.342789244
def tile_window(bounds,z):
    w,s,e,n=bounds;size=2*WORLD/(2**z)
    return (math.floor((w+WORLD)/size),math.floor((WORLD-n)/size),math.floor((e+WORLD)/size),math.floor((WORLD-s)/size),size)
@lru_cache(maxsize=48)
def tile(z,x,y):
    b=get(f'{TILES}/{z}/{x}/{y}.png',maxbytes=400000,timeout=8)
    with Image.open(BytesIO(b)) as im:
        if im.size!=(256,256):raise ValueError('Tesela DEM inválida')
        a=np.asarray(im.convert('RGB'),dtype=np.float32)
    return a[:,:,0]*256+a[:,:,1]+a[:,:,2]/256-32768
def adaptive(g):
    xy=coords(g);west,south=xy.min(0);east,north=xy.max(0)
    if not(-82<=west<east<=-68 and -19<=south<north<=0):raise ValueError('Geometría fuera de Perú')
    lon,lat=xy.mean(0);crs=f'EPSG:{32700+int((lon+180)//6)+1}'
    xs,ys=transform('EPSG:4326',crs,xy[:,0].tolist(),xy[:,1].tolist());w,s,e,n=min(xs),min(ys),max(xs),max(ys)
    dx=90.
    while math.ceil((e-w)/dx+6)*math.ceil((n-s)/dx+6)>32000:dx*=1.5
    dx=math.ceil(dx/30)*30;cols=math.ceil((e-w)/dx)+6;rows=math.ceil((n-s)/dx)+6
    tr=from_origin(w-3*dx,n+3*dx,dx,dx)
    return rows,cols,tr,crs,dx
@lru_cache(maxsize=4)
def area_terrain(code):
    g,name=feature(code);rows,cols,tr,crs,dx=adaptive(g)
    bounds=transform_bounds(crs,'EPSG:3857',tr.c,tr.f-rows*dx,tr.c+cols*dx,tr.f,densify_pts=21)
    z=min(12,max(4,int(math.ceil(math.log2(2*WORLD/(256*dx))))))
    x0,y0,x1,y1,size=tile_window(bounds,z)
    while (x1-x0+1)*(y1-y0+1)>36 and z>4:
        z-=1;x0,y0,x1,y1,size=tile_window(bounds,z)
    points=[(x,y) for y in range(y0,y1+1) for x in range(x0,x1+1)]
    src=np.empty(((y1-y0+1)*256,(x1-x0+1)*256),np.float32)
    with ThreadPoolExecutor(max_workers=4) as pool:
        for (x,y),a in zip(points,pool.map(lambda p:tile(z,*p),points)):
            src[(y-y0)*256:(y-y0+1)*256,(x-x0)*256:(x-x0+1)*256]=a
    dest=np.full((rows,cols),np.nan,np.float32)
    reproject(src,dest,src_transform=from_origin(-WORLD+x0*size,WORLD-y0*size,size/256,size/256),src_crs='EPSG:3857',dst_transform=tr,dst_crs=crs,dst_nodata=np.nan,resampling=Resampling.bilinear)
    if not np.isfinite(dest).all():raise HTTPException(503,'DEM incompleto; no se inventaron alturas')
    from rasterio.warp import transform_geom
    mask=geometry_mask([transform_geom('EPSG:4326',crs,g)],out_shape=dest.shape,transform=tr,invert=True)
    if not mask.any():raise HTTPException(422,'Área inferior a resolución de malla')
    corners=[tr*(0,0),tr*(cols,0),tr*(cols,rows),tr*(0,rows)]
    x,y=transform(crs,'EPSG:4326',[p[0] for p in corners],[p[1] for p in corners])
    # At most four meteorological representative points inside the selected polygon.
    rr,cc=np.where(mask);indices=np.linspace(0,len(rr)-1,min(4,len(rr)),dtype=int)
    pp=[tr*(float(cc[i])+.5,float(rr[i])+.5) for i in indices];px,py=transform(crs,'EPSG:4326',[p[0] for p in pp],[p[1] for p in pp])
    pts=tuple(dict.fromkeys((round(a,4),round(b,4)) for a,b in zip(px,py)))
    meta={'shape':[rows,cols],'cell_m':dx,'area_km2':float(mask.sum()*dx*dx/1e6),'corners':list(map(list,zip(x,y))),'source':'Mapzen/AWS terrain tiles, Terrarium, native tile z'+str(z),'name':name,'ubigeo':code,'dem_tile_zoom':z,'dem_tile_count':len(points),'min_elevation_m':float(dest[mask].min()),'max_elevation_m':float(dest[mask].max())}
    return dest.astype(float),tr,crs,mask,pts,meta
@router.get('/area/inspect')
def inspect(ubigeo:str=Query(...,pattern=r'^\d{2}(\d{2}){0,2}
    model_config=ConfigDict(extra='forbid',allow_inf_nan=False)
    ubigeo:str=Field(pattern=r'^\d{2}(\d{2}){0,2}$')
    mode:Literal['manual','forecast','reanalysis']='forecast'
    day:date|None=None
    hours:Literal[6,12,24]=6
    intensity_mmh:float=Field(default=20,ge=0,le=160)
    @model_validator(mode='after')
    def limit(self):
        if self.mode=='reanalysis' and (self.day is None or self.day>=date.today()-timedelta(days=5) or self.day<date(1940,1,2)):raise ValueError('Seleccione fecha histórica con al menos seis días de latencia')
        if self.mode!='reanalysis' and self.day is not None:raise ValueError('Fecha solo para reanálisis')
        if self.mode=='manual' and self.intensity_mmh*self.hours>500:raise ValueError('Máximo 500 mm de lluvia impuesta')
        return self
@router.post('/area/scenario')
def area(s:AreaRequest):
    if not gate.acquire(blocking=False):raise HTTPException(429,'Motor territorial ocupado')
    try:
        z,tr,crs,mask,pts,m=area_terrain(s.ubigeo);dx=m['cell_m'];start=local_start(s.day) if s.mode=='reanalysis' else next_hour()
        if s.mode!='manual':
            raw,soil,w=weather(pts,start,s.hours,s.mode);prior=int(w.get('antecedent_hours',24))
        else:
            raw=np.full((s.hours,len(pts)),s.intensity_mmh);soil=[None]*len(pts);prior=0;w={'kind':'manual','provider':'Lluvia impuesta','locations':[{'requested_lon':a,'requested_lat':b,'forecast_or_history_rain_mm':s.hours*s.intensity_mmh} for a,b in pts]}
        grid=point_grid(z,tr,crs,pts)
        # Solve buffered rectangle to avoid imposing impermeable administrative walls.
        frames,_,mass,effective,f=physical(z,dx,raw,soil,grid,s.hours,prior=prior)
        import base64
        clipped=[];metrics=[]
        for frame in frames:
            h=np.frombuffer(base64.b64decode(frame),dtype='<u2').reshape(z.shape).astype(float)/1000
            h[~mask]=0;clipped.append(encode(h));metrics.append(stats(h,dx))
        return dict(m,kind='forecast' if s.mode=='forecast' else 'historical_reconstruction' if s.mode=='reanalysis' else 'scenario',scope='admin',frames=clipped,times_h=list(range(s.hours+1)),metrics=metrics,mass_relative_error=mass,weather=w,start_utc=iso(start) if s.mode!='manual' else None,end_utc=iso(start+timedelta(hours=s.hours)) if s.mode!='manual' else None,ai={'status':'not_applicable','reason':'CNN-GRU 30 m no validada en mallas administrativas adaptativas'},warning='Cribado pluvial experimental. Malla adaptativa, no resolución predial. El cálculo usa un rectángulo con margen y muestra solo celdas de la circunscripción; balance corresponde al rectángulo. Sin río acoplado ni drenaje medido. '+('Antecedentes disponibles: '+str(prior)+' h.' if s.mode!='manual' else 'Inicio seco, lluvia impuesta.'),encoding='uint16_le_mm')
    except (ValueError,RuntimeError) as e:raise HTTPException(422,str(e)) from e
    finally:gate.release()
)):
    if not gate.acquire(blocking=False):raise HTTPException(429,'Motor territorial ocupado')
    try:
        z,tr,crs,mask,pts,meta=area_terrain(ubigeo)
        return dict(meta,meteorological_points=pts,masked_cells=int(mask.sum()),domain_cells=int(z.size),crs=crs,geographic_source=BASE)
    except (ValueError,RuntimeError) as e:raise HTTPException(422,str(e)) from e
    finally:gate.release()
class AreaRequest(BaseModel):
    model_config=ConfigDict(extra='forbid',allow_inf_nan=False)
    ubigeo:str=Field(pattern=r'^\d{2}(\d{2}){0,2}$')
    mode:Literal['manual','forecast','reanalysis']='forecast'
    day:date|None=None
    hours:Literal[6,12,24]=6
    intensity_mmh:float=Field(default=20,ge=0,le=160)
    @model_validator(mode='after')
    def limit(self):
        if self.mode=='reanalysis' and (self.day is None or self.day>=date.today()-timedelta(days=5) or self.day<date(1940,1,2)):raise ValueError('Seleccione fecha histórica con al menos seis días de latencia')
        if self.mode!='reanalysis' and self.day is not None:raise ValueError('Fecha solo para reanálisis')
        if self.mode=='manual' and self.intensity_mmh*self.hours>500:raise ValueError('Máximo 500 mm de lluvia impuesta')
        return self
@router.post('/area/scenario')
def area(s:AreaRequest):
    if not gate.acquire(blocking=False):raise HTTPException(429,'Motor territorial ocupado')
    try:
        z,tr,crs,mask,pts,m=area_terrain(s.ubigeo);dx=m['cell_m'];start=local_start(s.day) if s.mode=='reanalysis' else next_hour()
        if s.mode!='manual':
            raw,soil,w=weather(pts,start,s.hours,s.mode);prior=int(w.get('antecedent_hours',24))
        else:
            raw=np.full((s.hours,len(pts)),s.intensity_mmh);soil=[None]*len(pts);prior=0;w={'kind':'manual','provider':'Lluvia impuesta','locations':[{'requested_lon':a,'requested_lat':b,'forecast_or_history_rain_mm':s.hours*s.intensity_mmh} for a,b in pts]}
        grid=point_grid(z,tr,crs,pts)
        # Solve buffered rectangle to avoid imposing impermeable administrative walls.
        frames,_,mass,effective,f=physical(z,dx,raw,soil,grid,s.hours,prior=prior)
        import base64
        clipped=[];metrics=[]
        for frame in frames:
            h=np.frombuffer(base64.b64decode(frame),dtype='<u2').reshape(z.shape).astype(float)/1000
            h[~mask]=0;clipped.append(encode(h));metrics.append(stats(h,dx))
        return dict(m,kind='forecast' if s.mode=='forecast' else 'historical_reconstruction' if s.mode=='reanalysis' else 'scenario',scope='admin',frames=clipped,times_h=list(range(s.hours+1)),metrics=metrics,mass_relative_error=mass,weather=w,start_utc=iso(start) if s.mode!='manual' else None,end_utc=iso(start+timedelta(hours=s.hours)) if s.mode!='manual' else None,ai={'status':'not_applicable','reason':'CNN-GRU 30 m no validada en mallas administrativas adaptativas'},warning='Cribado pluvial experimental. Malla adaptativa, no resolución predial. El cálculo usa un rectángulo con margen y muestra solo celdas de la circunscripción; balance corresponde al rectángulo. Sin río acoplado ni drenaje medido. '+('Antecedentes disponibles: '+str(prior)+' h.' if s.mode!='manual' else 'Inicio seco, lluvia impuesta.'),encoding='uint16_le_mm')
    except (ValueError,RuntimeError) as e:raise HTTPException(422,str(e)) from e
    finally:gate.release()
