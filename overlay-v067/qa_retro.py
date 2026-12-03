from datetime import datetime,timedelta,timezone
import numpy as np
from retro import cycle,normalize_issue,scores
t=datetime(2026,11,29,5,tzinfo=timezone.utc)
assert t-cycle(t)>=timedelta(hours=32)
assert cycle(t).hour%6==0
assert normalize_issue(t,6)==t
for bad in (t.replace(tzinfo=None),t.replace(minute=30)):
    try:normalize_issue(bad,6);raise AssertionError('invalid issue accepted')
    except ValueError:pass
s=scores([1,1,0,0],[1,0,1,0],[1,1,1,1])
assert (s['tp'],s['fp'],s['fn'],s['tn'])==(1,1,1,1)
assert s['f1']==.5 and s['iou']==1/3
assert scores([0],[0],[0])['status']=='no_valid_observation_cells'
assert scores([0],[0],[1])['precision'] is None
print('PASS retrospective chronology and masked metrics')
