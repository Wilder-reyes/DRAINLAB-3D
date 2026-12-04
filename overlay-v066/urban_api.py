"""Georeferenced water surface and historical urban research. No invented water levels."""
import base64
import json
from datetime import date,datetime,timedelta,timezone
import numpy as np
import rasterio
from rasterio.windows import Window
from rasterio.warp import transform
from fastapi import APIRouter,HTTPException
from pydantic import BaseModel,Field,ConfigDict,model_validator
from threading import Lock
from typing import Literal
from data_pipeline import DATA,DEM,read_dem
from metro_api import domain,encode
from forecast_api import archive_slice,physical,point_grid,stats,iso,local_start,next_hour,weather,POINTS
from smap_archive import initial_soil
router=APIRouter(prefix='/api/v9',tags=['Urban research and evidence'])
guard=Lock()
WORLD=40075016.68557849
def f32(a):return base64.b64encode(np.asarray(a,dtype='<f4').tobytes()).decode('ascii')
def mesh_payload(z,tr,crs):
    z=np.asarray(z,float)
    if z.ndim!=2 or not np.isfinite(z).all() or z.size>100000:raise ValueError('Malla de relieve inválida')
    rr,cc=np.indices((z.shape[0]+1,z.shape[1]+1))
    xx=tr.c+tr.a*cc+tr.b*rr;yy=tr.f+tr.d*cc+tr.e*rr
    x,y=transform(crs,'EPSG:3857',xx.ravel().tolist(),yy.ravel().tolist())
    xy=np.column_stack((np.asarray(x)/WORLD+.5,.5-np.asarray(y)/WORLD))
    origin=xy[0].tolist()
    return {'shape':list(z.shape),'origin':origin,'xy_local_f32':f32(xy-origin),'ground_m_f32':f32(z),'crs':'EPSG:3857 normalized','vertical_datum':'Source DEM datum; not surveyed terrain','surface_equation':'z_dem + h','encoding':'float32_le'}
@router.get('/mesh/metro')
def metro_mesh():
    z,tr,_=domain();return mesh_payload(z,tr,'EPSG:32717')
class UrbanRequest(BaseModel):
    compare:bool=False
    design:bool=False
    roi_geometry:dict|None=None
    model_config=ConfigDict(extra='forbid',allow_inf_nan=False)
    lon:float=Field(ge=-80.72,le=-80.57)
    lat:float=Field(ge=-5.26,le=-5.12)
    width_m:Literal[1500,3000,4500]=3000
    mode:Literal['imerg','forecast','manual','retro','reanalysis']='imerg'
    day:date|None=None
    history_start_hour:int=Field(default=0,ge=0,le=23)
    issued_at:datetime|None=None
    hours:Literal[6,12,24]=24
    intensity_mmh:float=Field(default=20,ge=0,le=160)
    @model_validator(mode='after')
    def validate(self):
        if self.mode in ('imerg','reanalysis') and (self.day is None or self.day>=date.today()):raise ValueError('Fecha histórica requerida')
        if self.mode not in ('imerg','reanalysis') and self.day is not None:raise ValueError('Fecha solo para reconstrucción histórica')
        if self.history_start_hour and self.mode not in ('imerg','reanalysis'):raise ValueError('Hora inicial solo en modo histórico')
        if self.mode in ('imerg','reanalysis') and local_start(self.day)+timedelta(hours=self.history_start_hour+self.hours)>datetime.now(timezone.utc):raise ValueError('El horizonte histórico debe haber finalizado')
        if self.mode=='retro':
            from retro import normalize_issue
            self.issued_at=normalize_issue(self.issued_at,self.hours)
        elif self.issued_at is not None:raise ValueError('Fecha de emisión solo en retrospectivo')
        if self.mode=='manual' and self.intensity_mmh*self.hours>500:raise ValueError('Máximo 500 mm')
        return self
def urban_terrain(s):
    with rasterio.open(DEM) as ds:
        x,y=transform('EPSG:4326',ds.crs,[s.lon],[s.lat]);r,c=ds.index(x[0],y[0]);N=s.width_m//30;r-=N//2;c-=N//2
        if r<0 or c<0 or r+N>ds.height or c+N>ds.width:raise HTTPException(422,'La ventana debe quedar dentro del DEM metropolitano archivado')
        window=Window(c,r,N,N);z=ds.read(1,window=window).astype(float);tr=ds.window_transform(window)
    if not np.isfinite(z).all():raise HTTPException(422,'DEM incompleto')
    return z,tr,r,c
@router.post('/urban/scenario')
def urban(s:UrbanRequest):
    if not guard.acquire(blocking=False):raise HTTPException(429,'Motor urbano ocupado')
    try:
        z,tr,r,c=urban_terrain(s);crs='EPSG:32717';n=len(z)
        start=s.issued_at if s.mode=='retro' else local_start(s.day)+timedelta(hours=s.history_start_hour) if s.mode in ('imerg','reanalysis') else next_hour()
        if s.mode=='imerg':
            pts=POINTS;raw,w=archive_slice(start,s.hours,points=pts);soil,smap=initial_soil(start,pts);prior=24
            w['smap']=smap;w['locations']=[{'requested_lon':p[0],'requested_lat':p[1],'initial_soil_m3_m3':soil[i],'antecedent_rain_mm':float(raw[:24,i].sum()),'forecast_or_history_rain_mm':float(raw[24:,i].sum())} for i,p in enumerate(pts)]
        elif s.mode=='reanalysis':
            from forecast_api import explicit_reanalysis
            pts=((round(s.lon,4),round(s.lat,4)),);raw,soil,w=explicit_reanalysis(pts,start,s.hours);prior=24
        elif s.mode=='retro':
            from retro import archived_weather
            pts=((round(s.lon,4),round(s.lat,4)),);raw,soil,w=archived_weather(pts,start,s.hours);prior=24
        elif s.mode=='forecast':
            pts=((round(s.lon,4),round(s.lat,4)),);raw,soil,w=weather(pts,start,s.hours,'forecast');prior=int(w.get('antecedent_hours',24))
        else:
            pts=((s.lon,s.lat),);raw=np.full((s.hours,1),s.intensity_mmh);soil=[None];prior=0;w={'provider':'Lluvia impuesta','locations':[{'forecast_or_history_rain_mm':s.hours*s.intensity_mmh}]}
        grid=point_grid(z,tr,crs,pts);capture={} if s.compare else None
        frames,metrics,mass,_,_=physical(z,30.,raw,soil,grid,s.hours,prior=prior,capture=capture)
        comparison=None
        ai={'status':'not_applicable','reason':'Malla urbana 50–150 celdas por lado; CNN-GRU aún no validada en esta extensión'}
        if s.compare:
            from interventions import compare
            from forecast_api import ai_comparison
            mask=None
            if s.roi_geometry is not None:
                from roi import rasterize_roi
                mask,_=rasterize_roi(s.roi_geometry,tr,z.shape,30.)
            comparison=compare(z,30.,grid,capture,frames,metrics,design=s.design,roi_mask=mask)
            a=n//2-12;b=a+24
            ai=ai_comparison(z[a:b,a:b],raw[prior:prior+6],grid[a:b,a:b],'archived_dem',6)
            ai['comparison_scope']='Ventana central 720 × 720 m, primeras 6 h; escenario separado, seco y cerrado'
            ai['window']=[a,a,b,b]
            if ai.get('status')=='experimental_shadow':
                ai['window_shape']=[24,24]
                ai['window_terrain_mesh']=mesh_payload(z[a:b,a:b],tr*rasterio.Affine.translation(a,a),crs)
        cor=[tr*(0,0),tr*(n,0),tr*(n,n),tr*(0,n)];x,y=transform(crs,'EPSG:4326',[p[0] for p in cor],[p[1] for p in cor])
        from rain_evidence import rainfall
        result=dict(rainfall=rainfall(raw,grid,prior),comparison=comparison,shape=list(z.shape),cell_m=30,area_km2=z.size*900/1e6,corners=list(map(list,zip(x,y))),frames=frames,times_h=list(range(s.hours+1)),metrics=metrics,mass_relative_error=mass,weather=w,terrain_mesh=mesh_payload(z,tr,crs),kind='historical_reconstruction' if s.mode in ('imerg','reanalysis') else 'retrospective_forecast' if s.mode=='retro' else 'forecast' if s.mode=='forecast' else 'scenario',name='Ventana urbana metropolitana',scope='urban',start_utc=iso(start) if s.mode!='manual' else None,source='Copernicus DSM archivado 30 m',ai=ai,warning='Modelo de cribado pluvial. Profundidad calculada, no observada. DSM no representa cotas de calles exactas, sin bombeo, alcantarillado ni caudal fluvial acoplado. Antecedentes disponibles: '+str(prior)+' h.',encoding='uint16_le_mm')
        if s.mode in ('retro','imerg','reanalysis'):
            from retro import observed_comparison
            result['backtest']=observed_comparison(result,r,c)
        return result
    except (ValueError,RuntimeError) as e:raise HTTPException(422,str(e)) from e
    finally:guard.release()
PECHP=[
 {'date':'2026-12-01','station':'Puente Sánchez Cerro','ubigeo':'200104','q07_m3s':431.,'mean24_m3s':246.25,'max24_m3s':431.,'rain24_mm':17.5},
 {'date':'2026-12-02','station':'Puente Sánchez Cerro','ubigeo':'200104','q07_m3s':379.,'mean24_m3s':479.,'max24_m3s':603.,'rain24_mm':6.5},
 {'date':'2026-12-01','station':'Río Chira (Sullana)','ubigeo':'200601','q07_m3s':1000.,'mean24_m3s':912.5,'max24_m3s':1000.,'rain24_mm':25.},
 {'date':'2026-12-02','station':'Río Chira (Sullana)','ubigeo':'200601','q07_m3s':880.,'mean24_m3s':646.66,'max24_m3s':1000.,'rain24_mm':80.},
 {'date':'2026-12-01','station':'Tambogrande','ubigeo':'200114','q07_m3s':333.1,'mean24_m3s':249.8,'max24_m3s':339.,'rain24_mm':6.},
 {'date':'2026-12-02','station':'Tambogrande','ubigeo':'200114','q07_m3s':301.1,'mean24_m3s':360.4,'max24_m3s':416.8,'rain24_mm':25.},
 {'date':'2026-12-01','station':'Ardilla','ubigeo':'200604','q07_m3s':242.2,'mean24_m3s':271.2,'max24_m3s':359.6,'rain24_mm':.9},
 {'date':'2026-12-02','station':'Ardilla','ubigeo':'200604','q07_m3s':858.8,'mean24_m3s':379.19,'max24_m3s':874.3,'rain24_mm':71.},
 {'date':'2026-12-01','station':'El Ciruelo','ubigeo':'200210','q07_m3s':61.,'mean24_m3s':61.58,'max24_m3s':72.,'rain24_mm':4.4},
 {'date':'2026-12-02','station':'El Ciruelo','ubigeo':'200210','q07_m3s':216.8,'mean24_m3s':121.64,'max24_m3s':251.3,'rain24_mm':32.5}
]
@router.get('/hydrology')
def hydrology():
    peak=json.loads((DATA/'river2017'/'peak_day.json').read_text())
    return {'source':'PECHP_Hidrometeorologia.zip, datos_hidrometeorologicos_2026-12-01.csv y 2026-12-02.csv','status':'archived_not_live','latest_date':'2026-12-02','records':PECHP,'2017_peak':peak,'warning':'Caudal observado, no convertido a profundidad sin batimetría, curva de gasto y datum. No se suma al agua pluvial. Los registros de 2017 corresponden a Los Ejidos.'}
@router.get('/validation')
def validation():
    report=json.loads((DATA/'final'/'replay_report.json').read_text())
    return {'status':'not_validated_for_operational_flood_prediction','flood_diagnostics':[{ 'run':k,'cutoff_utc':v['cutoff_utc'],'metrics':v['scenarios']['base']['metrics']} for k,v in report['runs'].items()], 'pechp_daily_q07_mae_m3s':{'horizons_h':[24,48,72],'persistence':[22.7795698925,33.3423913043,42.3005464481],'ridge':[55.1944116889,48.3757368116,55.2376940719],'gradient_boosting':[64.1857415585,69.1432052832,61.9257921131],'gru':[76.1016623773,72.3222248342,72.1944217766],'heldout_n':[186,184,183],'train_years':[2022,2023,2024],'validation_year':2025,'test_year':2026,'decision':'GRU rejected; no production forecast'},'warning':'Retrospective checks, correlated spatial labels and daily archive latency; not operational validation. No independently measured depth field.'}
