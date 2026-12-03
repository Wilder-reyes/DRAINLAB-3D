"""Pinned NOAA GFS forecast replay; no observed rainfall and no extrapolation."""
import hashlib,json,math,re
from datetime import datetime,timedelta,timezone
from email.utils import parsedate_to_datetime
from functools import lru_cache
from pathlib import Path
import numpy as np
ISSUE=datetime(2026,11,29,5,tzinfo=timezone.utc)
RUN=datetime(2026,11,27,18,tzinfo=timezone.utc)
ROOT='https://noaa-gfs-bdp-pds.s3.amazonaws.com/gfs.20261127/18/atmos/gfs.t18z.pgrb2.0p25.f'
SOURCE='https://registry.opendata.aws/noaa-gfs-bdp-pds/'
@lru_cache(maxsize=1)
def load():
    blob=(Path(__file__).parent/'data'/'gfs-20261129.json').read_bytes()
    a=json.loads(blob)
    assert datetime.fromisoformat(a['model_run_utc'])==RUN and datetime.fromisoformat(a['issue_utc'])==ISSUE
    assert a['hours']==6 and a['antecedent_hours']==24
    points=np.array(a['points_lon_lat'],dtype=float);rain=np.array(a['rain_mm'],dtype=float)
    assert points.tolist()==[[-80.75,-5.25],[-80.5,-5.25],[-80.75,-5.0],[-80.5,-5.0]]
    assert rain.shape==(30,4) and np.isfinite(rain).all() and (rain>=0).all()
    assert a['hour_start_utc']==[(ISSUE-timedelta(hours=24)+timedelta(hours=i)).isoformat() for i in range(30)]
    accum={};decoded=[];assert len(a['provenance'])==31
    for lead,p in zip(range(11,42),a['provenance']):
        start=p['start_step'];assert 0<=start<lead and p['end_step']==lead and p['url']==ROOT+f'{lead:03d}'
        assert re.fullmatch('[0-9a-f]{64}',p['sha256']) and 0<=p['range'][0]<=p['range'][1]
        assert parsedate_to_datetime(p['last_modified'])<=ISSUE-timedelta(hours=24)
        v=np.asarray(p['values_mm'],float);assert v.shape==(4,) and np.isfinite(v).all() and (v>=0).all()
        accum[start,lead]=v
        if lead>=12:
            h=v if start==lead-1 else v-accum[start,lead-1]
            assert (h>=-.001).all()
            decoded.append(np.maximum(h,0))
    assert np.array_equal(np.asarray(decoded),rain)
    return a,points,rain,hashlib.sha256(blob).hexdigest()
def fixed_gfs(points,start,hours):
    if start!=ISSUE or hours!=6:return None
    a,grid,rain,sha=load();indices=[];locations=[]
    for lon,lat in points:
        delta=np.abs(grid-[lon,lat]);j=int(np.argmin((delta**2).sum(axis=1)))
        if np.any(delta[j]>.125+1e-9):return None
        indices.append(j)
        locations.append({'requested_lon':lon,'requested_lat':lat,'source_lon':float(grid[j,0]),'source_lat':float(grid[j,1]),'antecedent_rain_mm':float(rain[:24,j].sum()),'forecast_or_history_rain_mm':float(rain[24:,j].sum()),'hourly_rain_mm':rain[24:,j].tolist(),'initial_soil_m3_m3':None})
    selected=rain[:,indices].copy()
    return selected,[None]*len(points),{'kind':'fixed_cycle_retrospective','provider':'NOAA NCEP GFS 0.25° / archived GRIB2 (NODD)','source_url':SOURCE,'model_run_utc':RUN.isoformat(),'issue_utc':ISSUE.isoformat(),'end_utc':(ISSUE+timedelta(hours=6)).isoformat(),'antecedent_hours':24,'locations':locations,'availability_assumption':'S3 object Last-Modified precedes warmup; original delivery to users not independently documented','archive_status':'fixed_gfs_archive_metadata_verified','snapshot_sha256':sha,'forcing_sha256':hashlib.sha256(np.asarray(selected,dtype='<f8').tobytes()).hexdigest(),'hour_start_utc':a['hour_start_utc'],'warning':'Corrida fija anterior al evento; lluvia a resolución nativa 0.25°, celda más próxima. Humedad inicial no disponible; antecedentes de la misma corrida. No se usa lluvia observada. No es alerta oficial.'}
