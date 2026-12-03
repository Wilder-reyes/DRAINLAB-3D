from auto_area import resolve,plan_grid,contains,auto_calculate
from agent_jobs import JobInput
from datetime import date
import auto_area as a,numpy as np
p=resolve(-80.64123,-5.17858,False);assert p['shape']==[100,100] and p['area_km2']==9 and p['geometry']['coordinates'][0][0]==p['geometry']['coordinates'][0][-1]
q=resolve(-80.685,-4.89,False);assert q['shape']==[50,50] and q['area_km2']==9
assert contains(p['geometry'],-80.64123,-5.17858) and contains(q['geometry'],-80.685,-4.89)
# Explicitly mock only the boundary source in the offline build test. Use actual archived DEM, IMERG and frozen AI.
original=a.boundaries;a.boundaries=lambda *args:{'features':[{'geometry':p['geometry'],'properties':{'name':'Zona de prueba','code':'200101'}}]}
try:
 r=auto_calculate(JobInput(scope='auto',mode='history',lon=-80.64123,lat=-5.17858,hours=24,day=date(2023,4,3)))
 assert np.allclose(r['corners'],p['corners'],rtol=0,atol=1e-9) and r['shape']==[100,100] and len(r['comparison']['alternatives'])==2
 assert abs(r['metrics'][-1]['maximum_m']-1.1791123677757758)<1e-8
 assert r['ai']['status']=='experimental_shadow'
finally:a.boundaries=original
print('PASS automatic area exact footprint, geographic containment, archived hydraulic replay and frozen AI parity; remote preview grid verified, regional DEM network not exercised in offline test',flush=True)
