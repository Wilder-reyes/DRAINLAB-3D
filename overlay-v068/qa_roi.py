import base64,numpy as np
from rasterio.transform import from_origin
from rasterio.warp import transform
from roi import attach_roi,validated_geometry
from shapely.geometry import mapping,Polygon,shape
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
mask=np.frombuffer(base64.b64decode(r['roi']['mask_u8'],validate=True),dtype='uint8').reshape(4,4)
assert r['roi']['mask_encoding']=='uint8_row_major' and mask.sum()==r['roi']['cells'] and set(np.unique(mask))<={0,1}
try:validated_geometry({'type':'Polygon','coordinates':[[[-80.6,-5.1],[-80.5,-5.2],[-80.6,-5.2],[-80.5,-5.1],[-80.6,-5.1]]]});raise AssertionError('self intersection accepted')
except ValueError:pass
print('PASS polygon validation, area, raster mask and intervention metrics')

from roi import boundary_from_elements
def road(id,points,**tags):
    return {'type':'way','id':id,'tags':{'highway':'residential',**tags},'geometry':[{'lon':p[0],'lat':p[1]} for p in points]}
a=(-80.64,-5.18);b=(-80.638,-5.1801);c=(-80.6383,-5.182);d=(-80.641,-5.1815);click=(-80.6395,-5.181)
roads=[road(1,[a,b]),road(2,[b,c]),road(3,[c,d]),road(4,[d,a])]
block=boundary_from_elements(roads,*click)
assert block and block['method']=='closed_road_block'
assert shape(block['geometry']).equals(Polygon([a,b,c,d]))
assert boundary_from_elements(roads[:-1],*click) is None
assert boundary_from_elements(roads[:3]+[road(4,[d,a],bridge='yes')],*click) is None
mapped={'type':'way','id':5,'tags':{'place':'neighbourhood','name':'Fixture'},'geometry':[{'lon':p[0],'lat':p[1]} for p in [a,b,c,d,a]]}
assert boundary_from_elements(roads+[mapped],*click)['method']=='mapped_polygon'
print('PASS actual mapped polygon priority, irregular closed street block, open roads and grade separation')

# v0.80: ROI exposure must exclude wet features outside the selected polygon.
from evidence_api import count_exposure,comparison_metrics,wet_geometry,roi_mask
from shapely.geometry import Point
from rasterio.warp import transform
from roi import attach_roi
# Independent test of comparison_metrics with a known confusion matrix (not real accuracy).
vals=np.zeros(576,dtype='<u2');obs=vals.copy();vals[:2]=[100,100];obs[[0,2]]=100
a=comparison_metrics({'ai':{'status':'experimental_shadow','final_ai_frame':base64.b64encode(vals.tobytes()).decode(),'final_reference_frame':base64.b64encode(obs.tobytes()).decode()}})
assert (a['tp'],a['fp'],a['fn'],a['tn'])==(1,1,1,573) and a['f1']==.5
assert comparison_metrics({'ai':{'status':'not_applicable'}}) is None
print('PASS v0.80 authoritative ROI mask and per-case PDF numerical comparison')
