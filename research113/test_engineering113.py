import unittest
from unittest.mock import patch
import numpy as np
from engineering113 import loss,hydro,solve,assess,Request,parse_curves
from fastapi.testclient import TestClient
from serve import app
T={'A/X/Y/H:1/RES':(np.array([.1,.3]),np.array([.1,.5])),'B/X/Y/H:1/RES':(np.array([.1,.3]),np.array([.05,.15])),'B/X/Y/H:2/RES':(np.array([.1,.3]),np.array([.05,.15]))}
def q(**kw):
    a=dict(id='a',lon=-80.63,lat=-5.19,taxonomy='A/X/Y/H:1/RES',replacement_pen=100000,alternative='B/X/Y/H:1/RES',intervention_pen=10000,water_depth_m=.5,water_basis='hypothetical')
    a.update(kw);return Request(research_noncommercial=True,assets=[a],budget_pen=10000)
class TestEngineering(unittest.TestCase):
    def test_interpolation(self):self.assertAlmostEqual(loss(T['A/X/Y/H:1/RES'],.2),.3)
    def test_outside(self):self.assertIsNone(loss(T['A/X/Y/H:1/RES'],.02))
    def test_hydro(self):
        r=hydro(1);self.assertAlmostEqual(r['pressure_kpa'],9.81);self.assertAlmostEqual(r['force_kn_per_m'],4.905);self.assertAlmostEqual(r['moment_knm_per_m'],1.635);self.assertIsNone(hydro(None))
    def test_missing(self):
        r=assess(q(taxonomy=''),T,lambda *a:.2,lambda *a:{'status':'test'});self.assertIsNone(r['assets'][0]['conditional_loss_pen']);self.assertIsNone(r['conditional_total_loss_pen'])
    def test_exact(self):
        a=[{'id':'x','cost':6,'benefit':10},{'id':'y','cost':5,'benefit':8},{'id':'z','cost':5,'benefit':8}];self.assertEqual(solve(a,10)['selected_ids'],['y','z'])
    def test_loss(self):
        r=assess(q(),T,lambda *a:.2,lambda *a:{'status':'test'});self.assertAlmostEqual(r['assets'][0]['conditional_loss_pen'],30000);self.assertAlmostEqual(r['optimization']['conditional_avoided_loss_pen'],20000)
    def test_incompatible_height(self):
        r=assess(q(alternative='B/X/Y/H:2/RES'),T,lambda *a:.2,lambda *a:{});self.assertEqual(r['optimization']['selected_ids'],[])
    def test_unknown_water(self):
        with self.assertRaises(ValueError):assess(q(water_basis='unknown'),T,lambda *a:.2,lambda *a:{})
    def test_license(self):
        c=TestClient(app);self.assertEqual(c.get('/api/v113/reference').status_code,403);self.assertEqual(c.get('/api/v105/status').status_code,200)
if __name__=='__main__':unittest.main()
