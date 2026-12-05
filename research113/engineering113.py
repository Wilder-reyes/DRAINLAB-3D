"""Research-only engineering screening. No structural diagnosis, no inferred taxonomy.
GEM country vulnerability model CC BY-NC-SA 4.0; IGP WFS public query, no geometry redistribution.
"""
import math, json, hashlib, time
from functools import lru_cache
from threading import Lock
from xml.etree import ElementTree as ET
from datetime import datetime,timezone
import requests
import numpy as np
from shapely.geometry import shape,Point
from fastapi import APIRouter,HTTPException
from pydantic import BaseModel,Field,ConfigDict
from seismic112 import grid,SourceError
router=APIRouter()
GATE=Lock()
PIN='5974372ac3f4a99f25d0649eb030fbe596f23b36'
GEM='https://raw.githubusercontent.com/gem/global_vulnerability_model/'+PIN+'/South_America/Peru/vulnerability_structural.xml'
IGP='https://ide.igp.gob.pe/geoserver/ZonificacionSismica/wfs'
LICENSE='CC BY-NC-SA 4.0; noncommercial research only'
LAYERS={'piura':'zon_piura','sullana':'zon_sullana','castilla':'zon_castilla','paita':'zon_paita','chulucanas':'zon_chulucanas','catacaos':'zon_catacaos','sechura':'zon_sechura','talara':'zon_talara','tambogrande':'zon_tambo_grande','la-union':'zon_union'}
def fetch(url,params=None,cap=2_000_000):
    try:
        with requests.get(url,params=params,timeout=(4,20),stream=True,allow_redirects=False,headers={'User-Agent':'SEISMOLAB-Research/1.13'}) as r:
            r.raise_for_status()
            if r.status_code!=200:raise ValueError('Unexpected upstream response')
            chunks=[];n=0
            for c in r.iter_content(32768):
                n+=len(c)
                if n>cap:raise ValueError('Source too large')
                chunks.append(c)
            return b''.join(chunks)
    except requests.RequestException as e:raise ValueError('Fuente externa no disponible') from e
def parse_curves(blob):
    if b'<!DOCTYPE' in blob.upper() or b'<!ENTITY' in blob.upper():raise ValueError('Unsafe XML')
    root=ET.fromstring(blob);out={}
    for f in root.findall('.//{*}vulnerabilityFunction'):
        id=f.attrib['id'];im=f.find('{*}imls')
        if im.attrib['imt']!='PGA' or not id.endswith('/RES'):continue
        x=np.fromstring(im.text,sep=' ');y=np.fromstring(f.find('{*}meanLRs').text,sep=' ')
        if id in out or not 2<=len(x)<=1000 or x.shape!=y.shape or not np.isfinite(x).all() or not np.isfinite(y).all() or not (np.diff(x)>0).all() or (x<=0).any() or (y<0).any() or (y>1).any():raise ValueError('Invalid reference curve')
        out[id]=(x,y)
    if len(out)!=36:raise ValueError('Pinned reference coverage mismatch')
    return out
@lru_cache(maxsize=1)
def curves():
    b=fetch(GEM,cap=1_000_000)
    return parse_curves(b),hashlib.sha256(b).hexdigest()
def loss(curve,pga):
    x,y=curve
    if not math.isfinite(pga) or pga<x[0] or pga>x[-1]:return None
    return float(np.interp(pga,x,y))
@lru_cache(maxsize=10)
def soil_features(layer):
    q={'service':'WFS','version':'2.0.0','request':'GetFeature','typeNames':'ZonificacionSismica:'+LAYERS[layer],'outputFormat':'application/json','srsName':'EPSG:4326','count':100}
    d=json.loads(fetch(IGP,q,cap=4_000_000));fs=d['features'];total=d.get('totalFeatures',d.get('numberMatched'))
    if not isinstance(total,int) or total!=len(fs) or len(fs)>100:raise ValueError('Capa IGP incompleta')
    if d.get('crs',{}).get('properties',{}).get('name')!='urn:ogc:def:crs:EPSG::4326':raise ValueError('CRS IGP no verificado')
    return fs

def soil_at(layer,lon,lat):
    if layer not in LAYERS:return {'status':'not_covered','matches':[],'source':'IGP WFS'}
    fs=soil_features(layer)
    p=Point(lon,lat);matches=[];invalid=0
    for f in fs:
        g=shape(f['geometry'])
        if not g.is_valid:invalid+=1;continue
        if g.covers(p):
            v=f['properties'];matches.append({'ciudad':str(v['ciudad'])[:100],'fecha':int(v['fecha']),'zona':str(v['zona'])[:200]})
    return {'status':'ambiguous' if len(matches)>1 else 'matched' if matches else 'not_covered','matches':matches,'source':'IGP Zonificación Sísmica-Geotécnica','layer':LAYERS[layer],'invalid_features_skipped':invalid,'note':'Clasificación cartográfica histórica; no ensayo predial. No se aplica un multiplicador a ShakeMap.'}
def hydro(h):
    # One-sided static fresh-water idealization; not total structural demand.
    if h is None:return None
    return {'pressure_kpa':9.81*h,'force_kn_per_m':9.81*h*h/2,'moment_knm_per_m':9.81*h*h*h/6,'assumption':'Agua estática dulce, profundidad diferencial indicada, muro vertical, interior seco. Excluye velocidad, flotación, erosión y resistencia.'}
class Asset(BaseModel):
    model_config=ConfigDict(extra='forbid',allow_inf_nan=False)
    id:str=Field(min_length=1,max_length=60)
    lon:float=Field(ge=-81.5,le=-79)
    lat:float=Field(ge=-6.55,le=-3.9)
    layer:str=Field(default='',max_length=30)
    taxonomy:str=Field(default='',max_length=100)
    replacement_pen:float|None=Field(default=None,gt=0,le=1e9)
    alternative:str=Field(default='',max_length=100)
    intervention_pen:int|None=Field(default=None,gt=0,le=100000000)
    water_depth_m:float|None=Field(default=None,ge=0,le=10)
    water_basis:str=Field(default='unknown',pattern='^(unknown|hypothetical|measured)$')
class Request(BaseModel):
    model_config=ConfigDict(extra='forbid',allow_inf_nan=False)
    research_noncommercial:bool
    event_id:str=Field(default='us6000f0qr',pattern='^[a-zA-Z0-9_-]{3,40}$')
    hypothetical_pga_g:float|None=Field(default=None,ge=0,le=10)
    assets:list[Asset]=Field(min_length=1,max_length=12)
    budget_pen:int=Field(default=0,ge=0,le=100000000)
def solve(items,budget):
    # Enumerate all <= 12 candidate subsets, exact cost constraint; no discretization.
    best=(0,0,[])
    for bits in range(1<<len(items)):
        chosen=[a for i,a in enumerate(items) if bits&(1<<i)]
        cost=sum(a['cost'] for a in chosen)
        if cost>budget:continue
        benefit=sum(a['benefit'] for a in chosen)
        if benefit>best[0]+1e-9 or abs(benefit-best[0])<=1e-9 and cost<best[1]:best=(benefit,cost,[a['id'] for a in chosen])
    return {'selected_ids':best[2],'cost_pen':best[1],'conditional_avoided_loss_pen':best[0],'budget_pen':budget,'method':'enumeración exacta de subconjuntos; objetivo de pérdida estructural esperada en un escenario, no ROI anual'}
def assess(q,table,shaking,soil_lookup=soil_at):
    if len({a.id for a in q.assets})!=len(q.assets):raise ValueError('IDs duplicados')
    out=[];items=[]
    for a in q.assets:
        if a.water_basis=='unknown' and a.water_depth_m is not None or a.water_basis!='unknown' and a.water_depth_m is None:raise ValueError('Procedencia de profundidad incompatible')
        pga=shaking(a.lon,a.lat);base=loss(table[a.taxonomy],pga) if a.taxonomy in table and pga is not None else None
        alt=loss(table[a.alternative],pga) if a.alternative in table and pga is not None else None
        # Alternative must be explicitly supplied by engineer. Prevent comparing different occupancy/floor classes.
        same_height=a.taxonomy.split('/')[3:4]==a.alternative.split('/')[3:4] and bool(a.taxonomy and a.alternative)
        b=base*a.replacement_pen if base is not None and a.replacement_pen is not None else None
        b2=alt*a.replacement_pen if alt is not None and a.replacement_pen is not None and same_height else None
        benefit=b-b2 if b is not None and b2 is not None else None
        if benefit is not None and benefit>0 and a.intervention_pen:items.append({'id':a.id,'cost':a.intervention_pen,'benefit':benefit})
        try:soil=soil_lookup(a.layer,a.lon,a.lat)
        except (ValueError,KeyError,TypeError,requests.RequestException):soil={'status':'unavailable','matches':[],'source':'IGP WFS'}
        out.append({'id':a.id,'pga_g':pga,'taxonomy':a.taxonomy or None,'mean_structural_loss_ratio':base,'conditional_loss_pen':b,'alternative_taxonomy':a.alternative or None,'alternative_loss_pen':b2,'conditional_avoided_loss_pen':benefit,'soil':soil,'hydrostatic':hydro(a.water_depth_m),'water_basis':a.water_basis,'status':'conditional_model' if base is not None else 'insufficient_data','alternative_eligible':any(i['id']==a.id for i in items)})
    return {'assets':out,'optimization':solve(items,q.budget_pen),'known_loss_assets':sum(a['conditional_loss_pen'] is not None for a in out),'conditional_total_loss_pen':sum(a['conditional_loss_pen'] for a in out if a['conditional_loss_pen'] is not None) if any(a['conditional_loss_pen'] is not None for a in out) else None}
def protected(fn):
    if not GATE.acquire(blocking=False):raise HTTPException(429,'Evaluación en curso')
    try:return fn()
    except (ValueError,KeyError,TypeError,ET.ParseError,SourceError) as e:raise HTTPException(503,str(e)[:200]) from e
    finally:GATE.release()
@router.get('/api/v113/reference')
def reference(research_noncommercial:bool=False):
    if not research_noncommercial:raise HTTPException(403,'Uso no comercial obligatorio')
    def run():
        t,h=curves()
        return {'source':'GEM Global Vulnerability Model · Peru · structural, PGA, residential','license':LICENSE,'source_url':GEM,'sha256':h,'taxonomies':sorted(t),'igp_layers':sorted(LAYERS),'note':'Razón media de pérdida estructural, no probabilidad de daño ni colapso.'}
    return protected(run)
@router.post('/api/v113/assessment')
def evaluation(q:Request):
    if not q.research_noncommercial:raise HTTPException(403,'Uso no comercial obligatorio')
    def run():
        t,h=curves()
        if q.hypothetical_pga_g is None:
            import base64
            g=grid(q.event_id,0 if q.event_id=='us6000f0qr' else int(time.time()//900));p=np.frombuffer(base64.b64decode(g['pga_g_f32']),dtype='<f4').reshape(g['shape'])
            x=np.array(g['lon']);y=np.array(g['lat'])
            def shaking(lon,lat):
                if lon<x[0] or lon>x[-1] or lat<y[-1] or lat>y[0]:return None
                return float(p[np.argmin(abs(y-lat)),np.argmin(abs(x-lon))])
            src={'kind':'published_shakemap','event':g['event'],'grid_version':g['grid_version'],'source':'USGS ShakeMap'}
        else:
            shaking=lambda lon,lat:q.hypothetical_pga_g
            src={'kind':'hypothetical_uniform','pga_g':q.hypothetical_pga_g}
        out=assess(q,t,shaking)
        return dict(out,source=src,model='GEM Peru structural vulnerability, PGA residential',license=LICENSE,model_source_url=GEM,warning='Estimaciones condicionadas a tipologías y costos aportados. Sin fragilidad por estados de daño, sin calibración local ni interacción estructural sismo-agua. No autoriza reforzamiento ni habitabilidad. Optimización hipotética, no proyecto de obra.')
    return protected(run)
