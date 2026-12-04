"""DRAINLAB v0.55. Time-stamped weather forcing, NASA history, bounded local CNN-GRU.
Research-only pluvial forecasts. The archived satellite observations are not depths.
"""
import base64,hashlib,json,zlib,math,time,os
from datetime import date,datetime,timedelta,timezone
from pathlib import Path
from threading import Lock
from functools import lru_cache
from collections import deque
from typing import Literal
import numpy as np
import requests
from fastapi import APIRouter,HTTPException,Query
from pydantic import BaseModel,Field,ConfigDict,model_validator
from rasterio.warp import transform
from metro_api import domain,encode
from regional_api import terrain
from surface import simulate as route
from antecedent import bucket
from ai_runtime import infer
from research_api import candidate_passed
from smap_archive import initial_soil

router=APIRouter(prefix='/api/v7',tags=['Weather-driven research forecasts'])
UTC=timezone.utc;PERU=timezone(timedelta(hours=-5))
LON=np.array([-80.75,-80.65,-80.55]);LAT=np.array([-5.25,-5.15])
POINTS=tuple((float(x),float(y)) for x in LON for y in LAT)
CACHE=Path(__file__).parent/'data'/'imerg_hourly'
GATE=Lock();QUOTA_LOCK=Lock();calls=deque();BACKOFF={};MET_CACHE={};MET_LOCK=Lock()
FORECAST='https://api.open-meteo.com/v1/forecast'
ARCHIVE='https://archive-api.open-meteo.com/v1/archive'
ATTRIBUTION='Weather data by Open-Meteo (https://open-meteo.com/); numerical weather models or reanalysis, not station readings.'
LIMITATION='Experimental pluvial screening, not an official warning. Weather forcing has kilometre-scale resolution; no surveyed drainage network, river stage or upstream inflow.'
def now():return datetime.now(UTC)
def iso(t):return t.isoformat()
def local_start(d):return datetime.combine(d,datetime.min.time(),PERU).astimezone(UTC)
def key(t):return t.astimezone(UTC).strftime('%Y-%m-%dT%H:%M')
def rounded_point(lon,lat):return (round(float(lon),4),round(float(lat),4))
def num(v):
    try:return float(v) if v is not None and math.isfinite(float(v)) else None
    except (TypeError,ValueError):return None
def point_grid(z,tr,crs,points):
    rr,cc=np.indices(z.shape);xx=tr.c+tr.a*(cc+.5)+tr.b*(rr+.5);yy=tr.f+tr.d*(cc+.5)+tr.e*(rr+.5)
    x,y=transform(crs,'EPSG:4326',xx.ravel().tolist(),yy.ravel().tolist())
    x=np.asarray(x);y=np.asarray(y);p=np.asarray(points)
    # Nearest native precipitation point, not fictional fine-resolution weather.
    dist=((x[:,None]-p[None,:,0])*np.cos(np.deg2rad(y[:,None])))**2+(y[:,None]-p[None,:,1])**2
    return np.argmin(dist,axis=1).reshape(z.shape).astype('int64')
@lru_cache(maxsize=3)
def archive_block(year):
    p=CACHE/f'imerg_{year}.json'
    if not p.exists():raise ValueError('NASA IMERG archive not installed')
    j=json.loads(p.read_text());raw=zlib.decompress(base64.b64decode(j['data'],validate=True))
    if hashlib.sha256(raw).hexdigest()!=j['raw_sha256'] or len(raw)!=j['hours']*12:raise RuntimeError('IMERG archive integrity mismatch')
    a=np.frombuffer(raw,dtype='<u2').reshape(j['hours'],6)
    return datetime.fromisoformat(j['start']),a,j
def archive_slice(start,hours,prior=24,points=POINTS):
    try:t,a,j=archive_block(start.year)
    except ValueError as e:raise HTTPException(404,str(e))
    i=int((start-t).total_seconds()/3600);lo=i-prior;hi=i+hours
    if lo<0 or hi>len(a):raise HTTPException(422,'No hay cobertura completa de IMERG para fecha, horizonte y 24 h antecedentes. Seleccione otra fecha o reanálisis explícito.')
    if any(not(-80.8001<=x<=-80.4999 and -5.3001<=y<=-5.0999) for x,y in points):raise HTTPException(422,'El archivo IMERG aportado cubre únicamente el entorno metropolitano, no toda Piura.')
    p=np.array(POINTS);indices=[int(np.argmin(((p-np.array(q))**2).sum(1))) for q in points]
    v=a[lo:hi,indices]
    if (v==65535).any():
        missing=[(start-timedelta(hours=prior)+timedelta(hours=int(k))).astimezone(PERU).isoformat() for k in np.flatnonzero((v==65535).any(axis=1))]
        raise HTTPException(422,f'IMERG incompleto: {len(missing)}/{prior+hours} horas faltantes. No se sustituyen por cero. Selecciona explícitamente reanálisis ECMWF IFS o recupera los datos NASA.')
    return v.astype(float)/200.,{'kind':'satellite_precipitation_estimate','provider':'NASA GPM IMERG V07B Final' if start.year<2026 else 'NASA GPM IMERG V07C Late','source_archive_sha256':j['source_sha256'],'archive_hash':j['raw_sha256'],'units':'mm/hour accumulation','native_resolution':'0.1 degree','temperature_available':False,'soil_moisture_available':False}
@lru_cache(maxsize=1)
def history_catalog():
    results=[]
    for y in (2017,2023,2026):
        t,a,j=archive_block(y);d=t.astimezone(PERU).date()
        last=(t+timedelta(hours=len(a))).astimezone(PERU).date()
        while d<=last:
            start=local_start(d);i=int((start-t).total_seconds()/3600)
            if i>=24 and i+24<=len(a) and (a[i-24:i+24]!=65535).all():results.append(d.isoformat())
            d+=timedelta(days=1)
    return results
@router.get('/history/dates')
def dates():return {'dates':history_catalog(),'timezone':'America/Lima','required_antecedent_hours':24,'sources':['NASA IMERG 2017/2023 Final','NASA IMERG 2026 Late'],'observed_snapshot_dates':{'2017-04-02':'2017','2023-03-22':'2023','2026-11-29':'2026'},'warning':'Available dates have complete precipitation and antecedent coverage; archived masks have independent acquisition times. Rainfall estimate does not prove flooding.'}
@router.get('/history/coverage')
def history_coverage(day:date,hours:int=24,start_hour:int=0):
    if not 0<=start_hour<=23:raise HTTPException(422,'Hora inicial entre 0 y 23')
    if hours not in (6,12,24):raise HTTPException(422,'Horizonte 6, 12 o 24 h')
    start=local_start(day)+timedelta(hours=start_hour);begin=start-timedelta(hours=24)
    required=24+hours;missing=[];archive_hash=None
    try:
        t,a,j=archive_block(start.year);archive_hash=j['raw_sha256']
        for k in range(required):
            stamp=begin+timedelta(hours=k);i=int((stamp-t).total_seconds()/3600)
            if i<0 or i>=len(a) or (a[i]==65535).any():missing.append(stamp.astimezone(PERU).isoformat())
    except ValueError:
        missing=[(begin+timedelta(hours=k)).astimezone(PERU).isoformat() for k in range(required)]
    return {'source':'NASA GPM IMERG local archive','scope':'entorno metropolitano, seis celdas nativas','status':'complete' if not missing else 'incomplete','required_hours':required,'available_hours':required-len(missing),'missing_hours_local':missing,'archive_sha256':archive_hash,'antecedent_hours':24,'start_local':start.astimezone(PERU).isoformat(),'end_local':(start+timedelta(hours=hours)).astimezone(PERU).isoformat()}

@lru_cache(maxsize=12)
def explicit_reanalysis(points,start,hours):
    # One declared model, no blending with IMERG or zero-filling; UTC hourly interval ends.
    prior=24;begin=start-timedelta(hours=prior)
    params={'latitude':','.join(str(p[1]) for p in points),'longitude':','.join(str(p[0]) for p in points),'timezone':'GMT','precipitation_unit':'mm','cell_selection':'nearest','models':'ecmwf_ifs','hourly':'precipitation','start_date':begin.date().isoformat(),'end_date':(start+timedelta(hours=hours)).date().isoformat()}
    data=request_weather(ARCHIVE,params);retrieved=now()
    rain,soil,locations=parse_weather(data,points,start,hours,prior,'reanalysis',retrieved)
    if rain.shape!=(prior+hours,len(points)) or not np.isfinite(rain).all():raise HTTPException(503,'Reanálisis incompleto; cálculo bloqueado')
    return rain,[None]*len(points),{'kind':'historical_weather_reanalysis','provider':'ECMWF IFS / Open-Meteo (reanálisis modelado)','model':'ecmwf_ifs','source_url':ARCHIVE,'retrieved_at_utc':iso(retrieved),'attribution':ATTRIBUTION,'locations':locations,'antecedent_hours':prior,'hour_start_utc':[iso(start+timedelta(hours=i)) for i in range(hours)],'forcing_sha256':hashlib.sha256(np.asarray(rain,dtype='<f8').tobytes()).hexdigest(),'warning':'Reconstrucción con lluvia modelada ECMWF IFS, no medición satelital ni de estación. Humedad inicial no disponible. Sin mezcla ni sustitución automática de IMERG.'}

def quota():
    t=time.monotonic()
    with QUOTA_LOCK:
        while calls and t-calls[0]>=60:calls.popleft()
        if len(calls)>=20:raise HTTPException(429,'Límite de consultas meteorológicas; reintente.')
        calls.append(t)
def request_weather(url,params):
    if time.monotonic()<BACKOFF.get(url,0):raise HTTPException(503,'Fuente temporalmente limitada; pausa de 15 minutos tras HTTP 429')
    quota()
    try:
        with requests.get(url,params=params,timeout=(5,12),stream=True,allow_redirects=False,headers={'Accept':'application/json','User-Agent':'DRAINLAB-Research/0.55'}) as r:
            if r.status_code==429:BACKOFF[url]=time.monotonic()+900
            if r.status_code!=200:raise HTTPException(503,f'Fuente meteorológica no disponible (HTTP {r.status_code}); no se sustituyen datos.')
            chunks=[];size=0
            for chunk in r.iter_content(16384):
                size+=len(chunk)
                if size>1500000:raise HTTPException(503,'Respuesta meteorológica demasiado grande')
                chunks.append(chunk)
        data=json.loads(b''.join(chunks))
    except (requests.RequestException,ValueError,UnicodeError) as e:raise HTTPException(503,'No se pudo consultar la fuente meteorológica; no se generaron predicciones artificiales') from e
    return data
def parse_weather(data,points,start,hours,prior,mode,retrieved_at):
    records=data if isinstance(data,list) else [data]
    if len(records)!=len(points):raise HTTPException(503,'Respuesta meteorológica incompleta')
    soil_key='soil_moisture_0_to_1cm' if mode=='forecast' else 'soil_moisture_0_to_7cm'
    begin=start-timedelta(hours=prior);starts=[begin+timedelta(hours=i) for i in range(prior+hours)]
    allrain=[];soil=[];stations=[]
    for point,r in zip(points,records):
        # Require explicit UTC and precipitation units. Open-Meteo timestamps end hourly precipitation intervals.
        if r.get('utc_offset_seconds')!=0 or r.get('hourly_units',{}).get('precipitation')!='mm':raise HTTPException(503,'Unidades/UTC meteorológico incompatibles')
        if abs(float(r.get('latitude',999))-point[1])>.25 or abs(float(r.get('longitude',999))-point[0])>.25:raise HTTPException(503,'Punto meteorológico devuelto fuera de tolerancia')
        h=r.get('hourly',{});ts=h.get('time',[])
        if len(ts)!=len(set(ts)) or ts!=sorted(ts):raise HTTPException(503,'Tiempos meteorológicos inválidos')
        index={t:i for i,t in enumerate(ts)}
        def get(k,t):
            a=h.get(k,[]);i=index.get(key(t))
            return num(a[i]) if i is not None and i<len(a) else None
        rain=[get('precipitation',t+timedelta(hours=1)) for t in starts]
        if any(x is None or not 0<=x<=160 for x in rain):raise HTTPException(503,'Lluvia horaria incompleta o fuera de rango: cálculo bloqueado')
        sm=get(soil_key,begin)
        if sm is not None and not 0<=sm<=1:sm=None
        soil.append(sm)
        cur=r.get('current',{}) if mode=='forecast' else {}
        ct=cur.get('time');current=None
        if ct:
            try:
                dt=datetime.fromisoformat(ct).replace(tzinfo=UTC)
                if abs((retrieved_at-dt).total_seconds())<=3*3600:
                    current={'time_utc':iso(dt),'temperature_c':num(cur.get('temperature_2m')),'humidity_pct':num(cur.get('relative_humidity_2m')),'precipitation_mm':num(cur.get('precipitation')),'wind_kmh':num(cur.get('wind_speed_10m')),'surface_pressure_hpa':num(cur.get('surface_pressure'))}
            except ValueError:pass
        allrain.append(rain)
        stations.append({'requested_lon':point[0],'requested_lat':point[1],'model_lon':r.get('longitude'),'model_lat':r.get('latitude'),'elevation_m':r.get('elevation'),'current':current,'initial_soil_m3_m3':sm,'soil_layer':soil_key,'antecedent_rain_mm':sum(rain[:prior]),'forecast_or_history_rain_mm':sum(rain[prior:]),'hourly_rain_mm':rain[prior:],'hourly_temperature_c':[get('temperature_2m',t) for t in starts[prior:]],'hourly_humidity_pct':[get('relative_humidity_2m',t) for t in starts[prior:]],'hourly_soil_m3_m3':[get(soil_key,t) for t in starts[prior:]]})
    return np.asarray(allrain,float).T,soil,stations
@lru_cache(maxsize=24)
def weather_cached(points,start,hours,prior,mode,cache_epoch):
    params={'latitude':','.join(str(p[1]) for p in points),'longitude':','.join(str(p[0]) for p in points),'timezone':'GMT','temperature_unit':'celsius','wind_speed_unit':'kmh','precipitation_unit':'mm','cell_selection':'nearest'}
    if mode=='forecast':
        params.update(hourly='precipitation,temperature_2m,relative_humidity_2m,soil_moisture_0_to_1cm',current='temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,surface_pressure',past_days=3,forecast_days=3);url=FORECAST
    else:
        params.update(hourly='precipitation,temperature_2m,relative_humidity_2m,soil_moisture_0_to_7cm',start_date=(start-timedelta(hours=prior)).date().isoformat(),end_date=(start+timedelta(hours=hours)).date().isoformat());url=ARCHIVE
    data=request_weather(url,params);retrieved=now()
    rain,soil,stations=parse_weather(data,points,start,hours,prior,mode,retrieved)
    return rain,soil,{'kind':'numerical_weather_forecast' if mode=='forecast' else 'historical_weather_reanalysis','provider':'Open-Meteo','source_url':url,'retrieved_at_utc':iso(retrieved),'attribution':ATTRIBUTION,'locations':stations,'hour_start_utc':[iso(start+timedelta(hours=i)) for i in range(hours)],'warning':'Current weather is a numerical estimate, not a live gauge. Temperature/humidity are displayed for context; soil moisture informs an uncalibrated bucket proxy. Precipitation drives the hydraulic calculation.'}
MET_URL='https://api.met.no/weatherapi/locationforecast/2.0/compact'
METAR_URL='https://aviationweather.gov/api/data/metar'
def parse_met(data,point,start,hours,retrieved):
    p=data['properties'];meta=p['meta'];units=meta['units']
    if units.get('precipitation_amount')!='mm' or units.get('air_temperature')!='celsius':raise ValueError('Unidades MET incompatibles')
    issue=datetime.fromisoformat(meta['updated_at'].replace('Z','+00:00'))
    if issue.tzinfo is None or not -3600<=(retrieved-issue).total_seconds()<=43200:raise ValueError('Pronóstico MET desactualizado')
    rows=p['timeseries'];idx={datetime.fromisoformat(x['time'].replace('Z','+00:00')):x['data'] for x in rows}
    if len(idx)!=len(rows):raise ValueError('Horas MET duplicadas')
    stamps=[start+timedelta(hours=i) for i in range(hours)]
    if any(t not in idx for t in stamps):raise ValueError('Horizonte MET incompleto')
    def instant(t,k):return num(idx[t].get('instant',{}).get('details',{}).get(k))
    rain=[num(idx[t].get('next_1_hours',{}).get('details',{}).get('precipitation_amount')) for t in stamps]
    if any(x is None or not 0<=x<=160 for x in rain):raise ValueError('Precipitación MET horaria incompleta')
    closest=min(idx,key=lambda t:abs((t-retrieved).total_seconds()))
    current=None
    if abs((closest-retrieved).total_seconds())<=7200:
        wind=instant(closest,'wind_speed')
        current={'time_utc':iso(closest),'temperature_c':instant(closest,'air_temperature'),'humidity_pct':instant(closest,'relative_humidity'),'wind_kmh':wind*3.6 if wind is not None else None,'surface_pressure_hpa':None,'sea_level_pressure_hpa':instant(closest,'air_pressure_at_sea_level'),'precipitation_mm':None}
    return rain,{'requested_lon':point[0],'requested_lat':point[1],'current':current,'initial_soil_m3_m3':None,'antecedent_rain_mm':None,'forecast_or_history_rain_mm':sum(rain),'hourly_rain_mm':rain,'hourly_temperature_c':[instant(t,'air_temperature') for t in stamps],'hourly_humidity_pct':[instant(t,'relative_humidity') for t in stamps],'issued_at_utc':iso(issue)}
def met_fetch(point):
    if os.getenv('DRAINLAB_MET_NO_ENABLED')!='1':raise HTTPException(503,'Alternativa MET Norway no habilitada por el responsable del proyecto.')
    from email.utils import parsedate_to_datetime
    point=tuple(round(float(x),4) for x in point)
    with MET_LOCK:
        saved=MET_CACHE.get(point);t=time.monotonic()
        if saved and t<saved[0]:return saved[1],saved[2]
        if t<BACKOFF.get(MET_URL,0):raise HTTPException(503,'MET Norway temporalmente limitado')
        quota()
        headers={'User-Agent':'DRAINLAB-Research/0.56 https://github.com/Wilder-reyes/DRAINLAB-3D','Accept':'application/json'}
        if saved and saved[3]:headers['If-Modified-Since']=saved[3]
        try:
            with requests.get(MET_URL,params={'lat':point[1],'lon':point[0]},headers=headers,timeout=(4,9),stream=True,allow_redirects=False) as r:
                if r.status_code==429:BACKOFF[MET_URL]=t+900
                if r.status_code==304 and saved:data=saved[1];retrieved=saved[2]
                else:
                    r.raise_for_status();parts=[];size=0
                    for chunk in r.iter_content(16384):
                        size+=len(chunk)
                        if size>1500000:raise ValueError('Respuesta MET excesiva')
                        parts.append(chunk)
                    data=json.loads(b''.join(parts));retrieved=now()
                ttl=10800.
                try:ttl=max(ttl,(parsedate_to_datetime(r.headers['Expires'])-now()).total_seconds())
                except (KeyError,TypeError,ValueError):pass
                last=r.headers.get('Last-Modified') or (saved[3] if saved else None)
        except (requests.RequestException,ValueError) as e:raise HTTPException(503,'Fuente alternativa MET no disponible') from e
        if len(MET_CACHE)>=256 and point not in MET_CACHE:
            expired=[p for p,v in MET_CACHE.items() if t>=v[0]]
            if expired:MET_CACHE.pop(expired[0])
            else:raise HTTPException(429,'Caché meteorológica ocupada, reintente más tarde')
        MET_CACHE[point]=(t+ttl,data,retrieved,last)
        return data,retrieved
def met_weather(points,start,hours):
    series=[];locations=[];retrievals=[]
    try:
        for p in points:
            data,retrieved=met_fetch(p);rain,loc=parse_met(data,p,start,hours,retrieved)
            series.append(rain);locations.append(loc);retrievals.append(retrieved)
    except (KeyError,TypeError,ValueError) as e:raise HTTPException(503,'Datos MET no compatibles o incompletos') from e
    return np.asarray(series,float).T,[None]*len(points),{'kind':'numerical_weather_forecast','provider':'MET Norway Locationforecast / CC BY 4.0','source_url':MET_URL,'attribution':'MET Norway, https://api.met.no/ · https://creativecommons.org/licenses/by/4.0/ · cálculos derivados por DRAINLAB','retrieved_at_utc':iso(min(retrievals)),'locations':locations,'antecedent_hours':0,'hour_start_utc':[iso(start+timedelta(hours=i)) for i in range(hours)],'warning':'Sin humedad del suelo ni lluvia antecedente: inicio seco hipotético. Temperatura de modelo, no estación.'}
def parse_metar(records,point,retrieved):
    valid=[]
    for row in records:
        if row.get('icaoId') not in ('SPUR','SPYL'):continue
        try:
            t=datetime.fromtimestamp(float(row['obsTime']),UTC);lon=float(row['lon']);lat=float(row['lat'])
            if not -300<=(retrieved-t).total_seconds()<=10800:continue
            d=111.2*math.hypot(lat-point[1],(lon-point[0])*math.cos(math.radians(point[1])))
            if d>80:continue
            temp=num(row.get('temp'));dew=num(row.get('dewp'));wind=num(row.get('wspd'))
            rh=None if temp is None or dew is None or not -80<temp<60 or not -100<dew<=temp+1 else min(100.,100.*math.exp(17.625*dew/(243.04+dew)-17.625*temp/(243.04+temp)))
            valid.append((d,-t.timestamp(),{'station':row['icaoId'],'station_lon':lon,'station_lat':lat,'distance_km':round(d,1),'current':{'time_utc':iso(t),'temperature_c':temp,'humidity_pct':rh,'wind_kmh':wind*1.852 if wind is not None else None,'surface_pressure_hpa':None,'altimeter_hpa':num(row.get('altim')),'precipitation_mm':None},'initial_soil_m3_m3':None,'antecedent_rain_mm':None,'forecast_or_history_rain_mm':None}))
        except (ValueError,KeyError,TypeError,OverflowError):continue
    if not valid:raise HTTPException(503,'Sin estación METAR reciente a menos de 80 km')
    return min(valid,key=lambda x:(x[0],x[1]))[2]
@lru_cache(maxsize=2)
def metar_cached(epoch):
    records=request_weather(METAR_URL,{'ids':'SPUR,SPYL','format':'json','hours':3})
    if not isinstance(records,list):raise HTTPException(503,'Respuesta METAR inválida')
    return records,now()
def observed_weather(point,forecast_error):
    records,retrieved=metar_cached(int(time.time()//900));obs=parse_metar(records,point,retrieved)
    return {'kind':'station_observation_only','provider':'NOAA Aviation Weather Center / METAR','source_url':METAR_URL,'retrieved_at_utc':iso(retrieved),'locations':[obs],'forecast_available':False,'forecast_error':str(forecast_error),'warning':'Observación de estación aeroportuaria; no es pronóstico de lluvia. No se permite generar inundación futura sin precipitación prevista.'}

def weather(points,start,hours,mode):
    try:return weather_cached(tuple(points),start,hours,24,mode,int(time.time()//300) if mode=='forecast' else int(time.time()//86400))
    except HTTPException as e:
        if e.status_code==503 and mode=='forecast' and os.getenv('DRAINLAB_MET_NO_ENABLED')=='1':return met_weather(points,start,hours)
        raise
def next_hour():return now().replace(minute=0,second=0,microsecond=0)+timedelta(hours=1)
@router.get('/weather')
def current_weather(lon:float=Query(-80.632,ge=-82,le=-68),lat:float=Query(-5.194,ge=-19,le=0),hours:int=Query(6,ge=6,le=24)):
    if hours not in (6,12,24):raise HTTPException(422,'Horizonte 6, 12 o 24 h')
    p=rounded_point(lon,lat);start=next_hour()
    try:
        raw,_,meta=weather((p,),start,hours,'forecast')
        meta=dict(meta,hourly_rain_mm=raw[-hours:,0].tolist())
    except HTTPException as e:
        if e.status_code!=503:raise
        meta=observed_weather(p,e.detail)
    if meta.get('kind')!='station_observation_only':
        try:
            records,retrieved=metar_cached(int(time.time()//900))
            meta=dict(meta,station_observation=parse_metar(records,p,retrieved))
        except HTTPException:pass
    return dict(meta,start_utc=iso(start),end_utc=iso(start+timedelta(hours=hours)),timezone='America/Lima')
class Prediction(BaseModel):
    compare:bool=False
    model_config=ConfigDict(extra='forbid',allow_inf_nan=False)
    mode:Literal['forecast','imerg','reanalysis']='forecast'
    scope:Literal['metro','local']='metro'
    lon:float=Field(default=-80.632,ge=-82,le=-78)
    lat:float=Field(default=-5.194,ge=-19,le=0)
    day:date|None=None
    hours:Literal[6,12,24]=6
    @model_validator(mode='after')
    def validate_mode(self):
        if self.mode=='forecast' and self.day is not None:raise ValueError('La predicción usa la próxima hora, sin fecha histórica')
        if self.mode!='forecast' and (self.day is None or self.day>=now().astimezone(PERU).date() or self.day<date(1940,1,2)):raise ValueError('Seleccione una fecha histórica válida')
        if self.mode=='reanalysis' and self.day>now().astimezone(PERU).date()-timedelta(days=6):raise ValueError('El reanálisis tiene latencia: seleccione una fecha al menos seis días anterior; use IMERG si hay cobertura')
        return self
def stats(h,dx):
    return {'wet_km2':float((h>=.05).sum()*dx*dx/1e6),'critical_km2':float((h>=.3).sum()*dx*dx/1e6),'maximum_m':float(h.max()),'volume_m3':float(h.sum()*dx*dx)}
def physical(z,dx,raw,soil,grid,hours,prior=24,capture=None):
    if raw.shape!=(hours+prior,len(soil)) or not np.isfinite(raw).all() or np.any(raw<0) or (raw.sum(0)>1000).any():raise ValueError('Lluvia total fuera de límites de investigación')
    # Actual soil water content is not saturation; conversion is an explicitly hypothetical parameterization.
    f=[.5 if s is None else float(np.clip(s/.35,0,1)) for s in soil]
    effective=np.zeros_like(raw)
    for j,initial in enumerate(f):
        b=bucket(raw[:,j:j+1],initial_fraction=initial,interval_h=1.)
        effective[:,j]=.5*raw[:,j]+.5*b['effective'][:,0]
    h=np.zeros_like(z,dtype=float);frames=[encode(h)] if prior==0 else [];measure=[stats(h,dx)] if prior==0 else [];vol_in=vol_out=0.
    if capture is not None:
        capture['effective']=effective[prior:].copy()
        if prior==0:capture['initial']=h.copy()
    for i,r in enumerate(effective):
        out=route(z,r[None,:],grid,runoff=1.,roughness=.04,initial_m=h,dx=dx,interval_s=3600,step_s=60 if dx>=90 else 30,open_edge=True)
        h=out['end_depth_m'];vol_in+=out['runoff_input_m3'];vol_out+=out['boundary_loss_m3']
        if capture is not None and i==prior-1:capture['initial']=h.copy()
        if i>=prior-1:frames.append(encode(h));measure.append(stats(h,dx))
    mass=abs(vol_in-vol_out-h.sum()*dx*dx)/max(1,vol_in)
    if mass>1e-6 or len(frames)!=hours+1:raise RuntimeError('Balance temporal inválido')
    return frames,measure,mass,effective[prior:].tolist(),f
def ai_comparison(z,rain,grid,origin,hours):
    if hours!=6:return {'status':'not_applicable','reason':'CNN-GRU entrenada exclusivamente para 6 h'}
    if origin!='archived_dem':return {'status':'out_of_domain','reason':'Generalización a nuevos DEM no demostrada; se mantiene el modelo físico'}
    if not candidate_passed():return {'status':'gate_failed','reason':'No se aprobó la prueba sintética de superioridad'}
    half=np.repeat(np.asarray(rain)/2,2,axis=0)
    if np.max(half)>50 or np.max(half.sum(0))>160:return {'status':'out_of_training_range','reason':'Lluvia fuera de contrato de la CNN-GRU'}
    # The original model used a dry closed 24x24 patch, fixed runoff and roughness.
    # Do not splice its final residual into the open-boundary/warmed physical sequence.
    p=infer(z,half,grid,.65,.05,False,'candidate')
    return {'status':'experimental_shadow','model':'CNN-GRU residual 6h candidate (frozen weights)','selected_for_operational_alert':False,'empirical_validation_passed':False,'synthetic_gate_passed':True,'final_ai_frame':encode(p['ai']),'final_reference_frame':encode(p['physics']),'ai_metrics':stats(p['ai'],30.),'reference_metrics':stats(p['physics'],30.),'mass_error':p['mass_error'],'warning':'Comparación cerrada y seca de 6 h (k=0.65, n=0.05); no se mezcla con la secuencia física abierta con antecedentes. No es probabilidad de inundación.'}
@router.post('/forecast/scenario')
def forecast(s:Prediction):
    if not GATE.acquire(blocking=False):raise HTTPException(429,'Motor de predicción ocupado')
    try:
        start=next_hour() if s.mode=='forecast' else local_start(s.day)
        if s.scope=='metro':
            z,tr,meta=domain();dx=90.;crs='EPSG:32717';origin='archived_dem_90m';pts=POINTS
            domain_meta=dict(meta)
        else:
            p=rounded_point(s.lon,s.lat);z,tr,crs,source,origin=terrain(*p);dx=30.;pts=(p,)
            corner_xy=[tr*(0,0),tr*(z.shape[1],0),tr*(z.shape[1],z.shape[0]),tr*(0,z.shape[0])]
            x,y=transform(crs,'EPSG:4326',[a[0] for a in corner_xy],[a[1] for a in corner_xy])
            domain_meta=dict(shape=list(z.shape),cell_m=dx,corners=list(map(list,zip(x,y))),area_km2=z.size*dx*dx/1e6,source=source,dem_origin=origin)
        if s.mode=='imerg':
            raw,w=archive_slice(start,s.hours,points=pts);soil,smap=initial_soil(start,pts);w['smap']=smap;w.update(locations=[{'requested_lon':p[0],'requested_lat':p[1],'current':None,'initial_soil_m3_m3':soil[i],'antecedent_rain_mm':float(raw[:24,i].sum()),'forecast_or_history_rain_mm':float(raw[24:,i].sum()),'hourly_rain_mm':raw[24:,i].tolist()} for i,p in enumerate(pts)])
        else:raw,soil,w=weather(pts,start,s.hours,s.mode)
        grid=point_grid(z,tr,crs,pts)
        prior=int(w.get('antecedent_hours',24))
        capture={} if s.compare and s.scope=='local' else None
        frames,measures,mass,effective,f=physical(z,dx,raw,soil,grid,s.hours,prior=prior,capture=capture)
        comparison=None
        if capture is not None:
            from interventions import compare
            comparison=compare(z,dx,grid,capture,frames,measures)
        ai=ai_comparison(z,raw[prior:],grid,origin,s.hours) if s.scope=='local' else {'status':'not_applicable','reason':'CNN-GRU entrenada a 30 m/24x24, no se extrapola a malla 90 m'}
        from urban_api import mesh_payload
        return dict(domain_meta,comparison=comparison,terrain_mesh=mesh_payload(z,tr,crs),kind='forecast' if s.mode=='forecast' else 'historical_reconstruction',mode=s.mode,scope=s.scope,encoding='uint16_le_mm',frames=frames,times_h=list(range(s.hours+1)),metrics=measures,mass_relative_error=mass,weather=w,initial_soil_bucket_fraction=f,soil_assumption='0.35 m³/m³ reference / 0.5 when unavailable, uncalibrated; 50% pervious area and nominal 5 mm/h infiltration; antecedent hours: '+str(prior),effective_rain_mm=effective,start_utc=iso(start),end_utc=iso(start+timedelta(hours=s.hours)),timezone='America/Lima',ai=ai,solver='diffusive_wave_screening_open_boundary',warning=LIMITATION+(' 24 h antecedent precipitation warmup; initial state before warmup assumed dry. ' if prior else ' No antecedent precipitation or measured soil moisture; hypothetical dry initial state. ')+('Historical reconstruction is not an observed flood extent.' if s.mode!='forecast' else 'Conditional on meteorological forecast; no probabilistic flood skill established.'))
    except (ValueError,RuntimeError) as e:raise HTTPException(422,str(e)) from e
    finally:GATE.release()
