import numpy as np
import pytest
from routed import topology,route
from fastapi.testclient import TestClient
from app import app


def network():return {'area':np.array([0.,1000.,1000.]),'storage':np.array([0.,10.,5.]),'downstream':np.array([-1,0,1]),'order':np.array([2,1])}

def test_two_connected_reservoirs():
    r=route(network(),[10],1)
    assert r['end_storage_m3'].tolist()==[0,10,5]
    assert r['boundary_outflow_m3']==5
    assert r['through_spill_m3'].tolist()==[0,5,5]
    assert r['mass_residual_m3']==0

def test_internal_spill_not_loss():
    r=route(network(),[[0,0,8]],1)
    assert r['end_storage_m3'].tolist()==[0,3,5] and r['boundary_outflow_m3']==0

def test_initial_and_drain():
    r=route(network(),[0],1,drain_lps=[0,1,1],initial_fraction=1,dt_s=1000)
    assert r['drained_m3'].sum()==2 and r['end_storage_m3'].sum()==13 and r['mass_residual_m3']==0

@pytest.mark.parametrize('rain', [[np.nan],[-1]])
def test_reject_bad_rain(rain):
    with pytest.raises(ValueError):route(network(),rain)

def test_reject_cycle():
    n=network();n['downstream'][1]=2
    with pytest.raises(ValueError):route(n,[1])

def test_flat_area_not_lost():
    n=topology(np.ones((5,5)),10)
    assert n['area'].sum()==2500 and len(n['order'])==0
    r=route(n,[10],1);assert r['boundary_outflow_m3']==25

def test_bowl_storage():
    z=np.ones((5,5))*2;z[1:4,1:4]=0
    n=topology(z,1);assert len(n['order'])==1 and n['storage'][1]==18
    assert n['area'].sum()==25
    r=route(n,[1000],1);assert abs(r['mass_residual_m3'])<1e-10

def test_real_context_and_api():
    c=TestClient(app);r=c.get('/api/v1/routing/summary');assert r.status_code in (200,409)
    if r.status_code==200:
        v=r.json();assert v['operationally_validated'] is False
        assert v['network']['nodes']==v['network']['connected_nodes']+v['network']['direct_boundary_nodes']
        d=c.get('/api/v1/routing/sectors/1').json();assert d['construction_ready'] is False and d['flood_probability'] is None
        assert sum(d['official_context']['susceptibility_fractions'].values())+d['official_context']['unknown_fraction']==pytest.approx(1)
        e=c.get('/api/v1/routing/evaluation').json();assert e['maximum_relative_mass_error']<.01
        assert c.get('/api/v1/routing/sectors/999999').status_code==404
    assert c.get('/api/v1/routing/screening?limit=0').status_code==422

def test_routing_weather_failure(monkeypatch):
    import routing_api
    from app import load
    from fastapi import FastAPI
    from data_pipeline import DATA
    if not (DATA/'routed_network.npz').exists():pytest.skip('No derived data')
    def fail():raise ValueError('offline')
    monkeypatch.setattr(routing_api,'forecast',fail);a=FastAPI();routing_api.register(a,load)
    r=TestClient(a).get('/api/v1/routing/screening').json();assert r=={'status':'data_unavailable','alerts':[],'operationally_validated':False}
