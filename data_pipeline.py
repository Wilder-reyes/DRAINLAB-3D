"""Download open GLO30 DSM, crop/project to metric raster, and train only on reviewed observed masks."""
import argparse, hashlib, json, pathlib
import numpy as np
import rasterio
from rasterio.warp import reproject, Resampling, transform_bounds
from rasterio.transform import from_origin
from rasterio.features import rasterize
import requests
from engine import terrain,features,FEATURES
ROOT=pathlib.Path(__file__).resolve().parent; DATA=ROOT/'data'; DEM=DATA/'piura_dem.tif'; META=DATA/'dem_manifest.json'
BBOX=(-80.72,-5.26,-80.57,-5.12); CRS='EPSG:32717'
TILE='Copernicus_DSM_COG_10_S06_00_W081_00_DEM'
URL=f'https://copernicus-dem-30m.s3.amazonaws.com/{TILE}/{TILE}.tif'

def sha(p):
    h=hashlib.sha256()
    with open(p,'rb') as f:
        for b in iter(lambda:f.read(1024*1024),b''):h.update(b)
    return h.hexdigest()

def acquire():
    DATA.mkdir(exist_ok=True); raw=DATA/'copernicus_source.tif'; tmp=raw.with_suffix('.part')
    if not raw.exists():
        try:
            with requests.get(URL,stream=True,timeout=(15,90)) as r:
                r.raise_for_status(); size=0
                with tmp.open('wb') as f:
                    for b in r.iter_content(1024*1024):
                        size+=len(b)
                        if size>180*1024**2:raise ValueError('Límite 180 MiB excedido')
                        f.write(b)
            with rasterio.open(tmp) as ds:
                if ds.crs is None:raise ValueError('Sin CRS')
            tmp.replace(raw)
        finally:
            if tmp.exists():tmp.unlink()
    crop(raw,source_url=URL,license_note='Copernicus DEM GLO-30 public; https://registry.opendata.aws/copernicus-dem/; DSM, no DTM de calle')

def crop(raw,source_url,license_note):
    import datetime
    if not source_url.strip() or not license_note.strip():raise ValueError('Procedencia y licencia requeridas')
    with rasterio.open(raw) as src:
        if src.crs is None:raise ValueError('CRS requerido')
        west,south,east,north=transform_bounds('EPSG:4326',CRS,*BBOX); res=30
        width=int(np.ceil((east-west)/res));height=int(np.ceil((north-south)/res));tr=from_origin(west,north,res,res)
        arr=np.full((height,width),np.nan,dtype=np.float32)
        reproject(rasterio.band(src,1),arr,src_transform=src.transform,src_crs=src.crs,src_nodata=src.nodata,dst_transform=tr,dst_crs=CRS,dst_nodata=np.nan,resampling=Resampling.bilinear)
        if np.isfinite(arr).mean()<.85:raise ValueError('Cobertura insuficiente en Piura')
        native={'crs':str(src.crs),'pixel_size':list(src.res),'units':str(src.crs.linear_units) if src.crs.is_projected else 'degrees'}
    with rasterio.open(DEM,'w',driver='GTiff',height=height,width=width,count=1,dtype='float32',crs=CRS,transform=tr,nodata=np.nan,compress='deflate') as dst:dst.write(arr,1)
    META.write_text(json.dumps({'source':source_url,'license_note':license_note,'acquired_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'source_sha256':sha(raw),'processed_sha256':sha(DEM),'source_resolution':native,'analysis_grid_m':30,'bbox_wgs84':BBOX,'coverage':float(np.isfinite(arr).mean())},indent=2),encoding='utf8')

def read_dem():
    if not DEM.exists() or not META.exists():raise FileNotFoundError('Falta DEM y manifiesto: python data_pipeline.py acquire')
    meta=json.loads(META.read_text(encoding='utf8'))
    if sha(DEM)!=meta['processed_sha256']:raise ValueError('Hash DEM no coincide')
    with rasterio.open(DEM) as ds:
        if ds.crs.to_string()!=CRS or abs(ds.res[0]-30)>1e-5:raise ValueError('Grilla incompatible')
        return ds.read(1,masked=True).filled(np.nan),ds.transform,meta

def train(events_file):
    from sklearn.linear_model import LogisticRegression
    from sklearn.ensemble import RandomForestClassifier
    from sklearn.preprocessing import StandardScaler
    from sklearn.pipeline import make_pipeline
    from sklearn.metrics import average_precision_score,brier_score_loss,f1_score,recall_score
    from xgboost import XGBClassifier
    import joblib
    z,tr,meta=read_dem(); t=terrain(z,30); spec=json.loads(pathlib.Path(events_file).read_text(encoding='utf8'))
    if len(spec)<3 or len(set(e['event_id'] for e in spec))!=len(spec):raise ValueError('Se necesitan >=3 eventos independientes y únicos')
    if any(e.get('kind')!='pluvial_observed' or not e.get('reviewed') or not e.get('source') or not e.get('license') for e in spec):raise ValueError('Solo eventos pluviales observados, revisados y con procedencia/licencia')
    if any(e.get('split') not in ['train','validation','test'] for e in spec):raise ValueError('Split explícito requerido')
    from datetime import datetime
    intervals={k:[] for k in ('train','validation','test')}
    for e in spec:
        start=datetime.fromisoformat(e['start_utc'].replace('Z','+00:00')); end=datetime.fromisoformat(e['end_utc'].replace('Z','+00:00'))
        if start.tzinfo is None or end.tzinfo is None or start>=end:raise ValueError('Intervalo UTC inválido')
        intervals[e['split']].append((start,end))
    if not all(intervals.values()) or max(b for a,b in intervals['train'])>=min(a for a,b in intervals['validation']) or max(b for a,b in intervals['validation'])>=min(a for a,b in intervals['test']):raise ValueError('Separación temporal estricta requerida')
    from rasterio.warp import transform_geom
    def mask(path):
        p=pathlib.Path(events_file).parent/path; obj=json.loads(p.read_text(encoding='utf8'))
        if obj.get('type')!='FeatureCollection':raise ValueError('GeoJSON WGS84 requerido')
        geoms=[(transform_geom('EPSG:4326',CRS,f['geometry']),1) for f in obj['features'] if f.get('geometry') and f['geometry']['type'] in ('Polygon','MultiPolygon')]
        return rasterize(geoms,out_shape=z.shape,transform=tr,fill=0,dtype='uint8').astype(bool) if geoms else np.zeros(z.shape,bool)
    groups={k:[] for k in ['train','validation','test']}
    for e in spec:
        rain,dur,ant=[float(e[k]) for k in ['rain_mm_h','duration_h','antecedent_mm']]
        if not all(np.isfinite([rain,dur,ant])) or not 0<=rain<=300 or not 0<dur<=24 or ant<0:raise ValueError('Meteorología inválida')
        wet=mask(e['flood_geojson']); observed=mask(e['observed_geojson'])
        if np.any(wet&~observed):raise ValueError('Inundación fuera de huella observada')
        known=observed&t['valid']; groups[e['split']].append((features(t,rain,dur,ant)[known],wet[known].astype(int)))
    def join(g):
        if not g:raise ValueError('Split sin eventos')
        X=np.concatenate([x for x,y in g]);Y=np.concatenate([y for x,y in g]);
        if len(set(Y))!=2:raise ValueError('Split debe contener ambas clases observadas')
        return X,Y
    a,b,c=(join(groups[k]) for k in ['train','validation','test']); models={'logistic':make_pipeline(StandardScaler(),LogisticRegression(max_iter=1000)), 'rf':RandomForestClassifier(n_estimators=100,max_depth=8,n_jobs=2,random_state=42), 'xgb':XGBClassifier(n_estimators=200,max_depth=4,learning_rate=.05,subsample=.8,colsample_bytree=.8,n_jobs=2,random_state=42,eval_metric='logloss')}
    def metrics(y,p):return {'pr_auc':float(average_precision_score(y,p)),'brier':float(brier_score_loss(y,p)),'f1_at_0_5':float(f1_score(y,p>=.5,zero_division=0)),'recall_at_0_5':float(recall_score(y,p>=.5,zero_division=0))}
    results={}
    for name,m in models.items():m.fit(*a);results[name]=metrics(b[1],m.predict_proba(b[0])[:,1])
    winner=max(models,key=lambda k:results[k]['pr_auc']);m=models[winner]; test=metrics(c[1],m.predict_proba(c[0])[:,1]); baseline=float(np.mean(a[1]));base=metrics(c[1],np.full(len(c[1]),baseline))
    report={'winner':winner,'validation':results,'test':test,'test_climatology':base,'features':FEATURES,'event_ids':{k:[e['event_id'] for e in spec if e['split']==k] for k in groups},'sample_counts':dict(zip(groups,[len(a[1]),len(b[1]),len(c[1])])),'dem_sha256':meta['processed_sha256'],'events_manifest_sha256':sha(events_file),'limitations':['Holdout temporal por evento; generalización espacial no verificada','Probabilidades sin calibración independiente','No usar como alerta operacional'],'approved_for_operational_use':False}
    joblib.dump(m,DATA/'model.joblib');report['model_sha256']=sha(DATA/'model.joblib');(DATA/'model_report.json').write_text(json.dumps(report,indent=2),encoding='utf8');print(json.dumps(report,indent=2))

if __name__=='__main__':
    p=argparse.ArgumentParser();sub=p.add_subparsers(dest='cmd',required=True);sub.add_parser('acquire'); c=sub.add_parser('import-dem');c.add_argument('path');c.add_argument('--source',required=True);c.add_argument('--license',required=True);t=sub.add_parser('train');t.add_argument('events');a=p.parse_args()
    try:
        if a.cmd=='acquire':acquire()
        elif a.cmd=='import-dem':crop(a.path,a.source,a.license)
        else:train(a.events)
    except (requests.RequestException,ValueError,OSError,KeyError) as e:
        p.exit(1,f'Error: {e}\n')
