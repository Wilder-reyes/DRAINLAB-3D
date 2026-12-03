import numpy as np,json
from datetime import date
from surface import simulate as physical
from interventions import simulate,compare,encode,stats
from urban_api import urban,UrbanRequest
z=np.array([[10.,10.,10.,10.,10.],[10.,9.,9.,9.,10.],[10.,9.,8.,9.,10.],[10.,9.,9.,9.,10.],[10.,10.,10.,10.,10.]])
grid=np.zeros_like(z,dtype=int);initial=np.zeros_like(z);rain=np.array([[15.],[5.]])
h,b=simulate(z,initial,grid,rain,30)
a=initial.copy();actual=[a.copy()]
for row in rain:
    a=physical(z,row[None,:],grid,1.,.04,a,30.,3600,30,True)['end_depth_m'];actual.append(a.copy())
assert np.allclose(h,actual,atol=1e-12);assert b['relative_mass_error']<1e-10
p,pb=simulate(z,initial,grid,rain,30,pump=(2,2),capacity=500)
assert pb['pumped_m3']>0 and pb['pumped_m3']<=1000 and p[-1].sum()<h[-1].sum()
r,rb=simulate(z,initial,grid,rain,30,.85)
assert abs(rb['runoff_input_m3']/b['runoff_input_m3']-.85)<1e-10 and r[-1].sum()<h[-1].sum()
zero,zb=simulate(z,initial,grid,np.zeros((2,1)),30,pump=(2,2),capacity=500);assert not zero.any() and zb['pumped_m3']==0
result=compare(z,30,grid,{'initial':initial,'effective':rain},[encode(x) for x in h],[stats(x,30) for x in h]);assert len(result['alternatives'])==2 and all(len(x['frames'])==3 for x in result['alternatives'])
print('PASS exact solver parity, runoff reduction, dynamic pump, dry case, frame and mass contracts',flush=True)
r=urban(UrbanRequest(lon=-80.64123,lat=-5.17858,width_m=3000,mode='imerg',day=date(2023,4,3),hours=24,compare=True))
assert r['comparison']['status']=='screening_only' and r['shape']==[100,100]
assert r['ai']['status']=='experimental_shadow' and r['ai']['window_shape']==[24,24] and not r['ai']['empirical_validation_passed']
for alt in r['comparison']['alternatives']:
    assert len(alt['frames'])==25 and alt['balance']['relative_mass_error']<1e-6
    assert alt['frames'][0]==r['frames'][0]
print('AGENT_GATE '+json.dumps({'baseline':r['metrics'][-1],'alts':[{'id':x['id'],'final':x['metrics'][-1],'balance':x['balance'],'pump_cell':x['pump_cell']} for x in r['comparison']['alternatives']],'ai':{k:r['ai'][k] for k in ('status','ai_metrics','reference_metrics','mass_error','comparison_scope')},'source':'Real archived IMERG event with historical SMAP as available; experimental alternatives, not observed outcomes'}),flush=True)
