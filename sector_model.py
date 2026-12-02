"""Sector-scale water balance and reproducible emulator pilot. Not a flood forecast."""
import argparse, json, time
from pathlib import Path
import numpy as np
import pandas as pd
import rasterio
from rasterio.windows import from_bounds
from rasterio.warp import reproject, transform, transform_bounds, Resampling
from scipy.stats import qmc
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.metrics import mean_absolute_error, mean_squared_error
from data_pipeline import DATA, CRS, read_dem, sha
from engine import terrain
from territory import index_basins


def build_sectors(cover, out=DATA):
    z,tr,meta=read_dem(); t=terrain(z,30); groups,catch,rows=index_basins(t)
    with rasterio.open(cover) as src:
        west,south,east,north=transform_bounds(CRS,src.crs,tr.c,tr.f+tr.e*z.shape[0],tr.c+tr.a*z.shape[1],tr.f)
        win=from_bounds(west,south,east,north,src.transform).round_offsets().round_lengths()
        win=rasterio.windows.Window(win.col_off-2,win.row_off-2,win.width+4,win.height+4)
        a=src.read(1,window=win,boundless=True,fill_value=0); source_tr=src.window_transform(win)
        if not np.isin(a,[0,10,20,30,40,50,60,70,80,90,95,100]).all(): raise ValueError('Unknown WorldCover class')
        def fraction(mask):
            f=np.zeros(z.shape,np.float32);reproject(mask.astype(np.float32),f,src_transform=source_tr,src_crs=src.crs,dst_transform=tr,dst_crs=CRS,resampling=Resampling.average);return f
        coverage=fraction(a>0); urban=fraction(a==50); water=fraction(np.isin(a,[80,90,95])); vegetation=fraction(np.isin(a,[10,20,30,40,100]))
        if np.min(coverage[t['valid']])<.99:raise ValueError('Incomplete cover on terrain')
    size=int(catch.max())+1; counts=np.bincount(catch.ravel(),minlength=size)
    def sums(a):return np.bincount(catch.ravel(),weights=a.ravel(),minlength=size)
    u,v,w=map(sums,(urban,vegetation,water)); result=[]
    for b in rows:
        i=b['id']; n=counts[i]; x,y=tr*(b['col']+.5,b['row']+.5); lon,lat=transform(CRS,'EPSG:4326',[x],[y]); result.append({**b,'lon':lon[0],'lat':lat[0],'built_fraction':float(u[i]/n),'vegetation_fraction':float(v[i]/n),'water_wetland_fraction':float(w[i]/n)})
    report={'dem_sha256':meta['processed_sha256'],'worldcover_sha256':sha(cover),'source_year':2021,'sectors':result,'note':'DSM strict D8; WorldCover built fraction is not imperviousness. Neither inventory nor receptor verified.'}
    (Path(out)/'sector_features.json').write_text(json.dumps(report,separators=(',',':')),encoding='utf8');return report


def balance(rain_mm, area, capacity_m3, runoff, outlet_lps, initial_m3=0.,dt_s=1800):
    """Vectorized independent sector reservoirs. Spill leaves control volume, not a routed flood."""
    r=np.asarray(rain_mm,float); a,c,k,q,s=np.broadcast_arrays(*[np.asarray(x,float) for x in (area,capacity_m3,runoff,outlet_lps,initial_m3)]);s=s.copy()
    if r.ndim<1 or any(not np.isfinite(x).all() for x in (r,a,c,k,q,s)) or np.any(r<0) or np.any(a<=0) or np.any(c<0) or np.any((k<0)|(k>1)) or np.any(q<0) or np.any((s<0)|(s>c)) or not np.isfinite(dt_s) or dt_s<=0:raise ValueError('Invalid balance inputs')
    init=s.copy(); total=np.zeros_like(s); drained=total.copy(); spill=total.copy(); peak=s.copy()
    for p in r:
        inflow=p*a*k/1000; removal=np.minimum(s+inflow,q*dt_s/1000); remaining=s+inflow-removal; excess=np.maximum(remaining-c,0); s=remaining-excess;total+=inflow;drained+=removal;spill+=excess;peak=np.maximum(peak,s)
    return {'inflow_m3':total,'drained_m3':drained,'spill_m3':spill,'peak_storage_m3':peak,'final_storage_m3':s,'mass_residual_m3':init+total-drained-spill-s}


def experiment(sectors,series,out=DATA):
    """Bounded, grouped synthetic emulator experiment; real rain forcing is not real flood truth."""
    # Only urban-associated, non-water-dominated candidate sectors with >= 4 assigned cells.
    eligible=[b for b in sectors['sectors'] if b['built_fraction']>=.2 and b['water_wetland_fraction']<.2 and b['contributing_area_proxy_m2']>=3600]
    # Fixed spatial separation by longitude. Sample independent sectors, not cell rows.
    west=[b for b in eligible if b['lon']< -80.65];east=[b for b in eligible if b['lon']>=-80.65];rng=np.random.default_rng(42)
    if min(len(west),len(east))<20:raise ValueError('Insufficient spatial sectors')
    def sample(pool,n):return [pool[i] for i in rng.choice(len(pool),min(n,len(pool)),replace=False)]
    train=sample(west,80); held=sample(east,40)
    # 48-step storm shape families. Hold out double peaks from fitting.
    def synthetic(n,seed,families):
        v=qmc.LatinHypercube(d=4,seed=seed).random(n); t=np.arange(48); a=[]
        for i,(total,duration,offset,shape) in enumerate(v):
            length=int(2+duration*40); start=int(offset*(48-length)); x=np.linspace(0,1,length);family=families[i%len(families)]
            p={'uniform':np.ones(length),'triangle':.05+1-abs(2*x-1),'rising':.1+x,'double':.05+np.exp(-((x-.25)/.13)**2)+np.exp(-((x-.75)/.13)**2)}[family];r=np.zeros(48);r[start:start+length]=p/p.sum()*(5+total*195);a.append(r)
        return np.asarray(a)
    def dataset(profiles,bs,seed):
        rs=np.random.default_rng(seed); m=len(bs); area=np.array([b['contributing_area_proxy_m2'] for b in bs]); storage=np.array([b['storage_to_spill_m3'] for b in bs]); urban=np.array([b['built_fraction'] for b in bs]); X=[]; y=[]; residual=0.
        for r in profiles:
            # Hypothetical runoff/capacity ranges; not measured. Drainage normalized by area.
            k=np.clip(.25+.5*urban+rs.uniform(-.15,.15,m),0,1); capacity=rs.uniform(0,4,m)*area/3600 # L/s: equivalent 0–4 mm/h
            initial=storage*rs.uniform(0,.5,m); ans=balance(r,area,storage,k,capacity,initial)
            residual=max(residual,float(np.max(np.abs(ans['mass_residual_m3'])/np.maximum(1,ans['inflow_m3']+initial))))
            row=np.column_stack([storage/area*1000,urban,k,capacity*3600/area,initial/area*1000,np.full(m,r.sum()),np.full(m,r.max()),np.tile(r,(m,1))]);X.append(row);y.append(ans['spill_m3']/area*1000)
        return np.concatenate(X),np.concatenate(y),residual
    frame=pd.read_csv(series,parse_dates=['time_utc']); replay=[]
    for _,g in frame[frame.time_utc.dt.year==2023].groupby(frame.time_utc.dt.date):
        if len(g)==48 and g.valid.all(): replay.append(g.rain_mm.to_numpy())
    if not replay:raise ValueError('No complete replay days')
    x,y,r1=dataset(synthetic(100,42,['uniform','triangle','rising']),train,42); xv,yv,r2=dataset(synthetic(30,123,['double']),held,123); xr,yr,r3=dataset(replay,held,2026)
    model=HistGradientBoostingRegressor(max_iter=80,max_leaf_nodes=15,l2_regularization=1,random_state=42).fit(x,y)
    def compare(xx,yy):
        start=time.perf_counter(); pred=np.maximum(model.predict(xx),0); sec=time.perf_counter()-start
        # Aggregate mass-balance lower bound, disregarding timing. Exact recurrence is the reference.
        base=np.maximum(xx[:,4]+xx[:,2]*xx[:,5]-xx[:,3]*24-xx[:,0],0)
        start=time.perf_counter(); exact=balance(xx[:,7:].T,np.full(len(xx),1000.),xx[:,0],xx[:,2],xx[:,3]*1000/3600,xx[:,4])['spill_m3']; physical=time.perf_counter()-start
        return {'samples':len(yy),'ml_mae_mm':float(mean_absolute_error(yy,pred)),'ml_rmse_mm':float(mean_squared_error(yy,pred)**.5),'aggregate_baseline_mae_mm':float(mean_absolute_error(yy,base)),'physical_recompute_mae_mm':float(mean_absolute_error(yy,exact)),'ml_inference_seconds':sec,'physical_seconds':physical}
    report={'status':'simulated_targets_only','operationally_validated':False,'train_scenarios':100,'train_sectors':len(train),'train_samples':len(y),'synthetic_test_scenarios':30,'held_out_sectors':len(held),'historical_forcing_days':len(replay),'synthetic_test':compare(xv,yv),'historical_forcing_test':compare(xr,yr),'maximum_relative_mass_residual':max(r1,r2,r3),'decision':'Do not deploy emulator: no observed-depth labels; exact sector recurrence is inexpensive.','limitations':'Independent storm families and spatial sector groups, not independent observed floods. Hypothetical runoff and outflow; no network or 2D routing. Regional rainfall applied uniformly.'}
    (Path(out)/'emulator_report.json').write_text(json.dumps(report,indent=2),encoding='utf8');return report

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('worldcover');a=p.parse_args();s=build_sectors(a.worldcover);print(json.dumps(experiment(s,DATA/'imerg_series.csv'),indent=2))
