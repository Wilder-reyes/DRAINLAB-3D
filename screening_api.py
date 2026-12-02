"""Read-only decision support: automatic forecast screening; no operational alert validation."""
from datetime import datetime, timedelta, timezone
from functools import lru_cache
import json
import threading
import time
import numpy as np
import requests
from fastapi import HTTPException, Query
from data_pipeline import DATA, sha
from sector_model import balance


def forecast(now=None, get=requests.get):
    now=now or datetime.now(timezone.utc)
    # Open-Meteo hourly precipitation denotes the preceding hour. Exclude partial first hour.
    start=now.replace(minute=0,second=0,microsecond=0)
    if start<now:start+=timedelta(hours=1)
    ends=[start+timedelta(hours=i) for i in range(1,25)]
    r=get('https://api.open-meteo.com/v1/forecast',params={'latitude':-5.19,'longitude':-80.63,'hourly':'precipitation','timezone':'UTC','forecast_days':3},timeout=(4,12));r.raise_for_status();payload=r.json()
    if payload.get('utc_offset_seconds')!=0 or payload['hourly_units']['precipitation']!='mm':raise ValueError('Unexpected weather units/timezone')
    h=payload['hourly']; ts=h['time']; p=h['precipitation']
    if len(ts)!=len(p) or len(set(ts))!=len(ts):raise ValueError('Invalid forecast timestamps')
    values=dict(zip(ts,p)); rain=np.array([values.get(t.strftime('%Y-%m-%dT%H:%M'),np.nan) for t in ends],float)
    if not np.isfinite(rain).all() or (rain<0).any():raise ValueError('Incomplete/invalid forecast')
    return {'source':'Open-Meteo','kind':'forecast_not_observation','retrieved_at':now.isoformat(),'window_start_utc':start.isoformat(),'window_end_utc':ends[-1].isoformat(),'precipitation_mm':rain.tolist(),'spatial_scope':'Single forecast point; uniform regional forcing assumed','model_issued_at':None}


def screen(sectors, weather):
    bs=[b for b in sectors if b['built_fraction']>=.2 and b['water_wetland_fraction']<.2 and b['contributing_area_proxy_m2']>=3600]
    if not bs:return []
    a=np.array([b['contributing_area_proxy_m2'] for b in bs]);c=np.array([b['storage_to_spill_m3'] for b in bs]);u=np.array([b['built_fraction'] for b in bs]); rain=np.asarray(weather['precipitation_mm'],float)
    if rain.shape!=(24,):raise ValueError('Expected 24 complete hourly totals')
    # Scenarios, not confidence bounds. No existing drain capacity is inferred.
    k=np.clip(.25+.5*u,0,1); low=balance(rain,a,c,np.clip(k-.15,0,1),a*4/3600,0,3600); high=balance(rain,a,c,np.clip(k+.15,0,1),0,c*.5,3600)
    out=[]
    for i,b in enumerate(bs):
        out.append({'sector_id':b['id'],'lon':b['lon'],'lat':b['lat'],'built_fraction':b['built_fraction'],'area_proxy_m2':float(a[i]),'storage_proxy_m3':float(c[i]),'stress_spill_m3':float(high['spill_m3'][i]),'hypothetical_drain_spill_m3':float(low['spill_m3'][i]),'stress_inflow_m3':float(high['inflow_m3'][i]),'flood_probability':None,'construction_ready':False,'outlet_verified':False,'action':'Evaluate surface capture and a viable receiver; field verification required.'})
    return sorted(out,key=lambda b:(-b['stress_spill_m3'],-b['built_fraction'],b['sector_id']))


def register(app,load):
    @lru_cache(maxsize=1)
    def cached(stamp):return json.loads((DATA/'sector_features.json').read_text(encoding='utf8'))
    def sectors():
        p=DATA/'sector_features.json'
        if not p.exists():raise HTTPException(409,'Missing sector features; run sector_model.py')
        r=cached(p.stat().st_mtime_ns);_,_,m=load()
        if r['dem_sha256']!=m['processed_sha256']:raise HTTPException(409,'Sector/DEM mismatch')
        return r
    lock=threading.Lock(); last={'weather':None,'time':0.,'error':False}
    def current():
        with lock:
            if time.monotonic()-last['time']>=900 or last['weather'] is None and not last['error']:
                try:last.update(weather=forecast(),error=False,time=time.monotonic())
                except (requests.RequestException,ValueError,KeyError,TypeError,AttributeError):last.update(weather=None,error=True,time=time.monotonic())
            return last['weather']
    @app.get('/api/v1/meteorology/imerg-audit')
    def imerg_audit():
        p=DATA/'imerg_report.json';s=DATA/'imerg_series.csv'
        if not p.exists() or not s.exists():raise HTTPException(409,'IMERG not processed')
        r=json.loads(p.read_text(encoding='utf8'))
        if r['series_sha256']!=sha(s):raise HTTPException(409,'IMERG series hash mismatch')
        return r
    @app.get('/api/v1/capture-candidates')
    def candidates(limit:int=Query(100,ge=1,le=2000)):
        r=sectors(); bs=[b for b in r['sectors'] if b['built_fraction']>=.2 and b['water_wetland_fraction']<.2 and b['contributing_area_proxy_m2']>=3600]
        return {'status':'geometric_candidates_not_verified_inlets','total':len(bs),'sectors':[{**b,'construction_ready':False,'outlet_verified':False} for b in bs[:limit]],'note':r['note']}
    @app.get('/api/v1/preventive-screening')
    def preventive(limit:int=Query(100,ge=1,le=2000)):
        r=sectors(); w=current()
        if w is None:return {'status':'data_unavailable','operationally_validated':False,'alerts':[],'reason':'No current complete forecast; no historical substitute.'}
        rows=screen(r['sectors'],w)
        return {'status':'experimental_physical_screening','operationally_validated':False,'forecast':w,'alerts':[],'total_candidates':len(rows),'sectors':rows[:limit],'assumptions':'Regional uniform forecast; two hypothetical independent storage scenarios. No observed current water level, verified drainage network, spatial routing, or calibrated alerts. Absence of simulated spill is not safety.'}
    @app.get('/api/v1/model/emulator-evaluation')
    def emulator():
        p=DATA/'emulator_report.json'
        if not p.exists():raise HTTPException(409,'Experimental evaluation not generated')
        return json.loads(p.read_text(encoding='utf8'))
