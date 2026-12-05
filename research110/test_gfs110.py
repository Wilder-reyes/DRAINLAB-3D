import unittest
from datetime import datetime,timedelta,timezone
import numpy as np
from gfs110 import hourly,weather,Unavailable,LATS,LONS
UTC=timezone.utc
class Contract(unittest.TestCase):
 def test_reset(self):
    a={5:(0,np.array([5.])),6:(0,np.array([7.])),7:(6,np.array([3.])),8:(6,np.array([4.]))}
    self.assertEqual(hourly(a,6,8).ravel().tolist(),[2.,3.,1.])
 def test_bad_reset(self):
    with self.assertRaises(Unavailable):hourly({5:(0,np.array([5.])),6:(2,np.array([7.]))},6,6)
 def test_negative(self):
    with self.assertRaises(Unavailable):hourly({5:(0,np.array([5.])),6:(0,np.array([4.]))},6,6)
 def test_issue(self):
    start=datetime(2026,11,29,5,tzinfo=UTC)
    def reader(run,lead,kind):
        return lead-1,np.full((len(LATS),len(LONS)),.22 if kind=='soil' else .5),start-timedelta(days=2),{}
    raw,soil,w=weather([(-80.632,-5.184)],start,6,True,reader)
    self.assertEqual(raw.shape,(30,1));self.assertEqual(soil,[.22]);self.assertEqual(w['antecedent_hours'],24)
    def late(run,lead,kind):
        a,b,_,p=reader(run,lead,kind);return a,b,start+timedelta(hours=1),p
    with self.assertRaises(Unavailable):weather([(-80.632,-5.184)],start,6,True,late)
if __name__=='__main__':unittest.main()
