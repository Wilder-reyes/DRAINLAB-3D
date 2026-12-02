import pathlib,sys
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]))
import numpy as np
import pytest
from historical import score
from fastapi.testclient import TestClient
from app import app

def test_metric_constant():
    m=score(np.array([0,0,0,1]),np.full(4,.25));assert m['average_precision']==pytest.approx(.25);assert m['roc_auc']==.5;assert m['recall_at_0_5']==0

def test_single_class_refuses_metrics():
    with pytest.raises(ValueError):score(np.zeros(3),np.ones(3))

def test_history_page():
    r=TestClient(app).get('/historia');assert r.status_code==200;assert 'No cartografiado' in r.text

def test_history_missing_or_real():
    r=TestClient(app).get('/api/v1/history');assert r.status_code in (200,409)
    if r.status_code==200:
        a=r.json();assert a['report']['approved_for_operational_use'] is False;assert set(a['maps'])>={'2017','2023-03-22'};assert np.asarray(a['maps']['2017']).shape==tuple(a['maps']['shape'])

def test_history_missing(monkeypatch,tmp_path):
    import history_api
    monkeypatch.setattr(history_api,'DATA',tmp_path)
    assert TestClient(app).get('/api/v1/history').status_code==409

def test_history_hash_mismatch(monkeypatch,tmp_path):
    import json, history_api
    from fastapi import FastAPI
    test_app=FastAPI()
    monkeypatch.setattr(history_api,'DATA',tmp_path)
    (tmp_path/'historical_report.json').write_text(json.dumps({'terrain_sha256':'dem','layers_sha256':'bad','approved_for_operational_use':False}))
    (tmp_path/'historical_layers.json').write_text('{}')
    history_api.register(test_app,lambda:(None,None,{'processed_sha256':'dem'}))
    assert TestClient(test_app).get('/api/v1/history').status_code==409
