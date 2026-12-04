"""Deterministic release gate. External availability is checked separately after deployment."""
import base64,json
import numpy as np
from datetime import datetime,date,timedelta,timezone
from fastapi import HTTPException
from forecast_api import archive_block,archive_slice,history_catalog,local_start,parse_weather,forecast,Prediction,physical,POINTS
for y in (2017,2023,2026):
    start,a,j=archive_block(y)
    assert a.shape==(j['hours'],6)
days=history_catalog()
assert '2017-03-27' in days and '2023-03-22' in days and '2026-11-28' in days
assert len(days)==180 and '2026-11-26' in days and '2026-11-27' in days,len(days)
r26,w26=archive_slice(local_start(date(2026,11,26)),24)
assert r26.shape==(48,6) and np.isfinite(r26).all()
try:archive_slice(local_start(date(2026,11,25)),24)
except HTTPException as e:assert e.status_code==422
else:raise AssertionError('out-of-archive intervals silently accepted')
start=local_start(date(2023,3,22))
rain,w=archive_slice(start,24)
assert rain.shape==(48,6) and (rain>=0).all()
assert w['provider'].startswith('NASA')
# Validate time alignment: precip labelled at interval end, not at its start.
ts=[(start-timedelta(hours=24)+timedelta(hours=i)).strftime('%Y-%m-%dT%H:%M') for i in range(31)]
fixture={'latitude':-5.194,'longitude':-80.632,'utc_offset_seconds':0,'hourly_units':{'precipitation':'mm'},'hourly':{'time':ts,'precipitation':list(range(31)),'soil_moisture_0_to_1cm':[.21]*31,'temperature_2m':[25]*31,'relative_humidity_2m':[80]*31}}
r,sm,meta=parse_weather(fixture,((-80.632,-5.194),),start,6,24,'forecast',start)
assert r.shape==(30,1) and r[0,0]==1 and r[-1,0]==30 and sm==[.21]
fixture['hourly']['precipitation'][5]=None
try:parse_weather(fixture,((-80.632,-5.194),),start,6,24,'forecast',start)
except HTTPException as e:assert e.status_code==503
else:raise AssertionError('missing forecast rain accepted')
print('PASS archive integrity, 180 calendar dates, missing-data rejection, hourly precipitation alignment and units',flush=True)
a=forecast(Prediction(mode='imerg',scope='local',day=date(2017,3,27),hours=6,lon=-80.632,lat=-5.194))
assert len(a['frames'])==7 and a['mass_relative_error']<1e-6
assert a['ai']['status']=='experimental_shadow',a['ai']
assert len(base64.b64decode(a['ai']['final_ai_frame']))==24*24*2
b=forecast(Prediction(mode='imerg',scope='metro',day=date(2023,3,22),hours=6))
assert len(b['frames'])==7 and b['mass_relative_error']<1e-6 and b['shape']==[173,185]
assert b['ai']['status']=='not_applicable'
print('PASS actual IMERG reconstruction 2017 local + CNN-GRU, 2023 metropolitan, mass conservation',flush=True)
print('WEATHER_GATE '+json.dumps({'dates':len(days),'local_2017':{'rain_mm':a['weather']['locations'][0]['forecast_or_history_rain_mm'],'final':a['metrics'][-1],'mass_error':a['mass_relative_error'],'ai':a['ai']['ai_metrics'],'ai_mass':a['ai']['mass_error']},'metro_2023':{'rain_mm':[v['forecast_or_history_rain_mm'] for v in b['weather']['locations']],'final':b['metrics'][-1],'mass_error':b['mass_relative_error']}}),flush=True)

# Offline contract tests for separate station data and optional forecast fallback.
from forecast_api import parse_metar,parse_met,domain,point_grid
p=(-80.632,-5.194)
t=datetime(2026,12,3,12,tzinfo=timezone.utc)
obs=parse_metar([{'icaoId':'SPUR','obsTime':t.timestamp(),'lon':-80.616,'lat':-5.206,'temp':28,'dewp':22,'wspd':10,'altim':1010}],p,t)
assert obs['current']['temperature_c']==28 and 60<obs['current']['humidity_pct']<80 and obs['forecast_or_history_rain_mm'] is None
rows=[{'time':(t+timedelta(hours=i)).isoformat(),'data':{'instant':{'details':{'air_temperature':26,'relative_humidity':80,'wind_speed':3}},'next_1_hours':{'details':{'precipitation_amount':2.}}}} for i in range(7)]
met={'properties':{'meta':{'updated_at':t.isoformat(),'units':{'precipitation_amount':'mm','air_temperature':'celsius'}},'timeseries':rows}}
rain,loc=parse_met(met,p,t,6,t);assert rain==[2.]*6 and loc['antecedent_rain_mm'] is None
z=np.zeros((24,24));grid=np.zeros_like(z,dtype='int64')
frames,measures,mass,_,_=physical(z,30.,np.ones((6,1)),[None],grid,6,prior=0)
assert len(frames)==7 and measures[0]['volume_m3']==0 and mass<1e-6
print('PASS METAR observation-only contract, MET hourly forecast parser, dry-init fallback mass balance',flush=True)
