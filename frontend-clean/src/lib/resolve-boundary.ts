import type {MapRef} from 'react-map-gl/maplibre';
import {getJson,type Point,type RoiGeometry} from './agent-client';
import {resolveArea,resolveCatalogArea,type Selection} from './job-client';
import {polygonContains,roadBlock,rings} from './geographic-selection';
import {recordedBoundary} from './stored-boundary';
import {catalogAt,catalogAdmin} from './territorial-catalog';
import {technicalSector} from './technical-grid';
export type BoundaryResolution={geometry?:RoiGeometry;name?:string;source?:string;district?:Selection|null;reason?:string;method?:string};
function linked(parent:AbortSignal,ms:number){
  const ctl=new AbortController(),abort=()=>ctl.abort();
  if(parent.aborted)abort();else parent.addEventListener('abort',abort,{once:true});
  const timer=setTimeout(abort,ms);
  return {signal:ctl.signal,dispose(){clearTimeout(timer);parent.removeEventListener('abort',abort);}};
}
async function tileBlock(getMap:()=>MapRef|null,point:Point,s:Selection,signal:AbortSignal){
  for(let i=0;i<12&&!signal.aborted;i++){
    try{
      const m=getMap()?.getMap();
      if(m&&m.getZoom()>=14&&m.getSource('omt')&&m.isSourceLoaded('omt')){
        const g=roadBlock(m.querySourceFeatures('omt',{sourceLayer:'transportation'}),point,s.corners,s.cell_m);
        if(g)return g;
      }
    }catch{/* unavailable geometry must not become an invented boundary */}
    await new Promise(r=>setTimeout(r,250));
  }
  return null;
}
export async function resolveLocalBoundary(point:Point,selection:Selection,width:number,getMap:()=>MapRef|null,signal:AbortSignal):Promise<BoundaryResolution>{
  const recorded=recordedBoundary(point,selection.corners);
  if(recorded)return {geometry:recorded.geometry,name:recorded.name,source:'Perímetro recuperado · '+recorded.source,method:recorded.method};
  if(selection.district?.code){try{const a=await catalogAt(point,selection.district.code,selection.corners);if(signal.aborted)throw new DOMException('Cancelado','AbortError');if(a)return {geometry:a.geometry,name:a.entry.name,source:a.source+' · catálogo persistente',method:'catalog_polygon'};}catch{if(signal.aborted)throw new DOMException('Cancelado','AbortError');}}
  // Separate timeouts: a failed Overpass call must not abort the INDECI fallback.
  const request=linked(signal,8000),districtRequest=linked(signal,35000);
  const district=selection.district?.code?resolveArea(null,selection.district.code,districtRequest.signal).catch(()=>null).finally(districtRequest.dispose):Promise.resolve(null);
  const tile=tileBlock(getMap,point,selection,signal);
  let reason='No se encontró un perímetro local cartografiado.';
  try{
    const b=await getJson<{status:string;geometry?:RoiGeometry;name?:string;source?:string;clipped?:boolean;reason?:string;method?:string}>('/api/v11/selection/boundary?lon='+point.lon+'&lat='+point.lat+'&width_m='+width,request.signal);
    if(b.status==='available'&&b.geometry&&!b.clipped&&polygonContains(b.geometry,[point.lon,point.lat])&&rings(b.geometry).length>0)return {geometry:b.geometry,name:b.name??'Zona cartografiada',source:b.source??'OpenStreetMap',method:b.method??'mapped_polygon'};
    reason=b.reason??reason;
  }catch{reason='El proveedor de límites locales no respondió.';}
  finally{request.dispose();}
  if(signal.aborted)throw new DOMException('Cancelado','AbortError');
  const g=await tile;
  if(g)return {geometry:g,name:'Manzana derivada de vías cartográficas',source:'© OpenStreetMap / OpenFreeMap · centro de vías vectoriales, límite aproximado no catastral',method:'vector_road_face'};
  // Frozen district geometry is authoritative for technical sectors. The backend geometry is fallback only.
  let districtGeometry:RoiGeometry|undefined;
  if(selection.district?.code){
    try{const groups=await catalogAdmin();districtGeometry=groups.flatMap(a=>a.features).find(f=>f.properties.code===selection.district?.code)?.geometry;}catch{/* use backend reference */}
    if(!districtGeometry)districtGeometry=(await district)?.geometry;
  }
  if(signal.aborted)throw new DOMException('Cancelado','AbortError');
  const technical=technicalSector(point,selection.corners,selection.cell_m,selection.district,districtGeometry);
  if(technical){try{const preflight=await resolveCatalogArea(point,width,technical.geometry,signal);if(!signal.aborted&&preflight.roi_cells&&preflight.roi_cells>0)return {geometry:technical.geometry,name:technical.name,source:technical.source+' · '+preflight.roi_cells+' celdas verificadas por el motor',method:'technical_grid'};}catch{if(signal.aborted)throw new DOMException('Cancelado','AbortError');reason='La zona técnica no pudo prevalidarse con el motor.';}}
  if(!technical)reason='No se pudo obtener una intersección distrital local válida con los datos disponibles.';
  const d=await district;
  if(signal.aborted)throw new DOMException('Cancelado','AbortError');
  return {district:d,reason:reason+' Delimita el sector manualmente o confirma el distrito.'};
}
