import unittest,base64
from unittest.mock import patch
from fastapi.testclient import TestClient
from serve import app
from seismic112 import parse_grid,SourceError
import numpy as np
XML=b'''<shakemap_grid><grid_specification nlon="2" nlat="2"/><grid_field index="1" name="LON" units="dd"/><grid_field index="2" name="LAT" units="dd"/><grid_field index="3" name="PGA" units="%g"/><grid_field index="4" name="MMI" units="intensity"/><grid_data>-80.7 -5.0 20 6
-80.6 -5.0 30 7
-80.7 -5.1 10 5
-80.6 -5.1 15 5.5</grid_data></shakemap_grid>'''
class Seismic(unittest.TestCase):
 def test_units(self):
    d=parse_grid(XML,{},'test',1)
    self.assertEqual(d['shape'],[2,2])
    np.testing.assert_allclose(np.frombuffer(base64.b64decode(d['pga_g_f32']),dtype='<f4'),[.2,.3,.1,.15])
 def test_invalid(self):
    with self.assertRaises(SourceError):parse_grid(XML.replace(b'%g',b'm/s'),{},'test',1)
 def test_xml(self):
    with self.assertRaises(SourceError):parse_grid(b'<!DOCTYPE x>'+XML,{},'test',1)
 def test_route(self):
    with TestClient(app) as c:
      with patch('seismic112.grid',return_value={'shape':[2,2]}):
        r=c.get('/api/v112/shakemap/us6000f0qr');self.assertEqual(r.status_code,200)
      with patch('seismic112.catalog',return_value={'events':[]}):
        self.assertEqual(c.get('/api/v112/events').status_code,200)
      self.assertEqual(c.get('/api/v105/status').status_code,200)
if __name__=='__main__':unittest.main()
