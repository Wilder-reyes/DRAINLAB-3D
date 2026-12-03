from urban_api import urban,UrbanRequest,mesh_payload,metro_mesh,hydrology,validation
from datetime import date
import base64,numpy as np
from rasterio.transform import from_origin
z=np.array([[20.,21.],[22.,23.]])
m=mesh_payload(z,from_origin(500000,9400000,30,30),'EPSG:32717')
assert m['shape']==[2,2]
xy=np.frombuffer(base64.b64decode(m['xy_local_f32']),dtype='<f4').reshape(-1,2)
ground=np.frombuffer(base64.b64decode(m['ground_m_f32']),dtype='<f4')
assert xy.shape==(9,2) and np.allclose(xy[0],0) and np.allclose(ground,z.ravel())
assert xy[1,0]>xy[0,0] and xy[3,1]>xy[0,1]
h=hydrology();assert len(h['records'])==10 and h['records'][1]['q07_m3s']==379.
assert validation()['pechp_daily_q07_mae_m3s']['decision'].startswith('GRU rejected')
r=urban(UrbanRequest(lon=-80.64123,lat=-5.17858,width_m=3000,mode='imerg',day=date(2023,4,3),hours=24))
assert r['shape']==[100,100] and len(r['frames'])==25 and r['mass_relative_error']<1e-6
assert r['terrain_mesh']['shape']==r['shape'] and r['area_km2']==9.
assert r['ai']['status']=='not_applicable'
import json
print('URBAN_GATE '+json.dumps({'shape':r['shape'],'area_km2':r['area_km2'],'mass_error':r['mass_relative_error'],'rain_mm':[x['forecast_or_history_rain_mm'] for x in r['weather']['locations']],'max_over_frames_m':max(x['maximum_m'] for x in r['metrics']),'end':r['metrics'][-1],'source':'2023-04-03 archived IMERG; 24h antecedent'}),flush=True)
print('PASS urban 3km historical, mass balance, exact projected mesh, hydrology and validation metadata',flush=True)
