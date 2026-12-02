"""Compare connected vs independent reservoirs under identical scenario assumptions."""
import json,time
import numpy as np
import pandas as pd
from data_pipeline import DATA,sha
from routed import route
from sector_model import balance


def evaluate(out=DATA):
    p=out/'routed_network.npz';s=out/'imerg_series.csv';meta=json.loads((out/'imerg_report.json').read_text());m=json.loads((out/'routed_manifest.json').read_text())
    if sha(p)!=m['network_sha256'] or sha(s)!=meta['series_sha256']:raise ValueError('Input hash mismatch')
    with np.load(p,allow_pickle=False) as v:n={k:v[k] for k in v.files}
    a=n['area'];cap=n['storage'];f=pd.read_csv(s,parse_dates=['time_utc']); storms=[]
    for year in (2017,2023):
        complete=[(day,g.rain_mm.to_numpy()) for day,g in f[f.time_utc.dt.year==year].groupby(f.time_utc.dt.date) if len(g)==48 and g.valid.all()]
        day,r=max(complete,key=lambda d:d[1].sum());storms.append((str(day),'historic forcing, simulated response',r))
    storms.extend([('dry','synthetic',np.zeros(48)),('uniform_120mm','synthetic',np.full(48,2.5)),('peak_120mm','synthetic',np.r_[np.zeros(22),[30.,30.,30.,30.],np.zeros(22)])])
    rows=[]
    for name,kind,r in storms:
        for k in (.35,.65,.85):
            start=time.perf_counter();v=route(n,r,k);elapsed=time.perf_counter()-start
            independent=balance(r,a,cap,k,0.)
            row={'scenario':name,'kind':kind,'rain_total_mm':float(r.sum()),'runoff_assumed':k,'inflow_m3':float(v['local_inflow_m3'].sum()),'connected_boundary_outflow_m3':v['boundary_outflow_m3'],'connected_storage_m3':float(v['end_storage_m3'].sum()),'independent_unrouted_spill_m3':float(independent['spill_m3'].sum()),'independent_storage_m3':float(independent['final_storage_m3'].sum()),'internal_spilling_nodes':int(((v['through_spill_m3']>0)&(n['downstream']>0)).sum()),'relative_mass_error':abs(v['mass_residual_m3'])/max(1.,float(v['local_inflow_m3'].sum())),'seconds':elapsed}
            rows.append(row)
    result={'network_sha256':sha(p),'imerg_series_sha256':sha(s),'scenarios':rows,'maximum_relative_mass_error':max(r['relative_mass_error'] for r in rows),'status':'numerical_verification_only','warning':'Selected peak complete UTC days retrospectively. Uniform regional mean, no observed flood depths, no verified drainage, instantaneous transfers. Comparison is not forecast skill.'}
    (out/'routing_evaluation.json').write_text(json.dumps(result,indent=2));return result

if __name__=='__main__':print(json.dumps(evaluate(),indent=2))
