"""Fixed-cycle weather replay. No future rainfall observations in forcing."""
from datetime import datetime,timedelta,timezone
from functools import lru_cache
import base64,hashlib,math
from pathlib import Path
import numpy as np
from fastapi import HTTPException
from forecast_api import parse_weather,request_weather,ATTRIBUTION
UTC=timezone.utc
URL='https://single-runs-api.open-meteo.com/v1/forecast'
FIRST=datetime(2024,3,14,tzinfo=UTC)
OPERATIONAL=datetime(2026,5,12,6,tzinfo=UTC)
SNAPSHOTS={'2017':'2017-04-02T15:00+00:00','2023':'2023-03-22T15:30+00:00','2026':'2026-11-29T11:00+00:00'}
def normalize_issue(t,hours):
    if t is None or t.tzinfo is None or t.utcoffset() is None:raise ValueError('Fecha y hora de inicio con zona horaria requerida')
    t=t.astimezone(UTC)
    if t.minute or t.second or t.microsecond:raise ValueError('Seleccione una hora exacta')
    if hours not in (6,12,24):raise ValueError('Horizonte inválido')
    if t+timedelta(hours=hours)>datetime.now(UTC):raise ValueError('El horizonte retrospectivo debe haber terminado')
    return t
def cycle(t):
    # 24 h warmup + conservative 8 h buffer; same run throughout.
    x=t-timedelta(hours=32)
    return x.replace(hour=(x.hour//6)*6,minute=0,second=0,microsecond=0)
@lru_cache(maxsize=12)
def archived_weather(points,start,hours):
    start=normalize_issue(start,hours)
    from gfs_archive import fixed_gfs
    fixed=fixed_gfs(points,start,hours)
    if fixed is not None:return fixed
    run=cycle(start)
    if run<FIRST:raise HTTPException(422,'Sin corrida archivada verificada para esta fecha. El proveedor ECMWF empieza en marzo de 2024; no se sustituye por IMERG observado. Para 2017/2023 se requiere recuperar GFS histórico.')
    params={'latitude':','.join(str(p[1]) for p in points),'longitude':','.join(str(p[0]) for p in points),'models':'ecmwf_ifs','run':run.strftime('%Y-%m-%dT%H:%M'),'hourly':'precipitation,temperature_2m,relative_humidity_2m','timezone':'GMT','forecast_days':4,'precipitation_unit':'mm','cell_selection':'nearest'}
    payload=request_weather(URL,params)
    raw,soil,locations=parse_weather(payload,points,start,hours,24,'reanalysis',datetime.now(UTC))
    return raw,soil,{'kind':'fixed_cycle_retrospective','provider':'ECMWF IFS HRES / Open-Meteo Single Runs','source_url':URL,'attribution':ATTRIBUTION,'model_run_utc':run.isoformat(),'issue_utc':start.isoformat(),'end_utc':(start+timedelta(hours=hours)).isoformat(),'antecedent_hours':24,'locations':locations,'availability_assumption':'8 h conservative publication buffer before warmup; actual historical delivery timestamp not independently recorded','archive_status':'archived_cycle_not_delivery_verified' if run>=OPERATIONAL else 'retrospective_hindcast_not_original_operational_issue_verified','forcing_sha256':hashlib.sha256(np.asarray(raw,dtype='<f8').tobytes()).hexdigest(),'warning':'Toda la lluvia antecedente y futura procede de una sola corrida fija anterior al corte; humedad inicial no disponible. Las corridas de 2024 pueden ser hindcasts. No es una alerta oficial.'}
def scores(pred,obs,valid):
    p=np.asarray(pred,bool);o=np.asarray(obs,bool);v=np.asarray(valid,bool)
    if p.shape!=o.shape or p.shape!=v.shape:raise ValueError('Mallas incompatibles')
    p=p[v];o=o[v];n=p.size
    if not n:return {'status':'no_valid_observation_cells','n':0}
    tp=int((p&o).sum());fp=int((p&~o).sum());fn=int((~p&o).sum());tn=n-tp-fp-fn
    div=lambda a,b:a/b if b else None
    return dict(status='compared',n=n,tp=tp,fp=fp,fn=fn,tn=tn,precision=div(tp,tp+fp),recall=div(tp,tp+fn),f1=div(2*tp,2*tp+fp+fn),iou=div(tp,tp+fp+fn),accuracy=div(tp+tn,n))
def acceptance_90(m):
    """Per-event evidence gate, not an operational model certification."""
    threshold=.90
    metrics=('precision','recall','f1')
    if m.get('status')!='compared' or m.get('tp',0)+m.get('fn',0)==0 or m.get('tn',0)+m.get('fp',0)==0:
        return {'status':'not_evaluable','threshold_exclusive':threshold,'reason':'Se requieren celdas observadas inundadas y no inundadas.'}
    ok=all(m.get(k) is not None and m[k]>threshold for k in metrics)
    return {'status':'threshold_met_on_this_sample' if ok else 'below_threshold','threshold_exclusive':threshold,'metrics':list(metrics),'operational_certification':False}
def observed_comparison(result,row,col):
    from data_pipeline import DATA
    start=datetime.fromisoformat(result['start_utc']);end=start+timedelta(hours=result['times_h'][-1])
    matches=[(k,datetime.fromisoformat(t)) for k,t in SNAPSHOTS.items() if abs((datetime.fromisoformat(t)-end).total_seconds())<=1800]
    if not matches:return {'status':'no_matching_observation','reason':'No existe máscara archivada dentro de ±30 min del final. No se calculan métricas empíricas.'}
    event,obs_time=min(matches,key=lambda x:abs((x[1]-end).total_seconds()))
    rr,cc=result['shape'];raw=base64.b64decode(result['frames'][-1],validate=True)
    pred=np.frombuffer(raw,dtype='<u2').reshape(rr,cc)>=50
    with np.load(DATA/'final'/'observations.npz',allow_pickle=False) as masks:
        obs=masks['observed_'+event][row:row+rr,col:col+cc]
        valid=masks['valid_'+event][row:row+rr,col:col+cc]
        m=scores(pred,obs,valid)
    baseline_dry=scores(np.zeros_like(pred),obs,valid)
    baseline_wet=scores(np.ones_like(pred),obs,valid)
    return dict(m,observed_at_utc=obs_time.isoformat(),predicted_at_utc=end.isoformat(),time_offset_min=(obs_time-end).total_seconds()/60,threshold_m=.05,event=event,source='Archived independent flood mask; observations.npz / replay_report.json',baseline_dry=baseline_dry,baseline_wet=baseline_wet,acceptance_90=acceptance_90(m),evaluation_scope='hydraulic_domain',forecast_skill=result.get('kind')=='retrospective_forecast',warning='Extensión satelital, no profundidad observada. Validación de cribado espacial, no validación hidráulica operacional. No se reentrena automáticamente. Baselines secos e inundados calculados sobre las mismas celdas válidas; no equivalen a modelos hidráulicos.')
