"""Google Open Buildings Temporal v1 2023: bounded read-only height tile service.
Height estimates only; not surveyed elevation or hydraulic obstacles.
"""
from functools import lru_cache
from threading import Lock
import math,re
import requests
import numpy as np
import rasterio
from rasterio.vrt import WarpedVRT
from rasterio.warp import transform_bounds
from rasterio.transform import from_bounds
from rasterio.enums import Resampling
from fastapi import HTTPException
from starlette.responses import Response
from research105.state_api import app
ROOT='https://storage.googleapis.com/open-buildings-temporal-data/'
MANIFEST=ROOT+'v1/manifests/91_EPSG_32717_2023_06_30.json'
SIZE=610
Z=14
BBOX=(-81.5,-6.55,-79.,-3.9)
GATE=Lock()
def bounds(x,y):
    n=2**Z
    lat=lambda a:math.degrees(math.atan(math.sinh(math.pi*(1-2*a/n))))
    return x/n*360-180,lat(y+1),(x+1)/n*360-180,lat(y)
def overlap(a,b):
    return a[0]<b[2] and a[2]>b[0] and a[1]<b[3] and a[3]>b[1]
@lru_cache(maxsize=1)
def catalog():
    with requests.get(MANIFEST,timeout=(5,18),stream=True,allow_redirects=False) as r:
        r.raise_for_status();parts=[];n=0
        for c in r.iter_content(65536):
            n+=len(c)
            if n>10000000:raise ValueError('Manifest cap exceeded')
            parts.append(c)
    import json
    m=json.loads(b''.join(parts))
    bands=m.get('bands',[])
    assert bands[1]['id']=='building_height' and bands[2]['id']=='building_presence'
    items=[]
    for t in m['tilesets']:
        if t['crs']!='EPSG:32717':continue
        for o in t['sources']:
            a=o['affineTransform'];d=o['dimensions'];x=a['translateX'];y=a['translateY'];x2=x+a['scaleX']*d['width'];y2=y+a['scaleY']*d['height']
            u=(m['uriPrefix']+o['uris'][0]).replace('gs://open-buildings-temporal-data/',ROOT)
            if not re.fullmatch(re.escape(ROOT)+r'v1/geotiffs/[A-Za-z0-9_-]+/tile_[A-Za-z0-9_-]+\.tif',u):raise ValueError('Unexpected source URI')
            items.append((u,(min(x,x2),min(y,y2),max(x,x2),max(y,y2))))
    if not items:raise ValueError('Empty height catalog')
    return tuple(items)
@lru_cache(maxsize=12)
def height_tile(x,y):
    b=bounds(x,y)
    if not overlap(b,BBOX):raise ValueError('Outside Piura study envelope')
    projected=transform_bounds('EPSG:4326','EPSG:32717',*b,densify_pts=9)
    candidates=[u for u,bb in catalog() if overlap(bb,projected)]
    if len(candidates)>12:raise ValueError('Too many overlapping sources')
    out=np.full((SIZE,SIZE),255,np.uint8)
    best=np.full((SIZE,SIZE),-1.,np.float32)
    tr=from_bounds(*b,SIZE,SIZE)
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR',CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif',GDAL_HTTP_TIMEOUT='18',GDAL_HTTP_MAX_RETRY='0',GDAL_CACHEMAX=24*1024*1024,VSI_CACHE='FALSE'):
        for u in candidates:
            with rasterio.open(u) as ds:
                if ds.crs.to_epsg()!=32717 or ds.count!=3 or ds.descriptions[1:3]!=('building_height','building_presence') or ds.nodata!=-99:raise ValueError('Unexpected source raster')
                with WarpedVRT(ds,crs='EPSG:4326',transform=tr,width=SIZE,height=SIZE,nodata=-99.,resampling=Resampling.nearest,warp_mem_limit=16) as vrt:
                    h,p=vrt.read([2,3],out_dtype='float32')
            good=np.isfinite(h)&np.isfinite(p)&(h>=1)&(h<=100)&(p>=.5)&(p<=1)&(p>best)
            out[good]=np.rint(h[good]*2).astype(np.uint8);best[good]=p[good]
    return out.tobytes(),len(candidates),int((out!=255).sum())
@app.get('/api/v111/heights/{x}/{y}')
def heights(x:int,y:int):
    if not 0<=x<2**Z or not 0<=y<2**Z or not overlap(bounds(x,y),BBOX):raise HTTPException(422,'Tile outside Piura coverage')
    if not GATE.acquire(blocking=False):raise HTTPException(429,'Height service busy')
    try:
        data,n,v=height_tile(x,y)
        return Response(data,media_type='application/octet-stream',headers={'Cache-Control':'public, max-age=604800','X-Height-Source':'Google Open Buildings Temporal 2023; estimated, 4m effective','X-Height-Grid':'610x610; uint8 half metres; 255 missing','X-Height-Valid':str(v),'X-Height-Candidates':str(n)})
    except (ValueError,AssertionError,requests.RequestException,rasterio.errors.RasterioError) as e:
        raise HTTPException(503,'Height raster unavailable; use explicitly marked alternative heights') from e
    finally:GATE.release()
