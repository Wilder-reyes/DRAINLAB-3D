"""Versioned read-only connected screening and official context, no alert claim."""
from functools import lru_cache
import json
import threading,time
import numpy as np
import requests
from fastapi import HTTPException,Query
from data_pipeline import DATA,sha
from routed import route
from screening_api import forecast


def register(app,load):
    @lru_cache(maxsize=1)
    def cached(stamps,digest):
        try:
            p=DATA/'routed_network.npz';m=json.loads((DATA/'routed_manifest.json').read_text());c=DATA/'exposure_context.json';cm=json.loads((DATA/'exposure_manifest.json').read_text());e=json.loads(c.read_text());f=json.loads((DATA/'sector_features.json').read_text())
            if m['dem_sha256']!=digest or f['dem_sha256']!=digest or e['dem_sha256']!=digest or sha(p)!=m['network_sha256'] or e['network_sha256']!=m['network_sha256'] or cm['network_sha256']!=m['network_sha256'] or sha(c)!=cm['context_sha256']:raise ValueError('Data provenance mismatch')
            with np.load(p,allow_pickle=False) as v:n={k:v[k] for k in v.files}
            sectors={int(b['id']):b for b in f['sectors']}
            if set(sectors)!=set(range(1,len(n['area']))) or any(int(n['groups'][b['row'],b['col']])!=i for i,b in sectors.items()):raise ValueError('Sector IDs mismatch')
            return n,m,e,sectors
        except (OSError,ValueError,KeyError,IndexError) as exc:raise HTTPException(409,'Missing or incompatible routing data') from exc
    def get():
        _,_,meta=load();paths=['routed_network.npz','routed_manifest.json','exposure_context.json','exposure_manifest.json','sector_features.json']
        try:stamps=tuple((DATA/p).stat().st_mtime_ns for p in paths)
        except OSError as exc:raise HTTPException(409,'Build routed.py and exposure.py first') from exc
        return cached(stamps,meta['processed_sha256'])
    @app.get('/api/v1/routing/summary')
    def summary():
        _,m,e,_=get();return {'network':m,'context_summary':e['summary'],'susceptibility_codes':e['susceptibility_codes'],'districts':e['districts'],'context_warning':e['warning'],'operationally_validated':False}
    @app.get('/api/v1/routing/sectors/{sector_id}')
    def sector(sector_id:int):
        n,m,e,s=get()
        if sector_id not in s:raise HTTPException(404,'Unknown sector')
        return {'sector':s[sector_id],'routed_area_m2':float(n['area'][sector_id]),'downstream_sector_id':int(n['downstream'][sector_id]) or None,'storage_proxy_m3':float(n['storage'][sector_id]),'official_context':e['sectors'][str(sector_id)],'construction_ready':False,'outlet_verified':False,'flood_probability':None,'warning':m['warning']}
    @app.get('/api/v1/routing/evaluation')
    def evaluation():
        _,m,_,_=get()
        try:
            r=json.loads((DATA/'routing_evaluation.json').read_text());p=DATA/'imerg_series.csv'
            if r['network_sha256']!=m['network_sha256'] or r['imerg_series_sha256']!=sha(p):raise ValueError('Evaluation mismatch')
            return r
        except (OSError,ValueError,KeyError) as exc:raise HTTPException(409,'Evaluation missing or incompatible') from exc
    lock=threading.Lock();last={'value':None,'time':None}
    @app.get('/api/v1/routing/screening')
    def screening(limit:int=Query(100,ge=1,le=2000)):
        n,m,e,s=get()
        with lock:
            if last['time'] is None or time.monotonic()-last['time']>=900:
                try:last['value']=forecast()
                except (requests.RequestException,ValueError,KeyError,TypeError,AttributeError):last['value']=None
                last['time']=time.monotonic()
            w=last['value']
        if w is None:return {'status':'data_unavailable','alerts':[],'operationally_validated':False}
        # Unknown infrastructure: no assumed functioning drain. Two runoff scenarios, not confidence intervals.
        rows=[];rain=w['precipitation_mm'];lo=route(n,rain,.35,dt_s=3600);hi=route(n,rain,.85,dt_s=3600)
        for i,b in s.items():
            if b['built_fraction']<.2 or b['water_wetland_fraction']>=.2 or n['area'][i]<3600:continue
            rows.append({'sector_id':i,'lon':b['lon'],'lat':b['lat'],'routed_area_m2':float(n['area'][i]),'peak_storage_low_runoff_m3':float(lo['peak_storage_m3'][i]),'peak_storage_high_runoff_m3':float(hi['peak_storage_m3'][i]),'through_spill_high_runoff_m3':float(hi['through_spill_m3'][i]),'official_context':e['sectors'][str(i)],'flood_probability':None,'construction_ready':False,'outlet_verified':False})
        rows.sort(key=lambda r:(-r['through_spill_high_runoff_m3'],-r['peak_storage_high_runoff_m3'],r['sector_id']))
        return {'status':'experimental_connected_screening','operationally_validated':False,'forecast':w,'alerts':[],'total_candidates':len(rows),'sectors':rows[:limit],'warning':'Uniform forecast, hypothetical runoff 0.35/0.85, empty initial storage, no credited drainage, instantaneous spill transfer. No validated alerts, street depths or actual inundated area. Context is official scenario classification, not independent truth.'}
