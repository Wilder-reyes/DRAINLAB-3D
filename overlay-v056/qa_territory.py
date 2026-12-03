from territory_api import adaptive,tile_window,coords,AreaRequest,check
from smap_archive import initial_soil
from forecast_api import local_start,POINTS
from datetime import date
from fastapi import HTTPException
g={'type':'Polygon','coordinates':[[[-80.8,-5.3],[-80.5,-5.3],[-80.5,-5.0],[-80.8,-5.0],[-80.8,-5.3]]]}
r,c,t,crs,dx=adaptive(g);assert r*c<=32000 and dx>=90 and crs=='EPSG:32717'
assert len(coords(g))==5
try:check("20' OR 1=1")
except HTTPException:pass
else:raise AssertionError('Unsafe UBIGEO accepted')
v,m=initial_soil(local_start(date(2017,3,27)),POINTS);assert len(v)==6 and v[0]==.3527 and m['native_resolution_km']==9
v,m=initial_soil(local_start(date(2017,3,27)),[(-79.4,-5.2)]);assert v==[None]
print('PASS administrative adaptive grid, input constraints, dated SMAP values and no extrapolation',flush=True)
