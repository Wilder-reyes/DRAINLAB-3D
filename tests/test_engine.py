import sys,pathlib
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]))
import numpy as np
import pytest
from engine import terrain,depressions,simulate,alternatives,inlet_capacity,CATALOG
from fastapi.testclient import TestClient
from app import app

def test_closed_depression():
    a=np.full((5,5),5.);a[2,2]=2;t=terrain(a,30);assert t['depression_m'][2,2]==3;assert depressions(t,30)[0]['storage_to_spill_m3']==2700

def test_open_slope():
    z=np.tile(np.arange(5.),(5,1));t=terrain(z,30);assert np.max(t['depression_m'])==0;assert t['upstream_m2'][2,0]==4500

def test_nodata():
    z=np.full((5,5),3.);z[2,2]=np.nan;t=terrain(z,30);assert not t['valid'][2,2];assert np.isnan(t['depression_m'][2,2])

@pytest.mark.parametrize('loss',[0,.3,1])
def test_mass_and_bounds(loss):
    r=simulate(10000,80,2,.75,300,50,100,loss);assert abs(r['mass_residual_m3'])<1e-8;assert r['peak_storage_m3']>=0;assert r['effective_capture_lps']<=300

def test_no_receiver():
    x=simulate(10000,80,2,.75,0,50,100,0);assert x['outflow_m3']==0;assert x['peak_storage_m3']==pytest.approx(1200);assert x['drain_time_h'] is None

def test_block_and_monotonic():
    a=simulate(10000,80,2,.75,300,50,0,0);b=simulate(10000,80,2,.75,300,50,100,0);c=simulate(10000,80,2,.75,300,50,100,1);assert b['peak_storage_m3']<=a['peak_storage_m3']<=c['peak_storage_m3']

def test_no_rain():assert simulate(1000,0,1,.5,0,0,0,0)['peak_storage_m3']==0

def test_capacity():assert inlet_capacity(CATALOG[0],.1,1)==0

def test_optimization():
    r=alternatives(10000,80,2,.75,300,50,.3,.1);assert r['evaluated']==24;assert r['pareto'];assert not r['construction_ready'];assert all(x['avoided_m3']>=-1e-8 for x in r['pareto']);assert all(x['adverse_peak_m3']>=x['after']['peak_storage_m3']-1e-8 for x in r['pareto'])

@pytest.mark.parametrize('kwargs',[{'duration_h':0},{'loss':1.1},{'runoff_fraction':-1},{'outlet_lps':-1}])
def test_invalid(kwargs):
    a=dict(area_m2=1000,rain_mm_h=20,duration_h=1,runoff_fraction=.5,outlet_lps=100,existing_lps=10,new_lps=10,loss=0);a.update(kwargs)
    with pytest.raises(ValueError):simulate(**a)

def test_http():
    c=TestClient(app);assert c.get('/').status_code==200;assert c.get('/api/v1/health').json()['operationally_validated'] is False
    payload=dict(rain_mm_h=80,duration_h=2,antecedent_mm=20,area_m2=10000,runoff_fraction=.75,existing_lps=50,loss=.3,head_m=.1)
    assert c.post('/api/v1/interventions',json=payload).status_code==422
    payload['outlet_lps']=300;r=c.post('/api/v1/interventions',json=payload);assert r.status_code==200;assert r.json()['evaluated']==24
    payload['loss']=2;assert c.post('/api/v1/interventions',json=payload).status_code==422
    assert c.get('/api/v1/terrain').status_code in (200,409)
