"""User-selected geographic footprint, independently of hydraulic domain."""
import base64, time, math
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

def rasterize_roi(g,tr,shape_,dx):
    geom=validated_geometry(g)
    rows,cols=shape_
    window=Polygon([tr*(0,0),tr*(cols,0),tr*(cols,rows),tr*(0,rows)])
    p=projected(geom)
    if not window.buffer(dx*.05).covers(p):raise ValueError('El perímetro debe quedar dentro del dominio de cálculo; amplíe el sector')
    p=p.intersection(window)
    mask=rasterize([(mapping(p),1)],out_shape=(rows,cols),transform=tr,fill=0,dtype='uint8',all_touched=False).astype(bool)
    cells=int(mask.sum())
    if cells==0:raise ValueError('El perímetro no contiene centros de celdas; amplíe la zona')
    return mask,p

def attach_roi(r,g,tr,dx):
    mask,p=rasterize_roi(g,tr,r['shape'],dx)
    cells=int(mask.sum())
    r['roi']={'geometry':g,'source':'Perímetro seleccionado por el usuario','vector_area_km2':float(p.area/1e6),'raster_area_km2':float(cells*dx*dx/1e6),'cells':cells,'cell_m':dx,'mask_encoding':'uint8_row_major','mask_u8':base64.b64encode(mask.astype('uint8').tobytes()).decode(),'metrics':polygon_metrics(r['frames'],mask,dx),'alternatives':{a['id']:polygon_metrics(a['frames'],mask,dx) for a in (r.get('comparison') or {}).get('alternatives',[])},'warning':'Indicadores de las celdas cuyo centro cae dentro del perímetro. Flujo, conservación de masa, CNN-GRU y validación previa mantienen el dominio hidráulico completo. No es precisión predial.'}
    return r

_LOCK=Lock();_LAST=0.;_BOUNDARY_CACHE={}
def element_coords(e):
    return [[v['lon'],v['lat']] for v in e.get('geometry',[])]
def boundary_from_elements(elements,lon,lat,stamp=None):
    point=Point(lon,lat);found=[];streets=[]
    from shapely.geometry import LineString
    for e in elements:
        tags=e.get('tags',{})
        if e.get('type')=='way':
            xy=element_coords(e)
            if len(xy)<2:continue
            if tags.get('highway') and tags.get('bridge','no')=='no' and tags.get('tunnel','no')=='no' and tags.get('layer','0')=='0':
                if len(xy)<=4000:streets.append(LineString(xy))
            if not (tags.get('name') and (tags.get('place') in ('suburb','quarter','neighbourhood') or tags.get('landuse')=='residential')):continue
            if len(xy)<4 or xy[0]!=xy[-1] or len(xy)>4000:continue
            try:g=validated_geometry({'type':'Polygon','coordinates':[xy]})
            except ValueError:continue
        elif e.get('type')=='relation' and tags.get('name'):
            if tags.get('type') not in ('boundary','multipolygon'):continue
            if not(tags.get('place') in ('suburb','quarter','neighbourhood') or tags.get('landuse')=='residential'):continue
            outer=[];inner=[]
            for m in e.get('members',[]):
                xy=element_coords(m)
                if m.get('type')=='way' and len(xy)>=2:
                    if m.get('role')=='outer':outer.append(LineString(xy))
                    elif m.get('role')=='inner':inner.append(LineString(xy))
            if not outer:continue
            polys=list(polygonize(unary_union(outer)))
            if not polys:continue
            g=unary_union(polys)
            if inner:
                holes=list(polygonize(unary_union(inner)))
                if holes:g=g.difference(unary_union(holes))
            if g.geom_type not in ('Polygon','MultiPolygon') or not g.is_valid:continue
            try:g=validated_geometry({'type':g.geom_type,'coordinates':__import__('json').loads(__import__('json').dumps(mapping(g)['coordinates']))})
            except ValueError:continue
        else:continue
        if g.covers(point):found.append((g.area,g,e))
    if found:
        _,g,e=min(found,key=lambda a:a[0])
        return {'geometry':mapping(g),'name':str(e.get('tags',{}).get('name','Zona cartografiada'))[:100],'source':'© OpenStreetMap contributors / Overpass; límite referencial, no catastral','osm_id':e.get('id'),'as_of':stamp,'method':'mapped_polygon'}
    # A closed block is formed solely by mapped roads; never close edges with a bounding box.
    if streets:
        try:
            blocks=[g for g in polygonize(unary_union(streets)) if g.is_valid and g.contains(point)]
            if blocks:
                g=min(blocks,key=lambda a:a.area)
                if 100<=projected(g).area<=1000000:
                    coords=__import__('json').loads(__import__('json').dumps(mapping(g)['coordinates']))
                    validated_geometry({'type':'Polygon','coordinates':coords})
                    return {'geometry':mapping(g),'name':'Manzana delimitada por vías','source':'© OpenStreetMap contributors / Overpass; polígono derivado de vías cerradas, no límite catastral','as_of':stamp,'method':'closed_road_block'}
        except (ValueError,TypeError):pass
    return None
def mapped_boundary(lon,lat,bucket):
    global _LAST
    key=(lon,lat,bucket)
    if key in _BOUNDARY_CACHE:return _BOUNDARY_CACHE[key]
    if not _LOCK.acquire(False):return None
    try:
        if time.monotonic()-_LAST<3:return None
        _LAST=time.monotonic()
        bb=f'{lat-.006},{lon-.006},{lat+.006},{lon+.006}'
        q=f'[out:json][timeout:12][maxsize:8388608];is_in({lat},{lon})->.a;(way(pivot.a)["place"~"^(suburb|quarter|neighbourhood)$"]["name"];way(pivot.a)["landuse"="residential"]["name"];rel(pivot.a)["place"~"^(suburb|quarter|neighbourhood)$"]["name"];rel(pivot.a)["landuse"="residential"]["name"];way["highway"~"^(primary|secondary|tertiary|unclassified|residential|living_street)$"]({bb}););out geom 3000;'
        try:
            res=requests.get('https://overpass.private.coffee/api/interpreter',params={'data':q},headers={'User-Agent':'DRAINLAB3D/0.70 (https://drainlab-3d-preview.vercel.app)'},timeout=(3,15),allow_redirects=False)
            if not res.ok or len(res.content)>4000000:return None
            doc=res.json()
            if doc.get('remark') or len(doc.get('elements',[]))>=3000:return None
            boundary=boundary_from_elements(doc.get('elements',[]),lon,lat,doc.get('osm3s',{}).get('timestamp_osm_base'))
            # Do not cache unavailable/partial public responses as geographic absence.
            if boundary is not None:
                if len(_BOUNDARY_CACHE)>=24:_BOUNDARY_CACHE.pop(next(iter(_BOUNDARY_CACHE)))
                _BOUNDARY_CACHE[key]=boundary
            return boundary
        except (requests.RequestException,ValueError,KeyError,TypeError):return None
    finally:_LOCK.release()

def boundary_in_domain(lon,lat,corners):
    b=mapped_boundary(round(lon,5),round(lat,5),int(time.time()//3600))
    if not b:return {'status':'unavailable','reason':'No se encontró un perímetro cerrado cartografiado. Dibuje la zona o seleccione un distrito.'}
    g=shape(b['geometry']);domain=Polygon(corners)
    if not domain.covers(g):return {'status':'unavailable','clipped':True,'reason':'El límite geográfico completo supera el margen interno. Amplíe el margen o dibuje una zona menor.'}
    return dict(b,status='available',clipped=False,vector_area_km2=projected(g).area/1e6)
