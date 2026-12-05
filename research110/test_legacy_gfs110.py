import unittest
from unittest.mock import patch
from datetime import datetime,timezone
import numpy as np
from fastapi import HTTPException
from legacy_gfs110 import live,retrospective
from gfs110 import Unavailable
UTC=timezone.utc
P=((-80.63,-5.18),)
T=datetime(2026,11,29,5,tzinfo=UTC)
GOOD=(np.ones((30,1)),[.29],{'antecedent_hours':24})
class Legacy(unittest.TestCase):
 def test_live(self):
    with patch('gfs110.weather',return_value=GOOD):self.assertIs(live(None,P,T,6,'forecast'),GOOD)
 def test_block_dry(self):
    with patch('gfs110.weather',side_effect=Unavailable('blocked')):
        with self.assertRaises(HTTPException):live(lambda *a:(np.ones((6,1)),[None],{'antecedent_hours':0}),P,T,6,'forecast')
 def test_history_unchanged(self):
    with patch('gfs110.weather',side_effect=AssertionError('Do not call GFS')):self.assertEqual(live(lambda *a:'historical',P,T,6,'reanalysis'),'historical')
 def test_retro(self):
    with patch('gfs110.weather',return_value=GOOD) as f:
        self.assertIs(retrospective(P,T,6),GOOD);f.assert_called_once_with(P,T,6,retro=True)
 def test_retro_missing(self):
    with patch('gfs110.weather',side_effect=Unavailable('archive missing')):
        with self.assertRaises(HTTPException):retrospective(P,T,6)
if __name__=='__main__':unittest.main()
