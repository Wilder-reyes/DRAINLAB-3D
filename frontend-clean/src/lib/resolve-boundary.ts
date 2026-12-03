import type {MapRef} from 'react-map-gl/maplibre';
import {getJson,type Point,type RoiGeometry} from './agent-client';
import {resolveArea,type Selection} from './job-client';
import {polygonContains,roadBlock,rings} from './geographic-selection';
import {recordedBoundary} from './stored-boundary';
import {catalogAt} from './territorial-catalog';
export type BoundaryResolution={geometry?:RoiGeometry;name?:string;source?:string;district?:Selection|null;reason?:string;method?:string};
function linked(parent:AbortSignal,ms:number){
  const ctl=new AbortController(),abort=()=>ctl.abort();
  if(parent.aborted)abort();else parent.addEventListener('abort',abort,{once:true});
  const timer=setTimeout(abort,ms);
  return {signal:ctl.signal,dispose(){clearTimeout(timer);parent.removeEventListener('abort',abort);}};
}
async function tileBlock(getMap:()=>MapRef|null,point:Point,s:Selection,signal:AbortSignal){
  for(let i=0;i<36&&!signal.aborted;i++){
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
  const request=linked(signal,19000),districtRequest=linked(signal,35000);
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
  const d=await district;
  if(signal.aborted)throw new DOMException('Cancelado','AbortError');
  return {district:d,reason:reason+' Delimita el sector manualmente o confirma el distrito.'};
}
