from datetime import datetime,timedelta,timezone
from functools import lru_cache
from threading import Lock
import numpy as np
from fastapi import HTTPException
from typing import Literal
from shapely.geometry import Polygon,mapping
from .geo import CAT,tile
from .meteorology import archived,fetch_open_meteo,DataUnavailable,parse_open_meteo
from .state_api import app,Query
import httpx

UTC=timezone.utc
ARCHIVE_START=datetime(2026,11,27,22,tzinfo=UTC)
PROFILE=dict(porosity=.45,residual_theta=.05,ksat_mm_h=20.,impervious_fraction=.4,manning_n=.05,effective_layer_m=.15,provenance='scenario_assumption')
SEEDS=(0.,20.)
GATE=Lock()

def live_weather(start,lon,lat):
    import gfs110
    errors=[]
    try:
        raw,soil,meta=gfs110.weather(((lon,lat),),start,6)
        rain=np.repeat(raw[:,0]/2,2)
        loc=meta['locations'][0]
        return dict(provider=meta['provider'],kind=meta['kind'],start_utc=start.isoformat(),warmup_start_utc=meta['soil_time_utc'],antecedent_mm=rain[:48].tolist(),forecast_mm=rain[48:].tolist(),theta_m3_m3=soil[0],soil_time_utc=meta['soil_time_utc'],soil_layer='0–10 cm',source_cell_lon_lat=[loc['source_lon'],loc['source_lat']],temporal_disaggregation='hourly GFS sum split equally; no observed half-hour rain',spatial_assumption='nearest native 0.25 degree cell uniformly applied across local domain',source_url=meta['source_url'],model_run_utc=meta['model_run_utc'],forecast_model_run_utc=meta['forecast_model_run_utc'],cycle_strategy=meta['cycle_strategy'],retrieved_utc=meta['retrieved_at_utc'],provenance=meta['provenance'])
    except gfs110.Unavailable as e:
        errors.append('NOAA GFS: '+str(e)[:200])
    for path,key,parser,provider in [
        ('forecast','soil_moisture_0_to_1cm','forecast','Open-Meteo'),
        ('ecmwf','soil_moisture_0_to_7cm','history','Open-Meteo ECMWF IFS')
    ]:
        url='https://api.open-meteo.com/v1/'+path
        params={'latitude':lat,'longitude':lon,'hourly':'precipitation,'+key,'timezone':'GMT','precipitation_unit':'mm','past_days':2,'forecast_days':2}
        try:
            with httpx.Client(timeout=12,follow_redirects=False,headers={'Accept':'application/json','User-Agent':'DRAINLAB-Research/1.09'}) as c:
                r=c.get(url,params=params);r.raise_for_status()
                if len(r.content)>2000000:raise DataUnavailable('Respuesta demasiado grande')
                w=parse_open_meteo(r.json(),start,lon,lat,parser)
            w.update(provider=provider,kind='numerical_weather_forecast',retrieved_utc=datetime.now(UTC).isoformat(),source_url=url)
            return w
        except httpx.HTTPStatusError as e:
            errors.append(path+': HTTP '+str(e.response.status_code))
        except httpx.HTTPError as e:
            errors.append(path+': '+type(e).__name__)
        except (ValueError,TypeError) as e:
            errors.append(path+': '+str(e)[:200])
    raise DataUnavailable('Fuente meteorológica incompleta: '+'; '.join(errors)+'. No se usan valores inventados.')

def prepare(zone,mode,start,fetcher=live_weather):
    if zone not in CAT:raise DataUnavailable('Zona sin topografía compatible')
    _,_,_,_,c=tile(zone)
    lon,lat=map(float,c.mean((0,1)))
    w=archived(start,lon,lat) if mode=='archive' else fetcher(start,lon,lat)
    theta=float(w['theta_m3_m3'])
    if not PROFILE['residual_theta']<=theta<=PROFILE['porosity']:
        raise DataUnavailable('Humedad del proveedor fuera del perfil hidráulico experimental; no se recorta')
    prior=np.asarray(w['antecedent_mm'],dtype=float);rain=np.asarray(w['forecast_mm'],dtype=float)
    if prior.shape!=(48,) or rain.shape!=(12,) or not np.isfinite(prior).all() or not np.isfinite(rain).all() or min(prior.min(),rain.min())<0 or prior.sum()>500 or rain.sum()>180:
        raise DataUnavailable('Lluvia incompleta o fuera del rango ensayado')
    g=mapping(Polygon([c[12,12],c[12,34],c[34,34],c[34,12]]))
    scenarios=[]
    for seed in SEEDS:
        q=Query(geometry=g,mode='custom',engine='hybrid_state_candidate',boundary='closed_experimental',rain_mm_per_30min=rain.tolist(),initial=dict(soil=dict(PROFILE,theta_m3_m3=theta),surface_depth_mm=seed,surface_provenance='scenario_assumption',antecedent_rain_mm_per_30min=prior.tolist(),antecedent_provenance='caller_supplied_estimate',initial_flux='rest_assumption'))
        scenarios.append({'seed_mm':seed,'request':q.model_dump(mode='json')})
    return {'version':'1.09-research','zone':zone,'mode':mode,'start_utc':start.isoformat(),'weather':w,'rain_mm':float(rain.sum()),'antecedent_mm':float(prior.sum()),'soil_theta_m3_m3':theta,'soil_profile':PROFILE,'scenarios':scenarios,'research_only':True,'regional_validation_passed':False,'initial_surface_observed':False,'warning':'Estado inicial reconstruido durante 24 h desde dos semillas hipotéticas (0 y 20 mm); no son límites de incertidumbre ni observaciones. Propiedades hidráulicas y flujo inicial hipotéticos no calibrados. Dominio cerrado, sin drenaje ni evapotranspiración. Meteorología de resolución nativa, uniforme en dominio local. No es pronóstico operativo.'}

@lru_cache(maxsize=8)
def cached(zone,mode,start,bucket):
    return prepare(zone,mode,start)

@app.get('/api/v109/inputs')
def inputs(zone:Literal['piura','veintiseis-de-octubre'],mode:Literal['live','archive']='live'):
    now=datetime.now(UTC)
    start=ARCHIVE_START if mode=='archive' else now.replace(minute=0,second=0,microsecond=0)+timedelta(hours=1)
    try:
        with GATE:
            return cached(zone,mode,start,0 if mode=='archive' else int(now.timestamp()//300))
    except (DataUnavailable,ValueError) as e:
        raise HTTPException(503,str(e)) from e
