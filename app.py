from __future__ import annotations
from functools import lru_cache
import json, math, pathlib
import numpy as np
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, ConfigDict
from rasterio.transform import xy
from rasterio.warp import transform
from engine import terrain,features,depressions,alternatives
from data_pipeline import DATA,DEM,META,read_dem,sha,CRS
import requests
ROOT=pathlib.Path(__file__).resolve().parent
app=FastAPI(title='DRAINLAB 3D',version='0.1.0',description='Investigación; no apto para decisiones constructivas u operación de emergencias')
app.mount('/static',StaticFiles(directory=ROOT/'static'),name='static')
@app.get('/',include_in_schema=False)
def home():return FileResponse(ROOT/'static'/'index.html')

@lru_cache(maxsize=1)
def load_cached(key):
    z,tr,m=read_dem();return terrain(z,30),tr,m

def load():
    if not DEM.exists() or not META.exists():raise HTTPException(409,'Faltan datos DEM reales; ejecuta python data_pipeline.py acquire')
    try:return load_cached((DEM.stat().st_mtime_ns,META.stat().st_mtime_ns))
    except (ValueError,OSError,KeyError) as e:raise HTTPException(409,str(e)) from e

def grid_json(a,valid):
    return np.where(valid,np.round(a,4),None).tolist()

def georef(tr,h,w):
    lons,lats=transform(CRS,'EPSG:4326',[tr.c,tr.c+tr.a*w],[tr.f,tr.f+tr.e*h]);return {'west':lons[0],'north':lats[0],'east':lons[1],'south':lats[1],'crs':CRS,'affine':list(tr)[:6],'cell_m':30,'display_note':'Aproximación visual WGS84; geometría métrica interna UTM'}

@app.get('/api/v1/health')
def health():return {'status':'ok','dem_available':DEM.exists() and META.exists(),'model_available':(DATA/'model.joblib').exists() and (DATA/'model_report.json').exists(),'operationally_validated':False}

@app.get('/api/v1/sources')
def sources():return {'dem':json.loads(META.read_text(encoding='utf8')) if META.exists() else None,'candidates':[{'name':'Copernicus GLO30','url':'https://registry.opendata.aws/copernicus-dem/'},{'name':'Copernicus EMSR199','url':'https://mapping.emergency.copernicus.eu/activations/EMSR199/'},{'name':'SENAMHI ARES','url':'https://www.senamhi.gob.pe/ares/'},{'name':'INDECI','url':'https://geosinpad.indeci.gob.pe/indeci/rest/services/SIRAIM'}],'weather':'Open-Meteo, pronóstico, uso no comercial sujeto a condiciones. No sensor local.'}

@app.get('/api/v1/terrain')
def terrain_api():
    t,tr,m=load(); h,w=t['valid'].shape; candidates=depressions(t,30)[:80]
    for c in candidates:
        x,y=xy(tr,c['row'],c['col']);lon,lat=transform(CRS,'EPSG:4326',[x],[y]);c['lat']=lat[0];c['lon']=lon[0]
    return {'georef':georef(tr,h,w),'elevation':grid_json(t['elevation_m'],t['valid']),'depression':grid_json(t['depression_m'],t['valid']),'candidates':candidates,'source':m,'warning':'DSM 30 m: depresiones candidatas, no ubicaciones constructivas. D8 sin ruta sobre superficies planas.'}

class Scenario(BaseModel):
    model_config=ConfigDict(extra='forbid',allow_inf_nan=False)
    rain_mm_h:float=Field(ge=0,le=300);duration_h:float=Field(gt=0,le=24);antecedent_mm:float=Field(ge=0,le=2000)

@app.post('/api/v1/predictions')
def predict(s:Scenario):
    t,tr,m=load();valid=t['valid']; h,w=valid.shape
    if not (DATA/'model.joblib').exists() or not (DATA/'model_report.json').exists():raise HTTPException(409,'No existe modelo entrenado con eventos observados. Usa la capa topográfica, no una predicción IA ficticia.')
    import joblib
    report=json.loads((DATA/'model_report.json').read_text(encoding='utf8'))
    if report.get('dem_sha256')!=m['processed_sha256']:raise HTTPException(409,'Modelo y DEM incompatibles')
    if report.get('model_sha256')!=sha(DATA/'model.joblib'):raise HTTPException(409,'Hash de modelo incompatible')
    model=joblib.load(DATA/'model.joblib') # only artifacts generated locally; do not upload pickles
    x=features(t,s.rain_mm_h,s.duration_h,s.antecedent_mm);p=np.full(valid.shape,np.nan);p[valid]=model.predict_proba(x[valid])[:,1]
    return {'georef':georef(tr,h,w),'score':grid_json(p,valid),'model':report['winner'],'validation':report,'warning':'Puntuación no calibrada; no es alerta oficial ni probabilidad verificada.'}

class Design(Scenario):
    area_m2:float=Field(gt=0,le=1e8);runoff_fraction:float=Field(ge=0,le=1);outlet_lps:float|None=Field(default=None,ge=0,le=1e6);existing_lps:float=Field(ge=0,le=1e6);loss:float=Field(ge=0,le=1);head_m:float=Field(gt=0,le=1);max_count:int=Field(default=6,ge=1,le=12)

@app.post('/api/v1/interventions')
def design(s:Design):
    if s.outlet_lps is None:raise HTTPException(422,'Capacidad receptora desconocida: introduce un escenario explícitamente hipotético. No se infiere desde satélite.')
    return alternatives(s.area_m2,s.rain_mm_h,s.duration_h,s.runoff_fraction,s.outlet_lps,s.existing_lps,s.loss,s.head_m,s.max_count)

@app.get('/api/v1/weather')
def weather():
    from datetime import datetime,timezone
    try:
        r=requests.get('https://api.open-meteo.com/v1/forecast',params={'latitude':-5.19,'longitude':-80.63,'hourly':'precipitation','timezone':'UTC','forecast_days':2},timeout=(4,12));r.raise_for_status();v=r.json();now=datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M');h=v['hourly'];rows=[{'time_utc':t,'precipitation_mm':p} for t,p in zip(h['time'],h['precipitation']) if t>=now][:24]
        if not rows or any(row['precipitation_mm'] is None for row in rows):raise ValueError('Pronóstico incompleto')
        return {'kind':'forecast','source':'Open-Meteo','retrieved_at':datetime.now(timezone.utc).isoformat(),'rows':rows,'note':'Precipitación acumulada durante la hora precedente; no observación en vivo.'}
    except (requests.RequestException,ValueError,KeyError) as e:raise HTTPException(503,'Fuente meteorológica no disponible; modo experimental sigue operativo') from e

# Actual DSM-linked sector screening; preserves the existing experimental laboratory.
from territory import register
register(app,load)
@app.get('/territorio',include_in_schema=False)
def territory_page():return FileResponse(ROOT/'static'/'territory.html')

from history_api import register as register_history
register_history(app,load)

from screening_api import register as register_screening
register_screening(app,load)

from routing_api import register as register_routing
register_routing(app,load)
