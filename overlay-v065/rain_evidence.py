"""Rainfall forcing visualization and low-volume explicit public-place search."""
import base64,time,math,unicodedata
from threading import Lock
from functools import lru_cache
import numpy as np,requests
from fastapi import APIRouter,HTTPException,Query
router=APIRouter(prefix='/api/v12',tags=['Geographic search'])
def rainfall(raw,grid,prior,mask=None):
    a=np.asarray(raw,dtype=float)[prior:];g=np.asarray(grid)
    if a.ndim!=2 or not 1<=len(a)<=24 or not 1<=a.shape[1]<=254 or g.ndim!=2 or not np.isfinite(a).all() or (a<0).any() or g.min()<0 or g.max()>=a.shape[1]:raise ValueError('Invalid rainfall forcing')
    i=g.astype(np.uint8)
    if mask is not None:i[~mask]=255
    return {'shape':list(i.shape),'indices_u8':base64.b64encode(i.tobytes()).decode(),'hourly_mm':a.tolist(),'encoding':'uint8_sample_index_255_outside','note':'Lluvia de entrada por intervalo horario; distribución por muestra meteorológica más cercana, no radar ni medición por calle.'}
SEARCH_LOCK=Lock();LAST=0.
def norm(x):return ''.join(c for c in unicodedata.normalize('NFD',x.casefold()) if not unicodedata.combining(c))
@lru_cache(maxsize=256)
def lookup(q):
    global LAST
    if not SEARCH_LOCK.acquire(blocking=False):raise HTTPException(429,'Buscador ocupado; reintente.')
    try:
        if time.monotonic()-LAST<1.1:raise HTTPException(429,'Espere antes de repetir la búsqueda.')
        LAST=time.monotonic()
        try:
            res=requests.get('https://nominatim.openstreetmap.org/search',params={'q':q+', Piura, Perú','format':'jsonv2','countrycodes':'pe','viewbox':'-81.4,-4,-79.15,-6.45','bounded':1,'limit':6,'accept-language':'es'},headers={'User-Agent':'DRAINLAB3D/0.65 (https://drainlab-3d-preview.vercel.app; https://github.com/Wilder-reyes/DRAINLAB-3D)'},timeout=(4,8),allow_redirects=False)
            res.raise_for_status();items=res.json()
        except (requests.RequestException,ValueError) as e:raise HTTPException(503,'Búsqueda externa no disponible; use distrito o mapa.') from e
        out=[]
        for x in items:
            lon=float(x['lon']);lat=float(x['lat'])
            if not(math.isfinite(lon) and math.isfinite(lat) and -81.4<=lon<=-79.15 and -6.45<=lat<=-4):continue
            out.append({'name':str(x.get('display_name',''))[:350],'lon':lon,'lat':lat,'source':'OpenStreetMap / Nominatim'})
        return out
    finally:SEARCH_LOCK.release()
@router.get('/places')
def places(q:str=Query(min_length=3,max_length=90)):
    q=' '.join(q.split())
    if len(q)<3 or not any(c.isalpha() for c in q):raise HTTPException(422,'Escriba un nombre geográfico público.')
    from territory_api import boundaries
    results=[]
    try:
        for level in (4,6):
            for f in boundaries(level,'20',True)['features']:
                p=f['properties'];name=str(p['name'])
                if norm(q) in norm(name):results.append({'name':name,'ubigeo':p['code'],'source':'INDECI GeoSINPAD'})
    except HTTPException:pass
    if results:return {'results':results[:12],'source':'INDECI GeoSINPAD'}
    return {'results':lookup(q),'source':'OpenStreetMap / Nominatim'}
