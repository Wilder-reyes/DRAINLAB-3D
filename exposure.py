"""CENEPRED and study context, never used as independent flood labels."""
import argparse,json
from pathlib import Path
import fiona
import numpy as np
from pyproj import Transformer
from shapely import clip_by_rect,make_valid
from shapely.geometry import shape, mapping
from shapely.ops import transform
from rasterio.features import rasterize
from rasterio.warp import transform_bounds
from data_pipeline import DATA,CRS,read_dem,sha


def build(root,out=DATA):
    root=Path(root);out=Path(out);z,tr,dem=read_dem(); valid=np.isfinite(z)
    bounds=(tr.c,tr.f+tr.e*z.shape[0],tr.c+tr.a*z.shape[1],tr.f)
    network=out/'routed_network.npz';manifest=json.loads((out/'routed_manifest.json').read_text())
    if manifest['network_sha256']!=sha(network) or manifest['dem_sha256']!=dem['processed_sha256']:raise ValueError('Network mismatch')
    with np.load(network,allow_pickle=False) as n:catch=n['catch'];size=len(n['area']);groups=n['groups']
    sources={}
    def layer(path,attribute=None):
        path=Path(path);sources[path.name]={p.suffix:sha(p) for p in sorted(path.parent.glob(path.stem+'.*')) if p.is_file()}
        features=[]
        with fiona.open(path) as f:
            tx=Transformer.from_crs(f.crs,CRS,always_xy=True).transform
            bbox=transform_bounds(CRS,f.crs,*bounds,densify_pts=21);margin=.001 if f.crs.is_geographic else 100
            for row in f.filter(bbox=bbox):
                if not row['geometry']:continue
                g=clip_by_rect(shape(row['geometry']),bbox[0]-margin,bbox[1]-margin,bbox[2]+margin,bbox[3]+margin)
                if g.is_empty:continue
                if not g.is_valid:g=make_valid(g,method='structure')
                g=transform(tx,g);g=clip_by_rect(g,*bounds)
                if not g.is_valid:g=make_valid(g,method='structure')
                if not g.is_empty:features.append((mapping(g),dict(row['properties'])))
        return features
    def raster(pairs):
        return rasterize(pairs,out_shape=z.shape,transform=tr,dtype='int32',fill=0) if pairs else np.zeros(z.shape,np.int32)
    def fractions(mask,ids):
        a=np.bincount(ids[valid],weights=mask[valid],minlength=size);den=np.bincount(ids[valid],minlength=size)
        return np.divide(a,den,out=np.zeros(size),where=den>0)
    features=layer(root/'10_shape/Shape/susc_inund_pp.shp'); codes={int(p['peso']):p['N_SInunPP'] for _,p in features}
    susc=raster([(g,int(p['peso'])) for g,p in sorted(features,key=lambda x:int(x[1]['peso']))])
    districts=layer(root/'10_shape/Shape/Riesgo_Inundacion_Distritos.shp');dmeta={};pairs=[]
    for g,p in districts:
        i=int(p['UBIGEO']);pairs.append((g,i));dmeta[str(i)]={k:p[k] for k in ('UBIGEO','NOMBDIST','NOMBPROV','NOMBDEP','VIV_2017','POB_2017','Viv_SInu','IIEE_SInu','EESS_SInu','PSInuPP','NRiesgo_In')}
    dist=raster(pairs)
    study={}
    for i in (4023,4094,21231):
        name=f'SIGRID_ambito_del_documento_{i}';g=layer(root/name/(name+'.shp'));study[i]=raster([(v,1) for v,_ in g])
    fr={str(k):fractions(susc==k,groups) for k in codes};unknown=fractions(susc==0,groups);intersections={i:fractions(a>0,groups) for i,a in study.items()}
    rows={}
    for i in range(1,size):
        values=dist[groups==i];u,c=np.unique(values,return_counts=True);shares={str(int(k)):float(v/len(values)) for k,v in zip(u,c)} if len(values) else {}
        rows[str(i)]={'susceptibility_fractions':{k:float(v[i]) for k,v in fr.items()},'unknown_fraction':float(unknown[i]),'district_overlap':shares,'study_overlap':{str(k):float(v[i]) for k,v in intersections.items()}}
    result={'dem_sha256':dem['processed_sha256'],'network_sha256':manifest['network_sha256'],'sources':sources,'susceptibility_codes':codes,'districts':dmeta,'sectors':rows,'summary':{'covered_grid_cells':int((valid&(susc>0)).sum()),'valid_grid_cells':int(valid.sum()),'district_grid_cells':int((valid&(dist>0)).sum()),'susceptibility_counts':{str(k):int((valid&(susc==k)).sum()) for k in codes},'study_grid_cells':{str(k):int((valid&(v>0)).sum()) for k,v in study.items()}},'warning':'CENEPRED scenario context, not independent observed labels. District exposure totals are not sector-level counts. Study overlaps are footprints only. No downscaling of exposure.'}
    p=out/'exposure_context.json';p.write_text(json.dumps(result,separators=(',',':'),ensure_ascii=False),encoding='utf8');(out/'exposure_manifest.json').write_text(json.dumps({'context_sha256':sha(p),'network_sha256':manifest['network_sha256']},indent=2));return result

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('extracted_root');a=p.parse_args();r=build(a.extracted_root);print(json.dumps({'summary':r['summary'],'susceptibility_codes':r['susceptibility_codes'],'districts':r['districts']},ensure_ascii=False,indent=2))
