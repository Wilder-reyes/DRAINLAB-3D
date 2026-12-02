"""Reproducible retrospective screening, not a validated pluvial forecast.
Raw archives remain private. No unobserved pixel is classified as verified dry.
"""
import argparse, json, pathlib, zipfile
import numpy as np
import pandas as pd
import h5py
import fiona
from shapely import make_valid, clip_by_rect
from shapely.geometry import shape, mapping, box
from shapely.ops import transform as geom_transform
from pyproj import Transformer
from rasterio.features import rasterize
from rasterio.warp import transform_bounds
from scipy.ndimage import distance_transform_edt
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import RandomForestClassifier
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.metrics import average_precision_score, roc_auc_score, brier_score_loss, precision_score, recall_score, f1_score
from xgboost import XGBClassifier
from data_pipeline import DATA, CRS, BBOX, read_dem, sha
from engine import terrain


def rain_series(daily,monthly):
    """Daily totals. Date origin from documented period, verified against monthly sums."""
    with h5py.File(daily) as d, h5py.File(monthly) as m:
        a=d['precipitation'][:].astype(float); lat=d['latitude'][:]; lon=d['longitude'][:]
        dates=pd.date_range('1981-01-01','2025-12-31'); months=pd.period_range('1981-01','2025-12',freq='M')
        if a.shape!=(len(dates),len(lat),len(lon)) or not np.array_equal(d['Z1'][:],np.arange(1,len(dates)+1)) or not np.isfinite(a).all() or (a<0).any():raise ValueError('Serie diaria incompatible')
        if not np.array_equal(m['Z1'][:],np.arange(1,541)):raise ValueError('Eje mensual incompatible')
        mi=[int(np.argmin(abs(m['latitude'][:]-v))) for v in lat]; mj=[int(np.argmin(abs(m['longitude'][:]-v))) for v in lon]
        if not np.allclose(m['latitude'][:][mi],lat) or not np.allclose(m['longitude'][:][mj],lon):raise ValueError('Grillas PISCOp incompatibles')
        sums=np.stack([a[dates.to_period('M')==p].sum(0) for p in months]); ref=np.stack([m['precipitation'][:,i,j] for i in mi for j in mj],axis=1).reshape(sums.shape)
        corr=float(np.corrcoef(sums.ravel(),ref.ravel())[0,1]); mae=float(np.abs(sums-ref).mean()); maxerr=float(np.abs(sums-ref).max())
        if not np.isfinite(corr) or corr<.999 or mae>2:raise ValueError('No se confirma el orden temporal con PISCOp mensual')
    w,s,e,n=BBOX; weights=np.maximum(0,np.minimum(lat+.05,n)-np.maximum(lat-.05,s))[:,None]*np.maximum(0,np.minimum(lon+.05,e)-np.maximum(lon-.05,w))[None,:]*np.cos(np.deg2rad(lat))[:,None]
    if weights.sum()<=0:raise ValueError('Sin cobertura')
    mean=(a*weights).sum((1,2))/weights.sum(); frame=pd.DataFrame({'date':dates,'rain_mm_day':mean});frame['prior_3d_mm']=frame.rain_mm_day.shift(1).rolling(3).sum();frame['prior_7d_mm']=frame.rain_mm_day.shift(1).rolling(7).sum()
    return frame,{'daily_sha256':sha(daily),'monthly_sha256':sha(monthly),'daily_records':len(dates),'cells':int(a.shape[1]*a.shape[2]),'intersecting_cells':int((weights>0).sum()),'monthly_comparison_pairs':int(ref.size),'monthly_correlation':corr,'monthly_mae_mm':mae,'monthly_max_abs_error_mm':maxerr,'time_basis':'Documented start/end plus monthly concordance; exact daily time boundary not independently verified. Daily totals, not hourly rates.'}


def vector_mask(archive,selector,z,tr,predicate=lambda p:True):
    with zipfile.ZipFile(archive) as zp:
        names=[n for n in zp.namelist() if n.lower().endswith('.shp') and selector(n)]
    if len(names)!=1:raise ValueError(f'Expected one layer, got {names}')
    bounds=box(tr.c,tr.f+tr.e*z.shape[0],tr.c+tr.a*z.shape[1],tr.f); geoms=[]; invalid=0; dates=set(); count=0
    with fiona.open('zip://'+str(pathlib.Path(archive).resolve())+'!'+names[0]) as layer:
        project=Transformer.from_crs(layer.crs,CRS,always_xy=True).transform
        clip_bounds=transform_bounds(CRS,layer.crs,*bounds.bounds,densify_pts=21)
        margin=.001 if layer.crs.is_geographic else 100
        clip_bounds=(clip_bounds[0]-margin,clip_bounds[1]-margin,clip_bounds[2]+margin,clip_bounds[3]+margin)
        for f in layer:
            p=dict(f['properties']);
            if not predicate(p) or not f['geometry']:continue
            g=shape(f['geometry']);g=clip_by_rect(g,*clip_bounds)
            if g.is_empty:continue
            if not g.is_valid:invalid+=1;g=make_valid(g,method='structure')
            g=geom_transform(project,g).intersection(bounds)
            if not g.is_empty:
                geoms.append((mapping(g),1)); count+=1; dates.add(str(p.get('src_date') or p.get('SensorDate') or p.get('Sensor_Dat') or 'unknown'))
    arr=rasterize(geoms,out_shape=z.shape,transform=tr,fill=0,dtype='uint8').astype(bool) if geoms else np.zeros(z.shape,bool)
    return arr,{'layer':names[0],'features_intersecting':count,'invalid_repaired':invalid,'dates':sorted(dates),'cells':int(arr.sum())}


def score(y,p):
    if len(np.unique(y))!=2:raise ValueError('Both mapped classes required')
    return {'average_precision':float(average_precision_score(y,p)),'roc_auc':float(roc_auc_score(y,p)),'brier_proxy':float(brier_score_loss(y,p)),'precision_at_0_5':float(precision_score(y,p>=.5,zero_division=0)),'recall_at_0_5':float(recall_score(y,p>=.5,zero_division=0)),'f1_at_0_5':float(f1_score(y,p>=.5,zero_division=0)),'mapped_prevalence':float(y.mean()),'cells':len(y)}


def experiment(source2017,source2023,daily,monthly,out=DATA):
    z,tr,meta=read_dem(); t=terrain(z,30); valid=t['valid']; out=pathlib.Path(out);out.mkdir(parents=True,exist_ok=True)
    rain,met=rain_series(daily,monthly); logs=[]; aoi=np.zeros(z.shape,bool); flood=aoi.copy(); water=aoi.copy(); river=aoi.copy()
    # One composite event; overlapping products are unioned, not independent samples.
    for archive in sorted(pathlib.Path(source2017).glob('*.zip')):
        name=archive.name
        if not any(k in name for k in ('10PIURA_DELINEATION_OVERVIEW-MONIT01','12PIURANORTH_DELINEATION_OVERVIEW-MONIT01','15PIURAEAST_GRADING','16PIURAWEST_GRADING')):continue
        for key,selector,pred in [('aoi',lambda n:n.endswith('area_of_interest.shp'),lambda p:True),('flood',lambda n:'crisis_information_poly' in n,lambda p:p.get('interpret')=='Flooded Area'),('water',lambda n:n.endswith('hydrography_poly.shp'),lambda p:True),('river',lambda n:n.endswith('hydrography_poly.shp'),lambda p:'River' in str(p.get('subtype')))]:
            mask,detail=vector_mask(archive,selector,z,tr,pred);logs.append({'archive':name,'sha256':sha(archive),'kind':key,**detail})
            if key=='aoi':aoi|=mask
            elif key=='flood':flood|=mask
            elif key=='water':water|=mask
            else:river|=mask
    if not river.any() or not flood.any():raise ValueError('No historical flood/river features')
    # March 22 attributes agree among extent/cloud/flood. April layers quarantined.
    arr={}
    for key in ('AnalysisExtent','CloudObstruction','FloodExtent'):
        print('Processing UNOSAT '+key,flush=True)
        arr[key],detail=vector_mask(source2023,lambda n,k=key:'20230321_'+k in n,z,tr);logs.append({'archive':pathlib.Path(source2023).name,'sha256':sha(source2023),'kind':key,**detail})
    clear=arr['AnalysisExtent']&~arr['CloudObstruction']&valid; wet23=arr['FloodExtent']; wet17=flood
    # Exclude permanent water and near-river pixels for a sensitivity screen, not causal separation.
    dist=distance_transform_edt(~river)*30; domain=valid&~water&(dist>=300)
    train=aoi&domain; test=clear&domain
    X=np.stack([t[k] for k in ('elevation_m','slope','depression_m','log_upstream_m2')]+[np.log1p(dist)],axis=-1)
    report={'status':'retrospective_mapped_water_proxy_only','approved_for_operational_use':False,'terrain_sha256':meta['processed_sha256'],'meteo':met,'layers':logs,'events':{'2017':{'type':'composite mapping AOI; not verified observation footprint','mapped_cells':int((wet17&train).sum()),'domain_cells':int(train.sum())},'2023-03-22':{'type':'cloud-excluded analysis footprint','mapped_cells':int((wet23&test).sum()),'domain_cells':int(test.sum())}},'excluded':['April 2023 date mismatch','2017 duplicate monitoring editions','reference water and 300 m buffer of mapped river'],'limitations':['Not mapped does not establish dry ground. Flood mechanism not classified; 300 m buffer does not remove all fluvial flooding. Two event groups, no independent tuning/test/calibration. Static features only; no rainfall-dependent model. Same geographic area and 2017 cartography in both years. No operational prediction.'],'models':{}}
    y=wet17[train].astype(int); yt=wet23[test].astype(int)
    if len(np.unique(y))==2 and len(np.unique(yt))==2:
        models={'logistic':make_pipeline(StandardScaler(),LogisticRegression(max_iter=500)), 'random_forest':RandomForestClassifier(n_estimators=80,max_depth=6,min_samples_leaf=30,n_jobs=2,random_state=42), 'xgboost':XGBClassifier(n_estimators=80,max_depth=3,learning_rate=.05,subsample=.8,colsample_bytree=.8,n_jobs=2,random_state=42,eval_metric='logloss')}
        report['models']['constant_2017']=score(yt,np.full(len(yt),y.mean()))
        # Simple physical baseline ranked by depression depth; not a probability.
        report['depression_baseline_ap']=float(average_precision_score(yt,t['depression_m'][test])); report['depression_baseline_roc_auc']=float(roc_auc_score(yt,t['depression_m'][test]))
        for name,m in models.items():
            print('Fitting '+name,flush=True)
            m.fit(X[train],y);report['models'][name]=score(yt,m.predict_proba(X[test])[:,1])
        # No winner chosen from held-out evaluation, no operational artifact.
    else:report['model_blocker']='At least one mapped class absent in the audit domains; comparison not run.'
    series=[]
    for year in (2017,2023):
        sub=rain[(rain.date>=f'{year}-03-01')&(rain.date<=f'{year}-04-30')];series.extend([{'date':d.strftime('%Y-%m-%d'),'rain_mm_day':round(float(v),3),'prior_3d_mm':round(float(p),3),'prior_7d_mm':round(float(q),3)} for d,v,p,q in sub.itertuples(index=False,name=None)])
    # 0 unknown, 1 mapped domain without mapped flood, 2 mapped flood, 3 excluded water/river, 4 cloud.
    def classes(a,w,c=None):
        v=np.zeros(z.shape,np.uint8);v[a&domain]=1;v[a&domain&w]=2;v[a&~domain&valid]=3
        if c is not None:v[c&valid]=4
        return v
    layers={'shape':list(z.shape),'affine':list(tr)[:6],'crs':CRS,'2017':classes(aoi,wet17).tolist(),'2023-03-22':classes(clear,wet23,arr['CloudObstruction']&arr['AnalysisExtent']).tolist()}
    report['rainfall']=series;report['sources']={'2017':'Copernicus EMSR199 (https://mapping.emergency.copernicus.eu/activations/EMSR199/)','2023':'UNOSAT 3542 (https://unosat.org/products/3542)','rain':'PISCOp v3.0 SENAMHI (https://figshare.com/articles/dataset/High-resolution_grids_of_rainfall_for_Peru_-_PISCOp_v3_0_dataset/32411886)'}
    (out/'historical_layers.json').write_text(json.dumps(layers,separators=(',',':')),encoding='utf8');report['layers_sha256']=sha(out/'historical_layers.json');(out/'historical_report.json').write_text(json.dumps(report,indent=2,ensure_ascii=False),encoding='utf8');print(json.dumps({k:v for k,v in report.items() if k not in ('layers','rainfall')},indent=2,ensure_ascii=False))
    return report

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--copernicus',required=True);p.add_argument('--unosat',required=True);p.add_argument('--daily',required=True);p.add_argument('--monthly',required=True);args=p.parse_args();experiment(args.copernicus,args.unosat,args.daily,args.monthly)
