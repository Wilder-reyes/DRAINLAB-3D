"""SEISMOLAB: bounded USGS ComCat/ShakeMap read-only adapter.
No synthetic seismic data, no structural certification, no alert delivery.
"""
import base64, hashlib, math, re, time
from functools import lru_cache
from threading import Lock
from datetime import datetime,timezone,timedelta
from urllib.parse import urlparse
from xml.etree import ElementTree as ET
import numpy as np
import requests
from fastapi import APIRouter,HTTPException
from starlette.responses import JSONResponse
ROOT='https://earthquake.usgs.gov'
BBOX=(-81.5,-6.55,-79.,-3.9)
EVENT='us6000f0qr'
router=APIRouter()
GATE=Lock()
class SourceError(ValueError):pass
def get(url,params=None,limit=30_000_000):
    if urlparse(url).scheme!='https' or urlparse(url).netloc!='earthquake.usgs.gov':raise SourceError('Invalid source')
    try:
        with requests.get(url,params=params,timeout=(5,22),stream=True,allow_redirects=False,headers={'User-Agent':'SEISMOLAB-Research/1.12'}) as r:
            r.raise_for_status()
            if r.status_code!=200:raise SourceError('Unexpected source response')
            chunks=[];n=0
            for c in r.iter_content(65536):
                n+=len(c)
                if n>limit:raise SourceError('Source response too large')
                chunks.append(c)
        return b''.join(chunks)
    except requests.RequestException as e:raise SourceError('USGS temporarily unavailable') from e
def jsondata(*a,**kw):
    import json
    return json.loads(get(*a,**kw))
def event(f):
    p=f['properties'];g=f['geometry']['coordinates'];e={'id':f['id'],'mag':p['mag'],'lon':g[0],'lat':g[1],'depth_km':g[2],'time_ms':p['time'],'updated_ms':p['updated'],'place':p.get('place') or 'Evento USGS','status':p.get('status','unknown')}
    if not re.fullmatch(r'[a-zA-Z0-9_-]{3,40}',e['id']) or not all(isinstance(e[k],(float,int)) and math.isfinite(e[k]) for k in ['mag','lon','lat','depth_km','time_ms','updated_ms']):raise SourceError('Invalid event')
    if not -180<=e['lon']<=180 or not -90<=e['lat']<=90 or not -10<=e['depth_km']<=800 or not -3<=e['mag']<=10:raise SourceError('Invalid event bounds')
    return e
@lru_cache(maxsize=4)
def catalog(bucket):
    t=datetime.now(timezone.utc)-timedelta(days=30)
    d=jsondata(ROOT+'/fdsnws/event/1/query',{'format':'geojson','starttime':t.isoformat(),'minlatitude':-8,'maxlatitude':-2,'minlongitude':-84,'maxlongitude':-77,'minmagnitude':4,'eventtype':'earthquake','limit':30,'orderby':'time'},limit=2_000_000)
    return {'events':[event(f) for f in d['features']],'retrieved_utc':datetime.now(timezone.utc).isoformat(),'source':'USGS ComCat','window_days':30,'minimum_magnitude':4,'note':'Catálogo de eventos reportados, no sistema de alerta ni detección anticipada.'}
def parse_grid(blob,ev,source,version):
    # XML is public data, not executable. Reject declarations and oversized grids.
    if b'<!DOCTYPE' in blob.upper() or b'<!ENTITY' in blob.upper():raise SourceError('Invalid XML declaration')
    root=ET.fromstring(blob)
    fields={f.attrib['name']:(int(f.attrib['index'])-1,f.attrib['units']) for f in root.findall('{*}grid_field')}
    if fields['PGA'][1] not in ('%g','pctg') or fields['MMI'][1]!='intensity':raise SourceError('Unexpected ShakeMap units')
    spec=root.find('{*}grid_specification').attrib
    nx,ny=int(spec['nlon']),int(spec['nlat'])
    if not 2<=nx<=3000 or not 2<=ny<=3000 or nx*ny>1_000_000:raise SourceError('Grid size cap')
    width=len(fields)
    vals=np.fromstring(root.find('{*}grid_data').text,sep=' ',dtype=np.float64)
    if vals.size!=nx*ny*width:raise SourceError('Grid length mismatch')
    a=vals.reshape(ny,nx,width)
    lon=a[0,:,fields['LON'][0]];lat=a[:,0,fields['LAT'][0]]
    if not np.allclose(a[:,:,fields['LON'][0]],lon[None,:],atol=1e-6) or not np.allclose(a[:,:,fields['LAT'][0]],lat[:,None],atol=1e-6):raise SourceError('Nonrectangular grid')
    if not (np.diff(lon)>0).all():raise SourceError('Unexpected longitude order')
    if (np.diff(lat)>0).all():a=a[::-1];lat=lat[::-1]
    if not (np.diff(lat)<0).all():raise SourceError('Unexpected latitude order')
    west,south,east,north=BBOX
    ix=np.flatnonzero((lon>=west-.02)&(lon<=east+.02));iy=np.flatnonzero((lat>=south-.02)&(lat<=north+.02))
    if len(ix)<2 or len(iy)<2 or len(ix)*len(iy)>200000:raise SourceError('ShakeMap does not cover a usable part of Piura')
    sub=a[np.ix_(iy,ix,np.arange(width))]
    p=sub[:,:,fields['PGA'][0]]/100.;m=sub[:,:,fields['MMI'][0]]
    if not np.isfinite(p).all() or not np.isfinite(m).all() or (p<0).any() or (p>10).any() or (m<0).any() or (m>12).any():raise SourceError('Invalid shaking values')
    enc=lambda v:base64.b64encode(np.asarray(v,dtype='<f4').tobytes()).decode('ascii')
    return {'event':ev,'source':'USGS ShakeMap','grid_version':str(version),'source_url':source,'retrieved_utc':datetime.now(timezone.utc).isoformat(),'shape':[len(iy),len(ix)],'lon':lon[ix].tolist(),'lat':lat[iy].tolist(),'pga_g_f32':enc(p),'mmi_f32':enc(m),'encoding':'float32_le_row_major','raw_sha256':hashlib.sha256(blob).hexdigest(),'warning':'Movimiento del suelo estimado por ShakeMap, con observaciones donde existen. No es evaluación estructural ni predicción de fecha de sismos.'}
@lru_cache(maxsize=3)
def grid(event_id,bucket):
    d=jsondata(ROOT+'/fdsnws/event/1/query',{'format':'geojson','eventid':event_id},limit=4_000_000)
    ev=event(d)
    if not -84<=ev['lon']<=-77 or not -8<=ev['lat']<=-2:raise SourceError('Event outside study region')
    products=d['properties'].get('products',{}).get('shakemap',[])
    p=next((x for x in products if x.get('status')!='DELETE' and 'download/grid.xml' in x.get('contents',{})),None)
    if not p:raise SourceError('USGS has not published ShakeMap for this event')
    u=p['contents']['download/grid.xml']['url']
    if not re.fullmatch(r'https://earthquake\.usgs\.gov/product/shakemap/[A-Za-z0-9_-]+/[A-Za-z0-9_-]+/[0-9]+/download/grid\.xml',u):raise SourceError('Unexpected product URL')
    return parse_grid(get(u),ev,u,p['properties'].get('version','unknown'))
def serve(fn,*args):
    if not GATE.acquire(blocking=False):raise HTTPException(429,'Consulta sísmica en curso; reintentar')
    try:return JSONResponse(fn(*args),headers={'Cache-Control':'public,max-age=300'})
    except (SourceError,ValueError,KeyError,TypeError,ET.ParseError,IndexError) as e:raise HTTPException(503,str(e)[:180]) from e
    finally:GATE.release()
@router.get('/api/v112/events')
def recent():return serve(catalog,int(time.time()//300))
@router.get('/api/v112/shakemap/{event_id}')
def shakemap(event_id:str):
    if not re.fullmatch(r'[A-Za-z0-9_-]{3,40}',event_id):raise HTTPException(422,'Identificador no válido')
    return serve(grid,event_id,0 if event_id==EVENT else int(time.time()//900))
