"""Screening alternatives. Same effective rainfall, terrain and initial state."""
import base64
import numpy as np
from numba import njit
from surface import advance

@njit(cache=True)
def _run(z,h,grid,effective,dx,factor,pump_row,pump_col,capacity,step,storage_limit):
    h=h.copy();n=np.full(z.shape,.04);valid=np.ones(z.shape,np.bool_);net=np.zeros_like(h)
    frames=np.empty((len(effective)+1,z.shape[0],z.shape[1]),np.float64);frames[0]=h
    initial=h.sum()*dx*dx;incoming=0.;out=0.;pumped=0.;maxerr=0.
    for t in range(len(effective)):
        for j in range(3600//step):
            for r in range(z.shape[0]):
                for c in range(z.shape[1]):
                    p=effective[t,grid[r,c]]*factor*step/3600./1000.
                    h[r,c]+=p;incoming+=p*dx*dx
            out+=advance(z,h,n,valid,dx,step,True,net)*dx*dx
            if capacity>0:
                removal=min(max(h[pump_row,pump_col],0.),capacity*step/3600./(dx*dx),max(0.,storage_limit-pumped)/(dx*dx))
                h[pump_row,pump_col]-=removal;pumped+=removal*dx*dx
            maxerr=max(maxerr,abs(initial+incoming-out-pumped-h.sum()*dx*dx)/max(1.,initial+incoming))
        frames[t+1]=h
    return frames,initial,incoming,out,pumped,maxerr

def simulate(z,initial,grid,effective,dx,factor=1.,pump=None,capacity=0.,storage_limit=1e30):
    z=np.ascontiguousarray(z,dtype=np.float64);initial=np.ascontiguousarray(initial,dtype=np.float64)
    effective=np.ascontiguousarray(effective,dtype=np.float64);grid=np.ascontiguousarray(grid,dtype=np.int64)
    if z.ndim!=2 or min(z.shape)<3 or z.size>22500 or initial.shape!=z.shape or grid.shape!=z.shape or effective.ndim!=2 or not 1<=len(effective)<=24 or effective.shape[1]<1 or not all(np.isfinite(a).all() for a in (z,initial,effective)) or initial.min()<0 or effective.min()<0 or grid.min()<0 or grid.max()>=effective.shape[1] or not np.isfinite(dx) or dx<=0 or not 0<=factor<=1 or not np.isfinite(capacity) or capacity<0 or not np.isfinite(storage_limit) or storage_limit<0:raise ValueError('Contrato de intervención incompatible')
    r,c=pump or (1,1)
    if not (0<r<z.shape[0]-1 and 0<c<z.shape[1]-1):raise ValueError('Bombeo debe ubicarse en una celda interior')
    h,i,v,o,p,e=_run(z,initial,grid,effective,float(dx),float(factor),r,c,float(capacity),60 if dx>=90 else 30,float(storage_limit))
    if e>1e-6 or not np.isfinite(h).all() or h.min() < -1e-10:raise RuntimeError('Balance de intervención no aprobado')
    return h,{'initial_m3':i,'runoff_input_m3':v,'boundary_out_m3':o,'pumped_m3':p,'final_m3':float(h[-1].sum()*dx*dx),'relative_mass_error':e}

def encode(h):
    if h.min()< -1e-10 or h.max()>65.535:raise ValueError('Profundidad fuera del formato')
    return base64.b64encode(np.rint(np.maximum(h,0)*1000).astype('<u2').tobytes()).decode('ascii')
def stats(h,dx):
    return dict(wet_km2=float((h>=.05).sum()*dx*dx/1e6),critical_km2=float((h>=.3).sum()*dx*dx/1e6),maximum_m=float(h.max()),volume_m3=float(h.sum()*dx*dx))
def compare(z,dx,grid,capture,baseline_frames,baseline_metrics,design=False,roi_mask=None):
    if z.size>22500:raise ValueError('Comparación disponible solo a escala local y urbana')
    initial=capture['initial'];effective=capture['effective']
    if len(baseline_frames)!=len(effective)+1 or len(baseline_metrics)!=len(baseline_frames):raise ValueError('Serie base incompatible')
    peak=np.maximum.reduce([np.frombuffer(base64.b64decode(f),dtype='<u2').reshape(z.shape) for f in baseline_frames]);interior=peak[1:-1,1:-1];r,c=np.unravel_index(np.argmax(interior),interior.shape);r,c=int(r+1),int(c+1)
    eligible=None
    if roi_mask is not None:
        roi_mask=np.asarray(roi_mask,dtype=bool)
        if roi_mask.shape!=z.shape or not roi_mask.any():raise ValueError('Máscara de intervención incompatible')
        eligible=roi_mask.copy();eligible[[0,-1],:]=False;eligible[:,[0,-1]]=False;eligible&=peak>=300
        if eligible.any():r,c=map(int,np.unravel_index(np.argmax(np.where(eligible,peak.astype(np.int32),-1)),z.shape))
    options=[]
    specs=[('runoff','Reducción de escorrentía',.85,None,0.,'Reducción hipotética de 15 % de la lluvia efectiva en todo el dominio a partir del inicio del escenario. No representa una obra dimensionada.'),('pump','Bombeo localizado',1.,(r,c),500.,'Bomba hipotética de 500 m³/h, disponible todo el horizonte. El agua extraída sale del dominio; no se ha validado el punto de descarga ni el suministro energético.')]
    if eligible is not None and not eligible.any():specs=specs[:1]
    # Preliminary sizing based on maximum excess depth in the selected cell; no site feasibility assumed.
    excess=max(0.,float(peak[r,c])/1000-.30)*dx*dx if eligible is None or eligible.any() else 0.
    storage=0.;sized=500.
    if design and excess>0 and len(specs)>1:
        import math
        sized=float(np.clip(math.ceil(excess/2/50)*50,100,2000));storage=float(np.clip(math.ceil(excess/50)*50,50,5000))
        specs[1]=('pump','Bombeo dimensionado',1.,(r,c),sized,f'Caudal preliminar {sized:g} m³/h: volumen sobre 30 cm de la celda crítica / 2 h, redondeado y limitado a 100–2000 m³/h. Descarga y energía no verificadas.')
        specs.append(('retention','Almacenamiento temporal',1.,(r,c),storage/2,f'Capacidad preliminar {storage:g} m³, entrada máxima {storage/2:g} m³/h, depósito inicialmente vacío sin descarga. No implica espacio disponible ni diseño de obra.'))
    # At exactly 30 cm there is no excess volume to size; never emit a hypothetical pump for an ROI without excess.
    if roi_mask is not None and excess<=0:specs=specs[:1]
    for code,title,factor,pump,capacity,assumption in specs:
        h,balance=simulate(z,initial,grid,effective,dx,factor,pump,capacity,storage if code=='retention' else 1e30);m=[stats(a,dx) for a in h];options.append(dict(id=code,title=title,assumption=assumption,frames=[encode(a) for a in h],metrics=m,balance=balance,pump_cell=list(pump) if pump else None,capacity_m3h=capacity,runoff_reduction_fraction=1-factor,storage_capacity_m3=storage if code=='retention' else None))
    return dict(status='screening_only',design_scope='selected_polygon' if roi_mask is not None else 'hydraulic_domain',design_note=('Sin excedente sobre 30 cm en celdas interiores del perímetro; no se dimensiona bombeo ni almacenamiento.' if len(specs)==1 else 'Bombeo y almacenamiento ubicados en una celda interior del perímetro; escorrentía reducida en todo el dominio.') if roi_mask is not None else 'Intervenciones del dominio hidráulico completo.',alternatives=options,design={'status':'preliminary','critical_cell':[r,c],'excess_volume_m3':excess,'target_drain_hours':2,'pump_m3h':sized,'storage_m3':storage,'reservoir_area_at_2m_m2':storage/2,'note':'Dimensionamiento inicial de la celda crítica. Efecto recalculado; validar descarga, cotas, espacio, energía y costos.'} if design and excess>0 else None,criteria='Comparación del área ≥ 5 cm y ≥ 30 cm, volumen y profundidad máxima por hora. Mismos antecedentes, lluvia efectiva y DEM. No es diseño definitivo ni predicción validada.',warning='No se han verificado constructibilidad, costos, mantenimiento, capacidad de descarga ni red de drenaje; no declarar una alternativa óptima.')
