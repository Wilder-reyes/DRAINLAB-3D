"""Synthetic fixtures only: verifies software contracts, not Piura model accuracy."""
import json, pathlib, sys
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]))
import numpy as np
import pytest
import rasterio
from rasterio.transform import from_origin
from rasterio.warp import transform
import data_pipeline as dp
import app as api
from fastapi.testclient import TestClient

def test_import_train_predict(tmp_path,monkeypatch):
    for module in (dp,api):
        monkeypatch.setattr(module,'DATA',tmp_path);monkeypatch.setattr(module,'DEM',tmp_path/'piura_dem.tif');monkeypatch.setattr(module,'META',tmp_path/'dem_manifest.json')
    # Simulated 8x8 metric tile; no assertion of real geography. Override import bounding box to fixture.
    west,north=319000,9430000;tr=from_origin(west,north,30,30);src=tmp_path/'fixture.tif';z=np.arange(64,dtype=np.float32).reshape(8,8)/10
    with rasterio.open(src,'w',driver='GTiff',width=8,height=8,count=1,dtype='float32',crs=dp.CRS,transform=tr) as f:f.write(z,1)
    lon,lat=transform(dp.CRS,'EPSG:4326',[west+1,west+239],[north-239,north-1]);monkeypatch.setattr(dp,'BBOX',(lon[0],lat[0],lon[1],lat[1]))
    dp.crop(src,'synthetic://fixture','test fixture only');zz,tt,meta=dp.read_dem();assert np.isfinite(zz).mean()>=.85
    def polygon(name,x0,x1):
        xx=[x0,x1,x1,x0,x0]; yy=[north,north,north-240,north-240,north];lon,lat=transform(dp.CRS,'EPSG:4326',xx,yy)
        (tmp_path/name).write_text(json.dumps({'type':'FeatureCollection','features':[{'type':'Feature','properties':{},'geometry':{'type':'Polygon','coordinates':[list(map(list,zip(lon,lat)))]}}]}))
    polygon('observed.json',west,west+240);polygon('wet.json',west,west+120)
    events=[]
    for i,split in enumerate(['train','validation','test']):events.append({'event_id':f'fixture-{i}','split':split,'kind':'pluvial_observed','reviewed':True,'source':'synthetic fixture ONLY','license':'test','start_utc':f'2020-01-0{i+1}T00:00:00Z','end_utc':f'2020-01-0{i+1}T02:00:00Z','rain_mm_h':20+i,'duration_h':2,'antecedent_mm':10,'flood_geojson':'wet.json','observed_geojson':'observed.json'})
    p=tmp_path/'events.json';p.write_text(json.dumps(events));dp.train(p);r=json.loads((tmp_path/'model_report.json').read_text());assert r['approved_for_operational_use'] is False;assert r['model_sha256']==dp.sha(tmp_path/'model.joblib')
    api.load_cached.cache_clear();client=TestClient(api.app);assert client.get('/api/v1/terrain').status_code==200
    response=client.post('/api/v1/predictions',json={'rain_mm_h':20,'duration_h':2,'antecedent_mm':10});assert response.status_code==200;assert response.json()['model']==r['winner'];api.load_cached.cache_clear()
    events[-1]['start_utc']='2020-01-01T00:00:00Z';p.write_text(json.dumps(events));with_error=pytest.raises(ValueError,match='Separación temporal');
    with with_error:dp.train(p)
