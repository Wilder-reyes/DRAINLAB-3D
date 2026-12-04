import type {Point,RoiGeometry} from './agent-client';
import {validateDrawnPolygon,type XY} from './geographic-selection.ts';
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
export function technicalSector(p:Point,domain:number[][],cellM:number,district:{code:string;name:string}|undefined){
 if(!district||!/^20\d{4}$/.test(district.code))return null;
 const tile=gridSector(p);if(validateDrawnPolygon(tile.vertices,domain,cellM))return null;
 return {...tile,name:'Sector técnico '+tile.id+' · '+district.name,source:'Malla técnica DRAINLAB 0,003° · '+tile.id+' · distrito de referencia '+district.name+' ('+district.code+'). Límite generado, no catastral ni urbano oficial; puede cruzar límites administrativos. Cobertura del cálculo sujeta a disponibilidad del terreno.'};
}
export function nearbyGrid(domain:number[][]):GeoJSON.FeatureCollection{
 const w=Math.min(...domain.map(p=>p[0])),e=Math.max(...domain.map(p=>p[0])),s=Math.min(...domain.map(p=>p[1])),n=Math.max(...domain.map(p=>p[1]));
 const features:GeoJSON.Feature[]=[];for(let row=Math.floor(s/GRID_STEP);row<=Math.floor(n/GRID_STEP);row++)for(let col=Math.floor(w/GRID_STEP);col<=Math.floor(e/GRID_STEP);col++){if(features.length>=400)return {type:'FeatureCollection',features};const a=gridSector({lon:(col+.5)*GRID_STEP,lat:(row+.5)*GRID_STEP});features.push({type:'Feature',id:a.id,properties:{name:a.id},geometry:a.geometry});}return {type:'FeatureCollection',features};
}
