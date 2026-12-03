"""User-selected geographic footprint, independently of hydraulic domain."""
import base64, time, math
from functools import lru_cache
from threading import Lock
import numpy as np
import requests
from fastapi import HTTPException
from shapely.geometry import Polygon, Point, mapping, shape
from shapely.ops import transform as geom_transform, polygonize, unary_union
from rasterio.features import rasterize
from rasterio.warp import transform
from rasterio.transform import Affine

CRS='EPSG:32717'
def validated_geometry(g):
    if not isinstance(g,dict) or g.get('type') not in ('Polygon','MultiPolygon'):raise ValueError('Se requiere un polígono o multipolígono')
    polys=[g.get('coordinates')] if g['type']=='Polygon' else g.get('coordinates')
    if not isinstance(polys,list) or not polys:raise ValueError('Polígono vacío')
    n=0
    for poly in polys:
        if not isinstance(poly,list) or not poly:raise ValueError('Anillo vacío')
        for ring in poly:
            if not isinstance(ring,list) or len(ring)<4 or ring[0]!=ring[-1]:raise ValueError('Anillo no cerrado')
            n+=len(ring)
            if n>4000:raise ValueError('Máximo 4000 vértices')
            for p in ring:
                if not isinstance(p,(list,tuple)) or len(p)!=2 or any(isinstance(x,bool) or not isinstance(x,(int,float)) or not math.isfinite(x) for x in p) or not(-81.4<=p[0]<=-79.15 and -6.45<=p[1]<=-4):raise ValueError('Coordenadas fuera del dominio')
    v=shape(g)
    if v.is_empty or not v.is_valid or v.area<=0:raise ValueError('Perímetro inválido; evite cruzar los lados')
    return v

def projected(g):
    def f(x,y,z=None):
        a,b=transform('EPSG:4326',CRS,list(x),list(y)) if hasattr(x,'__iter__') else transform('EPSG:4326',CRS,[x],[y])
        return (a,b) if hasattr(x,'__iter__') else (a[0],b[0])
    return geom_transform(f,g)

def polygon_metrics(frames,mask,dx):
    out=[]
    for frame in frames:
        h=np.frombuffer(base64.b64decode(frame,validate=True),dtype='<u2').reshape(mask.shape)[mask]
        out.append({'wet_km2':float((h>=50).sum()*dx*dx/1e6),'critical_km2':float((h>=300).sum()*dx*dx/1e6),'maximum_m':float(h.max(initial=0))/1000,'volume_m3':float(h.astype(np.float64).sum()*dx*dx/1000)})
    return out

def attach_roi(r,g,tr,dx):
    geom=validated_geometry(g)
    rows,cols=r['shape']
    window=Polygon([tr*(0,0),tr*(cols,0),tr*(cols,rows),tr*(0,rows)])
    p=projected(geom)
    if not window.buffer(dx*.05).covers(p):raise ValueError('El perímetro debe quedar dentro del dominio de cálculo; amplíe el sector')
    p=p.intersection(window)
    mask=rasterize([(mapping(p),1)],out_shape=(rows,cols),transform=tr,fill=0,dtype='uint8',all_touched=False).astype(bool)
    cells=int(mask.sum())
    if cells==0:raise ValueError('El perímetro no contiene centros de celdas; amplíe la zona')
    r['roi']={'geometry':g,'source':'Perímetro seleccionado por el usuario','vector_area_km2':float(p.area/1e6),'raster_area_km2':float(cells*dx*dx/1e6),'cells':cells,'cell_m':dx,'metrics':polygon_metrics(r['frames'],mask,dx),'alternatives':{a['id']:polygon_metrics(a['frames'],mask,dx) for a in (r.get('comparison') or {}).get('alternatives',[])},'warning':'Indicadores de las celdas cuyo centro cae dentro del perímetro. Flujo, conservación de masa, CNN-GRU y validación previa mantienen el dominio hidráulico completo. No es precisión predial.'}
    return r

_LOCK=Lock();_LAST=0.
@lru_cache(maxsize=24)
def mapped_boundary(lon,lat,bucket):
    global _LAST
    if not _LOCK.acquire(False):return None
    try:
        if time.monotonic()-_LAST<3:return None
        _LAST=time.monotonic()
        q=f'[out:json][timeout:8][maxsize:4194304];is_in({lat},{lon})->.a;(way(pivot.a)["place"~"^(suburb|quarter|neighbourhood)$"]["name"];way(pivot.a)["landuse"="residential"]["name"];);out geom 30;'
        try:
            res=requests.get('https://overpass.private.coffee/api/interpreter',params={'data':q},headers={'User-Agent':'DRAINLAB3D/0.67.1 (https://drainlab-3d-preview.vercel.app)'},timeout=(3,10),allow_redirects=False)
            if not res.ok or len(res.content)>2000000:return None
            doc=res.json()
            if doc.get('remark'):return None
            point=Point(lon,lat);found=[]
            for e in doc.get('elements',[]):
                if e.get('type')!='way':continue
                xy=[[v['lon'],v['lat']] for v in e.get('geometry',[])]
                if len(xy)<4 or xy[0]!=xy[-1] or len(xy)>4000:continue
                try:g=validated_geometry({'type':'Polygon','coordinates':[xy]})
                except ValueError:continue
                if g.covers(point):found.append((g.area,g,e))
            if not found:return None
            _,g,e=min(found,key=lambda a:a[0])
            return {'geometry':mapping(g),'name':str(e.get('tags',{}).get('name','Zona cartografiada'))[:100],'source':'© OpenStreetMap contributors / Overpass; límite referencial, no catastral','osm_id':e.get('id'),'as_of':doc.get('osm3s',{}).get('timestamp_osm_base')}
        except (requests.RequestException,ValueError,KeyError,TypeError):return None
    finally:_LOCK.release()

def boundary_in_domain(lon,lat,corners):
    b=mapped_boundary(round(lon,5),round(lat,5),int(time.time()//3600))
    if not b:return {'status':'unavailable','reason':'No se encontró un perímetro local cartografiado verificable. Dibuje el área o use un límite administrativo.'}
    g=shape(b['geometry']);domain=Polygon(corners);clip=g.intersection(domain)
    if clip.is_empty or clip.geom_type not in ('Polygon','MultiPolygon'):return {'status':'unavailable','reason':'Límite fuera del dominio de cálculo'}
    return dict(b,status='available',geometry=mapping(clip),clipped=not domain.covers(g),vector_area_km2=projected(clip).area/1e6)
