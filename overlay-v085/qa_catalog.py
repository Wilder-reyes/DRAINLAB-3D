import territory_api as t
from auto_area import catalog_selection,CatalogSelection
import numpy as np
from fastapi import HTTPException
# Exact local data required even when the provider is entirely unavailable.
t.get=lambda *args,**kwargs:(_ for _ in ()).throw(AssertionError("Unexpected external boundary query"))
assert len(t.boundaries(4,'20')['features'])==8
assert len(t.boundaries(6,'20',True)['features'])==65
assert t.feature('20')[1].upper()=='PIURA'
for f in t.boundaries(6,'20')['features']:
    g,name=t.feature(f['properties']['code']);assert g==f['geometry'] and name==f['properties']['name']
g={'type':'Polygon','coordinates':[[[-80.6479537,-5.1974845],[-80.6482365,-5.1973573],[-80.6486326,-5.1971986],[-80.6483788,-5.1963892],[-80.6480759,-5.1964898],[-80.647557,-5.1966641],[-80.6476444,-5.1968637],[-80.6479537,-5.1974845]]]}
r=catalog_selection(CatalogSelection(lon=-80.64791,lat=-5.1971,width_m=1500,roi_geometry=g));assert r['roi_cells']==9 and r['catalog_status']=='rasterizable'
try:catalog_selection(CatalogSelection(lon=-80.64791,lat=-5.1971,width_m=1500,roi_geometry={'type':'Polygon','coordinates':[[[-80.64791,-5.1971],[-80.64791001,-5.1971],[-80.64791001,-5.19710001],[-80.64791,-5.19710001],[-80.64791,-5.1971]]]}))
except HTTPException as e:assert e.status_code==422
else:raise AssertionError('Subcell polygon accepted')
print('PASS all 74 local admin boundaries; real recorded ROI preflight; reject subcell ROI without network',flush=True)
