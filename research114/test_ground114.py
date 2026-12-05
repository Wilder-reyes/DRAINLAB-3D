import unittest
from unittest.mock import patch
from fastapi.testclient import TestClient
from serve import app
from ground114 import sample
from rasterio.transform import from_origin
import numpy as np
class Ground(unittest.TestCase):
 def test_sample(self):
    a=np.array([[.1,np.nan],[.3,.4]])
    t=from_origin(-81,-5,.01,.01);b=(-81,-5.02,-80.98,-5)
    self.assertAlmostEqual(sample(a,t,b,-80.995,-5.005),.1)
    self.assertIsNone(sample(a,t,b,-80.985,-5.005))
    self.assertIsNone(sample(a,t,b,-82,-5))
 def test_route(self):
    with TestClient(app) as c:
      self.assertEqual(c.get('/api/v114/ground/us6000f0qr?lon=0&lat=0').status_code,422)
      with patch('ground114.source',side_effect=ValueError('unavailable')):
        self.assertEqual(c.get('/api/v114/ground/us6000f0qr?lon=-80.632&lat=-5.194').status_code,503)
if __name__=='__main__':unittest.main()
