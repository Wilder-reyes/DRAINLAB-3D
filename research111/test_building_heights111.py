import unittest
from unittest.mock import patch
from building_heights111 import bounds,overlap,heights,SIZE
from fastapi import HTTPException
class Heights(unittest.TestCase):
 def test_bounds(self):
    b=bounds(4522,8428);self.assertTrue(b[0]<-80.632<b[2] and b[1]<-5.194<b[3])
 def test_outside(self):
    with self.assertRaises(HTTPException):heights(0,0)
 def test_contract(self):
    with patch('building_heights111.height_tile',return_value=(bytes([255])*(SIZE*SIZE),0,0)):
        r=heights(4522,8428);self.assertEqual(len(r.body),SIZE*SIZE);self.assertEqual(r.headers['x-height-valid'],'0')
 def test_overlap(self):
    self.assertFalse(overlap((0,0,1,1),(1,0,2,1)))
if __name__=='__main__':unittest.main()
