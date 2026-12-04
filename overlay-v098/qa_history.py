import numpy as np
from datetime import date
from fastapi import HTTPException
import forecast_api as f
from agent_jobs import JobInput
from urban_api import UrbanRequest
from pydantic import ValidationError
v=f.history_coverage(date(2026,11,26),24)
assert v['required_hours']==48 and v['available_hours']+len(v['missing_hours_local'])==48
# Assert archive quality matches actual source, not a fabricated repair.
t,a,j=f.archive_block(2026)
i=int((f.local_start(date(2026,11,26))-t).total_seconds()/3600)
assert len(v['missing_hours_local'])==int((a[i-24:i+24]==65535).any(axis=1).sum())==0
assert j['raw_sha256']=='e04b2dcea811e5297a384105fb7ab4f940919a17fe82bf6a19299fd443b97cc2'
assert not (a==65535).any() and j['repair_provenance']['filled_values']==60
mid=f.history_coverage(date(2026,11,26),24,12)
assert mid['required_hours']==48 and mid['available_hours']==48 and len(mid['missing_hours_local'])==0
assert mid['start_local']=='2026-11-26T12:00:00-05:00' and mid['end_local']=='2026-11-27T12:00:00-05:00'
assert JobInput(scope='auto',mode='history',day=date(2023,4,3),lon=-80.64,lat=-5.18,history_start_hour=12).history_start_hour==12
assert UrbanRequest(lon=-80.64,lat=-5.18,mode='reanalysis',day=date(2023,4,3),history_start_hour=12).history_start_hour==12
assert JobInput(scope='auto',mode='history',day=date(2023,4,3),lon=-80.64,lat=-5.18,history_source='ecmwf_ifs').history_source=='ecmwf_ifs'
try:
    JobInput(scope='auto',mode='forecast',lon=-80.64,lat=-5.18,history_source='ecmwf_ifs')
    raise AssertionError('invalid source accepted')
except ValidationError:pass
assert UrbanRequest(lon=-80.64,lat=-5.18,mode='reanalysis',day=date(2023,4,3)).mode=='reanalysis'
original=f.request_weather
def response(url,params):
    assert params['models']=='ecmwf_ifs' and params['hourly']=='precipitation'
    from datetime import timedelta
    start=f.local_start(date(2023,4,3))-timedelta(hours=24)
    return {'latitude':-5.18,'longitude':-80.64,'utc_offset_seconds':0,'hourly_units':{'precipitation':'mm'},'hourly':{'time':[f.key(start+timedelta(hours=i)) for i in range(49)],'precipitation':[2.0]*49}}
try:
    f.request_weather=response
    raw,soil,w=f.explicit_reanalysis(((-80.64,-5.18),),f.local_start(date(2023,4,3)),24)
    assert raw.shape==(48,1) and np.all(raw==2) and soil==[None] and w['kind']=='historical_weather_reanalysis' and w['model']=='ecmwf_ifs'
    f.explicit_reanalysis.cache_clear()
    def broken(url,params):
        r=response(url,params);r['hourly']['precipitation'][12]=None;return r
    f.request_weather=broken
    try:
        f.explicit_reanalysis(((-80.64,-5.18),),f.local_start(date(2023,4,3)),24)
        raise AssertionError('missing rainfall accepted')
    except HTTPException:pass
finally:
    f.request_weather=original;f.explicit_reanalysis.cache_clear()
print('PASS v0.98 historical source contracts and IMERG coverage (synthetic reanalysis fixture)')

# Actual archived forcing, independent mask, same domain and endpoint time.
import json
from gfs_archive import ISSUE
from urban_api import urban
r=urban(UrbanRequest(lon=-80.632,lat=-5.184,width_m=3000,mode='retro',issued_at=ISSUE,hours=6,compare=False))
b=r['backtest']
assert b['status'] in ('compared','no_valid_observation_cells'),b
assert r['mass_relative_error']<1e-6
assert 'baseline_dry' in b and 'baseline_wet' in b
if b['status']=='compared':
    assert b['n']==b['tp']+b['fp']+b['fn']+b['tn']
print('EMPIRICAL ARCHIVED REPLAY '+json.dumps({'backtest':b,'mass_relative_error':r['mass_relative_error'],'depth_validation':False}),flush=True)

# Reconstruct the peak-event window, using the repaired actual NASA archive.
r=urban(UrbanRequest(lon=-80.64169,lat=-5.17957,width_m=1500,mode='imerg',day=date(2026,11,26),history_start_hour=12,hours=24,compare=True))
assert len(r['frames'])==25 and r['mass_relative_error']<1e-6 and r['weather']['provider']=='NASA GPM IMERG V07C Late'
assert r['start_utc']=='2026-11-26T17:00:00+00:00'
assert r['weather']['smap']['time_utc']=='2026-11-25T13:30:00+00:00'
assert r['weather']['smap']['values']==[.1078,.0586,.1154,.1295,.0683,.0852]
assert r['weather']['smap']['nominal_interval_end_utc']=='2026-11-25T15:00:00+00:00'
assert r['weather']['smap']['warmup_start_utc']=='2026-11-25T17:00:00+00:00'
print('PASS NOV26 NASA RECONSTRUCTION '+json.dumps({'start':r['start_utc'],'weather':r['weather'],'peak_m':max(v['maximum_m'] for v in r['metrics']),'final':r['metrics'][-1],'mass':r['mass_relative_error'],'backtest':r.get('backtest'),'ai':{k:v for k,v in r['ai'].items() if k in ('status','comparison_scope','ai_metrics','reference_metrics','comparison_metrics','mass_error')}}),flush=True)
