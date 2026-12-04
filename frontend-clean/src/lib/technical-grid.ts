import type {Point,RoiGeometry,AdminFeature} from './agent-client';
import {geometryBounds,type XY} from './geographic-selection.ts';
import clipping from 'polygon-clipping';
type Multi=Parameters<typeof clipping.intersection>[0];
const multi=(g:RoiGeometry):Multi=>(g.type==='Polygon'?[g.coordinates]:g.coordinates) as Multi;
export function intersectTerritory(a:RoiGeometry,b:RoiGeometry):RoiGeometry|null{
 const result=clipping.intersection(multi(a),multi(b));
 if(!result.length)return null;
 return result.length===1?{type:'Polygon',coordinates:result[0]}:{type:'MultiPolygon',coordinates:result};
}
// Fixed geographic lattice, independent of click/domain. Half-open cells tile space without gaps.
// Angular size is 0.003 degrees (~333m in Piura), not a surveyed property or neighbourhood boundary.
export const GRID_STEP=.003;
const coordinate=(i:number)=>Number((i*GRID_STEP).toFixed(6));
export function gridSector(p:Point){
 if(!Number.isFinite(p.lon)||!Number.isFinite(p.lat))throw Error('Coordenada inválida');
 const col=Math.floor(Number((p.lon/GRID_STEP).toFixed(9))),row=Math.floor(Number((p.lat/GRID_STEP).toFixed(9)));
 const w=coordinate(col),e=coordinate(col+1),s=coordinate(row),n=coordinate(row+1);
 const vertices:XY[]=[[w,s],[e,s],[e,n],[w,n]];
 const geometry:RoiGeometry={type:'Polygon',coordinates:[[...vertices,vertices[0]]]};
 return {id:'MT-'+Math.abs(row)+'-'+Math.abs(col),row,col,geometry,vertices};
}
export function technicalSector(p:Point,domain:number[][],cellM:number,district:{code:string;name:string}|undefined,districtGeometry?:RoiGeometry){
 if(!district||!/^20\d{4}$/.test(district.code)||!districtGeometry||!Number.isFinite(cellM)||cellM<=0||domain.length<3)return null;
 const tile=gridSector(p);
 const closed=[...domain];if(closed[0][0]!==closed.at(-1)![0]||closed[0][1]!==closed.at(-1)![1])closed.push(closed[0]);
 try{
  const cut=intersectTerritory(tile.geometry,districtGeometry);
  const geometry=cut&&intersectTerritory(cut,{type:'Polygon',coordinates:[closed]});
  if(!geometry)return null;
  const rr=geometry.type==='Polygon'?geometry.coordinates:geometry.coordinates.flat();
  if(rr.reduce((n,r)=>n+r.length,0)>4000||JSON.stringify(geometry).length>29000)return null;
  const id=tile.id+'-'+district.code;
  return {...tile,id,geometry,name:'Sector técnico '+id+' · '+district.name,source:'Malla técnica DRAINLAB 0,003° · '+id+' · intersección con límite referencial distrital INDECI y dominio de cálculo. Límite generado, no catastral ni urbano oficial. Cobertura sujeta a prevalidación topográfica.'};
 }catch{return null;}
}
export function nearbyGrid(domain:number[][],districts?:AdminFeature[]):GeoJSON.FeatureCollection{
 const w=Math.min(...domain.map(p=>p[0])),e=Math.max(...domain.map(p=>p[0])),s=Math.min(...domain.map(p=>p[1])),n=Math.max(...domain.map(p=>p[1]));
 const closed=[...domain];if(closed[0][0]!==closed.at(-1)![0]||closed[0][1]!==closed.at(-1)![1])closed.push(closed[0]);
 const window:RoiGeometry={type:'Polygon',coordinates:[closed]};
 const local: {code:string;geometry:RoiGeometry}[]=[];
 for(const d of districts??[]){if(!/^20\d{4}$/.test(d.properties.code))continue;const [[dw,ds],[de,dn]]=geometryBounds(d.geometry);if(de<w||dw>e||dn<s||ds>n)continue;
  try{const g=intersectTerritory(window,d.geometry);if(g)local.push({code:d.properties.code,geometry:g});}catch{/* omit invalid source geometry; no invented boundaries */}
 }
 const features:GeoJSON.Feature[]=[];let tiles=0;
 for(let row=Math.floor(s/GRID_STEP);row<=Math.floor(n/GRID_STEP);row++)for(let col=Math.floor(w/GRID_STEP);col<=Math.floor(e/GRID_STEP);col++){
  if(++tiles>400)return {type:'FeatureCollection',features};
  const a=gridSector({lon:(col+.5)*GRID_STEP,lat:(row+.5)*GRID_STEP});
  if(districts===undefined){features.push({type:'Feature',id:a.id,properties:{name:a.id},geometry:a.geometry});continue;}
  for(const d of local){try{const g=intersectTerritory(a.geometry,d.geometry);if(!g)continue;const id=a.id+'-'+d.code;features.push({type:'Feature',id,properties:{name:id,district:d.code},geometry:g});}catch{/* no valid intersection */}}
 }
 return {type:'FeatureCollection',features};
}
