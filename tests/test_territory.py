import pathlib,sys
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]))
import numpy as np
import pytest
from engine import terrain
from territory import index_basins,storage_scenario,compare_sector,Screen

def test_d8_basin_assignment():
    z=np.array([[9,9,9,9,9],[9,8,7,8,9],[9,7,1,7,9],[9,8,7,8,9],[9,9,9,9,9]],float)
    g,c,b=index_basins(terrain(z,30));assert len(b)==1;assert b[0]['contributing_area_proxy_m2']>=b[0]['area_m2'];assert np.all(c[g>0]==g[g>0]);assert np.all(c>=0)

def test_overflow_conservation():
    r=storage_scenario(1000,10,100,1,1,0,0,0,0)
    assert r['end_stored_m3']==pytest.approx(10);assert r['spill_m3']==pytest.approx(90);assert abs(r['mass_residual_m3'])<1e-9

@pytest.mark.parametrize('loss',[0,.5,1])
def test_no_fake_receiver(loss):
    b={'contributing_area_proxy_m2':1000,'storage_to_spill_m3':10}
    r=compare_sector(b,Screen(rain_mm_h=100,duration_h=1,runoff_fraction=1,outlet_lps=0,existing_lps=0,loss=loss,head_m=.1))
    assert r['evaluated']==24;assert all(a['avoided_m3']==0 for a in r['alternatives']);assert not r['construction_ready']

def test_storage_no_rain():
    r=storage_scenario(1000,10,0,1,1,50,0,10,0);assert r['unmanaged_m3']==0
