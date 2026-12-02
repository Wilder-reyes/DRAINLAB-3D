from datetime import datetime, timedelta, timezone
import numpy as np
import pytest
from sector_model import balance
from screening_api import forecast, screen
from fastapi.testclient import TestClient
from app import app


def test_balance_zero():
    r=balance([0,0],1000,10,.8,0);assert r['spill_m3']==0 and r['final_storage_m3']==0

def test_balance_overflow():
    r=balance([10,20],1000,10,1,0);assert r['spill_m3']==20 and r['final_storage_m3']==10 and r['mass_residual_m3']==0

def test_balance_capacity_and_initial():
    r=balance([10,0],1000,10,1,1,5,3600);assert r['drained_m3']==pytest.approx(7.2);assert r['mass_residual_m3']==pytest.approx(0)

@pytest.mark.parametrize('rain',[[np.nan],[-1]])
def test_bad_rain(rain):
    with pytest.raises(ValueError):balance(rain,1000,10,.5,0)


def mock_weather(missing=False):
    class R:
        def raise_for_status(self):pass
        def json(self):
            t=datetime(2026,12,2,tzinfo=timezone.utc);return {'utc_offset_seconds':0,'hourly_units':{'precipitation':'mm'},'hourly':{'time':[(t+timedelta(hours=i)).strftime('%Y-%m-%dT%H:%M') for i in range(48)],'precipitation':[None if missing and i==5 else 1 for i in range(48)]}}
    return lambda *a,**k:R()


def test_forecast_full_hours():
    t=datetime(2026,12,2,0,23,tzinfo=timezone.utc);r=forecast(t,mock_weather());assert r['window_start_utc']=='2026-12-02T01:00:00+00:00';assert sum(r['precipitation_mm'])==24

def test_forecast_missing():
    with pytest.raises(ValueError):forecast(datetime(2026,12,2,tzinfo=timezone.utc),mock_weather(True))

def test_screen_no_false_probability():
    b={'id':1,'lon':-80.65,'lat':-5.2,'built_fraction':.7,'water_wetland_fraction':0,'contributing_area_proxy_m2':10000,'storage_to_spill_m3':5};r=screen([b],{'precipitation_mm':[5]*24})[0];assert r['stress_spill_m3']>=r['hypothetical_drain_spill_m3'];assert r['flood_probability'] is None and not r['construction_ready']

def test_endpoints():
    c=TestClient(app);assert c.get('/api/v1/meteorology/imerg-audit').status_code in (200,409);r=c.get('/api/v1/capture-candidates?limit=2');assert r.status_code in (200,409)
    if r.status_code==200:assert len(r.json()['sectors'])<=2
    assert c.get('/api/v1/capture-candidates?limit=0').status_code==422


def test_no_live_forecast_no_alert(monkeypatch):
    import screening_api
    from fastapi import FastAPI
    from data_pipeline import DATA, read_dem
    if not (DATA/'sector_features.json').exists():pytest.skip('No local derived sector data')
    api=FastAPI(); _,_,m=read_dem();screening_api.register(api,lambda:(None,None,m))
    def fail():raise ValueError('offline')
    monkeypatch.setattr(screening_api,'forecast',fail)
    result=TestClient(api).get('/api/v1/preventive-screening').json();assert result['status']=='data_unavailable' and result['alerts']==[] and result['operationally_validated'] is False


def test_imerg_real_series():
    import json,pandas as pd
    from data_pipeline import DATA,sha
    p=DATA/'imerg_series.csv';q=DATA/'imerg_report.json'
    if not p.exists() or not q.exists():pytest.skip('No local derived IMERG data')
    r=json.loads(q.read_text());f=pd.read_csv(p);assert r['series_sha256']==sha(p);assert int(f.valid.sum())==sum(w['valid_intervals'] for w in r['windows']);assert f.loc[~f.valid,'rain_mm'].isna().all();assert f.loc[~f.valid,'rain_mm_h'].isna().all();assert np.allclose(f.loc[f.valid,'rain_mm'],f.loc[f.valid,'rain_mm_h']*.5)
