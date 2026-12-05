"""Bounded NOAA GFS GRIB2 reader for Piura. Public AWS source, no credentials."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime,timedelta,timezone
from email.utils import parsedate_to_datetime
from functools import lru_cache
from threading import Lock
import hashlib,re,time
import numpy as np
import requests
UTC=timezone.utc
ROOT='https://noaa-gfs-bdp-pds.s3.amazonaws.com'
ATTR='NOAA NCEP GFS / NOAA Open Data Dissemination (NODD)'
FIRST=datetime(2021,3,22,tzinfo=UTC)
LOCK=Lock()
# Native 0.25 degree grid; broad enough for the complete departmental bbox.
LONS=np.arange(-82.,-78.75+.001,.25)
LATS=np.arange(-6.75,-3.75+.001,.25)
class Unavailable(ValueError):pass

def cycle(start):
    t=start-timedelta(hours=32)
    return t.replace(hour=t.hour//6*6,minute=0,second=0,microsecond=0)
def url(run,lead):
    if not 0<=lead<=120:raise Unavailable('GFS lead outside hourly coverage')
    return f'{ROOT}/gfs.{run:%Y%m%d}/{run:%H}/atmos/gfs.t{run:%H}z.pgrb2.0p25.f{lead:03d}'
def get(u,limit,span=None):
    h={'User-Agent':'DRAINLAB-Research/1.10','Accept-Encoding':'identity'}
    if span is not None:h['Range']=f'bytes={span[0]}-{span[1]}'
    try:
        with requests.get(u,headers=h,timeout=(4,15),stream=True,allow_redirects=False) as r:
            r.raise_for_status()
            if span is not None and (r.status_code!=206 or not r.headers.get('Content-Range','').startswith(f'bytes {span[0]}-{span[1]}/')):raise Unavailable('GFS range response invalid')
            chunks=[];size=0
            for ch in r.iter_content(65536):
                size+=len(ch)
                if size>limit:raise Unavailable('GFS response exceeds safety cap')
                chunks.append(ch)
            blob=b''.join(chunks)
            if span is not None and size!=span[1]-span[0]+1:raise Unavailable('GFS truncated message')
            return blob,r.headers.get('Last-Modified')
    except requests.RequestException as e:raise Unavailable(f'GFS network: {type(e).__name__}') from e

def choose(idx,lead,kind):
    rows=[line.split(':') for line in idx.decode('ascii').splitlines() if line]
    candidates=[]
    for i,p in enumerate(rows[:-1]):
        if len(p)<6:continue
        if kind=='soil' and p[3:5]==['SOILW','0-0.1 m below ground']:
            candidates.append((0,i))
        elif kind=='rain' and p[3:5]==['APCP','surface']:
            m=re.fullmatch(r'(\d+)-(\d+) hour acc fcst',p[5])
            if m and int(m[2])==lead and int(m[1])<lead:
                candidates.append((lead-int(m[1]),i))
    if not candidates:raise Unavailable(f'GFS variable missing {kind} f{lead}')
    _,i=min(candidates)
    lo,hi=int(rows[i][1]),int(rows[i+1][1])-1
    if lo<0 or hi<lo or hi-lo+1>8_000_000:raise Unavailable('Invalid message offsets')
    return lo,hi

def decode(blob,run,lead,kind):
    import eccodes as ec
    gid=ec.codes_new_from_message(blob)
    try:
        g=lambda k:ec.codes_get(gid,k)
        if int(g('dataDate'))!=int(run.strftime('%Y%m%d')) or int(g('dataTime'))!=run.hour*100 or int(g('endStep'))!=lead:raise Unavailable('GRIB run/lead mismatch')
        if g('gridType')!='regular_ll' or int(g('Ni'))!=1440 or int(g('Nj'))!=721 or any(int(g(k)) for k in ('iScansNegatively','jScansPositively','jPointsAreConsecutive','alternativeRowScanning')):raise Unavailable('Unexpected native grid')
        if abs(float(g('latitudeOfFirstGridPointInDegrees'))-90)>1e-6 or abs(float(g('longitudeOfFirstGridPointInDegrees')))>1e-6:raise Unavailable('Unexpected native grid origin')
        if abs(float(g('iDirectionIncrementInDegrees'))-.25)>1e-6 or abs(float(g('jDirectionIncrementInDegrees'))-.25)>1e-6:raise Unavailable('Unexpected grid increments')
        if kind=='rain':
            if int(g('discipline'))!=0 or int(g('parameterCategory'))!=1 or int(g('parameterNumber'))!=8 or g('stepType')!='accum':raise Unavailable('Unexpected precipitation parameter')
            if g('units') not in ('kg m**-2','kg m-2','kg m^-2','mm'):raise Unavailable('Unexpected precipitation units '+str(g('units')))
        else:
            if int(g('discipline'))!=2 or int(g('parameterCategory'))!=0 or int(g('parameterNumber')) not in (9,192) or g('stepType')!='instant':raise Unavailable('Unexpected soil parameter '+str(g('shortName')))
            if g('units') not in ('m**3 m**-3','m3 m-3','m^3 m^-3','Proportion','Numeric','(0 - 1)','1','m**3/m**3'):raise Unavailable('Unexpected soil units '+str(g('units')))
        vals=ec.codes_get_values(gid).reshape(721,1440)
        rows=np.rint((90-LATS)/.25).astype(int);cols=np.rint((LONS%360)/.25).astype(int)
        v=vals[np.ix_(rows,cols)].copy()
        # Ocean soil can be masked; reject only sampled invalid land points later.
        v[(~np.isfinite(v))|(np.abs(v)>1e6)]=np.nan
        return int(g('startStep')),v
    finally:ec.codes_release(gid)

@lru_cache(maxsize=160)
def message(run,lead,kind):
    u=url(run,lead)
    idx,_=get(u+'.idx',2_000_000)
    span=choose(idx,lead,kind)
    blob,modified=get(u,span[1]-span[0]+1,span)
    if not modified:raise Unavailable('GFS publication metadata missing')
    m=parsedate_to_datetime(modified).astimezone(UTC)
    a,v=decode(blob,run,lead,kind)
    v.flags.writeable=False
    return a,v,m,{'url':u,'range':list(span),'sha256':hashlib.sha256(blob).hexdigest(),'last_modified':m.isoformat(),'start_step':a,'end_step':lead,'kind':kind}

def sample(a,points):
    out=[]
    for lon,lat in points:
        x=int(np.argmin(abs(LONS-lon)));y=int(np.argmin(abs(LATS-lat)))
        if abs(LONS[x]-lon)>.1250001 or abs(LATS[y]-lat)>.1250001:raise Unavailable('Punto fuera de cobertura GFS Piura')
        v=float(a[y,x])
        if not np.isfinite(v):raise Unavailable('Dato GFS faltante en celda seleccionada')
        out.append(v)
    return np.array(out)

def hourly(acc,first,last):
    result=[]
    for k in range(first,last+1):
        a,v=acc[k]
        if a==k-1:d=v
        elif k-1 in acc and acc[k-1][0]==a:d=v-acc[k-1][1]
        else:raise Unavailable('GFS accumulation reset incompatible')
        if np.any(d<-.001):raise Unavailable('Negative hourly rainfall')
        result.append(np.maximum(d,0))
    return np.stack(result)

def weather(points,start,hours,retro=False,reader=message):
    if start.tzinfo is None or start.minute or start.second or start.microsecond or hours not in (6,12,24):raise Unavailable('GFS time contract')
    start=start.astimezone(UTC);now=datetime.now(UTC)
    if retro and start+timedelta(hours=hours)>now:raise Unavailable('Retrospective horizon not completed')
    if not retro and abs((start-now).total_seconds())>7200:raise Unavailable('Live issue outside current hour')
    if len(points)<1 or len(points)>64:raise Unavailable('GFS point limit')
    run=cycle(start)
    if run<FIRST:raise Unavailable('No verified GFS archive for this date (AWS archive from 2021)')
    begin=start-timedelta(hours=24)
    first=int((begin-run).total_seconds()//3600)+1;last=first+24+hours-1
    # Include previous accumulation for the first hourly difference.
    keys=[(k,'rain') for k in range(first-1,last+1)]+[(first-1,'soil')]
    cutoff=begin if retro else now
    # one regional acquisition at a time, shared cached GRIB messages
    if not LOCK.acquire(timeout=2):raise Unavailable('GFS acquisition busy; retry later')
    try:
        with ThreadPoolExecutor(max_workers=4) as pool:
            rows=list(pool.map(lambda k:reader(run,*k),keys))
    finally:LOCK.release()
    if any(r[2]>cutoff for r in rows):raise Unavailable('GFS data published after cutoff')
    acc={k:(r[0],sample(r[1],points)) for (k,kind),r in zip(keys,rows) if kind=='rain'}
    raw=hourly(acc,first,last)
    soil=sample(rows[-1][1],points)
    # For live use a newer forecast cycle if its complete fields have been published.
    # The antecedent period and moisture stay on the earlier, coherent cycle.
    future_run=run; future_rows=[]; future_note='single fixed cycle'
    if not retro:
        t=now-timedelta(hours=8)
        recent=t.replace(hour=t.hour//6*6,minute=0,second=0,microsecond=0)
        if recent>run:
            k0=int((start-recent).total_seconds()//3600)
            try:
                with LOCK:
                    with ThreadPoolExecutor(max_workers=4) as pool:
                        trial=list(pool.map(lambda k:reader(recent,k,'rain'),range(k0,k0+hours+1)))
                if any(r[2]>now for r in trial):raise Unavailable('Future cycle not published at retrieval')
                a={k:(r[0],sample(r[1],points)) for k,r in zip(range(k0,k0+hours+1),trial)}
                next_rain=hourly(a,k0+1,k0+hours)
                raw=np.concatenate([raw[:24],next_rain])
                future_run=recent;future_rows=trial;future_note='antecedent and future use separately published GFS cycles'
            except Unavailable:
                future_note='newer run unavailable; earlier complete fixed cycle used'
    if np.any((soil<0)|(soil>1)) or np.any(raw.sum(0)>1000):raise Unavailable('GFS forcing outside valid range')
    locations=[]
    for j,(lon,lat) in enumerate(points):
        locations.append(dict(requested_lon=lon,requested_lat=lat,source_lon=float(LONS[np.argmin(abs(LONS-lon))]),source_lat=float(LATS[np.argmin(abs(LATS-lat))]),initial_soil_m3_m3=float(soil[j]),soil_layer='0–10 cm',antecedent_rain_mm=float(raw[:24,j].sum()),forecast_or_history_rain_mm=float(raw[24:,j].sum()),hourly_rain_mm=raw[24:,j].tolist()))
    meta=dict(kind='fixed_cycle_retrospective' if retro else 'numerical_weather_forecast',provider=ATTR,source_url=ROOT,model_run_utc=run.isoformat(),forecast_model_run_utc=future_run.isoformat(),cycle_strategy=future_note,issue_utc=start.isoformat(),end_utc=(start+timedelta(hours=hours)).isoformat(),retrieved_at_utc=now.isoformat(),soil_time_utc=begin.isoformat(),antecedent_hours=24,locations=locations,hour_start_utc=[(start+timedelta(hours=k)).isoformat() for k in range(hours)],native_resolution='0.25 degree',provenance=[dict(r[3],role='warmup_cycle') for r in rows]+[dict(r[3],role='future_cycle') for r in future_rows],warning='Ciclo antecedente anterior a la reconstrucción; ciclo futuro indicado por separado; pronóstico modelado, no observación. Humedad volumétrica 0–10 cm. Agua superficial al inicio de antecedentes hipotética en el motor anterior. Resolución meteorológica nativa 0,25°. No es alerta oficial.')
    return raw,soil.tolist(),meta
