"""USGS Ground Failure adapter. Areal coverage, not building failure probability."""
from functools import lru_cache
import json,re,time,math
import numpy as np
from fastapi import APIRouter,HTTPException
from rasterio.io import MemoryFile
from seismic112 import get,jsondata,event,ROOT,SourceError
router=APIRouter()
MODELS=(('Liquefaction','zhu_2017_general'),('Landslides','jessee_2018'))
def url_for(product,name):
    u=product['contents'][name]['url']
    if not re.fullmatch(r'https://earthquake\.usgs\.gov/product/ground-failure/[A-Za-z0-9_-]+/[A-Za-z0-9_-]+/[0-9]+/'+re.escape(name),u):raise ValueError('Unexpected product URI')
    return u
def read_raster(blob):
    with MemoryFile(blob) as mem:
        with mem.open() as ds:
            if ds.crs.to_epsg()!=4326 or ds.count!=1 or ds.width*ds.height>4_000_000 or ds.transform.b!=0 or ds.transform.d!=0 or ds.transform.a<=0 or ds.transform.e>=0:raise ValueError('Unsupported ground failure grid')
            a=ds.read(1,masked=True).filled(np.nan).astype(np.float32)
            if np.any(np.isfinite(a)&((a<0)|(a>1))):raise ValueError('Unexpected model range')
            a.flags.writeable=False
            return a,ds.transform,tuple(ds.bounds)
@lru_cache(maxsize=1)
def source(event_id,bucket):
    d=jsondata(ROOT+'/fdsnws/event/1/query',{'format':'geojson','eventid':event_id},limit=4_000_000)
    ev=event(d)
    if not -84<=ev['lon']<=-77 or not -8<=ev['lat']<=-2:raise ValueError('Evento fuera del ámbito')
    products=d['properties'].get('products',{}).get('ground-failure',[])
    p=next((x for x in products if x.get('status')!='DELETE' and 'info.json' in x.get('contents',{})),None)
    if p is None:raise ValueError('USGS no publicó Ground Failure para este evento')
    doc=jsondata(url_for(p,'info.json'),limit=500_000)
    summary=doc['Summary'];models=[]
    for cat,id in MODELS:
        m=next((x for x in doc[cat] if x.get('id')==id and x.get('preferred') is True),None)
        if not m or m['units'].lower()!='proportion of area affected':raise ValueError('Unidad de Ground Failure no verificada')
        u=url_for(p,id+'_model.tif')
        a,tr,b=read_raster(get(u,limit=8_000_000))
        models.append((cat,id,m['title'],u,a,tr,b))
    return ev,summary,models
def sample(a,tr,b,lon,lat):
    if not b[0]<=lon<b[2] or not b[1]<lat<=b[3]:return None
    c,r=(~tr)*(lon,lat);c=math.floor(c);r=math.floor(r)
    if r<0 or c<0 or r>=a.shape[0] or c>=a.shape[1] or not np.isfinite(a[r,c]):return None
    return float(a[r,c])
@router.get('/api/v114/ground/{event_id}')
def ground(event_id:str,lon:float,lat:float):
    if not re.fullmatch(r'[A-Za-z0-9_-]{3,40}',event_id) or not -81.5<=lon<=-79 or not -6.55<=lat<=-3.9:raise HTTPException(422,'Ubicación o evento inválido')
    try:
        ev,s,ms=source(event_id,0 if event_id=='us6000f0qr' else int(time.time()//900))
        return {'event':ev,'version':s['gf_version'],'shakemap_version':s['shakemap_version'],'published_utc':s['gf_time'],'source':'USGS Ground Failure','values':[{'category':cat,'model':id,'title':title,'source_url':u,'fraction':sample(a,tr,b,lon,lat),'resolution_deg':[tr.a,abs(tr.e)]} for cat,id,title,u,a,tr,b in ms],'warning':'Proporción modelada de área afectada dentro de la celda, no probabilidad de daño de edificio ni licuefacción observada. No se combina algebraicamente con inundación; necesita investigación geotécnica local.'}
    except (ValueError,KeyError,TypeError,SourceError) as e:raise HTTPException(503,str(e)[:180]) from e
