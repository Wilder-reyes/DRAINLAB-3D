from datetime import timedelta
from unittest.mock import patch
import numpy as np
from gfs_archive import load, fixed_gfs, ISSUE, RUN
from retro import archived_weather
a,points,rain,sha=load()
assert np.allclose(rain[:24].sum(0),[.1875,1.5625,1.625,6.1875])
assert np.allclose(rain[24:].sum(0),[.4375,.625,.5,2])
with patch('retro.request_weather',side_effect=AssertionError('External request forbidden in archived replay')):
    x,soil,weather=archived_weather(((-80.632,-5.184),),ISSUE,6)
    assert x.shape==(30,1) and soil==[None]
    assert weather['model_run_utc']==RUN.isoformat() and weather['issue_utc']==ISSUE.isoformat()
    assert np.allclose(x[:,0],rain[:,0])
assert fixed_gfs(((-80.632,-5.184),),ISSUE-timedelta(hours=1),6) is None
assert fixed_gfs(((-79.5,-5.184),),ISSUE,6) is None
assert fixed_gfs(((-80.632,-5.184),),ISSUE,12) is None
print('PASS GFS provenance, accumulation differences, exact issue, spatial coverage, replay without external requests',sha)
