"""Validate and aggregate Harmony GPM IMERG Final V07B subsets, never impute gaps."""
import argparse, io, json, re, zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
import h5py
import numpy as np
import pandas as pd
from data_pipeline import DATA, BBOX, sha

PATTERN = re.compile(r'\.(\d{8})-S(\d{6})-E(\d{6})\.')
EPOCH = datetime(1980,1,6,tzinfo=timezone.utc)
WINDOWS = {2017: ('2017-03-01','2017-05-01'), 2023: ('2023-01-01','2023-05-01')}

def read_archive(path, year):
    start,end = map(pd.Timestamp,WINDOWS[year]); start=start.tz_localize('UTC'); end=end.tz_localize('UTC')
    expected=pd.date_range(start,end,freq='30min',inclusive='left')
    records={}; grid=None; w=None
    with zipfile.ZipFile(path) as z:
        names=[i for i in z.infolist() if not i.is_dir()]
        if len(names)>len(expected) or any(i.file_size>2_000_000 or not i.filename.endswith('.nc4') for i in names): raise ValueError('Unexpected archive members')
        for i in names:
            match=PATTERN.search(i.filename)
            if not match: raise ValueError('Missing timestamp in filename')
            stamp=datetime.strptime(match[1]+match[2],'%Y%m%d%H%M%S').replace(tzinfo=timezone.utc)
            if stamp not in expected or stamp in records: raise ValueError('Duplicate or out-of-range interval')
            with h5py.File(io.BytesIO(z.read(i))) as f:
                g=f['Grid']; header=dict(line.split('=',1) for line in f.attrs['FileHeader'].decode().split(';\n') if '=' in line)
                if header.get('ProductVersion')!='V07B' or header.get('DOI')!='10.5067/GPM/IMERG/3B-HH/07' or datetime.fromisoformat(header['StartGranuleDateTime'].replace('Z','+00:00'))!=stamp: raise ValueError('Product/time mismatch')
                tb=g['time_bnds'][:]; sec=(stamp-EPOCH).total_seconds()
                if tb.shape!=(1,2) or not np.allclose(tb[0],[sec,sec+1800],rtol=0,atol=1) or abs(float(g['time'][0])-sec)>1: raise ValueError('Invalid time bounds')
                lat,lon,lb,ob=(g[k][:].astype(float) for k in ('lat','lon','lat_bnds','lon_bnds'))
                if not np.isfinite(np.concatenate([lat,lon,lb.ravel(),ob.ravel()])).all() or not np.allclose(lb[:,1]-lb[:,0],.1,atol=1e-5) or not np.allclose(ob[:,1]-ob[:,0],.1,atol=1e-5): raise ValueError('Invalid grid')
                p=g['precipitation']; a=p[:]
                if p.attrs['units']!=b'mm/hr' or p.attrs['DimensionNames']!=b'time,lon,lat' or a.shape!=(1,len(lon),len(lat)): raise ValueError('Unexpected precipitation dimensions/units')
                if grid is None:
                    grid=(lat,lon,lb,ob); west,south,east,north=BBOX
                    # Area weighting by spherical latitude bands and intersecting longitude widths.
                    lo=np.maximum(lb[:,0],south); hi=np.minimum(lb[:,1],north)
                    w=np.maximum(0,np.minimum(ob[:,1],east)-np.maximum(ob[:,0],west))[:,None]*np.maximum(0,np.sin(np.deg2rad(hi))-np.sin(np.deg2rad(lo)))[None,:]
                    target=(east-west)*(np.sin(np.deg2rad(north))-np.sin(np.deg2rad(south)))
                    if not np.isclose(w.sum(),target,rtol=1e-4): raise ValueError('Incomplete AOI coverage')
                    w/=w.sum()
                elif not all(np.array_equal(x,y) for x,y in zip(grid,(lat,lon,lb,ob))): raise ValueError('Grid changed')
                a=a[0].astype(float); a[(a<0)|~np.isfinite(a)]=np.nan
                records[stamp]=a
    if grid is None: raise ValueError('Empty archive')
    values=np.stack([records.get(t,np.full(w.shape,np.nan)) for t in expected]); valid=np.isfinite(values[:,w>0]).all(axis=1)
    mean=np.full(len(expected),np.nan); mean[valid]=(values[valid][:,w>0]*w[w>0]).sum(axis=1); frame=pd.DataFrame({'time_utc':expected,'rain_mm_h':mean,'rain_mm':mean*.5,'valid':valid})
    for i in range(len(grid[1])):
        for j in range(len(grid[0])):frame[f'cell_{i}_{j}_mm_h']=values[:,i,j]
    for hours in (1,3,6,12,24,72,168): frame[f'prior_{hours}h_mm']=frame.rain_mm.shift(1).rolling(hours*2,min_periods=hours*2).sum()
    report={'year':year,'archive_sha256':sha(path),'files':len(records),'expected_intervals':len(expected),'missing_intervals':len(expected)-len(records),'invalid_present_intervals':int(len(records)-valid.sum()),'valid_intervals':int(valid.sum()),'first_utc':min(records).isoformat(),'last_utc':max(records).isoformat(),'grid_lon':grid[1].tolist(),'grid_lat':grid[0].tolist(),'valid_cell_values':int(np.isfinite(values).sum()),'native_cells':int(w.size),'coverage_fraction':float(valid.mean()),'regional_observed_interval_sum_mm':float(frame.rain_mm.sum()),'peak_regional_mm_h':float(frame.rain_mm_h.max()),'missing_utc':[t.isoformat() for t in expected if t not in records]}
    return frame, report

def ingest(paths,out=DATA):
    out=Path(out);out.mkdir(parents=True,exist_ok=True); reports=[];frames=[]
    for year,path in sorted(paths.items()):
        f,r=read_archive(path,year);frames.append(f);reports.append(r)
    p=out/'imerg_series.csv';pd.concat(frames,ignore_index=True).to_csv(p,index=False)
    result={'product':'GPM_3IMERGHH.07 V07B Final Run','kind':'retrospective satellite precipitation estimate','units':'mm/h and mm per 30 min','bbox':list(BBOX),'series_sha256':sha(p),'windows':reports,'operational_forecast':False}
    (out/'imerg_report.json').write_text(json.dumps(result,indent=2),encoding='utf8');return result

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('zip2017');p.add_argument('zip2023');a=p.parse_args();print(json.dumps(ingest({2017:a.zip2017,2023:a.zip2023}),indent=2))
