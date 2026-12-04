"""Independent daily streamflow routing test; not an inundation-map or level validation."""
import csv,io,json,urllib.request,hashlib,math,datetime,unicodedata
from pathlib import Path
import numpy as np
url='https://www.datosabiertos.gob.pe/sites/default/files/tb_medida_estaciones_act.csv'
out=Path('dist');out.mkdir(exist_ok=True)
rep={'source':url,'protocol':'Daily 07:00 measurements, alternate upstream station Puente Nacara, Sanchez Cerro downstream. Alternate selected because Tambogrande test input is identically zero; same period previously audited, exploratory comparison not new untouched test. Calibration 2022–2023, selection 2024, final test 2025–2026. No future upstream values, no downstream observations used in prediction except calibration. Routing kernel nonnegative and sums to one; optional fitted nonnegative lateral inflow constant reported separately. Not stage or flood extent validation. Gate NSE>=0.7, KGE>=0.7, absolute volume bias<=15%, beat unadjusted same-day upstream on RMSE.'}
try:
    with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'DRAINLAB hydrologic research'}),timeout=30) as r:b=r.read(8000001)
    assert len(b)<=8000000
    rep['sha256']=hashlib.sha256(b).hexdigest();s=b.decode('utf-8-sig');rd=csv.DictReader(io.StringIO(s),dialect=csv.Sniffer().sniff(s[:3000],delimiters=',;|\t'));u={};d={};conflicts=[]
    for x in rd:
        name=''.join(c for c in unicodedata.normalize('NFKD',x['ESTACION'].upper()) if c.isalnum() and not unicodedata.combining(c))
        dest=u if 'NACARA' in name else d if 'SANCHEZCERRO' in name else None
        if dest is None or x['UNIDAD_MEDIDA'].strip().lower()!='m3/s':continue
        try:
            day=datetime.datetime.strptime(x['FECHA_REGISTRO'],'%Y%m%d').date();q=float(x['CAUDAL07H'])
            if not math.isfinite(q) or q<0:continue
        except ValueError:continue
        if day in dest and dest[day]!=q:conflicts.append(str(day));dest[day]=None
        else:dest[day]=q
    for x in (u,d):
        for k in list(x):
            if x[k] is None:del x[k]
    rep['raw_station_coverage']={'upstream_by_year':{str(y):{'n':sum(k.year==y for k in u),'nonzero':sum(k.year==y and v>0 for k,v in u.items())} for y in range(2022,2027)},'downstream_by_year':{str(y):{'n':sum(k.year==y for k in d),'nonzero':sum(k.year==y and v>0 for k,v in d.items())} for y in range(2022,2027)}}
    # Use complete upstream history of four consecutive dates; avoid imputing missing values.
    dates=sorted(day for day in d if all(day-datetime.timedelta(days=k) in u for k in range(4)))
    X=np.array([[u[day-datetime.timedelta(days=k)] for k in range(4)] for day in dates]);Y=np.array([d[day] for day in dates]);years=np.array([day.year for day in dates])
    masks={'calibration':years<=2023,'validation':years==2024,'test':years>=2025};assert all(m.sum()>=100 for m in masks.values())
    rep['coverage']={'upstream_days':len(u),'downstream_days':len(d),'paired_complete_days':len(dates),'conflicts':len(conflicts),'splits':{k:int(v.sum()) for k,v in masks.items()}}
    def metrics(p,y):
        e=p-y;den=np.sum((y-y.mean())**2);r=np.corrcoef(p,y)[0,1] if p.std()>0 and y.std()>0 else None;alpha=p.std()/y.std() if y.std()>0 else None;beta=p.mean()/y.mean() if y.mean()>0 else None
        return {'n':len(y),'rmse_m3s':float(np.sqrt(np.mean(e**2))),'mae_m3s':float(np.mean(abs(e))),'nse':float(1-np.sum(e**2)/den) if den>0 else None,'kge':float(1-np.sqrt((r-1)**2+(alpha-1)**2+(beta-1)**2)) if None not in (r,alpha,beta) else None,'volume_bias_pct':float(100*e.sum()/y.sum()) if y.sum()>0 else None,'correlation':float(r) if r is not None else None}
    cal=masks['calibration'];val=masks['validation'];test=masks['test']
    rep['distribution']={k:{'upstream_min':float(X[m,0].min()),'upstream_max':float(X[m,0].max()),'upstream_zero_days':int((X[m,0]==0).sum()),'downstream_min':float(Y[m].min()),'downstream_max':float(Y[m].max()),'downstream_zero_days':int((Y[m]==0).sum())} for k,m in masks.items()}
    # Discrete causal nonnegative unit-sum routing: mixtures of adjacent travel delays, independent of target flood polygons.
    candidates=[]
    for k in range(3):
        for w in np.linspace(0,1,21):
            weights=np.zeros(4);weights[k]=w;weights[k+1]=1-w;p=X@weights
            # Two arms: no lateral input, and nonnegative constant estimated exclusively in calibration.
            for arm,lateral in [('conservative',0.),('constant_lateral',max(0.,float(np.mean(Y[cal]-p[cal]))))]:
                pred=p+lateral
                candidates.append((metrics(pred[val],Y[val])['rmse_m3s'],arm,weights,lateral))
    candidates.sort(key=lambda t:t[0]);_,arm,w,lateral=candidates[0];p=X@w+lateral
    assert abs(w.sum()-1)<1e-12 and (w>=0).all() and lateral>=0
    rep['selected']={'arm':arm,'weights_lag_days_0_to_3':w.tolist(),'lateral_m3s':lateral,'scores':{k:metrics(p[m],Y[m]) for k,m in masks.items()}}
    rep['baseline_same_day']={k:metrics(X[m,0],Y[m]) for k,m in masks.items()}
    m=rep['selected']['scores']['test'];rep['gate_passed']=all(m[k] is not None for k in ('nse','kge','volume_bias_pct')) and m['nse']>=.7 and m['kge']>=.7 and abs(m['volume_bias_pct'])<=15 and m['rmse_m3s']<rep['baseline_same_day']['test']['rmse_m3s']
    rep['note']='Daily routing validation is a separate empirical subsystem. A daily unit hydrograph is not an hourly 2D river boundary, measured stage, flood depth or proof of operational inundation skill. The constant lateral arm adds modeled water explicitly; not measured tributary inflow.'
    (out/'routing-nacara-test.csv').write_text('date,upstream_m3s,downstream_measured_m3s,downstream_predicted_m3s\n'+'\n'.join(f'{dates[i]},{X[i,0]},{Y[i]},{p[i]}' for i in np.where(test)[0]))
except Exception as e:rep.update(status='failed',error=type(e).__name__+': '+str(e),gate_passed=False)
(out/'routing-nacara-audit.json').write_text(json.dumps(rep,indent=2,allow_nan=False));(out/'index.html').write_text('<h1>Daily river routing validation</h1>');print('ROUTING_AUDIT',json.dumps(rep),flush=True)
