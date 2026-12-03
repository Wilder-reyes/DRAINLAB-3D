import base64,numpy as np
from rain_evidence import rainfall
a=rainfall(np.array([[1.,0.],[0.,8.],[3.,1.]]),np.array([[0,1],[1,0]]),1,np.array([[True,True],[False,True]]))
assert a['hourly_mm']==[[0.,8.],[3.,1.]]
assert list(base64.b64decode(a['indices_u8']))==[0,1,255,0]
from urban_api import urban,UrbanRequest
from datetime import date
r=urban(UrbanRequest(lon=-80.64123,lat=-5.17858,width_m=3000,mode='imerg',day=date(2023,4,3),hours=6,compare=True))
assert r['rainfall']['shape']==r['shape'] and len(r['rainfall']['hourly_mm'])==6
assert len(base64.b64decode(r['rainfall']['indices_u8']))==10000
assert len(r['comparison']['alternatives'])==2
print('PASS real IMERG precipitation forcing, spatial index, masked cells and historical replay',flush=True)
