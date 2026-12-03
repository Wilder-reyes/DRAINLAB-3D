import base64,numpy as np
from rasterio.transform import from_origin
from rasterio.warp import transform
from roi import attach_roi,validated_geometry
from shapely.geometry import mapping,Polygon
tr=from_origin(540000,9420000,30,30)
# Irregular triangle selects only a subset; independent expected raster centers.
xy=[tr*(0,0),tr*(4,0),tr*(0,4),tr*(0,0)]
x,y=transform('EPSG:32717','EPSG:4326',[p[0] for p in xy],[p[1] for p in xy])
g={'type':'Polygon','coordinates':[list(map(list,zip(x,y)))]}
h=np.arange(16,dtype='<u2').reshape(4,4)*100
frame=base64.b64encode(h.tobytes()).decode()
r={'shape':[4,4],'frames':[frame],'comparison':{'alternatives':[{'id':'pump','frames':[frame]}]}}
r=attach_roi(r,g,tr,30)
assert 6<=r['roi']['cells']<=10 and r['roi']['cells']<16
assert r['roi']['metrics'][0]==r['roi']['alternatives']['pump'][0]
assert abs(r['roi']['vector_area_km2']-.0072)<1e-8
assert r['roi']['raster_area_km2']==r['roi']['cells']*900/1e6
try:validated_geometry({'type':'Polygon','coordinates':[[[-80.6,-5.1],[-80.5,-5.2],[-80.6,-5.2],[-80.5,-5.1],[-80.6,-5.1]]]});raise AssertionError('self intersection accepted')
except ValueError:pass
print('PASS polygon validation, area, raster mask and intervention metrics')
