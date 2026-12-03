"""Optical persistence baseline, previous scene only; no labels in selection."""
import json,hashlib,datetime,math
from pathlib import Path
from urllib.parse import urlparse
import numpy as np,rasterio,requests
from rasterio.warp import reproject,Resampling,transform_bounds
from rasterio.windows import from_bounds,Window
ROOT=Path('/tmp/runtime/data');out=Path('dist');out.mkdir(exist_ok=True)
with rasterio.open(ROOT/'piura_dem.tif') as ds:shape=ds.shape;tr=ds.transform;crs=ds.crs;bounds=transform_bounds(crs,'EPSG:4326',*ds.bounds,densify_pts=21)
with np.load(ROOT/'final/observations.npz',allow_pickle=False) as f:masks={k:f[k] for k in f.files}
STAC='https://earth-search.aws.element84.com/v1/search'
def search(start,end):
    base={'collections':['sentinel-2-l2a'],'bbox':list(bounds),'datetime':start.isoformat()+'/'+end.isoformat(),'limit':100}
    url=STAC;body=base;method='POST';items={};seen=set()
    for _ in range(12):
        key=json.dumps([url,body,method],sort_keys=True)
        if key in seen:raise ValueError('Repeated pagination cursor')
        seen.add(key)
        r=requests.request(method,url,json=body if method=='POST' else None,timeout=(8,30));r.raise_for_status()
        a=r.json();page=a['features']
        for x in page:
            t=datetime.datetime.fromisoformat(x['properties']['datetime'].replace('Z','+00:00'));assert start<=t<=end
            items[x['id']]=x
        nxt=next((x for x in a.get('links',[]) if x.get('rel')=='next'),None)
        if not nxt or not page:return list(items.values())
        url=nxt['href'];assert urlparse(url).hostname=='earth-search.aws.element84.com'
        method=nxt.get('method','GET');body={**base,**nxt.get('body',{})} if nxt.get('merge') else nxt.get('body')
    raise ValueError('Pagination limit exceeded')
def read_scl(item):
    u=item['assets']['scl']['href'];p=urlparse(u);assert p.scheme=='https' and p.hostname and p.hostname.endswith('.amazonaws.com')
    dst=np.full(shape,255,dtype='uint8')
    with rasterio.Env(GDAL_HTTP_TIMEOUT='25',GDAL_HTTP_MAX_RETRY='1',GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR'):
        with rasterio.open('/vsicurl/'+u) as ds:
            q=from_bounds(*transform_bounds('EPSG:4326',ds.crs,*bounds,densify_pts=21),transform=ds.transform)
            x0=max(0,int(np.floor(q.col_off))-1);y0=max(0,int(np.floor(q.row_off))-1)
            win=Window(x0,y0,min(ds.width,int(np.ceil(q.col_off+q.width))+1)-x0,min(ds.height,int(np.ceil(q.row_off+q.height))+1)-y0)
            if win.width<=0 or win.height<=0:return dst,{}
            raw=ds.read(1,window=win)
            reproject(raw,dst,src_transform=ds.window_transform(win),src_crs=ds.crs,src_nodata=0,dst_transform=tr,dst_crs=crs,dst_nodata=255,resampling=Resampling.nearest)
            provenance={'id':item['id'],'acquired_utc':item['properties']['datetime'],'created':item['properties'].get('created'),'asset':u,'window':list(win.flatten()),'native_resolution':ds.res,'sha256':hashlib.sha256(raw.tobytes()).hexdigest()}
    return dst,provenance
def select(items):
    dates=sorted({x['properties']['datetime'][:10] for x in items},reverse=True)[:4];attempts=[]
    for day in dates:
        mosaic=np.full(shape,255,dtype='uint8');sources=[]
        group=sorted([x for x in items if x['properties']['datetime'].startswith(day)],key=lambda x:(x['properties'].get('eo:cloud_cover',100),x['id']))[:4]
        for it in group:
            a,p=read_scl(it);good=np.isin(a,[4,5,6])&~np.isin(mosaic,[4,5,6]);mosaic[good]=a[good]
            if p:sources.append(p)
        valid=np.isin(mosaic,[4,5,6]);coverage=float(valid.mean());attempts.append({'date':day,'coverage':coverage,'sources':sources})
        print('SCL_DAY',day,coverage,flush=True)
        if coverage>=.60:return mosaic,valid,attempts
    raise ValueError('No scene with at least 60% clear coverage: '+json.dumps(attempts)[:1500])
def score(p,o,v):
    p=p[v];o=o[v];n=len(o);tp=int((p&o).sum());fp=int((p&~o).sum());fn=int((~p&o).sum());tn=n-tp-fp-fn
    d=lambda a,b:a/b if b else None
    return dict(n=n,tp=tp,fp=fp,fn=fn,tn=tn,precision=d(tp,tp+fp),recall=d(tp,tp+fn),f1=d(2*tp,2*tp+fp+fn),iou=d(tp,tp+fp+fn),accuracy=d(tp+tn,n))
rep={'method':'Preissue satellite persistence: Sentinel-2 L2A SCL class 6; valid classes 4/5/6, exclude baseline water. Fixed latest acquisition day with >=60% clear DEM coverage, baseline 90–180 days before issue. No thresholds fitted to event labels. Optical proxy not field truth; cloud/urban limitations, product delivery timing not established. Previously seen target labels; diagnostic not independent certification.','cases':[]}
for y,start in [(2017,'2017-04-02T09:00:00+00:00'),(2023,'2023-03-22T09:00:00+00:00'),(2026,'2026-11-29T05:00:00+00:00')]:
    t=datetime.datetime.fromisoformat(start);rec={'year':y,'issue_utc':start}
    try:
        recent=search(t-datetime.timedelta(days=30),t-datetime.timedelta(seconds=1));baseline=search(t-datetime.timedelta(days=180),t-datetime.timedelta(days=90));rec.update(recent_candidates=len(recent),baseline_candidates=len(baseline))
        a,av,ap=select(recent);b,bv,bp=select(baseline)
        p=(a==6)&(b!=6);v=av&bv&masks[f'valid_{y}'];o=masks[f'observed_{y}']
        rec.update(status='compared',recent=ap,baseline=bp,reference_positive=int((o&masks[f'valid_{y}']).sum()),reference_valid=int(masks[f'valid_{y}'].sum()),coverage=int(v.sum()),metrics=score(p,o,v),always_dry=score(np.zeros(shape,bool),o,v))
        np.savez_compressed(out/f'persistence-{y}.npz',predicted=p,valid=v)
    except Exception as e:rec.update(status='error',detail=type(e).__name__+': '+str(e))
    rep['cases'].append(rec);print('PERSISTENCE',json.dumps(rec),flush=True)
    (out/'persistence-audit.json').write_text(json.dumps(rep,indent=2))
(out/'index.html').write_text('<h1>Preissue optical persistence benchmark</h1>')
