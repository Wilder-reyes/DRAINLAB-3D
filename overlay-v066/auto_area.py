"""Resolve a click into a visible, reproducible area; never a point-depth claim."""
import numpy as np
import rasterio
from rasterio.transform import from_origin
from rasterio.warp import transform,transform_bounds,reproject,Resampling
from rasterio.windows import Window
from fastapi import APIRouter,HTTPException,Query
from pydantic import BaseModel,ConfigDict,Field as PField
from datetime import date,timedelta
from territory_api import boundaries,feature,adaptive,tile_window,tile,WORLD
from data_pipeline import DEM
from urban_api import urban,UrbanRequest,mesh_payload
from forecast_api import weather,physical,point_grid,local_start,next_hour,iso
from interventions import compare
router=APIRouter(prefix='/api/v11',tags=['Automatic analysis area'])
CRS='EPSG:32717'
WIDTH=3000
def ring_contains(ring,x,y):
    inside=False
    for a,b in zip(ring,ring[1:]+ring[:1]):
        x1,y1=a[:2];x2,y2=b[:2]
        if (y1>y)!=(y2>y) and x < (x2-x1)*(y-y1)/(y2-y1)+x1:inside=not inside
    return inside
def contains(g,x,y):
    polys=[g['coordinates']] if g['type']=='Polygon' else g['coordinates']
    return any(ring_contains(p[0],x,y) and not any(ring_contains(h,x,y) for h in p[1:]) for p in polys)
def rect(tr,rows,cols,crs=CRS):
    pts=[tr*(0,0),tr*(cols,0),tr*(cols,rows),tr*(0,rows)]
    x,y=transform(crs,'EPSG:4326',[p[0] for p in pts],[p[1] for p in pts])
    return list(map(list,zip(x,y)))
def plan_grid(lon,lat,width=3000):
    if width not in (1500,3000,4500):raise HTTPException(422,'Tamaño de área no admitido')
    lon=round(lon,5);lat=round(lat,5)
    if not(-81.4<=lon<=-79.15 and -6.45<=lat<=-4):raise HTTPException(422,'Seleccione un lugar dentro del departamento de Piura.')
    # Match archived 30m urban solver grid exactly; avoid loading raster for preview.
    with rasterio.open(DEM) as ds:
        x,y=transform('EPSG:4326',ds.crs,[lon],[lat]);r,c=ds.index(x[0],y[0]);n=width//30;r-=n//2;c-=n//2
        if r>=0 and c>=0 and r+n<=ds.height and c+n<=ds.width:
            return ds.window_transform(Window(c,r,n,n)),n,30.,'archived_dem'
    # 60 m analysis grid, not a claim of 60 m source precision.
    x,y=transform('EPSG:4326',CRS,[lon],[lat]);dx=60.;n=width//60
    tr=from_origin(round(x[0]/dx)*dx-width/2,round(y[0]/dx)*dx+width/2,dx,dx)
    return tr,n,dx,'terrarium'
def resolve(lon,lat,check_region=True,width=3000):
    tr,n,dx,origin=plan_grid(lon,lat,width)
    district=None
    if check_region:
        fs=boundaries(6,'20',True)['features']
        matches=[f for f in fs if contains(f['geometry'],lon,lat)]
        if not matches:raise HTTPException(422,'La ubicación no está dentro de un distrito de Piura según los límites de referencia INDECI.')
        district=matches[0]['properties']
    cor=rect(tr,n,n)
    return dict(kind='automatic_area',name=('Entorno de '+district['name']) if district else 'Área automática de estudio',district=district,anchor={'lon':round(lon,5),'lat':round(lat,5)},geometry={'type':'Polygon','coordinates':[cor+[cor[0]]]},corners=cor,shape=[n,n],cell_m=dx,area_km2=(width/1000)**2,width_m=width,dem_origin=origin,source='Copernicus DSM archivado' if origin=='archived_dem' else 'Mapzen/AWS Terrarium, remuestreo a 60 m',warning=f'Área de estudio automática de {width/1000:g} × {width/1000:g} km; no es un límite de urbanización ni una cuenca delimitada. Puede atravesar distritos. Bordes abiertos y modelo pluvial preliminar.')
@router.get('/selection')
def selection(lon:float=Query(...,ge=-81.4,le=-79.15),lat:float=Query(...,ge=-6.45,le=-4),width_m:int=Query(3000)):
    return resolve(lon,lat,width=width_m)
@router.get('/selection/admin')
def admin_selection(ubigeo:str=Query(...,pattern=r'^20(\d{2}){0,2}$')):
    g,name=feature(ubigeo);r,c,tr,crs,dx=adaptive(g)
    # preview uses administrative geometry, not buffered rectangle; area computed after rasterization
    return dict(kind='administrative_area',name=name,ubigeo=ubigeo,geometry=g,corners=rect(tr,r,c,crs),shape=[r,c],cell_m=dx,area_km2=None,source='INDECI GeoSINPAD, límites referenciales',warning='El cálculo utiliza un rectángulo con margen y reporta resultados dentro de la circunscripción. Área rasterizada disponible al terminar.')
class CatalogSelection(BaseModel):
    model_config=ConfigDict(extra='forbid',allow_inf_nan=False)
    lon:float=PField(ge=-81.4,le=-79.15)
    lat:float=PField(ge=-6.45,le=-4)
    width_m:int=3000
    roi_geometry:dict
@router.post('/selection/catalog')
def catalog_selection(s:CatalogSelection):
    from roi import rasterize_roi
    try:
        sel=resolve(s.lon,s.lat,width=s.width_m);tr,n,dx,_=plan_grid(s.lon,s.lat,s.width_m)
        mask,p=rasterize_roi(s.roi_geometry,tr,(n,n),dx)
        return dict(sel,roi_cells=int(mask.sum()),roi_area_km2=float(p.area/1e6),roi_raster_km2=float(mask.sum()*dx*dx/1e6),catalog_status='rasterizable')
    except ValueError as e:raise HTTPException(422,str(e)) from e
@router.get('/selection/boundary')
def mapped_selection(lon:float=Query(...,ge=-81.4,le=-79.15),lat:float=Query(...,ge=-6.45,le=-4),width_m:int=Query(3000)):
    from roi import boundary_in_domain
    tr,n,dx,origin=plan_grid(lon,lat,width_m)
    return boundary_in_domain(lon,lat,rect(tr,n,n))
def remote_dem(tr,n,dx):
    w,s,e,north=transform_bounds(CRS,'EPSG:3857',tr.c,tr.f-n*dx,tr.c+n*dx,tr.f,densify_pts=21)
    z=12;x0,y0,x1,y1,sz=tile_window((w,s,e,north),z)
    if (x1-x0+1)*(y1-y0+1)>4:raise HTTPException(422,'Extensión topográfica fuera del contrato')
    src=np.empty(((y1-y0+1)*256,(x1-x0+1)*256),np.float32)
    for y in range(y0,y1+1):
        for x in range(x0,x1+1):
            src[(y-y0)*256:(y-y0+1)*256,(x-x0)*256:(x-x0+1)*256]=tile(z,x,y)
    dest=np.full((n,n),np.nan,np.float32)
    reproject(src,dest,src_transform=from_origin(-WORLD+x0*sz,WORLD-y0*sz,sz/256,sz/256),src_crs='EPSG:3857',dst_transform=tr,dst_crs=CRS,dst_nodata=np.nan,resampling=Resampling.bilinear)
    if not np.isfinite(dest).all():raise HTTPException(503,'DEM incompleto; no se inventaron elevaciones')
    return dest.astype(float)
def auto_calculate(s):
    width=getattr(s,'width_m',3000);design=getattr(s,'design',False)
    sel=resolve(s.lon,s.lat,width=width)
    tr,n,dx,origin=plan_grid(s.lon,s.lat,width)
    if origin=='archived_dem':
        # Preserve original numerical results and frozen AI; no altered storm data.
        mode='retro' if getattr(s,'issued_at',None) else 'forecast' if s.mode=='forecast' else 'reanalysis' if getattr(s,'history_source',None)=='ecmwf_ifs' else 'imerg'
        r=urban(UrbanRequest(lon=sel['anchor']['lon'],lat=sel['anchor']['lat'],hours=s.hours,width_m=width,mode=mode,day=s.day,history_start_hour=getattr(s,'history_start_hour',0),issued_at=getattr(s,'issued_at',None),compare=True,design=design,roi_geometry=s.roi_geometry if getattr(s,'roi_design',False) else None))
        if not np.allclose(r['corners'],sel['corners'],rtol=0,atol=1e-9):raise RuntimeError('Selección y malla no coinciden')
    else:
        z=remote_dem(tr,n,dx);p=(round(s.lon,4),round(s.lat,4));pts=(p,)
        start=getattr(s,'issued_at',None) or (next_hour() if s.mode=='forecast' else local_start(s.day)+timedelta(hours=getattr(s,'history_start_hour',0)))
        if getattr(s,'issued_at',None):
            from retro import archived_weather
            raw,soil,w=archived_weather(pts,start,s.hours)
        elif getattr(s,'history_source',None)=='ecmwf_ifs':
            from forecast_api import explicit_reanalysis
            raw,soil,w=explicit_reanalysis(pts,start,s.hours)
        else:raw,soil,w=weather(pts,start,s.hours,'forecast' if s.mode=='forecast' else 'reanalysis')
        prior=int(w.get('antecedent_hours',24))
        grid=point_grid(z,tr,CRS,pts);cap={}
        frames,metrics,mass,_,_=physical(z,dx,raw,soil,grid,s.hours,prior=prior,capture=cap)
        mask=None
        if getattr(s,'roi_design',False) and getattr(s,'roi_geometry',None) is not None:
            from roi import rasterize_roi
            mask,_=rasterize_roi(s.roi_geometry,tr,z.shape,dx)
        comparison=compare(z,dx,grid,cap,frames,metrics,design=design,roi_mask=mask)
        from rain_evidence import rainfall
        r=dict(rainfall=rainfall(raw,grid,prior),shape=[n,n],cell_m=dx,area_km2=sel['area_km2'],corners=sel['corners'],frames=frames,times_h=list(range(s.hours+1)),metrics=metrics,mass_relative_error=mass,weather=w,terrain_mesh=mesh_payload(z,tr,CRS),comparison=comparison,kind='forecast' if s.mode=='forecast' else 'historical_reconstruction',scope='automatic_area',start_utc=iso(start),source=sel['source'],ai={'status':'out_of_domain','reason':'CNN-GRU validada numéricamente solo en DEM metropolitano 30 m; no aplicada a esta malla de 60 m'},encoding='uint16_le_mm',warning='Cribado pluvial, sin caudal fluvial acoplado ni red de drenaje medida. DEM remuestreado a 60 m, no resolución predial. Antecedentes disponibles: '+str(prior)+' h. Profundidad calculada, no observada.')
    if getattr(s,'issued_at',None) and origin!='archived_dem':
        r['kind']='retrospective_forecast';r['backtest']={'status':'no_matching_observation','reason':'Máscaras independientes archivadas solo para la malla DEM metropolitana'}
    if getattr(s,'roi_geometry',None) is not None:
        from roi import attach_roi
        r=attach_roi(r,s.roi_geometry,tr,dx)
    r['selection']=sel;r['name']=sel['name']
    return r
